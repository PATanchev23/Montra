import {
  alertsResponseSchema,
  apiErrorSchema,
  authResponseSchema,
  budgetMonthResponseSchema,
  budgetRecommendationSchema,
  cashFlowResponseSchema,
  cashSettingsSchema,
  forecastMethodsResponseSchema,
  isoAddDays,
  isoShiftMonth,
  reportResponseSchema,
  scenarioPresetsResponseSchema,
  simulationResponseSchema,
  todayIn,
  vatSettingsSchema,
  vatThresholdFor,
} from '@montra/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { App } from '../src/app';
import { fixtures, useTestDb } from './db';
import { createTestApp } from './helpers';

const PASSWORD = 'correct horse battery';

/*
 * The finance endpoints, end to end: rows in the database, figures out of the
 * shared engine (whose maths has its own tests in packages/shared), and who
 * may read or change what.
 */

describe('finance API', () => {
  const db = useTestDb();
  let app: App;
  let counter = 0;
  const today = todayIn('Europe/Sofia');

  beforeAll(async () => {
    app = await createTestApp({ AUTH_RATE_LIMIT_MAX: '1000' });
  });
  afterAll(() => app.close());

  async function signUp() {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { name: 'User', email: `fin${++counter}@example.com`, password: PASSWORD },
    });
    const body = authResponseSchema.parse(res.json());
    return { userId: body.user.id, token: body.accessToken };
  }

  let business: { id: string };
  let owner: { token: string };
  let viewer: { token: string };
  let outsider: { token: string };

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
  });

  /** Rent on the 1st of each of the last four months, and a sale every week. */
  async function seedShop() {
    const rows = [];
    for (let m = -4; m <= -1; m++) {
      rows.push({
        type: 'EXPENSE' as const,
        amountCents: 100_000,
        category: 'Rent',
        description: 'Office rent',
        date: isoShiftMonth(today, m),
      });
    }
    for (let d = 0; d < 120; d += 7) {
      rows.push({
        type: 'INCOME' as const,
        amountCents: 50_000,
        category: 'Sales',
        description: `Invoice ${d}`,
        date: isoAddDays(today, -d),
      });
    }
    await db.transaction.createMany({
      data: rows.map((r) => ({
        ...r,
        businessId: business.id,
        date: new Date(`${r.date}T00:00:00Z`),
      })),
    });
  }

  const call = (
    method: 'GET' | 'PUT' | 'POST',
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

  async function ok<T>(
    res: Awaited<ReturnType<App['inject']>>,
    schema: { parse: (v: unknown) => T },
  ) {
    expect(res.statusCode, res.body).toBe(200);
    return schema.parse(res.json());
  }

  const code = (res: Awaited<ReturnType<App['inject']>>) =>
    apiErrorSchema.parse(res.json()).error.code;

  describe('GET /cash-flow', () => {
    it('counts a transfer between own accounts in the balance, not as income', async () => {
      await seedShop();
      const before = await ok(await call('GET', '/cash-flow'), cashFlowResponseSchema);
      await db.transaction.create({
        data: {
          businessId: business.id,
          type: 'INCOME',
          amountCents: 400_000,
          category: 'Transfers in',
          description: 'From savings',
          date: new Date(`${isoAddDays(today, -3)}T00:00:00Z`),
          isTransfer: true,
        },
      });
      const after = await ok(await call('GET', '/cash-flow'), cashFlowResponseSchema);
      expect(after.stats.incomeCents).toBe(before.stats.incomeCents);
      expect(after.stats.closingCents).toBe(before.stats.closingCents + 400_000);
    });

    it('computes the business’s own figures and its next recurring payment', async () => {
      await seedShop();

      const flow = await ok(await call('GET', '/cash-flow'), cashFlowResponseSchema);

      expect(flow.today).toBe(today);
      expect(flow.currency).toBe('EUR');
      expect(flow.transactionCount).toBe(4 + 18);
      expect(flow.months).toHaveLength(15);
      expect(flow.stats.incomeCents).toBeGreaterThan(0);
      // The list covers the next 30 days: in a 31-day month, next month's rent on
      // the same day is 31 days away and not on it yet.
      const nextRent = isoShiftMonth(today, 1);
      const due = nextRent <= isoAddDays(today, 30);
      expect(flow.upcoming.filter((u) => u.description === 'Office rent')).toMatchObject(
        due
          ? [{ dueDate: nextRent, type: 'EXPENSE', amountCents: 100_000, certainty: 'scheduled' }]
          : [],
      );
      // Without a bank balance, the ledger starts at zero.
      expect(flow.settings.balanceCents).toBeNull();
    });

    it('is all zero for a business with no transactions', async () => {
      const flow = await ok(await call('GET', '/cash-flow'), cashFlowResponseSchema);
      expect(flow.transactionCount).toBe(0);
      expect(flow.upcoming).toEqual([]);
      expect(flow.stats.projectedCents).toBe(0);
    });

    it('is open to viewers and hidden from outsiders', async () => {
      expect((await call('GET', '/cash-flow', viewer.token)).statusCode).toBe(200);
      const res = await call('GET', '/cash-flow', outsider.token);
      expect(res.statusCode).toBe(404);
      expect(code(res)).toBe('NOT_FOUND');
    });
  });

  describe('PUT /cash-settings', () => {
    it('records today’s bank balance, which the cash flow then starts from', async () => {
      await seedShop();

      const saved = await ok(
        await call('PUT', '/cash-settings', owner.token, {
          balanceCents: 2_500_000,
          lowBalanceThresholdCents: 500_000,
        }),
        cashSettingsSchema,
      );
      expect(saved).toEqual({
        balanceCents: 2_500_000,
        balanceDate: today,
        lowBalanceThresholdCents: 500_000,
      });

      const flow = await ok(await call('GET', '/cash-flow'), cashFlowResponseSchema);
      expect(flow.stats.closingCents).toBe(2_500_000);
      expect(flow.settings).toEqual(saved);
    });

    it('records a balance from the start of the records, which the transactions carry forward', async () => {
      await seedShop();
      const firstDay = isoShiftMonth(today, -4);
      const dayBefore = isoAddDays(firstDay, -1);

      const saved = await ok(
        await call('PUT', '/cash-settings', owner.token, {
          balanceCents: 1_000_000,
          balanceDate: dayBefore,
          lowBalanceThresholdCents: null,
        }),
        cashSettingsSchema,
      );
      expect(saved).toMatchObject({ balanceCents: 1_000_000, balanceDate: dayBefore });

      const flow = await ok(await call('GET', '/cash-flow'), cashFlowResponseSchema);
      expect(flow.ledgerStart?.cents).toBe(1_000_000);
      const net = await db.transaction.findMany({ select: { type: true, amountCents: true } });
      const sum = net.reduce(
        (s, t) => s + (t.type === 'INCOME' ? t.amountCents : -t.amountCents),
        0,
      );
      expect(flow.stats.closingCents).toBe(1_000_000 + sum);
    });

    it('keeps a starting balance (no date) under history imported after it', async () => {
      // Entered before any transaction exists, as onboarding does.
      const saved = await ok(
        await call('PUT', '/cash-settings', owner.token, {
          balanceCents: 750_000,
          balanceDate: null,
          lowBalanceThresholdCents: null,
        }),
        cashSettingsSchema,
      );
      expect(saved).toEqual({
        balanceCents: 750_000,
        balanceDate: null,
        lowBalanceThresholdCents: null,
      });

      // Months of history arrive later; the start stays where the owner put it.
      await seedShop();
      const flow = await ok(await call('GET', '/cash-flow'), cashFlowResponseSchema);
      expect(flow.settings.balanceDate).toBeNull();
      expect(flow.ledgerStart?.cents).toBe(750_000);
      const net = await db.transaction.findMany({ select: { type: true, amountCents: true } });
      const sum = net.reduce(
        (s, t) => s + (t.type === 'INCOME' ? t.amountCents : -t.amountCents),
        0,
      );
      expect(flow.stats.closingCents).toBe(750_000 + sum);
    });

    it('refuses a balance dated in the future', async () => {
      const res = await call('PUT', '/cash-settings', owner.token, {
        balanceCents: 1_000,
        balanceDate: isoAddDays(today, 1),
        lowBalanceThresholdCents: null,
      });
      expect(res.statusCode).toBe(400);
      expect(code(res)).toBe('VALIDATION_ERROR');
    });

    it('forgets the balance when sent null', async () => {
      await call('PUT', '/cash-settings', owner.token, {
        balanceCents: 1_000,
        lowBalanceThresholdCents: null,
      });
      await call('PUT', '/cash-settings', owner.token, {
        balanceCents: null,
        lowBalanceThresholdCents: null,
      });
      expect(await db.business.findUniqueOrThrow({ where: { id: business.id } })).toMatchObject({
        cashBalanceCents: null,
        cashBalanceDate: null,
      });
    });

    it('refuses viewers, and keeps a negative threshold for an overdraft', async () => {
      const body = { balanceCents: 1_000, lowBalanceThresholdCents: null };
      const asViewer = await call('PUT', '/cash-settings', viewer.token, body);
      expect(asViewer.statusCode).toBe(403);
      expect(code(asViewer)).toBe('FORBIDDEN');

      const overdraft = await call('PUT', '/cash-settings', owner.token, {
        balanceCents: -50_000,
        lowBalanceThresholdCents: -200_000,
      });
      expect(overdraft.statusCode, overdraft.body).toBe(200);
      expect(overdraft.json()).toMatchObject({ lowBalanceThresholdCents: -200_000 });

      const huge = await call('PUT', '/cash-settings', owner.token, {
        balanceCents: 1_000,
        lowBalanceThresholdCents: -Number.MAX_SAFE_INTEGER,
      });
      expect(huge.statusCode).toBe(400);
    });
  });

  describe('forecast methods', () => {
    /** A supply bought every few days, besides the shop's rent and sales. */
    async function seedSupplies() {
      await seedShop();
      await db.transaction.createMany({
        data: [0, 3, 6, 9, 12, 15].map((d) => ({
          businessId: business.id,
          type: 'EXPENSE' as const,
          amountCents: 9_000,
          category: 'Packaging',
          description: 'Boxes',
          date: new Date(`${isoAddDays(today, -d)}T00:00:00Z`),
        })),
      });
    }
    const packaging = { type: 'EXPENSE', category: 'packaging' };

    it('lists the categories it spreads, by their 90-day rate until told otherwise', async () => {
      await seedSupplies();
      const res = await ok(await call('GET', '/forecast-methods'), forecastMethodsResponseSchema);
      expect(res.currency).toBe('EUR');
      expect(res.categories.map((c) => [c.type, c.category, c.method])).toEqual([
        ['INCOME', 'Sales', 'average'],
        ['EXPENSE', 'Packaging', 'average'],
      ]);
    });

    it('projects a fixed amount once set, and forgets it back on the average', async () => {
      await seedSupplies();
      const before = await ok(await call('GET', '/cash-flow'), cashFlowResponseSchema);
      const set = await ok(
        await call('PUT', '/forecast-methods', owner.token, {
          ...packaging,
          method: 'fixed',
          value: 0,
        }),
        forecastMethodsResponseSchema,
      );
      expect(set.categories.find((c) => c.category === 'Packaging')).toMatchObject({
        method: 'fixed',
        value: 0,
        nextDaysCents: 0,
      });
      const after = await ok(await call('GET', '/cash-flow'), cashFlowResponseSchema);
      expect(after.stats.projectedCents).toBeGreaterThan(before.stats.projectedCents);

      await ok(
        await call('PUT', '/forecast-methods', owner.token, {
          ...packaging,
          method: 'average',
          value: null,
        }),
        forecastMethodsResponseSchema,
      );
      expect(await db.categoryForecast.count()).toBe(0);
      const back = await ok(await call('GET', '/cash-flow'), cashFlowResponseSchema);
      expect(back.stats.projectedCents).toBe(before.stats.projectedCents);
    });

    it('refuses a method that does not fit, and changes from viewers', async () => {
      await seedSupplies();
      const income = await call('PUT', '/forecast-methods', owner.token, {
        type: 'INCOME',
        category: 'Sales',
        method: 'revenueShare',
        value: 500,
      });
      expect(income.statusCode).toBe(400);
      const viewing = await call('PUT', '/forecast-methods', viewer.token, {
        ...packaging,
        method: 'fixed',
        value: 1_000,
      });
      expect(viewing.statusCode).toBe(403);
      expect((await call('GET', '/forecast-methods', viewer.token)).statusCode).toBe(200);
      expect((await call('GET', '/forecast-methods', outsider.token)).statusCode).toBe(404);
    });
  });

  describe('budgets', () => {
    it('saves limits and compares this month’s spending with them', async () => {
      await seedShop();
      const put = await call('PUT', '/budgets', owner.token, {
        limits: [
          { category: ' rent ', limitCents: 120_000 },
          { category: 'Marketing', limitCents: 30_000 },
        ],
      });
      expect(put.statusCode, put.body).toBe(200);

      const month = await ok(
        await call('GET', `/budgets?month=${isoShiftMonth(today, -1).slice(0, 7)}`),
        budgetMonthResponseSchema,
      );
      expect(month.isCurrent).toBe(false);
      expect(month.lines.find((l) => l.category === 'rent')).toMatchObject({
        limitCents: 120_000,
        spentCents: 100_000,
      });
      expect(month.totalLimitCents).toBe(150_000);
      // The editor lists the budgeted categories and those with spending.
      expect(month.categories.map((c) => c.category).sort()).toEqual(['Marketing', 'rent']);
    });

    it('replaces every limit on each save', async () => {
      await call('PUT', '/budgets', owner.token, { limits: [{ category: 'Rent', limitCents: 1 }] });
      await call('PUT', '/budgets', owner.token, { limits: [{ category: 'Ads', limitCents: 2 }] });
      expect(await db.budget.findMany({ select: { category: true } })).toEqual([
        { category: 'Ads' },
      ]);
    });

    it('recommends a budget from the history, for viewers too', async () => {
      await seedShop();
      // Spending in the four months before this one, for the median.
      await db.transaction.createMany({
        data: [-4, -3, -2, -1].map((m) => ({
          businessId: business.id,
          type: 'EXPENSE' as const,
          amountCents: 20_000,
          category: 'Ads',
          description: `Campaign ${m}`,
          date: new Date(`${isoShiftMonth(today, m).slice(0, 8)}10T00:00:00Z`),
        })),
      });

      const plan = await ok(
        await call('GET', '/budgets/recommendation?goal=save-10', viewer.token),
        budgetRecommendationSchema,
      );
      expect(plan.goal).toBe('save-10');
      expect(plan.lines.find((l) => l.category === 'Rent')).toMatchObject({
        limitCents: 100_000,
        fixed: true,
      });
      expect(plan.lines.map((l) => l.category)).toContain('Ads');
      expect(plan.targetCents).toBe(Math.round(plan.expectedIncomeCents * 0.9));

      expect((await call('GET', '/budgets/recommendation?goal=save-50')).statusCode).toBe(400);
    });

    it('refuses the same category twice, a future month, and viewers', async () => {
      const twice = await call('PUT', '/budgets', owner.token, {
        limits: [
          { category: 'Rent', limitCents: 1 },
          { category: 'RENT', limitCents: 2 },
        ],
      });
      expect(twice.statusCode).toBe(400);

      const future = await call('GET', `/budgets?month=${isoShiftMonth(today, 1).slice(0, 7)}`);
      expect(future.statusCode).toBe(400);

      const asViewer = await call('PUT', '/budgets', viewer.token, { limits: [] });
      expect(asViewer.statusCode).toBe(403);
      expect((await call('GET', '/budgets', viewer.token)).statusCode).toBe(200);
    });
  });

  describe('simulations', () => {
    it('offers presets built from the business’s figures and runs a rule from the query string', async () => {
      await seedShop();
      const { presets } = await ok(
        await call('GET', '/simulations'),
        scenarioPresetsResponseSchema,
      );
      // Built from its own figures: a second commitment the size of its rent.
      expect(presets).toContainEqual({
        id: 'new-monthly-cost',
        rule: { monthlyCostCents: 100_000 },
        basis: { category: 'Rent' },
      });

      const run = await ok(
        await call('GET', '/simulations/run?monthlyCostCents=100000', viewer.token),
        simulationResponseSchema,
      );
      expect(run.scenarioEndCents).toBeLessThan(run.baselineEndCents);
      expect(run.months).toHaveLength(3);
    });

    it('refuses a half-described rule', async () => {
      const res = await call('GET', '/simulations/run?category=Rent');
      expect(res.statusCode).toBe(400);
      expect(code(res)).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /reports', () => {
    it('reports the year by category, with the years that have data', async () => {
      await seedShop();
      const year = Number(today.slice(0, 4));
      const report = await ok(await call('GET', `/reports?year=${year}`), reportResponseSchema);

      expect(report.year).toBe(year);
      expect(report.asOf).toBe(today);
      expect(report.months).toHaveLength(12);
      expect(report.rows.map((r) => r.category)).toEqual(expect.arrayContaining(['Sales']));
      expect(report.years[0]).toBe(year);
      expect((await call('GET', `/reports?year=${year + 1}`)).statusCode).toBe(400);
    });
  });

  describe('GET /alerts', () => {
    it('warns when this month’s spending passes a budget', async () => {
      await db.transaction.create({
        data: {
          businessId: business.id,
          type: 'EXPENSE',
          amountCents: 9_000,
          category: 'Ads',
          description: 'Campaign',
          date: new Date(`${today}T00:00:00Z`),
        },
      });
      await call('PUT', '/budgets', owner.token, {
        limits: [{ category: 'ads', limitCents: 5_000 }],
      });

      const { alerts } = await ok(await call('GET', '/alerts', viewer.token), alertsResponseSchema);
      expect(alerts).toEqual([
        { kind: 'over-budget', category: 'ads', spentCents: 9_000, limitCents: 5_000 },
      ]);
    });
  });

  describe('VAT threshold', () => {
    const year = Number(today.slice(0, 4));
    const threshold = vatThresholdFor(year)!;
    const vatBody = (body: object = {}) => ({
      registered: false,
      opening: null,
      categories: [],
      ...body,
    });

    async function sale(amountCents: number, date = today, category = 'Sales') {
      await db.transaction.create({
        data: {
          businessId: business.id,
          type: 'INCOME',
          amountCents,
          category,
          description: 'Order',
          date: new Date(`${date}T00:00:00Z`),
        },
      });
    }

    it("shows how much of the threshold this year's sales have used", async () => {
      await seedShop();
      const rows = await db.transaction.findMany({
        where: { businessId: business.id, type: 'INCOME' },
      });
      const thisYear = rows
        .filter((r) => r.date.toISOString().slice(0, 4) === String(year))
        .reduce((sum, r) => sum + r.amountCents, 0);
      const flow = await ok(await call('GET', '/cash-flow'), cashFlowResponseSchema);
      expect(flow.vatRegistered).toBe(false);
      expect(flow.vat).toMatchObject({ year, thresholdCents: threshold, countedCents: thisYear });
    });

    it('turns the tracker off for a business registered for VAT', async () => {
      await seedShop();
      const saved = await ok(
        await call('PUT', '/vat-settings', owner.token, vatBody({ registered: true })),
        vatSettingsSchema,
      );
      expect(saved).toEqual({ registered: true, opening: null, categories: [] });
      const flow = await ok(await call('GET', '/cash-flow'), cashFlowResponseSchema);
      expect(flow.vatRegistered).toBe(true);
      expect(flow.vat).toBeNull();
    });

    it("saves a choice under the category's key and only when it differs from the default", async () => {
      await sale(100_000);
      const saved = await ok(
        await call(
          'PUT',
          '/vat-settings',
          owner.token,
          vatBody({
            categories: [
              { category: ' sales ', counted: false },
              { category: 'Loan', counted: false },
            ],
          }),
        ),
        vatSettingsSchema,
      );
      expect(saved.categories).toEqual([{ category: 'sales', counted: false }]);
      const flow = await ok(await call('GET', '/cash-flow'), cashFlowResponseSchema);
      expect(flow.vat?.countedCents).toBe(0);

      await call(
        'PUT',
        '/vat-settings',
        owner.token,
        vatBody({ categories: [{ category: 'Sales', counted: true }] }),
      );
      expect(await db.vatCategory.count()).toBe(0);
    });

    it('adds the opening figure for its year', async () => {
      await sale(100_000);
      await call(
        'PUT',
        '/vat-settings',
        owner.token,
        vatBody({ opening: { year, cents: 123_400 } }),
      );
      const flow = await ok(await call('GET', '/cash-flow'), cashFlowResponseSchema);
      expect(flow.vat).toMatchObject({ openingCents: 123_400, countedCents: 223_400 });
      // Sent whatever the tracker shows, so the settings dialog can keep it while registered.
      expect(flow.vatOpening).toEqual({ year, cents: 123_400 });
      await call('PUT', '/vat-settings', owner.token, {
        ...vatBody({ opening: { year, cents: 123_400 } }),
        registered: true,
      });
      const registered = await ok(await call('GET', '/cash-flow'), cashFlowResponseSchema);
      expect(registered).toMatchObject({ vat: null, vatOpening: { year, cents: 123_400 } });
    });

    it('refuses VAT settings from a viewer and from another business', async () => {
      const asViewer = await call('PUT', '/vat-settings', viewer.token, vatBody());
      expect(asViewer.statusCode).toBe(403);
      expect(code(asViewer)).toBe('FORBIDDEN');
      const asOutsider = await call('PUT', '/vat-settings', outsider.token, vatBody());
      expect(asOutsider.statusCode).toBe(404);
    });

    it('refuses an opening figure without a year', async () => {
      const res = await call(
        'PUT',
        '/vat-settings',
        owner.token,
        vatBody({ opening: { cents: 1 } }),
      );
      expect(res.statusCode).toBe(400);
      expect(code(res)).toBe('VALIDATION_ERROR');
    });

    it('warns in the alerts once 90% is used', async () => {
      await sale(Math.round(threshold * 0.95));
      const { alerts } = await ok(await call('GET', '/alerts'), alertsResponseSchema);
      const vat = alerts.find((a) => a.kind === 'vat-threshold');
      expect(vat).toBeDefined();
      expect(['90', 'forecast', 'maybe-crossed']).toContain(
        vat!.kind === 'vat-threshold' && vat!.level,
      );
    });

    it('removes VAT choices with the business', async () => {
      await sale(100_000);
      await call(
        'PUT',
        '/vat-settings',
        owner.token,
        vatBody({ categories: [{ category: 'Sales', counted: false }] }),
      );
      await db.business.delete({ where: { id: business.id } });
      expect(await db.vatCategory.count()).toBe(0);
    });
  });

  it('removes the budgets with the business', async () => {
    await call('PUT', '/budgets', owner.token, { limits: [{ category: 'Rent', limitCents: 1 }] });
    await db.business.delete({ where: { id: business.id } });
    expect(await db.budget.count()).toBe(0);
  });
});
