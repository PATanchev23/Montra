import { z } from 'zod';
import { transactionTypeSchema } from './transactions';

/*
 * Receipts: a photo (or PDF) of a receipt, sent when adding a transaction.
 * The AI reads it to fill in the form; the reader checks it and saves, and
 * the receipt is kept with the transaction. Pictures are shrunk on the device
 * first, so one stays small.
 */

export const RECEIPT_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;
export const receiptMimeTypeSchema = z.enum(RECEIPT_MIME_TYPES);
export type ReceiptMimeType = z.infer<typeof receiptMimeTypeSchema>;

/** The largest receipt kept, in bytes (before base64). */
export const RECEIPT_MAX_BYTES = 3_000_000;

/** POST /businesses/:businessId/receipts */
export const receiptUploadRequestSchema = z.object({
  mimeType: receiptMimeTypeSchema,
  /** The file, base64-encoded. */
  data: z
    .string()
    .min(16)
    .max(Math.ceil(RECEIPT_MAX_BYTES / 3) * 4, 'The receipt is too large. Use a smaller photo.')
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'The receipt could not be read.'),
  /** The language for a description the AI writes. */
  language: z.enum(['en', 'bg']).default('en'),
});
export type ReceiptUploadRequest = z.input<typeof receiptUploadRequestSchema>;

/** What the AI read from a receipt: each field null when it could not tell. */
export const receiptSuggestionSchema = z.object({
  type: transactionTypeSchema,
  /** In the business currency; null when the receipt is in another currency or has no total. */
  amountCents: z.int().positive().nullable(),
  description: z.string().max(200).nullable(),
  category: z.string().max(60).nullable(),
  date: z.iso.date().nullable(),
  /** The receipt's own currency, when it shows one. */
  currency: z.string().length(3).nullable(),
});
export type ReceiptSuggestion = z.infer<typeof receiptSuggestionSchema>;

/** Why a receipt was kept but not read. */
export const RECEIPT_UNREAD_REASONS = ['DISABLED', 'UNREADABLE', 'UNAVAILABLE'] as const;

export const receiptUploadResponseSchema = z.object({
  /** Send as receiptId when saving the transaction. */
  receiptId: z.string(),
  suggestion: receiptSuggestionSchema.nullable(),
  /** Set when there is no suggestion: AI off, the picture unreadable, or the AI unavailable. */
  unread: z.enum(RECEIPT_UNREAD_REASONS).nullable(),
});
export type ReceiptUploadResponse = z.infer<typeof receiptUploadResponseSchema>;

/** What a read receipt becomes in a conversation with Ask Montra. */
export type ReceiptOutcome =
  /** Everything needed: offered as a transaction to apply, with the receipt. */
  | {
      kind: 'ready';
      transaction: {
        type: 'INCOME' | 'EXPENSE';
        amountCents: number;
        description: string;
        category: string;
        date: string;
      };
    }
  /** The total is in another currency than the books. */
  | { kind: 'otherCurrency'; currency: string }
  /** Read, but something the transaction needs is missing. */
  | { kind: 'missing' }
  /** Kept, but not read. */
  | { kind: 'unread'; reason: (typeof RECEIPT_UNREAD_REASONS)[number] };

export function receiptOutcome(
  { suggestion: s, unread }: ReceiptUploadResponse,
  currency: string,
): ReceiptOutcome {
  if (!s) return { kind: 'unread', reason: unread ?? 'UNAVAILABLE' };
  if (s.amountCents !== null && s.description && s.category && s.date) {
    return {
      kind: 'ready',
      transaction: {
        type: s.type,
        amountCents: s.amountCents,
        description: s.description,
        category: s.category,
        date: s.date,
      },
    };
  }
  if (s.amountCents === null && s.currency && s.currency !== currency) {
    return { kind: 'otherCurrency', currency: s.currency };
  }
  return { kind: 'missing' };
}

/**
 * What was read off a receipt, for the model in later turns (in English, like
 * its instructions), so it can propose the transaction with the receipt.
 */
export function receiptNote(receiptId: string, { suggestion: s }: ReceiptUploadResponse): string {
  const read = s
    ? [
        s.type.toLowerCase(),
        s.amountCents !== null
          ? (s.amountCents / 100).toFixed(2)
          : `amount not read${s.currency ? ` (the receipt is in ${s.currency})` : ''}`,
        s.description ? `"${s.description}"` : 'no description',
        s.category ?? 'no category',
        s.date ?? 'no date',
      ].join(', ')
    : 'nothing could be read';
  return `[Receipt added: receiptId ${receiptId}; read as ${read}]`;
}
