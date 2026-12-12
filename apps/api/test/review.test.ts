import { authResponseSchema, reviewResponseSchema, type Transaction } from '@montra/shared';
import { afterAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app';
import { reviewItems, shopOf } from '../src/modules/review/service';
import { fixtures, useTestDb } from './db';
import { createTestApp } from './helpers';

/*
 * The review inbox: what an accountant should check in a client's month,
 * from the client's own history, and "Looks right" remembered.
 */

let n = 0;
const tx = (overrides: Partial<Transaction> & Pick<Transaction, 'date'>): Transaction => ({
  id: `t${++n}`,
  type: 'EXPENSE',
  amountCents: 5_000,
  description: 'Something',
  category: 'Office',
  importSource: null,
  importBatchId: null,
  externalId: null,
  createdAt: `2026-11-01T00:00:${String(n % 60).padStart(2, '0')}.000Z`,
  updatedAt: '2026-11-01T00:00:00.000Z',
  createdBy: null,
  updatedBy: null,
  receiptId: null,
  transfer: false,
  categorySource: 'MANUAL',
  ...overrides,
});
const none = new Set<string>();

describe('the review rules', () => {
  it('knows a shop by its first two words, in any case or alphabet', () => {
    expect(shopOf('Meta campaign, winter')).toBe('meta campaign');
    expect(shopOf('META CAMPAIGN spring')).toBe('meta campaign');
    expect(shopOf('Лидл България 0451')).toBe('лидл българия');
    expect(shopOf('42 / 7')).toBeNull();
  });

  it('flags a payment entered twice, keeping the first entry', () => {
    const first = tx({
      date: '2026-11-10',
      description: 'Speedy courier, weekly',
      amountCents: 8_400,
    });
    const copy = tx({ date: '2026-11-11', description: 'SPEEDY COURIER', amountCents: 8_400 });
    // A week later is the next delivery, not a copy.
    const next = tx({
      date: '2026-11-17',
      description: 'Speedy courier, weekly',
      amountCents: 8_400,
    });
    const items = reviewItems('2026-11', [next, copy, first], none);
    expect(items).toEqual([
      { kind: 'DUPLICATE', id: `DUPLICATE:${first.id}`, transactions: [first, copy] },
    ]);
    // Marked "Looks right": not asked again.
    expect(
      reviewItems(
        '2026-11',
        [next, copy, first],
        new Set([`${first.id}:DUPLICATE`, `${copy.id}:DUPLICATE`]),
      ),
    ).toEqual([]);
  });

  it('suggests the category a shop is usually filed under', () => {
    const history = ['2026-08-03', '2026-09-03', '2026-10-03'].map((date) =>
      tx({ date, description: 'Meta ads, autumn', category: 'Advertising' }),
    );
    const odd = tx({ date: '2026-11-03', description: 'Meta ads, winter', category: 'Rent' });
    expect(reviewItems('2026-11', [...history, odd], none)).toEqual([
      {
        kind: 'CATEGORY',
        id: `CATEGORY:${odd.id}`,
        transaction: odd,
        suggested: 'Advertising',
        seen: 3,
      },
    ]);
    // Twice is not yet a habit.
    expect(reviewItems('2026-11', [...history.slice(1), odd], none)).toEqual([]);
  });

  it('flags an expense far above its category’s usual', () => {
    const usual = ['2026-06-05', '2026-07-05', '2026-08-05', '2026-09-05', '2026-10-05'].map(
      (date) => tx({ date, category: 'Software', amountCents: 4_000, description: `Tool ${date}` }),
    );
    const big = tx({
      date: '2026-11-05',
      category: 'Software',
      amountCents: 20_000,
      description: 'Laptop stand',
    });
    expect(reviewItems('2026-11', [...usual, big], none)).toEqual([
      { kind: 'UNUSUAL', id: `UNUSUAL:${big.id}`, transaction: big, usualCents: 4_000 },
    ]);
  });

  it('asks for a receipt for a large expense, but not for rent that comes every month', () => {
    const rent = ['2026-09-01', '2026-10-01', '2026-11-01'].map((date) =>
      tx({ date, category: 'Rent', amountCents: 120_000, description: 'Warehouse rent' }),
    );
    const laptop = tx({
      date: '2026-11-20',
      category: 'Equipment',
      amountCents: 145_000,
      description: 'Laptop',
    });
    const kept = tx({
      date: '2026-11-21',
      category: 'Equipment',
      amountCents: 90_000,
      description: 'Monitor',
      receiptId: 'r1',
    });
    const small = tx({
      date: '2026-11-22',
      category: 'Equipment',
      amountCents: 2_000,
      description: 'Cable',
    });
    expect(reviewItems('2026-11', [...rent, laptop, kept, small], none)).toEqual([
      { kind: 'NO_RECEIPT', id: `NO_RECEIPT:${laptop.id}`, transaction: laptop },
    ]);
  });

  it('asks nothing about money moved between the business’s own accounts', () => {
    const history = ['2026-08-03', '2026-09-03', '2026-10-03'].map((date) =>
      tx({ date, category: 'Savings', description: 'To savings account', amountCents: 10_000 }),
    );
    const moved = tx({
      date: '2026-11-03',
      category: 'Transfers out',
      description: 'To savings account',
      amountCents: 500_000,
      transfer: true,
    });
    expect(reviewItems('2026-11', [...history, moved], none)).toEqual([]);
  });
});

describe('checking receipts against their transactions', () => {
  it('flags a receipt that reads another total, or a date days away', () => {
    const paper = tx({ date: '2026-11-10', amountCents: 4_620, receiptId: 'r1' });
    const posted = tx({ date: '2026-11-12', amountCents: 9_900, receiptId: 'r2' });
    const old = tx({ date: '2026-11-20', amountCents: 1_500, receiptId: 'r3' });
    const unread = tx({ date: '2026-11-21', amountCents: 2_500, receiptId: 'r4' });
    const receipts = new Map([
      // The total differs.
      [paper.id, { amountCents: 4_260, date: '2026-11-10' }],
      // Two days later at the bank: a card payment, not a mistake.
      [posted.id, { amountCents: 9_900, date: '2026-11-10' }],
      // A receipt from weeks before.
      [old.id, { amountCents: 1_500, date: '2026-10-30' }],
      // Nothing read: nothing to compare.
      [unread.id, { amountCents: null, date: null }],
    ]);
    expect(reviewItems('2026-11', [paper, posted, old, unread], none, receipts)).toEqual([
      {
        kind: 'RECEIPT_MISMATCH',
        id: `RECEIPT_MISMATCH:${old.id}`,
        transaction: old,
        receipt: { amountCents: 1_500, date: '2026-10-30' },
      },
      {
        kind: 'RECEIPT_MISMATCH',
        id: `RECEIPT_MISMATCH:${paper.id}`,
        transaction: paper,
        receipt: { amountCents: 4_260, date: '2026-11-10' },
      },
    ]);
    // "Entry is right" is remembered.
    expect(
      reviewItems(
        '2026-11',
        [paper, posted, old, unread],
        new Set([`${paper.id}:RECEIPT_MISMATCH`, `${old.id}:RECEIPT_MISMATCH`]),
        receipts,
      ),
    ).toEqual([]);
  });
});

describe('the review inbox', () => {
  const db = useTestDb();
  const opened: App[] = [];
  afterAll(async () => {
    await Promise.all(opened.map((app) => app.close()));
  });

  async function signUp(app: App, name: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { name, email: `review${++n}@example.com`, password: 'correct horse battery' },
    });
    const body = authResponseSchema.parse(res.json());
    return { userId: body.user.id, token: body.accessToken };
  }

  it('lists the flags of the firms whose books the account keeps, and remembers "Looks right"', async () => {
    const app = await createTestApp({ AUTH_RATE_LIMIT_MAX: '1000' });
    opened.push(app);
    const anna = await signUp(app, 'Anna Accountant');
    const kept = await db.business.create({ data: fixtures.business({ name: 'Corner Shop' }) });
    const viewed = await db.business.create({ data: fixtures.business({ name: 'Just Looking' }) });
    const other = await db.business.create({ data: fixtures.business({ name: 'Elsewhere' }) });
    await db.membership.createMany({
      data: [
        { userId: anna.userId, businessId: kept.id, role: 'ACCOUNTANT' },
        { userId: anna.userId, businessId: viewed.id, role: 'VIEWER' },
      ],
    });
    const add = (businessId: string, date: string) =>
      db.transaction.create({
        data: {
          businessId,
          type: 'EXPENSE',
          amountCents: 8_400,
          description: 'Speedy courier',
          category: 'Shipping',
          date: new Date(`${date}T00:00:00.000Z`),
        },
      });
    const first = await add(kept.id, '2026-11-10');
    const copy = await add(kept.id, '2026-11-11');
    await add(viewed.id, '2026-11-10');
    await add(viewed.id, '2026-11-10');
    const elsewhere = await add(other.id, '2026-11-10');

    const call = (method: 'GET' | 'PUT', url: string, payload?: object) =>
      app.inject({
        method,
        url: `/api/v1${url}`,
        headers: { authorization: `Bearer ${anna.token}` },
        payload,
      });
    const inbox = async () => {
      const res = await call('GET', '/clients/review?month=2026-11');
      expect(res.statusCode, res.body).toBe(200);
      return reviewResponseSchema.parse(res.json());
    };

    const before = await inbox();
    expect(before.month).toBe('2026-11');
    // Only the firm whose books Anna keeps; not the one she only views.
    expect(before.clients.map((c) => c.business.name)).toEqual(['Corner Shop']);
    expect(before.clients[0]!.items).toMatchObject([
      { kind: 'DUPLICATE', transactions: [{ id: first.id }, { id: copy.id }] },
    ]);

    const check = (businessId: string, transactionIds: string[], checked: boolean) =>
      call('PUT', `/businesses/${businessId}/review/checks`, {
        kind: 'DUPLICATE',
        transactionIds,
        checked,
      });
    expect((await check(kept.id, [first.id, copy.id], true)).statusCode).toBe(204);
    expect((await inbox()).clients[0]!.items).toEqual([]);
    // Asked about again.
    expect((await check(kept.id, [first.id, copy.id], false)).statusCode).toBe(204);
    expect((await inbox()).clients[0]!.items).toHaveLength(1);

    // A viewer cannot mark anything, and another firm's transaction is not found.
    expect((await check(viewed.id, [first.id], true)).statusCode).toBe(403);
    expect((await check(kept.id, [elsewhere.id], true)).statusCode).toBe(404);
    expect((await call('GET', '/clients/review?month=2026-13')).statusCode).toBe(400);
  });
});
