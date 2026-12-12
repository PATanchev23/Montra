import {
  apiErrorSchema,
  RECEIPT_MAX_BYTES,
  receiptUploadRequestSchema,
  receiptUploadResponseSchema,
  type ReceiptSuggestion,
  type ReceiptUploadResponse,
} from '@montra/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError } from '../../lib/app-error';
import { authOf } from '../../plugins/auth';
import { editorOnly, requireMembership } from '../businesses/access';
import { listCategories, toDbDate } from '../transactions/service';
import type { ReceiptReader, ReceiptReading } from './reader';

export interface ReceiptRoutesOptions {
  /** Null when no OPENAI_API_KEY is set: receipts are kept but not read. */
  reader: ReceiptReader | null;
  /** Receipts read per IP per minute. */
  rateLimitMax: number;
}

const id = z.string().min(1).max(64);
/** A receipt not saved with a transaction within a day was abandoned. */
const ABANDONED_AFTER_MS = 86_400_000;
const DAY_MS = 86_400_000;

/** The receipt's file starts as its type says, so nothing else is stored under that name. */
function looksLike(mimeType: string, data: Buffer) {
  const starts = (...bytes: number[]) => bytes.every((b, i) => data[i] === b);
  switch (mimeType) {
    case 'image/jpeg':
      return starts(0xff, 0xd8, 0xff);
    case 'image/png':
      return starts(0x89, 0x50, 0x4e, 0x47);
    case 'image/webp':
      return (
        data.subarray(0, 4).toString('latin1') === 'RIFF' &&
        data.subarray(8, 12).toString('latin1') === 'WEBP'
      );
    case 'application/pdf':
      return data.subarray(0, 5).toString('latin1') === '%PDF-';
    default:
      return false;
  }
}

async function todayIn(db: Db, businessId: string) {
  const { timezone, currency } = await db.business.findUniqueOrThrow({
    where: { id: businessId },
    select: { timezone: true, currency: true },
  });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());
  return { today, currency };
}

/** Leva per euro, fixed for good when Bulgaria joined the euro (1 January 2026). */
export const BGN_PER_EUR = 1.95583;

const CURRENCY_NAMES: Record<string, string> = {
  '€': 'EUR',
  EURO: 'EUR',
  ЕВРО: 'EUR',
  ЛВ: 'BGN',
  LV: 'BGN',
  LEV: 'BGN',
  LEVA: 'BGN',
  ЛЕВА: 'BGN',
  BGL: 'BGN',
  $: 'USD',
  '£': 'GBP',
};

/** The model's currency as an ISO code: "eur", "€", "лв." or "EURO" all read right. */
export function currencyCode(value: string | null): string | null {
  const text = value?.trim().toUpperCase().replace(/\.$/, '') ?? '';
  const code = CURRENCY_NAMES[text] ?? text;
  return /^[A-Z]{3}$/.test(code) ? code : null;
}

/**
 * An amount on the receipt in the books' currency. Leva and euro convert at
 * the fixed rate (receipts from before the switch, or printed in leva only);
 * any other currency has no single rate, so the amount is left to the person.
 */
function inBooks(cents: number, from: string | null, to: string): number | null {
  if (from === null || from === to) return cents;
  if (from === 'BGN' && to === 'EUR') return Math.round(cents / BGN_PER_EUR);
  if (from === 'EUR' && to === 'BGN') return Math.round(cents * BGN_PER_EUR);
  return null;
}

/** The model's reading, checked and turned into what the form takes. */
export function suggestionFrom(
  reading: ReceiptReading,
  { currency, today }: { currency: string; today: string },
): ReceiptSuggestion | null {
  if (!reading.readable) return null;
  const receiptCurrency = currencyCode(reading.currency);
  const cents =
    reading.total === null
      ? null
      : inBooks(Math.round(reading.total * 100), receiptCurrency, currency);
  const date =
    reading.date &&
    /^\d{4}-\d{2}-\d{2}$/.test(reading.date) &&
    !Number.isNaN(Date.parse(reading.date))
      ? reading.date
      : null;
  // A date ahead of today, or years back, is a misreading.
  const plausible =
    date !== null && date <= today && Date.parse(today) - Date.parse(date) < 3 * 366 * DAY_MS;
  const text = (value: string | null, max: number) => value?.trim().slice(0, max) || null;
  return {
    type: reading.type,
    amountCents: cents !== null && cents > 0 ? cents : null,
    description: text(reading.description, 200) ?? text(reading.merchant, 200),
    category: text(reading.category, 60),
    date: plausible ? date : null,
    currency: receiptCurrency,
  };
}

