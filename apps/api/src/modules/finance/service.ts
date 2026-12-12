import {
  buildAlerts,
  buildBudgetMonth,
  buildCashFlow,
  buildForecastMethods,
  buildReport,
  categoryKey,
  lowBalanceAhead,
  currencySchema,
  DEFAULT_TIMEZONE,
  Ledger,
  recommendBudget,
  scenarioPresets,
  simulate,
  todayIn,
  type AlertsResponse,
  type BudgetGoal,
  type BudgetRecommendation,
  type BudgetLimit,
  type BudgetLimitsResponse,
  type BudgetMonthResponse,
  type CashFlowResponse,
  type CashSettings,
  type CashSettingsRequest,
  type CategoryMethod,
  type Currency,
  type ForecastMethod,
  type ForecastMethodsResponse,
  type ReportResponse,
  type ScenarioPresetsResponse,
  type ScenarioRule,
  type SimulationResponse,
  type UpdateBudgetsRequest,
  type UpdateForecastMethodRequest,
} from '@montra/shared';
import type { Db } from '../../db';
import type { ForecastMethod as DbForecastMethod } from '../../generated/prisma/client';
import { AppError } from '../../lib/app-error';
import { fromDbDate, toDbDate } from '../transactions/service';

/*
 * Cash flow, budgets, simulations, reports and alerts. Each request loads the
 * business's ledger once and hands it to the shared forecasting engine
 * (packages/shared/src/forecast.ts), which does all the maths.
 */

function today(timeZone: string, now: Date): string {
  try {
    return todayIn(timeZone, now);
  } catch {
    // Time zones are validated when set; this guards against one later dropped from the runtime.
    return todayIn(DEFAULT_TIMEZONE, now);
  }
}

interface Loaded {
  ledger: Ledger;
  currency: Currency;
  /** What the business sells, as answered in onboarding. */
  industry: string | null;
}

const METHOD_TO_DB: Record<Exclude<ForecastMethod, 'average'>, DbForecastMethod> = {
  lastYear: 'LAST_YEAR',
  revenueShare: 'REVENUE_SHARE',
  fixed: 'FIXED',
};
const METHOD_FROM_DB: Record<DbForecastMethod, ForecastMethod> = {
  LAST_YEAR: 'lastYear',
  REVENUE_SHARE: 'revenueShare',
  FIXED: 'fixed',
};

async function loadLedger(db: Db, businessId: string, now: Date): Promise<Loaded> {
  const [business, rows, methods] = await db.$transaction([
    db.business.findUniqueOrThrow({
      where: { id: businessId },
      select: {
        currency: true,
        timezone: true,
        cashBalanceCents: true,
        cashBalanceDate: true,
        lowBalanceThresholdCents: true,
        industry: true,
      },
    }),
    db.transaction.findMany({
      where: { businessId },
      select: {
        date: true,
        type: true,
        amountCents: true,
        category: true,
        description: true,
        isTransfer: true,
      },
    }),
    db.categoryForecast.findMany({
      where: { businessId },
      select: { type: true, category: true, method: true, value: true },
    }),
  ]);
  const settings: CashSettings = {
    balanceCents: business.cashBalanceCents,
    balanceDate: business.cashBalanceDate ? fromDbDate(business.cashBalanceDate) : null,
    lowBalanceThresholdCents: business.lowBalanceThresholdCents,
  };
  const entries = rows.map(({ isTransfer, ...row }) => ({
    ...row,
    date: fromDbDate(row.date),
    transfer: isTransfer,
  }));
  return {
    ledger: new Ledger(
      entries,
      today(business.timezone, now),
      settings,
      methods.map((m): CategoryMethod => ({ ...m, method: METHOD_FROM_DB[m.method] })),
    ),
    currency: currencySchema.parse(business.currency),
    industry: business.industry,
  };
}

async function loadLimits(db: Db, businessId: string): Promise<BudgetLimit[]> {
  return db.budget.findMany({
    where: { businessId },
    orderBy: { category: 'asc' },
    select: { category: true, limitCents: true },
  });
}

export async function getCashFlow(
  db: Db,
  businessId: string,
  now = new Date(),
): Promise<CashFlowResponse> {
  const { ledger, currency } = await loadLedger(db, businessId, now);
  return { currency, ...buildCashFlow(ledger) };
}

/**
 * The balance is recorded as of the day given, or today where the business is
 * when no day is given. A null day records the starting balance, before the
 * first transaction.
 */
export async function updateCashSettings(
  db: Db,
  businessId: string,
  input: CashSettingsRequest,
  now = new Date(),
): Promise<CashSettings> {
  const { timezone } = await db.business.findUniqueOrThrow({
    where: { id: businessId },
    select: { timezone: true },
  });
  const current = today(timezone, now);
  if (typeof input.balanceDate === 'string' && input.balanceDate > current) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Choose today or an earlier date.');
  }
  const date =
    input.balanceCents === null || input.balanceDate === null
      ? null
      : (input.balanceDate ?? current);
  await db.business.update({
    where: { id: businessId },
    data: {
      cashBalanceCents: input.balanceCents,
      cashBalanceDate: date === null ? null : toDbDate(date),
      lowBalanceThresholdCents: input.lowBalanceThresholdCents,
    },
  });
  return {
    balanceCents: input.balanceCents,
    balanceDate: date,
    lowBalanceThresholdCents: input.lowBalanceThresholdCents,
  };
}

