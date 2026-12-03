import { z } from 'zod';
import { cashSettingsRequestSchema, scenarioRuleSchema } from './finance';
import {
  amountCentsSchema,
  createTransactionRequestSchema,
  receiptIdSchema,
  transactionCategorySchema,
  transactionDateSchema,
  transactionTypeSchema,
} from './transactions';

/*
 * Ask Montra written by a language model: what the web app sends, what the
 * API streams back, and the changes the assistant may propose. A proposed
 * change is never made by the API: the web app shows it to the reader, who
 * applies it through the same endpoints the pages use (or dismisses it).
 */

/** The longest question a reader can send. */
export const ASSISTANT_QUESTION_MAX = 1000;
/** The longest earlier turn kept in the conversation sent back with a question. */
export const ASSISTANT_TURN_MAX = 6000;
/** Earlier turns sent with a question, oldest dropped first. */
export const ASSISTANT_HISTORY_MAX = 20;
/** Changes the assistant may propose in one answer. */
export const ASSISTANT_ACTIONS_MAX = 5;

/** GET /businesses/:businessId/assistant */
export const assistantStatusSchema = z.object({
  /** A language model is configured; without one the web app answers from its own replies. */
  enabled: z.boolean(),
  /** The reader may be offered changes: only a business's OWNER. */
  canAct: z.boolean(),
});
export type AssistantStatus = z.infer<typeof assistantStatusSchema>;

export const assistantTurnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  text: z.string().trim().min(1).max(ASSISTANT_TURN_MAX),
});
export type AssistantTurn = z.infer<typeof assistantTurnSchema>;

/** POST /businesses/:businessId/assistant/chat: the conversation so far, ending with the question. */
export const assistantChatRequestSchema = z.object({
  messages: z
    .array(assistantTurnSchema)
    .min(1)
    .max(ASSISTANT_HISTORY_MAX + 1)
    .refine((messages) => messages.at(-1)?.role === 'user', {
      error: 'The conversation must end with a question.',
    })
    .refine((messages) => (messages.at(-1)?.text.length ?? 0) <= ASSISTANT_QUESTION_MAX, {
      error: `Ask in at most ${ASSISTANT_QUESTION_MAX} characters.`,
    }),
  /** The interface language, which the answer is written in unless the reader writes in another. */
  language: z.enum(['en', 'bg']),
  /** The page the reader has open, e.g. "/budgets". */
  page: z.string().max(80).optional(),
  /**
   * Where the question is asked. On the phone answers are kept short and no
   * scenario is offered (it has no Simulations page); other changes are
   * offered as on the web.
   */
  client: z.enum(['web', 'phone']).optional(),
});
export type AssistantChatRequest = z.infer<typeof assistantChatRequestSchema>;

/** A transaction as a proposal shows it, so the reader can see which one it is about. */
export const assistantTransactionSchema = z.object({
  id: z.string(),
  type: transactionTypeSchema,
  amountCents: z.int().positive(),
  description: z.string(),
  category: z.string(),
  date: z.iso.date(),
});
export type AssistantTransaction = z.infer<typeof assistantTransactionSchema>;

const transactionChangesSchema = z
  .object({
    type: transactionTypeSchema.optional(),
    amountCents: amountCentsSchema.optional(),
    description: createTransactionRequestSchema.shape.description.optional(),
    category: transactionCategorySchema.optional(),
    date: transactionDateSchema.optional(),
  })
  .refine((changes) => Object.values(changes).some((value) => value !== undefined), {
    error: 'Change at least one field.',
  });

/**
 * A change the assistant proposes. Each one is checked here with the rules
 * of the endpoint that will make it, so the web app only ever shows a change
 * the API would accept.
 */
export const assistantActionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('set_budgets'),
    /** Monthly limits to set; a null limit removes that category's budget. */
    changes: z
      .array(
        z.object({
          category: transactionCategorySchema,
          limitCents: amountCentsSchema.nullable(),
        }),
      )
      .min(1)
      .max(20),
  }),
  z.object({
    kind: z.literal('add_transaction'),
    transaction: createTransactionRequestSchema.omit({ currency: true }),
    /** A receipt the reader added in the conversation, kept with the transaction. */
    receiptId: receiptIdSchema.optional(),
  }),
  z.object({
    kind: z.literal('update_transaction'),
    target: assistantTransactionSchema,
    changes: transactionChangesSchema,
  }),
  z.object({
    kind: z.literal('delete_transaction'),
    target: assistantTransactionSchema,
  }),
  z.object({
    kind: z.literal('update_cash_settings'),
    /** Left out: unchanged. The balance is as of `balanceDate`, today when that is left out. */
    balanceCents: cashSettingsRequestSchema.shape.balanceCents.optional(),
    balanceDate: transactionDateSchema.optional(),
    lowBalanceThresholdCents: cashSettingsRequestSchema.shape.lowBalanceThresholdCents.optional(),
  }),
  z.object({
    kind: z.literal('create_scenario'),
    /** A short name for the reader, e.g. "Hire a second designer". */
    name: z.string().trim().min(1).max(80),
    rule: scenarioRuleSchema,
  }),
]);
export type AssistantAction = z.infer<typeof assistantActionSchema>;
export type AssistantActionKind = AssistantAction['kind'];

