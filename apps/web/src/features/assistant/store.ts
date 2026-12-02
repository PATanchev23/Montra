import { create } from 'zustand';
import type { AnswerData } from './steps';

/** The questions Ask Montra can answer while it is in preview. */
export type Intent = 'lowest' | 'due' | 'month' | 'budget';

export const INTENTS: Intent[] = ['lowest', 'due', 'month', 'budget'];

export type ChatMessage =
  | { id: string; role: 'user'; text: string }
  | {
      id: string;
      role: 'assistant';
      /** What it answers; `null` for a question it cannot answer yet. */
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
    };

interface AssistantState {
  open: boolean;
  setOpen: (open: boolean) => void;
  /** The business the conversation is about; switching business starts over. */
  businessId: string | null;
  messages: ChatMessage[];
  ask: (businessId: string, text: string, intent: Intent | null) => string;
  /** Ends the thinking; `done` keeps the figures it was answered from. */
  settle: (id: string, state: 'done' | 'stopped' | 'failed', data?: AnswerData) => void;
  markRead: (id: string) => void;
  reset: () => void;
}

let next = 0;
const id = () => `m${Date.now().toString(36)}${(next++).toString(36)}`;

/**
 * The conversation lives in memory only: it survives closing the panel and
 * moving between pages, and is gone on reload. Nothing is sent anywhere.
 */
export const useAssistantStore = create<AssistantState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  businessId: null,
  messages: [],
  ask: (businessId, text, intent) => {
    const answerId = id();
    set((state) => ({
      businessId,
      messages: [
        ...(state.businessId === businessId ? state.messages : []),
        { id: id(), role: 'user', text },
        { id: answerId, role: 'assistant', intent, state: 'thinking', fresh: true },
      ],
    }));
    return answerId;
  },
  settle: (messageId, next, data) =>
    set((state) => ({
      messages: state.messages.map((m) =>
        m.id === messageId && m.role === 'assistant' && m.state === 'thinking'
          ? { ...m, state: next, data: next === 'done' ? data : undefined }
          : m,
      ),
    })),
  markRead: (messageId) =>
    set((state) => ({
      messages: state.messages.map((m) =>
        m.id === messageId && m.role === 'assistant' ? { ...m, fresh: false } : m,
      ),
    })),
  reset: () => set({ messages: [] }),
}));

/**
 * Free text matched to a question it can answer, in either language. Loose on
 * purpose: a preview that understands "bills next month" feels less like a menu.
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
