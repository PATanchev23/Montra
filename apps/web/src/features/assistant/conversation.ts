import {
  ASSISTANT_ERROR_CODES,
  ASSISTANT_HISTORY_MAX,
  ASSISTANT_TURN_MAX,
  type AssistantAction,
  type AssistantChatRequest,
  type AssistantTurn,
} from '@montra/shared';
import { streamAnswer } from '../../api/assistant';
import { ApiError } from '../../api/client';
import {
  matchIntent,
  useAssistantStore,
  type AiAnswer,
  type ChatMessage,
  type LocalAnswer,
  type Proposal,
} from './store';

/*
 * Questions for the language model. This lives outside the panel, so an
 * answer keeps arriving (and can still be stopped) after the panel is closed
 * and opened again.
 */

const controllers = new Map<string, AbortController>();

/** What the reader sees when an answer from the model fails, in their language. */
export interface FailureMessages {
  busy: string;
  tooMany: string;
  offline: string;
  unavailable: string;
  empty: string;
}

const units = (cents: number) => (cents / 100).toFixed(2);

/**
 * A change as the model is told about it in later turns (in English, like
 * its instructions): plain enough for it to know what happened.
 */
export function describeAction(action: AssistantAction): string {
  switch (action.kind) {
    case 'set_budgets':
      return action.changes
        .map((c) =>
          c.limitCents === null
            ? `remove the ${c.category} budget`
            : `set the ${c.category} budget to ${units(c.limitCents)} a month`,
        )
        .join('; ');
    case 'add_transaction': {
      const t = action.transaction;
      return `add ${t.type.toLowerCase()} "${t.description}" (${t.category}) of ${units(t.amountCents)} on ${t.date}`;
    }
    case 'update_transaction':
      return `edit transaction "${action.target.description}" (${action.target.date}): ${JSON.stringify(action.changes)}`;
    case 'delete_transaction':
      return `delete transaction "${action.target.description}" of ${units(action.target.amountCents)} on ${action.target.date}`;
    case 'update_cash_settings':
      return [
        action.balanceCents !== undefined &&
          `bank balance ${action.balanceCents === null ? 'cleared' : units(action.balanceCents)}`,
        action.lowBalanceThresholdCents !== undefined &&
          `low-balance warning ${action.lowBalanceThresholdCents === null ? 'off' : units(action.lowBalanceThresholdCents)}`,
      ]
        .filter(Boolean)
        .join(', ');
    case 'create_scenario':
      return `save the scenario "${action.name}"`;
  }
}

/** A note the app adds to earlier answers for the model (see historyFor), on a line of its own. */
const NOTE =
  /^[ \t]*\[(?:Chart shown|Change (?:proposed, not applied|being applied|applied|dismissed|failed)):[^\n]*\][ \t]*$/gm;

/**
 * An answer without the notes the model sometimes copies from earlier turns
 * into its own words; the reader should never see them.
 */
export function withoutNotes(text: string): string {
  return text
    .replace(NOTE, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const OUTCOME: Record<Proposal['status'], string> = {
  pending: 'Change proposed, not applied',
  applying: 'Change being applied',
  applied: 'Change applied',
  dismissed: 'Change dismissed',
  failed: 'Change failed',
};

/**
 * The conversation so far, as turns for the model: the reader's questions,
 * every answer (built-in ones as their text), and what became of each
 * proposed change. Turns that said nothing are left out; the oldest go first
 * when it is long.
 */
export function historyFor(
  messages: ChatMessage[],
  localText: (answer: LocalAnswer) => string | null,
): AssistantTurn[] {
  const turns: AssistantTurn[] = [];
  for (const message of messages) {
    if (message.role === 'user') {
      turns.push({ role: 'user', text: message.text });
    } else if (message.kind === 'local') {
      const text = message.state === 'done' ? localText(message) : null;
      if (text) turns.push({ role: 'assistant', text });
    } else {
      const notes = [
        ...message.charts.map((c) => `[Chart shown: ${c.chart.title}]`),
        ...message.proposals.map((p) => `[${OUTCOME[p.status]}: ${describeAction(p.action)}]`),
      ];
      const text = [withoutNotes(message.text), ...notes].filter(Boolean).join('\n');
      if (text) turns.push({ role: 'assistant', text });
    }
  }
  return turns
    .slice(-ASSISTANT_HISTORY_MAX)
    .map((turn) => ({ ...turn, text: turn.text.slice(0, ASSISTANT_TURN_MAX) }));
}

function failureFor(err: unknown, messages: FailureMessages): string {
  if (err instanceof ApiError) {
    if (err.status === 0) return messages.offline;
    if (err.status === 429) return messages.tooMany;
    if (err.code === ASSISTANT_ERROR_CODES.BUSY) return messages.busy;
  }
  return messages.unavailable;
}

const answerOf = (id: string) =>
  useAssistantStore
    .getState()
    .messages.find((m): m is AiAnswer => m.id === id && m.role === 'assistant' && m.kind === 'ai');

/**
 * Ends an answer that has stopped arriving. Without a word, a chart or a
 * change to show, a failure falls back to the built-in reply when the
 * question matches one; otherwise the reader sees why and can ask again.
 */
function finish(id: string, failure: string | null, messages: FailureMessages) {
  const store = useAssistantStore.getState();
  const answer = answerOf(id);
  if (!answer) return;
  const said = answer.text.trim() !== '' || answer.charts.length > 0 || answer.proposals.length > 0;
  if (failure) {
    const intent = said ? null : matchIntent(answer.question);
    if (intent) store.standIn(id, intent);
    else store.endAi(id, 'failed', failure);
  } else if (!said) {
    store.endAi(id, 'failed', messages.empty);
  } else {
    store.endAi(id, 'done');
  }
}

/** Sends `question` (with the conversation before it) to the model; returns the answer's id. */
export function askAssistant({
  businessId,
  question,
  history,
  language,
  page,
  failures,
}: {
  businessId: string;
  question: string;
  history: AssistantTurn[];
  language: AssistantChatRequest['language'];
  page?: string;
  failures: FailureMessages;
}): string {
  const id = useAssistantStore.getState().askAi(businessId, question);
  const controller = new AbortController();
  controllers.set(id, controller);
  let failure: string | null = null;

  void streamAnswer(
    businessId,
    { messages: [...history, { role: 'user', text: question }], language, page },
    {
      signal: controller.signal,
      onEvent: (event) => {
        if (event.type === 'error') {
          failure =
            event.code === ASSISTANT_ERROR_CODES.BUSY ? failures.busy : failures.unavailable;
        } else if (event.type !== 'done') {
          useAssistantStore.getState().receive(id, event);
        }
      },
    },
  )
    .catch((err: unknown) => {
      if (!controller.signal.aborted) failure = failureFor(err, failures);
    })
    .finally(() => {
      controllers.delete(id);
      // A stopped answer was already ended by stopAssistant.
      if (!controller.signal.aborted) finish(id, failure, failures);
    });
  return id;
}

/** Stops an answer that is still arriving, keeping what it has written. */
export function stopAssistant(id: string) {
  controllers.get(id)?.abort();
  useAssistantStore.getState().endAi(id, 'stopped');
}