/** Charts the assistant may show in one answer. */
export const ASSISTANT_CHARTS_MAX = 3;

const chartTitleSchema = z.string().trim().min(1).max(80);

/**
 * A chart in an answer. The model chooses what to show and names it; the
 * figures are always worked out by the API from the business's own ledger,
 * never written by the model.
 */
export const assistantChartSchema = z.discriminatedUnion('kind', [
  z.object({
    /** The balance week by week: recent weeks, then the forecast; with a what-if, both plans. */
    kind: z.literal('balance'),
    title: chartTitleSchema,
    points: z
      .array(z.object({ date: z.iso.date(), cents: z.int(), projected: z.boolean() }))
      .max(60),
    /** The balance with a what-if applied, over the same forecast dates. */
    scenario: z
      .array(z.object({ date: z.iso.date(), cents: z.int() }))
      .max(60)
      .nullable(),
    thresholdCents: z.int().nullable(),
  }),
  z.object({
    /** Money in and out month by month, the last few months then the forecast. */
    kind: z.literal('flow'),
    title: chartTitleSchema,
    months: z
      .array(
        z.object({
          month: z.string(),
          incomeCents: z.int().min(0),
          expenseCents: z.int().min(0),
          projected: z.boolean(),
        }),
      )
      .max(16),
  }),
  z.object({
    /** Where money went (or came from) over a period, largest category first. */
    kind: z.literal('categories'),
    title: chartTitleSchema,
    type: transactionTypeSchema,
    from: z.iso.date(),
    to: z.iso.date(),
    items: z.array(z.object({ category: z.string(), cents: z.int().min(0) })).max(6),
    /** Every smaller category together. */
    otherCents: z.int().min(0),
  }),
  z.object({
    /** A month's budgets: spent against each limit, with the even pace for this month. */
    kind: z.literal('budgets'),
    title: chartTitleSchema,
    month: z.string(),
    isCurrent: z.boolean(),
    lines: z
      .array(
        z.object({
          category: z.string(),
          spentCents: z.int().min(0),
          limitCents: z.int().positive(),
          paceCents: z.int().min(0),
        }),
      )
      .max(12),
  }),
  z.object({
    /**
     * One payment held against the balance today, drawn as a ring: what it
     * takes (or adds) and what is left, with the lowest balance over the
     * forecast with and without it.
     */
    kind: z.literal('impact'),
    title: chartTitleSchema,
    type: transactionTypeSchema,
    amountCents: z.int().positive(),
    /** It repeats every month from the 1st of next month, rather than once on `date`. */
    monthly: z.boolean(),
    date: z.iso.date().nullable(),
    balanceCents: z.int(),
    /** Today's balance with the payment taken off (or added). */
    afterCents: z.int(),
    lowestCents: z.int(),
    lowestDate: z.iso.date(),
    /** The lowest point of the current plan, without the payment. */
    baselineLowestCents: z.int(),
    thresholdCents: z.int().nullable(),
  }),
]);
export type AssistantChart = z.infer<typeof assistantChartSchema>;

/** What the assistant is doing before it starts writing, for the line beside the mark. */
export const ASSISTANT_STEPS = [
  'reading',
  'searching',
  'budgets',
  'report',
  'simulating',
  'recommending',
  'proposing',
  'charting',
  /** Reading a receipt the reader added (the app's own step; the server never sends it). */
  'receipt',
] as const;
export const assistantStepSchema = z.enum(ASSISTANT_STEPS);
export type AssistantStep = z.infer<typeof assistantStepSchema>;

export const ASSISTANT_ERROR_CODES = {
  /** No language model is configured on the server. */
  DISABLED: 'ASSISTANT_DISABLED',
  /** The model's provider refused the server's key: a setup problem, not the reader's. */
  MISCONFIGURED: 'ASSISTANT_MISCONFIGURED',
  /** The provider's rate or spending limit was reached. */
  BUSY: 'ASSISTANT_BUSY',
  /** The provider could not be reached or failed. */
  UNAVAILABLE: 'ASSISTANT_UNAVAILABLE',
} as const;

/**
 * One line of the chat response (newline-delimited JSON). Text arrives in
 * pieces; a chart or a proposed change arrives whole; the stream ends with
 * `done` or `error`.
 */
export const assistantEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('step'), step: assistantStepSchema }),
  z.object({ type: z.literal('text'), delta: z.string() }),
  z.object({ type: z.literal('chart'), id: z.string(), chart: assistantChartSchema }),
  z.object({ type: z.literal('action'), id: z.string(), action: assistantActionSchema }),
  z.object({ type: z.literal('done') }),
  z.object({ type: z.literal('error'), code: z.string(), message: z.string() }),
]);
export type AssistantEvent = z.infer<typeof assistantEventSchema>;