export async function getBudgets(
  db: Db,
  businessId: string,
  month: string | undefined,
  now = new Date(),
): Promise<BudgetMonthResponse> {
  const [{ ledger, currency }, limits] = await Promise.all([
    loadLedger(db, businessId, now),
    loadLimits(db, businessId),
  ]);
  const current = ledger.today.slice(0, 7);
  if (month !== undefined && month > current) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Choose this month or an earlier one.');
  }
  return { currency, ...buildBudgetMonth(ledger, limits, month ?? current) };
}

/**
 * What notifications watch, from one read of the books: this month's budget
 * lines, the payments and payouts ahead, and the first day the balance is
 * forecast under the warning level (apps/api src/modules/push).
 */
export async function getWatchlist(db: Db, businessId: string, now = new Date()) {
  const [{ ledger, currency }, limits] = await Promise.all([
    loadLedger(db, businessId, now),
    loadLimits(db, businessId),
  ]);
  const cashFlow = buildCashFlow(ledger);
  return {
    today: ledger.today,
    currency,
    lines: buildBudgetMonth(ledger, limits, ledger.today.slice(0, 7)).lines,
    upcoming: cashFlow.upcoming,
    payouts: cashFlow.payouts,
    lowBalance: lowBalanceAhead(ledger),
  };
}

export async function getBudgetRecommendation(
  db: Db,
  businessId: string,
  goal: BudgetGoal,
  now = new Date(),
): Promise<BudgetRecommendation> {
  const { ledger, currency } = await loadLedger(db, businessId, now);
  return { currency, ...recommendBudget(ledger, goal) };
}

/** Replaces every limit at once, as the editor saves them. */
export async function replaceBudgets(
  db: Db,
  businessId: string,
  { limits }: UpdateBudgetsRequest,
): Promise<BudgetLimitsResponse> {
  await db.$transaction([
    db.budget.deleteMany({ where: { businessId } }),
    db.budget.createMany({
      data: limits.map(({ category, limitCents }) => ({
        businessId,
        categoryKey: categoryKey(category),
        category: category.trim(),
        limitCents,
      })),
    }),
  ]);
  return { limits: await loadLimits(db, businessId) };
}

export async function getScenarioPresets(
  db: Db,
  businessId: string,
  now = new Date(),
): Promise<ScenarioPresetsResponse> {
  const { ledger, industry } = await loadLedger(db, businessId, now);
  return scenarioPresets(ledger, { industry });
}

export async function runSimulation(
  db: Db,
  businessId: string,
  rule: ScenarioRule,
  now = new Date(),
): Promise<SimulationResponse> {
  const { ledger, currency } = await loadLedger(db, businessId, now);
  return { currency, ...simulate(ledger, rule) };
}

export async function getReport(
  db: Db,
  businessId: string,
  year: number | undefined,
  now = new Date(),
): Promise<ReportResponse> {
  const { ledger, currency } = await loadLedger(db, businessId, now);
  const current = Number(ledger.today.slice(0, 4));
  if (year !== undefined && year > current) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Choose this year or an earlier one.');
  }
  return { currency, ...buildReport(ledger, year ?? current) };
}

export async function getAlerts(
  db: Db,
  businessId: string,
  now = new Date(),
): Promise<AlertsResponse> {
  const [{ ledger }, limits] = await Promise.all([
    loadLedger(db, businessId, now),
    loadLimits(db, businessId),
  ]);
  return { today: ledger.today, alerts: buildAlerts(ledger, limits) };
}

/** Every category the forecast spreads, with its method and what its history suggests. */
export async function getForecastMethods(
  db: Db,
  businessId: string,
  now = new Date(),
): Promise<ForecastMethodsResponse> {
  const { ledger, currency } = await loadLedger(db, businessId, now);
  return { currency, categories: buildForecastMethods(ledger) };
}

/** Sets one category's method; the 90-day average is the default, so it removes the row. */
export async function updateForecastMethod(
  db: Db,
  businessId: string,
  { type, category, method, value }: UpdateForecastMethodRequest,
  now = new Date(),
): Promise<ForecastMethodsResponse> {
  const key = { businessId, type, categoryKey: categoryKey(category) };
  if (method === 'average') {
    await db.categoryForecast.deleteMany({ where: key });
  } else {
    const data = { category: category.trim(), method: METHOD_TO_DB[method], value };
    await db.categoryForecast.upsert({
      where: { businessId_type_categoryKey: key },
      create: { ...key, ...data },
      update: data,
    });
  }
  return getForecastMethods(db, businessId, now);
}
