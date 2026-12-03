import type {
  AssistantAction,
  AssistantChart,
  AssistantEvent,
  AssistantStep,
} from '@montra/shared';
import { create } from 'zustand';
import type { AnswerData } from './steps';

/** The questions Ask Montra answers with its own built-in replies. */
export type Intent = 'lowest' | 'due' | 'month' | 'budget';

export const INTENTS: Intent[] = ['lowest', 'due', 'month', 'budget'];

/** One of Ask Montra's built-in replies, worked out in the browser from the page's figures. */
export interface LocalAnswer {
  id: string;
  role: 'assistant';
  kind: 'local';
  /** What it answers; `null` for a question it cannot answer. */
  intent: Intent | null;
  /**
   * `thinking` while the steps run; `stopped` when the reader cut it short;
   * `failed` when the figures it needs could not be loaded.
   */
  state: 'thinking' | 'done' | 'stopped' | 'failed';
  /**
   * The figures it was answered from, kept once it is done, so a refetch
   * never rewrites an answer already given.
   */
  data?: AnswerData;
  /** True until its words have streamed in once, so old answers never replay. */
  fresh: boolean;
  /** Set when the language model could not answer and this reply stands in for it. */
  standIn?: boolean;
}

/** A change the assistant proposed, and what the reader did with it. */
export interface Proposal {
  id: string;
  action: AssistantAction;
  status: 'pending' | 'applying' | 'applied' | 'dismissed' | 'failed';
  /** Why applying it failed, for the reader. */
  error?: string;
  /** What the change replaced, as the card showed it when Apply was pressed. */
  before?: ProposalBefore;
}

/**
 * The values a change card compares against: before Apply, today's; once
 * applied, the ones it replaced (today's would show the new value as the old).
 */
export interface ProposalBefore {
  /** Monthly limits by lower-case category; a category without one is absent. */
  budgets: Record<string, number>;
  cash?: { balanceCents: number | null; lowBalanceThresholdCents: number | null };
  /** Whether a scenario of the reader's own was already saved. */
  customExists: boolean;
}

/** An answer written by the language model, as it streams in. */
export interface AiAnswer {
  id: string;
  role: 'assistant';
  kind: 'ai';
  /** The question it answers, to ask again after a failure. */
  question: string;
  /**
   * `thinking` until its first words; `writing` while they stream; `stopped`
   * when the reader cut it short; `failed` when it could not be answered.
   */
  state: 'thinking' | 'writing' | 'done' | 'stopped' | 'failed';
  /** What it is doing before it writes. */
  step: AssistantStep;
  text: string;
  /** Charts drawn from the business's figures, shown under the words. */
  charts: { id: string; chart: AssistantChart }[];
  proposals: Proposal[];
  /** Why it failed, for the reader. */
  error?: string;
  /** A receipt this answer read: its id, and the note that tells the model what was read. */
  receipt?: { id: string; note: string };
}

export type ChatMessage =
  | {
      id: string;
      role: 'user';
      text: string;
      /** A receipt the reader added, as a picture to show (an object URL), or 'pdf'. */
      receipt?: string;
    }
  | LocalAnswer
  | AiAnswer;

interface AssistantState {
  open: boolean;
  setOpen: (open: boolean) => void;
  /** The business the conversation is about; switching business starts over. */
  businessId: string | null;
  messages: ChatMessage[];
  /** A question answered with a built-in reply. */
  ask: (businessId: string, text: string, intent: Intent | null) => string;
  /** Ends the thinking; `done` keeps the figures it was answered from. */
  settle: (id: string, state: 'done' | 'stopped' | 'failed', data?: AnswerData) => void;
  markRead: (id: string) => void;
  /** A question for the language model; its answer fills in through `receive`. */
  askAi: (businessId: string, text: string) => string;
  /** A receipt the reader added; the answer that reads it fills in through `receive`. */
  askReceipt: (businessId: string, text: string, preview: string) => string;
  /** Records the receipt an answer read. */
  setReceipt: (id: string, receipt: { id: string; note: string }) => void;
  receive: (id: string, event: AssistantEvent) => void;
  /** Ends an answer from the model: done, stopped by the reader, or failed with a reason. */
  endAi: (id: string, state: 'done' | 'stopped' | 'failed', error?: string) => void;
  /** The model could not answer; a built-in reply takes its place. */
  standIn: (id: string, intent: Intent) => void;
  setProposal: (
    messageId: string,
    proposalId: string,
    status: Proposal['status'],
    extra?: { error?: string; before?: ProposalBefore },
  ) => void;
  reset: () => void;
}

let next = 0;
const id = () => `m${Date.now().toString(36)}${(next++).toString(36)}`;

/** Applies `change` to the message with `messageId` when it is of the right kind. */
function update<K extends 'local' | 'ai'>(
  messages: ChatMessage[],
  messageId: string,
  kind: K,
  change: (m: Extract<ChatMessage, { kind: K }>) => ChatMessage,
): ChatMessage[] {
  return messages.map((m) =>
    m.id === messageId && m.role === 'assistant' && m.kind === kind
      ? change(m as Extract<ChatMessage, { kind: K }>)
      : m,
  );
}

