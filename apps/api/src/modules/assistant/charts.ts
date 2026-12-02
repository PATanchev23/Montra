import {
  assistantChartSchema,
  DEFAULT_TIMEZONE,
  isoAddDays,
  scenarioRuleSchema,
  todayIn,
  transactionTypeSchema,
  type AssistantChart,
  type ScenarioRule,
} from '@montra/shared';
import { z } from 'zod';
import { getBudgets, getCashFlow, runSimulation } from '../finance/service';
import { toDbDate } from '../transactions/service';
import type { FunctionTool } from './model';
import type { ToolContext } from './tools';

/*
 * Charts in Ask Montra's answers. The model picks the chart and names it;
 * every figure on it comes from the same services as the pages, so a chart
 * can only ever show the business's own numbers. The model is told back what
 * the chart shows (in currency units) so its words match the picture.
 */

/** Weeks of history shown before a forecast, so the line starts from something familiar. */
const HISTORY_WEEKS = 8;
/** Categories named on a breakdown; the rest are summed as "other". */
const TOP_CATEGORIES = 6;
/** The longest period a breakdown covers. */
const MAX_RANGE_DAYS = 366;

const units = (cents: number) => cents / 100;
const cents = (amount: number) => Math.round(amount * 100);

const nullable = (type: string, extra: Record<string, unknown> = {}) => ({
  type: [type, 'null'],
  ...extra,
});

export const CHART_TOOL: FunctionTool = {
  type: 'function',
  name: 'show_chart',
  description: [
    'Shows the reader a chart drawn from Montra’s own figures, below your answer. Use it when the reader asks to see, show, plot, chart, visualise or forecast something, or when a picture makes the answer clearer.',
    'kinds: balance_forecast = the balance over recent weeks and the next 90 days (give what-if fields to compare a change against the current plan);',
    'money_in_out = income and expenses per month, the last `months` months then a 3-month forecast;',
    'spending_by_category = where money went (EXPENSE) or came from (INCOME) between `from` and `to` (leave both null for the last 30 days, as the dashboard shows them);',
    'budgets = a month’s budgets, spent against each limit.',
    'Fields a kind does not use must be null. The result tells you what the chart shows; mention its key point briefly instead of repeating every number.',
  ].join(' '),
  parameters: {
    type: 'object',
    properties: {
      kind: {
        type: 'string',
        enum: ['balance_forecast', 'money_in_out', 'spending_by_category', 'budgets'],
      },
      title: {
        type: 'string',
        description: 'A short title, in the same language as your answer.',
      },
      months: nullable('integer', {
        description: 'money_in_out: past months, 1 to 12 (6 if null).',
      }),
      type: {
        type: ['string', 'null'],
        enum: ['INCOME', 'EXPENSE', null],
        description: 'spending_by_category: EXPENSE (default) or INCOME.',
      },
      from: nullable('string', { description: 'spending_by_category: first day, YYYY-MM-DD.' }),
      to: nullable('string', { description: 'spending_by_category: last day, YYYY-MM-DD.' }),
      month: nullable('string', { description: 'budgets: YYYY-MM, this month if null.' }),
      incomeChangePct: nullable('integer', { description: 'balance_forecast what-if.' }),
      expenseChangePct: nullable('integer', { description: 'balance_forecast what-if.' }),
      category: nullable('string', {
        description: 'balance_forecast what-if, with categoryChangePct.',
      }),
      categoryChangePct: nullable('integer', { description: 'balance_forecast what-if.' }),
      monthlyCost: nullable('number', {
        description: 'balance_forecast what-if: a new monthly cost, in currency units.',
      }),
      oneOffType: {
        type: ['string', 'null'],
        enum: ['INCOME', 'EXPENSE', null],
        description: 'balance_forecast what-if: a single payment in or out.',
      },
      oneOffAmount: nullable('number', { description: 'In currency units.' }),
      oneOffDate: nullable('string', { description: 'YYYY-MM-DD' }),
    },
    required: [
      'kind',
      'title',
      'months',
      'type',
      'from',
      'to',
      'month',
      'incomeChangePct',
      'expenseChangePct',
      'category',
      'categoryChangePct',
      'monthlyCost',
      'oneOffType',
      'oneOffAmount',
      'oneOffDate',
    ],
    additionalProperties: false,
  },
  strict: true,
};

type Args = Record<string, unknown>;
export type ChartOutcome = { output: unknown; chart?: AssistantChart };

