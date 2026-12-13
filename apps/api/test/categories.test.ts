import {
  apiErrorSchema,
  authResponseSchema,
  categoryRuleListResponseSchema,
  createCategoryRuleResponseSchema,
  mergeCategoriesResponseSchema,
  transactionCategoryListResponseSchema,
} from '@montra/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { App } from '../src/app';
import { fixtures, useTestDb } from './db';
import { createTestApp } from './helpers';

/*
 * Keeping categories tidy: the list suggests names that look like one
 * category, and merging rewrites every place a category is named.
 */

describe('categories API', () => {
  const db = useTestDb();
  let app: App;
  let counter = 0;
  let business: { id: string };
  let owner: { token: string };
  let viewer: { token: string };
  let outsider: { token: string };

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
        email: `cat${++counter}@example.com`,
        password: 'correct horse battery',
      },
    });
    const body = authResponseSchema.parse(res.json());
    return { userId: body.user.id, token: body.accessToken };
  }

  beforeEach(async () => {
    business = await db.business.create({ data: fixtures.business({ name: 'Shop' }) });
    const other = await db.business.create({ data: fixtures.business({ name: 'Other' }) });
    const [o, v, x] = [await signUp(), await signUp(), await signUp()];
    [owner, viewer, outsider] = [o, v, x];
    await db.membership.createMany({
      data: [
        { userId: o.userId, businessId: business.id, role: 'OWNER' },
        { userId: v.userId, businessId: business.id, role: 'VIEWER' },
        { userId: x.userId, businessId: other.id, role: 'OWNER' },
      ],
    });
    await db.transaction.createMany({
      data: [
        ['Shipping', 3],
        ['shipping', 1],
        ['Shipping costs', 2],
        ['Shiping', 1],
        ['Sales', 2],
      ].flatMap(([category, n]) =>
        Array.from({ length: n as number }, (_, i) => ({
          businessId: business.id,
          type: category === 'Sales' ? ('INCOME' as const) : ('EXPENSE' as const),
          amountCents: 1_000,
          description: `${category} ${i}`,
          category: category as string,
          date: new Date('2026-11-02T00:00:00Z'),
        })),
      ),
    });
  });

  const call = (
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    token = owner.token,
    payload?: object,
  ) =>
    app.inject({
      method,
      url: `/api/v1/businesses/${business.id}${path}`,
      headers: { authorization: `Bearer ${token}` },
      ...(payload && { payload }),
    });

  it('suggests names that look like one category', async () => {
    const res = await call('GET', '/transactions/categories');
    expect(res.statusCode, res.body).toBe(200);
    const list = transactionCategoryListResponseSchema.parse(res.json());
    expect(list.similar).toEqual([['Shiping', 'Shipping', 'Shipping costs']]);
  });

  it('merges categories everywhere they are named', async () => {
    await db.budget.createMany({
      data: [
        {
          businessId: business.id,
          categoryKey: 'shipping',
          category: 'Shipping',
          limitCents: 10_000,
        },
        { businessId: business.id, categoryKey: 'shiping', category: 'Shiping', limitCents: 2_000 },
      ],
    });
    await db.categoryForecast.create({
      data: {
        businessId: business.id,
        type: 'EXPENSE',
        categoryKey: 'shipping costs',
        category: 'Shipping costs',
        method: 'FIXED',
        value: 5_000,
      },
    });

    const res = await call('POST', '/categories/merge', owner.token, {
      from: ['Shiping', 'Shipping costs', 'Shipping'],
      into: 'Shipping',
    });
    expect(res.statusCode, res.body).toBe(200);
    // Every transaction named any of them, in any case, is now "Shipping".
    expect(mergeCategoriesResponseSchema.parse(res.json())).toEqual({ updated: 7 });
    const names = await db.transaction.groupBy({ by: ['category'], _count: { _all: true } });
    expect(names.map((g) => [g.category, g._count._all]).sort()).toEqual([
      ['Sales', 2],
      ['Shipping', 7],
    ]);
    // Their budgets become one, as their spending has.
    expect(
      await db.budget.findMany({ select: { categoryKey: true, category: true, limitCents: true } }),
    ).toEqual([{ categoryKey: 'shipping', category: 'Shipping', limitCents: 12_000 }]);
    // A forecast method moves with them when the category kept has none.
    expect(
      await db.categoryForecast.findMany({
        select: { categoryKey: true, category: true, value: true },
      }),
    ).toEqual([{ categoryKey: 'shipping', category: 'Shipping', value: 5_000 }]);
  });

  describe('VAT choices in a merge', () => {
    const choose = (categoryKey: string, category: string, counted: boolean) =>
      db.vatCategory.create({ data: { businessId: business.id, categoryKey, category, counted } });
    const merge = async (from: string[], into: string) => {
      const res = await call('POST', '/categories/merge', owner.token, { from, into });
      expect(res.statusCode, res.body).toBe(200);
    };
    const choices = () =>
      db.vatCategory.findMany({ select: { categoryKey: true, category: true, counted: true } });

    it('counts a merged category toward VAT when any merged name was counted', async () => {
      await choose('shop sales', 'Shop sales', false);
      await merge(['Shop sales'], 'Sales');
      expect(await choices()).toEqual([]);
    });

    it('keeps a merged category out of VAT only when every merged name was out', async () => {
      await choose('sales', 'Sales', false);
      await choose('web sales', 'Web sales', false);
      await merge(['Web sales'], 'Sales');
      expect(await choices()).toEqual([{ categoryKey: 'sales', category: 'Sales', counted: false }]);
    });

    it('counts a merge into a non-sales name when a merged name was counted', async () => {
      await merge(['Sales'], 'Loan');
      expect(await choices()).toEqual([{ categoryKey: 'loan', category: 'Loan', counted: true }]);
    });
  });

  describe('rules', () => {
    beforeEach(async () => {
      await db.transaction.createMany({
        data: [
          ['EXPENSE', 'META ADS invoice 1'],
          ['EXPENSE', 'Meta ads invoice 2'],
          ['INCOME', 'Meta ads refund'],
        ].map(([type, description]) => ({
          businessId: business.id,
          type: type as 'INCOME' | 'EXPENSE',
          amountCents: 5_000,
          description: description!,
          category: 'Card payments',
          date: new Date('2026-11-03T00:00:00Z'),
          importSource: 'REVOLUT_STATEMENT' as const,
          categorySource: 'FILE' as const,
        })),
      });
    });
    const metaRule = { type: 'EXPENSE', contains: ' meta ads ', category: 'Advertising' };

    it('files existing transactions by a new rule when asked, and lists it', async () => {
      const res = await call('POST', '/categories/rules', owner.token, {
        ...metaRule,
        applyToExisting: true,
      });
      expect(res.statusCode, res.body).toBe(201);
      const { rule, updated } = createCategoryRuleResponseSchema.parse(res.json());
      expect(updated).toBe(2);
      expect(rule).toMatchObject({
        type: 'EXPENSE',
        contains: 'meta ads',
        category: 'Advertising',
      });
      const meta = await db.transaction.findMany({
        where: { description: { startsWith: 'Meta', mode: 'insensitive' } },
        select: { type: true, category: true, categorySource: true },
        orderBy: { type: 'asc' },
      });
      expect(meta).toEqual([
        { type: 'INCOME', category: 'Card payments', categorySource: 'FILE' },
        { type: 'EXPENSE', category: 'Advertising', categorySource: 'RULE' },
        { type: 'EXPENSE', category: 'Advertising', categorySource: 'RULE' },
      ]);

      const list = categoryRuleListResponseSchema.parse(
        (await call('GET', '/categories/rules')).json(),
      );
      expect(list.items).toEqual([{ ...rule, matches: 0 }]);
    });

    it('says how many transactions a rule would refile, and deletes it', async () => {
      const res = await call('POST', '/categories/rules', owner.token, metaRule);
      const { rule, updated } = createCategoryRuleResponseSchema.parse(res.json());
      expect(updated).toBe(0);
      const list = categoryRuleListResponseSchema.parse(
        (await call('GET', '/categories/rules', viewer.token)).json(),
      );
      expect(list.items.map((r) => r.matches)).toEqual([2]);
      expect((await call('DELETE', `/categories/rules/${rule.id}`, viewer.token)).statusCode).toBe(
        403,
      );
      expect((await call('DELETE', `/categories/rules/${rule.id}`)).statusCode).toBe(204);
      expect(await db.categoryRule.count()).toBe(0);
      expect((await call('DELETE', `/categories/rules/${rule.id}`)).statusCode).toBe(404);
    });

    it('refiles and counts only what the rule would win on import', async () => {
      await db.transaction.createMany({
        data: ['Amazon Web Services invoice', 'Amazon order 113'].map((description) => ({
          businessId: business.id,
          type: 'EXPENSE' as const,
          amountCents: 2_000,
          description,
          category: 'Card payments',
          date: new Date('2026-11-04T00:00:00Z'),
        })),
      });
      await call('POST', '/categories/rules', owner.token, {
        contains: 'amazon web services',
        category: 'Hosting',
      });
      const res = await call('POST', '/categories/rules', owner.token, {
        contains: 'amazon',
        category: 'Shopping',
        applyToExisting: true,
      });
      expect(createCategoryRuleResponseSchema.parse(res.json()).updated).toBe(1);
      expect(
        await db.transaction.findMany({
          where: { description: { startsWith: 'Amazon' } },
          select: { description: true, category: true },
          orderBy: { description: 'asc' },
        }),
      ).toEqual([
        { description: 'Amazon order 113', category: 'Shopping' },
        { description: 'Amazon Web Services invoice', category: 'Card payments' },
      ]);
      const list = categoryRuleListResponseSchema.parse(
        (await call('GET', '/categories/rules')).json(),
      );
      expect(list.items.map((r) => [r.contains, r.matches])).toEqual([
        ['amazon web services', 1],
        ['amazon', 0],
      ]);
    });

    it('refuses rules from viewers, and renames them in a merge', async () => {
      expect((await call('POST', '/categories/rules', viewer.token, metaRule)).statusCode).toBe(
        403,
      );
      await call('POST', '/categories/rules', owner.token, { ...metaRule, category: 'Shiping' });
      await call('POST', '/categories/merge', owner.token, { from: ['Shiping'], into: 'Shipping' });
      expect(await db.categoryRule.findMany({ select: { category: true } })).toEqual([
        { category: 'Shipping' },
      ]);
    });
  });

  it('lets only the owner or accountant merge, and only in their business', async () => {
    const body = { from: ['Shiping'], into: 'Shipping' };
    expect((await call('POST', '/categories/merge', viewer.token, body)).statusCode).toBe(403);
    expect((await call('POST', '/categories/merge', outsider.token, body)).statusCode).toBe(404);
    const blank = await call('POST', '/categories/merge', owner.token, {
      from: [],
      into: 'Shipping',
    });
    expect(blank.statusCode).toBe(400);
    expect(apiErrorSchema.parse(blank.json()).error.code).toBe('VALIDATION_ERROR');
  });
});
