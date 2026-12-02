import {
  API_PREFIX,
  assistantEventSchema,
  assistantStatusSchema,
  type AssistantChatRequest,
  type AssistantEvent,
} from '@montra/shared';
import { useQuery } from '@tanstack/react-query';
import { authorizedRequest, authorizedStream } from './session';

const base = (businessId: string) =>
  `${API_PREFIX}/businesses/${encodeURIComponent(businessId)}/assistant`;

export const assistantKeys = {
  status: (businessId: string) => ['assistant', businessId, 'status'] as const,
};

/**
 * Whether Ask Montra answers with the language model, and may offer this
 * reader changes. Until it is known (or when it cannot be), the panel
 * answers from its own replies.
 */
export function useAssistantStatus(businessId: string) {
  return useQuery({
    queryKey: assistantKeys.status(businessId),
    queryFn: ({ signal }) =>
      authorizedRequest(base(businessId), { schema: assistantStatusSchema, signal }),
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/**
 * Asks the question that ends `request.messages` and hands each event to
 * `onEvent` as it arrives. Resolves when the answer ends; rejects with an
 * ApiError when the API refuses it, or an AbortError when `signal` stops it.
 * A line that is not a known event is skipped, so a newer API cannot break
 * an older page.
 */
export async function streamAnswer(
  businessId: string,
  request: AssistantChatRequest,
  { signal, onEvent }: { signal: AbortSignal; onEvent: (event: AssistantEvent) => void },
): Promise<void> {
  const body = await authorizedStream(`${base(businessId)}/chat`, { body: request, signal });
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffered = '';
  const emit = (line: string) => {
    if (!line.trim()) return;
    try {
      const parsed = assistantEventSchema.safeParse(JSON.parse(line));
      if (parsed.success) onEvent(parsed.data);
    } catch {
      // Not JSON: skipped, as an unknown event would be.
    }
  };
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