const fail = (error: string): ChartOutcome => ({ output: { error } });
const isDate = (value: unknown): value is string =>
  typeof value === 'string' && z.iso.date().safeParse(value).success;

/** The what-if fields, or none when the model gave no change. */
function ruleOf(args: Args): ScenarioRule | null {
  const rule: ScenarioRule = {};
  if (typeof args.incomeChangePct === 'number') rule.incomeChangePct = args.incomeChangePct;
  if (typeof args.expenseChangePct === 'number') rule.expenseChangePct = args.expenseChangePct;
  if (typeof args.category === 'string') rule.category = args.category;
  if (typeof args.categoryChangePct === 'number') rule.categoryChangePct = args.categoryChangePct;
  if (typeof args.monthlyCost === 'number') rule.monthlyCostCents = cents(args.monthlyCost);
  if (args.oneOffType === 'INCOME' || args.oneOffType === 'EXPENSE')
    rule.oneOffType = args.oneOffType;
  if (typeof args.oneOffAmount === 'number') rule.oneOffCents = cents(args.oneOffAmount);
  if (typeof args.oneOffDate === 'string') rule.oneOffDate = args.oneOffDate;
  return Object.keys(rule).length > 0 ? rule : null;
}

async function balanceChart(ctx: ToolContext, title: string, args: Args): Promise<ChartOutcome> {
  const rule = ruleOf(args);
  const cashFlow = await getCashFlow(ctx.db, ctx.businessId, ctx.now);
  const thresholdCents = cashFlow.settings.lowBalanceThresholdCents;

  if (!rule) {
    const past = cashFlow.balance.filter((p) => !p.projected).slice(-HISTORY_WEEKS);
    const ahead = cashFlow.balance.filter((p) => p.projected);
    const points = [...past, ...ahead].map((p) => ({
      date: p.date,
      cents: p.balanceCents,
      projected: p.projected,
    }));
    return {
      chart: { kind: 'balance', title, points, scenario: null, thresholdCents },
      output: {
        shows: 'balance forecast',
        today: units(cashFlow.stats.closingCents),
        in90Days: units(cashFlow.stats.projectedCents),
        lowest: { amount: units(cashFlow.stats.lowestCents), date: cashFlow.stats.lowestDate },
        warningLevel: thresholdCents === null ? null : units(thresholdCents),
      },
    };
  }

  const parsed = scenarioRuleSchema.safeParse(rule);
  if (!parsed.success) return fail(parsed.error.issues.map((i) => i.message).join('; '));
  const s = await runSimulation(ctx.db, ctx.businessId, parsed.data, ctx.now);
  return {
    chart: {
      kind: 'balance',
      title,
      points: s.baseline.map((p) => ({ date: p.date, cents: p.balanceCents, projected: true })),
      scenario: s.projection.map((p) => ({ date: p.date, cents: p.balanceCents })),
      thresholdCents,
    },
    output: {
      shows: 'balance forecast, current plan against the what-if',
      in90Days: { currentPlan: units(s.baselineEndCents), withChange: units(s.scenarioEndCents) },
      lowest: {
        currentPlan: units(s.baselineLowCents),
        withChange: units(s.scenarioLowCents),
        withChangeOn: s.scenarioLowDate,
      },
    },
  };
}

async function flowChart(ctx: ToolContext, title: string, args: Args): Promise<ChartOutcome> {
  const count = Math.min(12, Math.max(1, typeof args.months === 'number' ? args.months : 6));
  const cashFlow = await getCashFlow(ctx.db, ctx.businessId, ctx.now);
  const past = cashFlow.months.filter((m) => !m.projected).slice(-count);
  const ahead = cashFlow.months.filter((m) => m.projected);
  const months = [...past, ...ahead].map((m) => ({
    month: m.month,
    incomeCents: Math.max(0, m.incomeCents),
    expenseCents: Math.max(0, m.expenseCents),
    projected: m.projected,
  }));
  return {
    chart: { kind: 'flow', title, months },
    output: {
      shows: 'money in and out per month (projected months are forecasts)',
      months: months.map((m) => ({
        month: m.month,
        income: units(m.incomeCents),
        expenses: units(m.expenseCents),
        projected: m.projected,
      })),
    },
  };
}