const live = (m: AiAnswer) => m.state === 'thinking' || m.state === 'writing';

/**
 * The conversation lives in memory only: it survives closing the panel and
 * moving between pages, and is gone on reload. Built-in replies never leave
 * the browser; a question for the language model is sent to Montra's API
 * with the conversation before it.
 */
export const useAssistantStore = create<AssistantState>((set) => {
  const start = (businessId: string, text: string, answer: ChatMessage, receipt?: string) =>
    set((state) => ({
      businessId,
      messages: [
        ...(state.businessId === businessId ? state.messages : []),
        { id: id(), role: 'user', text, ...(receipt && { receipt }) },
        answer,
      ],
    }));
  const aiAnswer = (answerId: string, question: string, step: AiAnswer['step']): AiAnswer => ({
    id: answerId,
    role: 'assistant',
    kind: 'ai',
    question,
    state: 'thinking',
    step,
    text: '',
    charts: [],
    proposals: [],
  });

  return {
    open: false,
    setOpen: (open) => set({ open }),
    businessId: null,
    messages: [],
    ask: (businessId, text, intent) => {
      const answerId = id();
      start(businessId, text, {
        id: answerId,
        role: 'assistant',
        kind: 'local',
        intent,
        state: 'thinking',
        fresh: true,
      });
      return answerId;
    },
    settle: (messageId, next, data) =>
      set((state) => ({
        messages: update(state.messages, messageId, 'local', (m) =>
          m.state === 'thinking'
            ? { ...m, state: next, data: next === 'done' ? data : undefined }
            : m,
        ),
      })),
    markRead: (messageId) =>
      set((state) => ({
        messages: update(state.messages, messageId, 'local', (m) => ({ ...m, fresh: false })),
      })),
    askAi: (businessId, text) => {
      const answerId = id();
      start(businessId, text, aiAnswer(answerId, text, 'reading'));
      return answerId;
    },
    askReceipt: (businessId, text, preview) => {
      const answerId = id();
      start(businessId, text, aiAnswer(answerId, text, 'receipt'), preview);
      return answerId;
    },
    setReceipt: (messageId, receipt) =>
      set((state) => ({
        messages: update(state.messages, messageId, 'ai', (m) => ({ ...m, receipt })),
      })),
    receive: (messageId, event) =>
      set((state) => ({
        messages: update(state.messages, messageId, 'ai', (m) => {
          if (!live(m)) return m;
          switch (event.type) {
            case 'step':
              return { ...m, step: event.step };
            case 'text':
              return { ...m, state: 'writing', text: m.text + event.delta };
            case 'chart':
              return { ...m, charts: [...m.charts, { id: event.id, chart: event.chart }] };
            case 'action':
              return {
                ...m,
                proposals: [
                  ...m.proposals,
                  { id: event.id, action: event.action, status: 'pending' },
                ],
              };
            default:
              return m;
          }
        }),
      })),
    endAi: (messageId, next, error) =>
      set((state) => ({
        messages: update(state.messages, messageId, 'ai', (m) =>
          live(m) ? { ...m, state: next, text: m.text.trim(), error } : m,
        ),
      })),
    standIn: (messageId, intent) =>
      set((state) => ({
        messages: state.messages.map((m) =>
          m.id === messageId && m.role === 'assistant' && m.kind === 'ai' && live(m)
            ? {
                id: m.id,
                role: 'assistant',
                kind: 'local',
                intent,
                state: 'thinking',
                fresh: true,
                standIn: true,
              }
            : m,
        ),
      })),
    setProposal: (messageId, proposalId, status, extra) =>
      set((state) => ({
        messages: update(state.messages, messageId, 'ai', (m) => ({
          ...m,
          proposals: m.proposals.map((p) =>
            p.id === proposalId
              ? { ...p, status, error: extra?.error, before: extra?.before ?? p.before }
              : p,
          ),
        })),
      })),
    reset: () => set({ messages: [] }),
  };
});

/**
 * Free text matched to a built-in reply, in either language. Loose on
 * purpose: "bills next month" should still find what is due.
 */
const KEYWORDS: Record<Intent, RegExp> = {
  lowest:
    /\b(low|lowest|tight|short|run out|runway|dip|forecast|90 days)\b|най-ниск|ниск|недостиг|свърш|прогноз|най-малко/i,
  due: /\b(due|upcoming|bills?|pay(ments?)?|owe|invoices?|next 30)\b|предстои|плащан|сметк|фактур|дълж/i,
  month:
    /\b(last month|previous month|month go|how did|profit|kept|earn(ed)?|income)\b|миналия|предишния|месец|печалб|приход/i,
  budget: /\b(budgets?|limits?|overspen\w*|on track)\b|бюджет|лимит|превиш/i,
};

export function matchIntent(text: string): Intent | null {
  // Budget wording also says "month", so it is checked before the monthly summary.
  for (const intent of ['budget', 'due', 'lowest', 'month'] as const) {
    if (KEYWORDS[intent].test(text)) return intent;
  }
  return null;
}
