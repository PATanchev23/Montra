import {
  apiErrorSchema,
  authResponseSchema,
  receiptUploadResponseSchema,
  reviewResponseSchema,
  transactionSchema,
} from '@montra/shared';
import { afterEach, describe, expect, it } from 'vitest';
import type { App } from '../src/app';
import {
  instructionsFor,
  type ReceiptReader,
  type ReceiptReading,
  type ReceiptToRead,
} from '../src/modules/receipts/reader';
import { currencyCode, suggestionFrom } from '../src/modules/receipts/routes';
import { fixtures, useTestDb } from './db';
import { createTestApp } from './helpers';

const PASSWORD = 'correct horse battery';
/** The start of a JPEG, then filler: enough for the server to know the file. */
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 7)]);

const reading = (over: Partial<ReceiptReading> = {}): ReceiptReading => ({
  readable: true,
  type: 'EXPENSE',
  total: 42.6,
  currency: 'EUR',
  date: '2026-11-28',
  merchant: 'Office Depot',
  description: 'Office Depot, printer paper',
  category: 'Supplies',
  ...over,
});

describe('receipts API', () => {
  const db = useTestDb();
  const opened: App[] = [];
  afterEach(async () => {
    await Promise.all(opened.splice(0).map((app) => app.close()));
  });
  let counter = 0;

  /** An app whose reader answers `answer` (or none), with an owner, a viewer and an outsider. */
  async function setUp(answer: ReceiptReading | null | 'fails' = reading()) {
    const seen: ReceiptToRead[] = [];
    const reader: ReceiptReader | null =
      answer === null
        ? null
        : async (receipt) => {
            seen.push(receipt);
            if (answer === 'fails') throw new Error('provider down');
            return answer;
          };
    const app = await createTestApp({ AUTH_RATE_LIMIT_MAX: '1000' }, { receiptReader: reader });
    opened.push(app);
    const signUp = async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { name: 'User', email: `receipt${++counter}@example.com`, password: PASSWORD },
      });
      const body = authResponseSchema.parse(res.json());
      return { userId: body.user.id, token: body.accessToken };
    };
    const business = await db.business.create({
      data: { ...fixtures.business({ name: 'Shop' }), timezone: 'Europe/Sofia' },
    });
    const other = await db.business.create({ data: fixtures.business({ name: 'Other' }) });
    const [owner, viewer, outsider] = [await signUp(), await signUp(), await signUp()];
    await db.membership.createMany({
      data: [
        { userId: owner.userId, businessId: business.id, role: 'OWNER' },
        { userId: viewer.userId, businessId: business.id, role: 'VIEWER' },
        { userId: outsider.userId, businessId: other.id, role: 'OWNER' },
      ],
    });
    await db.transaction.create({
      data: {
        businessId: business.id,
        type: 'EXPENSE',
        amountCents: 1_000,
        description: 'Pens',
        category: 'Supplies',
        date: new Date('2026-11-01T00:00:00Z'),
      },
    });
    const call = (
      method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
      path: string,
      token: string,
      payload?: object,
      businessId = business.id,
    ) =>
      app.inject({
        method,
        url: `/api/v1/businesses/${businessId}${path}`,
        headers: { authorization: `Bearer ${token}` },
        ...(payload && { payload }),
      });
    const upload = (token = owner.token, file: Buffer = JPEG, mimeType = 'image/jpeg') =>
      call('POST', '/receipts', token, { mimeType, data: file.toString('base64'), language: 'en' });
    return { app, business, other, owner, viewer, outsider, call, upload, seen };
  }

  it('keeps a receipt, reads it with the business’s categories, and attaches it on save', async () => {
    const { call, upload, owner, viewer, seen } = await setUp();

    const res = await upload();
    expect(res.statusCode).toBe(201);
    const body = receiptUploadResponseSchema.parse(res.json());
    expect(body.unread).toBeNull();
    expect(body.suggestion).toEqual({
      type: 'EXPENSE',
      amountCents: 4_260,
      description: 'Office Depot, printer paper',
      category: 'Supplies',
      date: '2026-11-28',
      currency: 'EUR',
    });
    expect(seen[0]).toMatchObject({
      mimeType: 'image/jpeg',
      categories: ['Supplies'],
      currency: 'EUR',
    });
    expect(seen[0]!.data.equals(JPEG)).toBe(true);

    const saved = await call('POST', '/transactions', owner.token, {
      type: 'EXPENSE',
      amountCents: 4_260,
      description: 'Office Depot, printer paper',
      category: 'Supplies',
      date: '2026-11-28',
      receiptId: body.receiptId,
    });
    expect(saved.statusCode).toBe(201);
    const transaction = transactionSchema.parse(saved.json());
    expect(transaction.receiptId).toBe(body.receiptId);

    // Any member may look at it, as the file it was.
    const picture = await call('GET', `/receipts/${body.receiptId}`, viewer.token);
    expect(picture.statusCode).toBe(200);
    expect(picture.headers['content-type']).toBe('image/jpeg');
    expect(picture.rawPayload.equals(JPEG)).toBe(true);

    const listed = await call('GET', `/transactions/${transaction.id}`, viewer.token);
    expect(transactionSchema.parse(listed.json()).receiptId).toBe(body.receiptId);
  });

  it('remembers what a receipt reads, so the review inbox can tell when the entry differs', async () => {
    const { app, business, call, upload, owner } = await setUp();
    const { receiptId } = receiptUploadResponseSchema.parse((await upload()).json());
    // Typed in as 46.20; the receipt reads 42.60.
    const saved = transactionSchema.parse(
      (
        await call('POST', '/transactions', owner.token, {
          type: 'EXPENSE',
          amountCents: 4_620,
          description: 'Office Depot, printer paper',
          category: 'Supplies',
          date: '2026-11-28',
          receiptId,
        })
      ).json(),
    );
    const review = async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/clients/review?month=2026-11',
        headers: { authorization: `Bearer ${owner.token}` },
      });
      return reviewResponseSchema.parse(res.json()).clients[0]!.items;
    };
    expect(await review()).toEqual([
      {
        kind: 'RECEIPT_MISMATCH',
        id: `RECEIPT_MISMATCH:${saved.id}`,
        transaction: saved,
        receipt: { amountCents: 4_260, date: '2026-11-28' },
      },
    ]);

    // "Entry is right" holds for this receipt...
    const checked = await app.inject({
      method: 'PUT',
      url: `/api/v1/businesses/${business.id}/review/checks`,
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { kind: 'RECEIPT_MISMATCH', transactionIds: [saved.id], checked: true },
    });
    expect(checked.statusCode).toBe(204);
    expect(await review()).toEqual([]);

    // ...and a different receipt is compared afresh.
    const second = receiptUploadResponseSchema.parse((await upload()).json());
    const patched = await call('PATCH', `/transactions/${saved.id}`, owner.token, {
      receiptId: second.receiptId,
    });
    expect(patched.statusCode).toBe(200);
    expect((await review()).map((item) => item.kind)).toEqual(['RECEIPT_MISMATCH']);
  });

  it('keeps the receipt without reading it when no AI is set up', async () => {
    const { upload } = await setUp(null);
    const body = receiptUploadResponseSchema.parse((await upload()).json());
    expect(body).toMatchObject({ suggestion: null, unread: 'DISABLED' });
  });

  it('says when the receipt could not be read, or the AI failed', async () => {
    const unreadable = await setUp(reading({ readable: false }));
    expect(receiptUploadResponseSchema.parse((await unreadable.upload()).json())).toMatchObject({
      suggestion: null,
      unread: 'UNREADABLE',
    });
    const failing = await setUp('fails');
    expect(receiptUploadResponseSchema.parse((await failing.upload()).json())).toMatchObject({
      suggestion: null,
      unread: 'UNAVAILABLE',
    });
  });

  it('refuses a file that is not what it claims, and a viewer', async () => {
    const { upload, viewer } = await setUp();
    const text = await upload(undefined, Buffer.from('hello, this is not a picture at all'));
    expect(text.statusCode).toBe(400);
    expect((await upload(viewer.token)).statusCode).toBe(403);
  });

  it('never attaches another business’s receipt, and hides an unsaved one from others', async () => {
    const { call, upload, owner, outsider, viewer, other } = await setUp();
    const { receiptId } = receiptUploadResponseSchema.parse((await upload()).json());

    // Not saved yet: only its sender sees it.
    expect((await call('GET', `/receipts/${receiptId}`, viewer.token)).statusCode).toBe(404);
    expect((await call('GET', `/receipts/${receiptId}`, owner.token)).statusCode).toBe(200);

    const foreign = await call(
      'POST',
      '/transactions',
      outsider.token,
      {
        type: 'EXPENSE',
        amountCents: 100,
        description: 'X',
        category: 'Y',
        date: '2026-11-02',
        receiptId,
      },
      other.id,
    );
    expect(foreign.statusCode).toBe(400);
    expect(apiErrorSchema.parse(foreign.json()).error.message).toContain('receipt');
    expect(
      (await call('GET', `/receipts/${receiptId}`, outsider.token, undefined, other.id)).statusCode,
    ).toBe(404);
  });

  it('adds, replaces and removes a receipt on an existing transaction, and deletes it with it', async () => {
    const { call, upload, owner } = await setUp();
    const created = transactionSchema.parse(
      (
        await call('POST', '/transactions', owner.token, {
          type: 'EXPENSE',
          amountCents: 500,
          description: 'Fuel',
          category: 'Fuel',
          date: '2026-11-03',
        })
      ).json(),
    );
    expect(created.receiptId).toBeNull();

    const first = receiptUploadResponseSchema.parse((await upload()).json()).receiptId;
    const second = receiptUploadResponseSchema.parse((await upload()).json()).receiptId;
    const path = `/transactions/${created.id}`;
    expect(
      transactionSchema.parse((await call('PATCH', path, owner.token, { receiptId: first })).json())
        .receiptId,
    ).toBe(first);
    expect(
      transactionSchema.parse(
        (await call('PATCH', path, owner.token, { receiptId: second })).json(),
      ).receiptId,
    ).toBe(second);
    // The one it replaced is gone.
    expect(await db.receipt.findUnique({ where: { id: first } })).toBeNull();

    expect(
      transactionSchema.parse((await call('PATCH', path, owner.token, { receiptId: null })).json())
        .receiptId,
    ).toBeNull();
    expect(await db.receipt.count()).toBe(0);

    const third = receiptUploadResponseSchema.parse((await upload()).json()).receiptId;
    await call('PATCH', path, owner.token, { receiptId: third });
    expect((await call('DELETE', path, owner.token)).statusCode).toBe(204);
    expect(await db.receipt.count()).toBe(0);
  });

  it('clears receipts left unsaved for a day', async () => {
    const { upload, business } = await setUp();
    await db.receipt.create({
      data: {
        businessId: business.id,
        mimeType: 'image/jpeg',
        data: JPEG,
        sizeBytes: JPEG.length,
        createdAt: new Date(Date.now() - 2 * 86_400_000),
      },
    });
    await upload();
    expect(await db.receipt.count()).toBe(1);
  });

  describe('what the reading becomes', () => {
    const today = { currency: 'EUR', today: '2026-12-03' };

    it('leaves the amount out for another currency, and a date that cannot be right', () => {
      expect(
        suggestionFrom(reading({ currency: 'usd', total: 19.99, date: '2027-01-05' }), today),
      ).toMatchObject({ amountCents: null, currency: 'USD', date: null });
      expect(suggestionFrom(reading({ date: '2019-02-01' }), today)?.date).toBeNull();
      expect(suggestionFrom(reading({ date: 'yesterday' }), today)?.date).toBeNull();
    });

    it('converts leva and euro at the fixed rate, either way', () => {
      // A leva-only receipt (from before the euro) in euro books.
      expect(suggestionFrom(reading({ currency: 'BGN', total: 68.45 }), today)).toMatchObject({
        amountCents: 3_500,
        currency: 'BGN',
      });
      expect(
        suggestionFrom(reading({ currency: 'EUR', total: 35 }), { ...today, currency: 'BGN' }),
      ).toMatchObject({ amountCents: 6_845, currency: 'EUR' });
    });

    it('reads currency symbols and names as their codes', () => {
      for (const [written, code] of [
        ['€', 'EUR'],
        ['eur', 'EUR'],
        ['Euro', 'EUR'],
        ['лв.', 'BGN'],
        ['ЛВ', 'BGN'],
        ['leva', 'BGN'],
        ['$', 'USD'],
      ] as const) {
        expect(currencyCode(written), written).toBe(code);
      }
      expect(currencyCode('')).toBeNull();
      expect(currencyCode('dollars')).toBeNull();
      // "€" is the books' currency, so the amount is kept.
      expect(suggestionFrom(reading({ currency: '€', total: 12.5 }), today)).toMatchObject({
        amountCents: 1_250,
        currency: 'EUR',
      });
    });

    it('tells the model to read the currency printed beside the total, not the country', () => {
      const text = instructionsFor({
        mimeType: 'image/jpeg',
        data: Buffer.alloc(0),
        categories: [],
        currency: 'EUR',
        today: '2026-12-03',
        language: 'bg',
      });
      expect(text).toContain('Bulgaria has used the euro since 1 January 2026');
      expect(text).toContain('when the total is printed in EUR, give that one');
    });

    it('uses the merchant when there is no description, and rounds to the cent', () => {
      expect(
        suggestionFrom(reading({ description: '  ', total: 10.005, currency: null }), today),
      ).toMatchObject({ description: 'Office Depot', amountCents: 1_001, currency: null });
    });
  });
});