async function categoryChart(ctx: ToolContext, title: string, args: Args): Promise<ChartOutcome> {
  const type = transactionTypeSchema.safeParse(args.type ?? 'EXPENSE');
  if (!type.success) return fail('type must be INCOME or EXPENSE.');
  const business = await ctx.db.business.findUniqueOrThrow({
    where: { id: ctx.businessId },
    select: { timezone: true },
  });
  let today: string;
  try {
    today = todayIn(business.timezone, ctx.now);
  } catch {
    today = todayIn(DEFAULT_TIMEZONE, ctx.now);
  }
  const to = isDate(args.to) ? args.to : today;
  const from = isDate(args.from) ? args.from : isoAddDays(to, -29);
  if (from > to) return fail('`from` must not be after `to`.');
  if (isoAddDays(from, MAX_RANGE_DAYS) < to) return fail(`Cover at most ${MAX_RANGE_DAYS} days.`);

  const groups = await ctx.db.transaction.groupBy({
    by: ['category'],
    where: {
      businessId: ctx.businessId,
      type: type.data,
      date: { gte: toDbDate(from), lte: toDbDate(to) },
    },
    _sum: { amountCents: true },
  });
  // Spellings that differ only in case are one category, under the largest one's name.
  const merged = new Map<string, { category: string; cents: number; top: number }>();
  for (const g of groups) {
    const amount = g._sum.amountCents ?? 0;
    const key = g.category.toLocaleLowerCase('en');
    const entry = merged.get(key);
    if (!entry) merged.set(key, { category: g.category, cents: amount, top: amount });
    else {
      entry.cents += amount;
      if (amount > entry.top) Object.assign(entry, { category: g.category, top: amount });
    }
  }
  const ranked = [...merged.values()].sort((a, b) => b.cents - a.cents);
  const items = ranked.slice(0, TOP_CATEGORIES).map(({ category, cents }) => ({ category, cents }));
  const otherCents = ranked.slice(TOP_CATEGORIES).reduce((sum, c) => sum + c.cents, 0);
  return {
    chart: { kind: 'categories', title, type: type.data, from, to, items, otherCents },
    output: {
      shows: `${type.data === 'EXPENSE' ? 'spending' : 'income'} by category, ${from} to ${to}`,
      total: units(ranked.reduce((sum, c) => sum + c.cents, 0)),
      categories: items.map((i) => ({ category: i.category, amount: units(i.cents) })),
      otherCategories: units(otherCents),
    },
  };
}

async function budgetChart(ctx: ToolContext, title: string, args: Args): Promise<ChartOutcome> {
  const month = typeof args.month === 'string' ? args.month : undefined;
  if (month !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return fail('Give the month as YYYY-MM.');
  }
  const b = await getBudgets(ctx.db, ctx.businessId, month, ctx.now);
  if (b.lines.length === 0) {
    return fail('This business has no budgets yet, so there is nothing to chart.');
  }
  // Closest to (or over) its limit first.
  const lines = [...b.lines]
    .sort((x, y) => y.spentCents / y.limitCents - x.spentCents / x.limitCents)
    .slice(0, 12)
    .map((l) => ({
      category: l.category,
      spentCents: l.spentCents,
      limitCents: l.limitCents,
      paceCents: l.paceCents,
    }));
  return {
    chart: { kind: 'budgets', title, month: b.month, isCurrent: b.isCurrent, lines },
    output: {
      shows: `budgets for ${b.month}`,
      lines: lines.map((l) => ({
        category: l.category,
        spent: units(l.spentCents),
        limit: units(l.limitCents),
      })),
    },
  };
}

/** Builds the chart the model asked for, checked against the shared contract before it is sent. */
export async function buildChart(ctx: ToolContext, args: Args): Promise<ChartOutcome> {
  const title = typeof args.title === 'string' ? args.title.trim().slice(0, 80) : '';
  if (!title) return fail('Give the chart a short title.');
  const outcome =
    args.kind === 'balance_forecast'
      ? await balanceChart(ctx, title, args)
      : args.kind === 'money_in_out'
        ? await flowChart(ctx, title, args)
        : args.kind === 'spending_by_category'
          ? await categoryChart(ctx, title, args)
          : args.kind === 'budgets'
            ? await budgetChart(ctx, title, args)
            : fail('Unknown chart kind.');
  if (!outcome.chart) return outcome;
  const checked = assistantChartSchema.safeParse(outcome.chart);
  if (!checked.success) return fail('That chart could not be drawn.');
  return { output: outcome.output, chart: checked.data };
}
