import { z } from 'zod';
import { businessSummarySchema, membershipRoleSchema } from './business';
import { transactionSchema } from './transactions';

/*
 * The review inbox: what an accountant should look at in each client's books
 * for a month, worked out from that client's own history (no AI call, so it
 * is the same every time it is opened). Each flag is fixed with the normal
 * endpoints, or marked "Looks right", which is remembered.
 */

export const REVIEW_KINDS = [
  'DUPLICATE',
  'RECEIPT_MISMATCH',
  'CATEGORY',
  'UNUSUAL',
  'NO_RECEIPT',
] as const;
export const reviewKindSchema = z.enum(REVIEW_KINDS);
export type ReviewKind = z.infer<typeof reviewKindSchema>;

/** Copies this many days apart still count as entered twice. */
export const REVIEW_DUPLICATE_DAYS = 3;
/** An expense from this much (in the business currency's cents) should keep a receipt. */
export const REVIEW_RECEIPT_MIN_CENTS = 25_000;
/** Unusual: this many times the category's usual (median) expense. */
export const REVIEW_UNUSUAL_TIMES = 3;
/**
 * A receipt dated this many days from its transaction still matches: a card
 * payment often reaches the bank a day or two after the shop printed it.
 */
export const REVIEW_RECEIPT_DATE_DAYS = 3;

export const reviewMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM.');

export const reviewItemSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('DUPLICATE'),
    id: z.string(),
    /** The copies, oldest entry first: the first is the one to keep. */
    transactions: z.array(transactionSchema).min(2),
  }),
  z.object({
    kind: z.literal('CATEGORY'),
    id: z.string(),
    transaction: transactionSchema,
    /** The category this shop is usually filed under, and how often it was. */
    suggested: z.string(),
    seen: z.int().min(1),
  }),
  z.object({
    kind: z.literal('UNUSUAL'),
    id: z.string(),
    transaction: transactionSchema,
    /** The category's usual expense over the six months before. */
    usualCents: z.int().min(1),
  }),
  z.object({
    kind: z.literal('NO_RECEIPT'),
    id: z.string(),
    transaction: transactionSchema,
  }),
  z.object({
    kind: z.literal('RECEIPT_MISMATCH'),
    id: z.string(),
    transaction: transactionSchema,
    /**
     * What the receipt kept with it reads: its total and its date, each null
     * when the AI could not tell. At least one differs from the transaction.
     */
    receipt: z.object({
      amountCents: z.int().positive().nullable(),
      date: z.iso.date().nullable(),
    }),
  }),
]);
export type ReviewItem = z.infer<typeof reviewItemSchema>;

export const clientReviewSchema = z.object({
  business: businessSummarySchema,
  role: membershipRoleSchema,
  items: z.array(reviewItemSchema),
});
export type ClientReview = z.infer<typeof clientReviewSchema>;

export const reviewQuerySchema = z.object({ month: reviewMonthSchema.optional() });

export const reviewResponseSchema = z.object({
  month: reviewMonthSchema,
  /** The firms whose books the account keeps (not those it only views). */
  clients: z.array(clientReviewSchema),
});
export type ReviewResponse = z.infer<typeof reviewResponseSchema>;

/** Marks a flag as checked ("Looks right"), or asks about it again. */
export const reviewCheckRequestSchema = z.object({
  kind: reviewKindSchema,
  transactionIds: z.array(z.string().min(1)).min(1).max(20),
  checked: z.boolean(),
});
export type ReviewCheckRequest = z.infer<typeof reviewCheckRequestSchema>;
