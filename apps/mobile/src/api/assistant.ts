import {
  ASSISTANT_ERROR_CODES,
  ASSISTANT_HISTORY_MAX,
  ASSISTANT_TURN_MAX,
  assistantEventSchema,
  assistantStatusSchema,
  type AssistantAction,
  type AssistantChart,
  type AssistantEvent,
  type AssistantStep,
  type AssistantTurn,
} from '@montra/shared';
import { useQuery } from '@tanstack/react-query';
import { describeAction } from './apply';
import { api, apiStream, ApiError } from './client';

/*
 * Ask Montra on the phone: the website's assistant, answering from the
 * business's own figures. Asked as the phone (`client: 'phone'`): shorter
 * answers, and the changes it proposes wait for the reader's Apply, as on
 * the web (a scenario is the web's alone).
 */

const base = (businessId: string) => `/businesses/${encodeURIComponent(businessId)}/assistant`;

/** Whether a language model answers on this server. */
export function useAssistantStatus(businessId: string) {
  return useQuery({
    queryKey: ['assistant', businessId, 'status'],
    queryFn: () => api(base(businessId), assistantStatusSchema),
    staleTime: 5 * 60_000,
  });
}

export type ProposalStatus = 'pending' | 'applying' | 'applied' | 'dismissed' | 'failed';
export type Proposal = {
  id: string;
  action: AssistantAction;
  status: ProposalStatus;
  /** Why applying it failed, for the reader. */
  error?: string;
};

const OUTCOME: Record<ProposalStatus, string> = {
  pending: 'Change proposed, not applied',
  applying: 'Change being applied',
  applied: 'Change applied',
  dismissed: 'Change dismissed',
  failed: 'Change failed',
};

export type Turn =
  /** `receipt`: a receipt photo the reader added, to show. */
  | { id: string; role: 'user'; text: string; receipt?: string }
  | {
      id: string;
      role: 'assistant';
      text: string;
      /** The note that tells the model about a receipt this answer read. */
      receiptNote?: string;
      charts: { id: string; chart: AssistantChart }[];
      proposals: Proposal[];
      step: AssistantStep | null;
      state: 'answering' | 'done' | 'stopped' | 'failed';
      /** Why it failed, already in words. */
      failure?: string;
    };

/** An earlier answer's notes, as the website sends them, so the model knows what was shown. */
export function historyFor(turns: Turn[]): AssistantTurn[] {
  const out: AssistantTurn[] = [];
  for (const turn of turns) {
    if (turn.role === 'user') out.push({ role: 'user', text: turn.text });
    else {
      const text = [
        turn.text.trim(),
        ...(turn.receiptNote ? [turn.receiptNote] : []),
        ...turn.charts.map((c) => `[Chart shown: ${c.chart.title}]`),
        ...turn.proposals.map((p) => `[${OUTCOME[p.status]}: ${describeAction(p.action)}]`),
      ]
        .filter(Boolean)
        .join('\n');
      if (text) out.push({ role: 'assistant', text });
    }
  }
  return out
    .slice(-ASSISTANT_HISTORY_MAX)
    .map((turn) => ({ ...turn, text: turn.text.slice(0, ASSISTANT_TURN_MAX) }));
}

export type Failure = 'busy' | 'tooMany' | 'offline' | 'unavailable';

export function failureOf(error: unknown): Failure {
  if (error instanceof ApiError) {
    if (error.status === 0) return 'offline';
    if (error.status === 429) return 'tooMany';
    if (error.code === ASSISTANT_ERROR_CODES.BUSY) return 'busy';
  }
  return 'unavailable';
}

/**
 * Asks the question that ends `messages` and hands each event to `onEvent`
 * as it arrives. A line that is not a known event is skipped, so a newer API
 * cannot break an older app.
 */
export async function streamAnswer(
  businessId: string,
  { messages, language }: { messages: AssistantTurn[]; language: 'en' | 'bg' },
  { signal, onEvent }: { signal: AbortSignal; onEvent: (event: AssistantEvent) => void },
): Promise<void> {
  const response = await apiStream(
    `${base(businessId)}/chat`,
    { messages, language, client: 'phone' },
    signal,
  );
  const emit = (line: string) => {
    if (!line.trim()) return;
    try {
      const parsed = assistantEventSchema.safeParse(JSON.parse(line));
      if (parsed.success) onEvent(parsed.data);
    } catch {
      // Not JSON: skipped, as an unknown event would be.
    }
  };
  const reader = response.body?.getReader();
  if (!reader) {
    // A fetch without a readable body: the answer arrives whole.
    (await response.text()).split('\n').forEach(emit);
    return;
  }
  const decoder = new TextDecoder();
  let buffered = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffered += decoder.decode(value, { stream: true });
    const lines = buffered.split('\n');
    buffered = lines.pop() ?? '';
    lines.forEach(emit);
  }
  emit(buffered + decoder.decode());
}