/**
 * /businesses/:businessId/receipts. Whoever keeps the books sends a receipt
 * when adding a transaction: it is kept, read by the AI when one is set up,
 * and attached once the transaction is saved with its id. Any member may
 * look at a transaction's receipt.
 */
export const receiptRoutes: FastifyPluginAsyncZod<ReceiptRoutesOptions> = async (
  app,
  { reader, rateLimitMax },
) => {
  app.addHook('onRequest', app.authenticate);
  const tags = ['receipts'];
  const security = [{ bearerAuth: [] }];

  app.post(
    '/',
    {
      onRequest: editorOnly(app.db),
      // Base64 of the largest receipt, with room for the rest of the body.
      bodyLimit: Math.ceil(RECEIPT_MAX_BYTES / 3) * 4 + 4096,
      config: { rateLimit: { max: rateLimitMax, timeWindow: '1 minute' } },
      schema: {
        tags,
        summary: 'Keep a receipt and read the transaction on it (OWNER or ACCOUNTANT)',
        security,
        params: z.object({ businessId: id }),
        body: receiptUploadRequestSchema,
        response: {
          201: receiptUploadResponseSchema,
          400: apiErrorSchema,
          401: apiErrorSchema,
          403: apiErrorSchema,
          404: apiErrorSchema,
          413: apiErrorSchema,
          429: apiErrorSchema,
        },
      },
    },
    async (request, reply): Promise<ReceiptUploadResponse> => {
      const { businessId } = request.params;
      const { mimeType, data: base64, language } = request.body;
      const data = Buffer.from(base64, 'base64');
      if (data.length > RECEIPT_MAX_BYTES) {
        throw new AppError(
          413,
          'PAYLOAD_TOO_LARGE',
          'The receipt is too large. Use a smaller photo.',
        );
      }
      if (!looksLike(mimeType, data)) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'That file is not a photo or PDF of a receipt.',
        );
      }

      // Receipts left behind by forms never saved.
      await app.db.receipt.deleteMany({
        where: {
          businessId,
          transactionId: null,
          createdAt: { lt: new Date(Date.now() - ABANDONED_AFTER_MS) },
        },
      });
      const { id: receiptId } = await app.db.receipt.create({
        data: {
          businessId,
          mimeType,
          data,
          sizeBytes: data.length,
          createdById: authOf(request).userId,
        },
        select: { id: true },
      });

      reply.status(201);
      if (!reader) return { receiptId, suggestion: null, unread: 'DISABLED' };
      const { today, currency } = await todayIn(app.db, businessId);
      const { items } = await listCategories(app.db, businessId);
      try {
        const reading = await reader({
          mimeType,
          data,
          categories: items.map((c) => c.name),
          currency,
          today,
          language,
        });
        const suggestion = suggestionFrom(reading, { currency, today });
        // Kept, so the review inbox can tell when the transaction says otherwise.
        if (suggestion && (suggestion.amountCents !== null || suggestion.date !== null)) {
          await app.db.receipt.update({
            where: { id: receiptId },
            data: {
              readAmountCents: suggestion.amountCents,
              readDate: suggestion.date === null ? null : toDbDate(suggestion.date),
            },
          });
        }
        return { receiptId, suggestion, unread: suggestion ? null : 'UNREADABLE' };
      } catch (err) {
        request.log.warn({ err }, 'receipt not read');
        return { receiptId, suggestion: null, unread: 'UNAVAILABLE' };
      }
    },
  );

  app.get(
    '/:receiptId',
    {
      schema: {
        tags,
        summary: 'A receipt’s picture or PDF',
        security,
        params: z.object({ businessId: id, receiptId: id }),
        response: {
          // The file itself, sent as it is (no serializer runs on it).
          200: z
            .unknown()
            .describe('The receipt: image/jpeg, image/png, image/webp or application/pdf'),
          401: apiErrorSchema,
          404: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { businessId, receiptId } = request.params;
      const userId = authOf(request).userId;
      await requireMembership(app.db, userId, businessId);
      const receipt = await app.db.receipt.findFirst({
        // One not saved yet is only its sender's to see.
        where: {
          id: receiptId,
          businessId,
          OR: [{ transactionId: { not: null } }, { createdById: userId }],
        },
        select: { mimeType: true, data: true },
      });
      if (!receipt) throw new AppError(404, 'NOT_FOUND', 'Receipt not found.');
      return reply
        .header('content-type', receipt.mimeType)
        .header('cache-control', 'private, max-age=86400')
        .header('x-content-type-options', 'nosniff')
        .header('content-disposition', 'inline')
        .send(Buffer.from(receipt.data));
    },
  );
};
