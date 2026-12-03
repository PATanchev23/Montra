import {
  ASSISTANT_ERROR_CODES,
  ASSISTANT_HISTORY_MAX,
  ASSISTANT_TURN_MAX,
  type AssistantAction,
  type AssistantChatRequest,
  type AssistantTurn,
  receiptNote,
  receiptOutcome,
} from '@montra/shared';
import { streamAnswer } from '../../api/assistant';
import { ApiError, errorMessage } from '../../api/client';
import { prepareReceipt, ReceiptFileError, uploadReceipt } from '../../api/receipts';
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
      return `add ${t.type.toLowerCase()} "${t.description}" (${t.category}) of ${units(t.amountCents)} on ${t.date}${action.receiptId ? ` with receipt ${action.receiptId}` : ''}`;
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
  /^[ \t]*\[(?:Chart shown|Receipt added|Change (?:proposed, not applied|being applied|applied|dismissed|failed)):[^\n]*\][ \t]*$/gm;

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
        ...(message.receipt ? [message.receipt.note] : []),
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

/** What the reader is told after a receipt is read, in their language. */
export interface ReceiptMessages {
  read: string;
  missing: string;
  otherCurrency: (theirs: string, ours: string) => string;
  unreadable: string;
  unavailable: string;
  disabled: string;
  wrongType: string;
  tooLarge: string;
  badImage: string;
  failed: string;
}

/**
 * A receipt added in the conversation: kept and read by the API as on the
 * transaction form, then answered with an "add this transaction" change to
 * apply (the receipt attached), or with what is missing, which the reader
 * can then give the model in words.
 */
export function addReceipt({
  businessId,
  file,
  question,
  preview,
  currency,
  language,
  texts,
}: {
  businessId: string;
  file: File;
  question: string;
  preview: string;
  currency: string;
  language: AssistantChatRequest['language'];
  texts: ReceiptMessages;
}): string {
  const store = useAssistantStore.getState();
  const id = store.askReceipt(businessId, question, preview);
  const controller = new AbortController();
  controllers.set(id, controller);
  const say = (text: string) =>
    useAssistantStore.getState().receive(id, { type: 'text', delta: text });

  void (async () => {
    try {
      const prepared = await prepareReceipt(file);
      const { receiptId, suggestion, unread } = await uploadReceipt(
        businessId,
        prepared,
        language,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const response = { receiptId, suggestion, unread };
      useAssistantStore
        .getState()
        .setReceipt(id, { id: receiptId, note: receiptNote(receiptId, response) });
      const outcome = receiptOutcome(response, currency);
      if (outcome.kind === 'ready') {
        say(texts.read);
        useAssistantStore.getState().receive(id, {
          type: 'action',
          id: `${id}-receipt`,
          action: { kind: 'add_transaction', transaction: outcome.transaction, receiptId },
        });
      } else if (outcome.kind === 'otherCurrency') {
        say(texts.otherCurrency(outcome.currency, currency));
      } else if (outcome.kind === 'missing') {
        say(texts.missing);
      } else {
        say(
          outcome.reason === 'DISABLED'
            ? texts.disabled
            : outcome.reason === 'UNREADABLE'
              ? texts.unreadable
              : texts.unavailable,
        );
      }
      useAssistantStore.getState().endAi(id, 'done');
    } catch (err) {
      if (controller.signal.aborted) return;
      useAssistantStore
        .getState()
        .endAi(
          id,
          'failed',
          err instanceof ReceiptFileError
            ? { type: texts.wrongType, size: texts.tooLarge, image: texts.badImage }[err.reason]
            : errorMessage(err, texts.failed),
        );
    } finally {
      controllers.delete(id);
    }
  })();
  return id;
}

/** Stops an answer that is still arriving, keeping what it has written. */
export function stopAssistant(id: string) {
  controllers.get(id)?.abort();
  useAssistantStore.getState().endAi(id, 'stopped');
}
