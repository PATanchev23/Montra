import { authResponseSchema, booksVersionResponseSchema, transactionSchema } from '@montra/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app';
import { fixtures, useTestDb } from './db';
import { createTestApp } from './helpers';

/*
 * GET /businesses/:id/transactions/version: what an open page polls to know
 * the books changed elsewhere (the phone, the accountant, another tab).
 */

describe('books version', () => {
  const db = useTestDb();
  let app: App;
  let counter = 0;

  beforeAll(async () => {
    app = await createTestApp({ AUTH_RATE_LIMIT_MAX: '1000' });
  });
  afterAll(() => app.close());

  async function signUp() {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        name: 'User',
        email: `version${++counter}@example.com`,
        password: 'correct horse battery',
      },
    });
    const body = authResponseSchema.parse(res.json());
    return { userId: body.user.id, token: body.accessToken };
  }

  async function setUp() {
    const business = await db.business.create({ data: fixtures.business() });
    const [owner, viewer, outsider] = [await signUp(), await signUp(), await signUp()];
    await db.membership.createMany({
      data: [
        { userId: owner.userId, businessId: business.id, role: 'OWNER' },
        { userId: viewer.userId, businessId: business.id, role: 'VIEWER' },
      ],
    });
    const base = `/api/v1/businesses/${business.id}`;
    const call = (
      token: string,
      method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT',
      url: string,
      payload?: object,
    ) =>
      app.inject({
        method,
        url: `${base}${url}`,
        headers: { authorization: `Bearer ${token}` },
        payload,
      });
    const version = async (token = owner.token) => {
      const res = await call(token, 'GET', '/transactions/version');
      expect(res.statusCode).toBe(200);
      return booksVersionResponseSchema.parse(res.json()).version;
    };
    return { business, owner, viewer, outsider, call, version };
  }

  it('changes when a transaction is added, edited or removed, and not otherwise', async () => {
    const { owner, call, version } = await setUp();
    const empty = await version();
    expect(await version()).toBe(empty);

    const created = await call(owner.token, 'POST', '/transactions', {
      type: 'EXPENSE',
      amountCents: 1_250,
      description: 'Receipt from the phone',
      category: 'Office supplies',
      date: '2026-12-14',
    });
    expect(created.statusCode).toBe(201);
    const added = await version();
    expect(added).not.toBe(empty);
    expect(await version()).toBe(added);

    const { id } = transactionSchema.parse(created.json());
    await new Promise((resolve) => setTimeout(resolve, 5));
    await call(owner.token, 'PATCH', `/transactions/${id}`, { category: 'Supplies' });
    const edited = await version();
    expect(edited).not.toBe(added);

    await call(owner.token, 'DELETE', `/transactions/${id}`);
    expect(await version()).not.toBe(edited);
  });

  it('changes when a budget or the cash settings change', async () => {
    const { business, owner, call, version } = await setUp();
    const before = await version();
    await db.budget.create({
      data: { businessId: business.id, categoryKey: 'ads', category: 'Ads', limitCents: 50_000 },
    });
    const budgeted = await version();
    expect(budgeted).not.toBe(before);

    await new Promise((resolve) => setTimeout(resolve, 5));
    const res = await call(owner.token, 'PUT', '/cash-settings', {
      balanceCents: 1_000_000,
      lowBalanceThresholdCents: 200_000,
    });
    expect(res.statusCode).toBe(200);
    expect(await version()).not.toBe(budgeted);
  });

  it('is read by any member, and by nobody else', async () => {
    const { viewer, outsider, call, version } = await setUp();
    expect(await version(viewer.token)).toEqual(expect.any(String));
    expect((await call(outsider.token, 'GET', '/transactions/version')).statusCode).toBe(404);
  });
});
