import {
  assistantActionSchema,
  BUDGET_GOALS,
  scenarioRuleSchema,
  TRANSACTION_PAGE_SIZE_MAX,
  transactionListQuerySchema,
  type AssistantAction,
  type AssistantChart,
  type AssistantStep,
  type ScenarioRule,
} from '@montra/shared';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError } from '../../lib/app-error';
import {
  getBudgetRecommendation,
  getBudgets,
  getCashFlow,
  getReport,
  runSimulation,
} from '../finance/service';
import { getTransaction, listTransactions } from '../transactions/service';
import { buildChart, CHART_TOOL, settleOneOff, whatIfFigures } from './charts';
import type { FunctionTool } from './model';

/*
 * What the model may do. Reading tools run here, on the business the caller
 * was authorised for, through the same services as the pages. Proposing
 * tools change nothing: they check a change with the rules of the endpoint
 * that would make it and hand it to the reader, who applies or dismisses it.
 *
 * Amounts cross to the model in currency units (12.5 is €12.50), never in
 * cents, so a figure cannot come back a hundred times too large.
 */

export interface ToolContext {
  db: Db;
  businessId: string;
  now: Date;
}

/** Cents to currency units, as the model reads amounts. */
export const units = (cents: number) => cents / 100;
const cents = (amount: number) => Math.round(amount * 100);

// ── JSON Schema pieces (strict mode: every field required, null for "not given") ──

const nullable = (type: string, extra: Record<string, unknown> = {}) => ({
  type: [type, 'null'],
  ...extra,
});
const date = (description: string) =>
  nullable('string', { description: `${description} (YYYY-MM-DD)` });
const object = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const fn = (
  name: string,
  description: string,
  properties: Record<string, unknown>,
): FunctionTool => ({
  type: 'function',
  name,
  description,
  parameters: object(properties),
  strict: true,
});
const typeEnum = (description: string) => ({
  type: ['string', 'null'],
  enum: ['INCOME', 'EXPENSE', null],
  description,
});

const ruleProperties = {
  incomeChangePct: nullable('integer', {
    description: 'Every projected income up or down by this whole percentage (-100 to 500).',
  }),
  expenseChangePct: nullable('integer', {
    description: 'Every projected expense up or down by this whole percentage (-100 to 500).',
  }),
  category: nullable('string', {
    description: 'One category changed on top of the above; needs categoryChangePct.',
  }),
  categoryChangePct: nullable('integer', { description: "That category's change in percent." }),
  monthlyCost: nullable('number', {
    description: 'A new cost every month from the 1st of next month, in currency units.',
  }),
  oneOffType: typeEnum('A single payment in (INCOME) or out (EXPENSE), with oneOffAmount.'),
  oneOffAmount: nullable('number', { description: 'The single payment, in currency units.' }),
  oneOffDate: date('When the single payment happens; null, or today, counts it from tomorrow'),
};

type RuleArgs = {
  incomeChangePct: number | null;
  expenseChangePct: number | null;
  category: string | null;
  categoryChangePct: number | null;
  monthlyCost: number | null;
  oneOffType: 'INCOME' | 'EXPENSE' | null;
  oneOffAmount: number | null;
  oneOffDate: string | null;
};

function toRule(args: RuleArgs): ScenarioRule {
  const rule: ScenarioRule = {};
  if (args.incomeChangePct !== null) rule.incomeChangePct = args.incomeChangePct;
  if (args.expenseChangePct !== null) rule.expenseChangePct = args.expenseChangePct;
  if (args.category !== null) rule.category = args.category;
  if (args.categoryChangePct !== null) rule.categoryChangePct = args.categoryChangePct;
  if (args.monthlyCost !== null) rule.monthlyCostCents = cents(args.monthlyCost);
  if (args.oneOffType !== null) rule.oneOffType = args.oneOffType;
  if (args.oneOffAmount !== null) rule.oneOffCents = cents(args.oneOffAmount);
  if (args.oneOffDate !== null) rule.oneOffDate = args.oneOffDate;
  return rule;
}

// ── The tools ──

export const READ_TOOLS: FunctionTool[] = [
  fn(
    'search_transactions',
    'Find transactions in the ledger. Every filter is optional and they combine. Returns the total that match and up to `limit` of them, with their ids. One with `transfer: true` is money moved between the business’s own accounts: neither income nor an expense, so leave it out of any total.',
    {
      query: nullable('string', {
        description: 'Text in the description or category, or an exact amount such as "450".',
      }),
      type: typeEnum('Only income or only expenses.'),
      category: nullable('string', { description: 'Exact category name, any case.' }),
      from: date('First day, inclusive'),
      to: date('Last day, inclusive'),
      sort: {
        type: ['string', 'null'],
        enum: ['date_desc', 'date_asc', 'amount_desc', 'amount_asc', null],
        description: 'Newest first when null.',
      },
      limit: nullable('integer', { description: 'At most 50; 20 when null.' }),
    },
  ),
  fn(
    'get_budget_month',
    "A month's budgets: each category's limit, what was spent, the even pace, and the six months before.",
    { month: { type: 'string', description: 'YYYY-MM, this month or earlier.' } },
  ),
  fn(
    'get_year_report',
    "A calendar year's revenue, expenses and net: totals for the year and each quarter, by category and quarter, and month by month (later months projected).",
    { year: nullable('integer', { description: 'This year when null.' }) },
  ),
  fn(
    'run_scenario',
    'Projects the next 90 days with a what-if applied and without it, from the ledger, and returns both with the difference. Use it for every question about how a purchase, payment, hire, cost or income change would affect the money. Give at least one change.',
    ruleProperties,
  ),
  fn(
    'get_budget_recommendation',
    "Montra's own suggested monthly limit for every expense category, from the business's history.",
    {
      goal: {
        type: 'string',
        enum: [...BUDGET_GOALS],
        description:
          'within-income: spend no more than expected income; save-10 / save-20: also keep 10% / 20%.',
      },
    },
  ),
  CHART_TOOL,
];

export const PROPOSE_TOOLS: FunctionTool[] = [
  fn(
    'propose_budget_changes',
    'Proposes new monthly budget limits (or removing some). Categories not listed keep their budget. The reader confirms before anything changes.',
    {
      changes: {
        type: 'array',
        items: object({
          category: { type: 'string' },
          monthlyLimit: nullable('number', {
            description: 'In currency units; null removes this budget.',
          }),
        }),
      },
    },
  ),
  fn('propose_new_transaction', 'Proposes adding one transaction. The reader confirms first.', {
    type: { type: 'string', enum: ['INCOME', 'EXPENSE'] },
    amount: { type: 'number', description: 'Positive, in currency units.' },
    description: { type: 'string' },
    category: { type: 'string', description: 'Prefer a category the business already uses.' },
    date: { type: 'string', description: 'YYYY-MM-DD' },
    receiptId: nullable('string', {
      description:
        'The receiptId of a receipt the reader added in this conversation (from a [Receipt added] note), so it is kept with the transaction; null when there is none.',
    }),
  }),
  fn(
    'propose_transaction_update',
    'Proposes changing one existing transaction, found first with search_transactions. Null keeps a field as it is. The reader confirms first.',
    {
      transactionId: { type: 'string' },
      type: typeEnum('New direction.'),
      amount: nullable('number', { description: 'New amount, in currency units.' }),
      description: nullable('string'),
      category: nullable('string'),
      date: date('New date'),
    },
  ),
  fn(
    'propose_transaction_delete',
    'Proposes deleting one transaction, found first with search_transactions. The reader confirms first.',
    { transactionId: { type: 'string' } },
  ),
  fn(
    'propose_cash_settings',
    'Proposes the bank balance and/or the low-balance warning level. Null keeps a value as it is. The reader confirms first.',
    {
      bankBalance: nullable('number', {
        description: 'What is in the bank, in currency units (negative when overdrawn).',
      }),
      bankBalanceDate: date('The day the balance is from; today when null'),
      lowBalanceWarning: nullable('number', {
        description:
          'Warn below this balance, in currency units. Negative for an overdraft (warn before it goes that deep).',
      }),
      removeLowBalanceWarning: { type: 'boolean', description: 'True to turn the warning off.' },
    },
  ),
  fn(
    'propose_scenario',
    "Proposes saving a what-if on the Simulations page as the reader's own scenario (it replaces their previous one). The reader confirms first.",
    {
      name: { type: 'string', description: 'A short name, e.g. "Hire a designer".' },
      ...ruleProperties,
    },
  ),
];

/** The line shown beside the mark while a tool runs. */
export const TOOL_STEPS: Record<string, AssistantStep> = {
  search_transactions: 'searching',
  get_budget_month: 'budgets',
  get_year_report: 'report',
  run_scenario: 'simulating',
  get_budget_recommendation: 'recommending',
  show_chart: 'charting',
};

// ── Running a tool ──

/** A tool's answer to the model, and alongside it a chart or a proposal for the reader. */
export type ToolOutcome =
  | { output: unknown }
  | { output: unknown; proposal: AssistantAction }
  | { output: unknown; chart: AssistantChart };

const transactionView = (t: {
  id: string;
  type: 'INCOME' | 'EXPENSE';
  amountCents: number;
  description: string;
  category: string;
  date: string;
  transfer: boolean;
}) => ({
  id: t.id,
  date: t.date,
  type: t.type,
  amount: units(t.amountCents),
  category: t.category,
  description: t.description,
  /** Between the business's own accounts: neither income nor an expense. */
  transfer: t.transfer,
});

/** A refusal the model can read and correct, e.g. a date in the wrong form. */
const problem = (error: z.ZodError | string) => ({
  error:
    typeof error === 'string'
      ? error
      : error.issues.map((i) => `${i.path.join('.') || 'value'}: ${i.message}`).join('; '),
});

function propose(candidate: unknown): ToolOutcome {
  const parsed = assistantActionSchema.safeParse(candidate);
  if (!parsed.success) return { output: problem(parsed.error) };
  return {
    output: {
      status:
        'Shown to the reader as a proposal with Apply and Dismiss buttons. Nothing has changed yet; do not say it is done.',
    },
    proposal: parsed.data,
  };
}

async function findTransaction(ctx: ToolContext, id: unknown) {
  if (typeof id !== 'string' || id.length === 0 || id.length > 64) return null;
  try {
    return await getTransaction(ctx.db, ctx.businessId, id);
  } catch (err) {
    if (err instanceof AppError && err.statusCode === 404) return null;
    throw err;
  }
}

const NOT_FOUND = 'No transaction with that id in this business. Search for it first.';

/**
 * Runs one tool call. Bad arguments and refusals from the services come back
 * as `{ error }` for the model to read; anything else is the server's own
 * failure and ends the answer.
 */
export async function runTool(
  ctx: ToolContext,
  name: string,
  args: Record<string, unknown>,
  canAct: boolean,
): Promise<ToolOutcome> {
  try {
    if (name.startsWith('propose_') && !canAct) {
      return { output: problem('You can view this business but not change it.') };
    }
    switch (name) {
      case 'search_transactions': {
        const query = transactionListQuerySchema.safeParse({
          q: args.query ?? undefined,
          type: args.type ?? undefined,
          category: args.category ?? undefined,
          from: args.from ?? undefined,
          to: args.to ?? undefined,
          sort: args.sort ?? undefined,
          page: 1,
          pageSize: Math.min(Number(args.limit ?? 20) || 20, 50, TRANSACTION_PAGE_SIZE_MAX),
        });
        if (!query.success) return { output: problem(query.error) };
        const found = await listTransactions(ctx.db, ctx.businessId, query.data);
        return { output: { total: found.total, items: found.items.map(transactionView) } };
      }

      case 'get_budget_month': {
        const month = z
          .string()
          .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
          .safeParse(args.month);
        if (!month.success) return { output: problem('Give the month as YYYY-MM.') };
        const b = await getBudgets(ctx.db, ctx.businessId, month.data, ctx.now);
        return {
          output: {
            month: b.month,
            isCurrent: b.isCurrent,
            daysElapsed: b.daysElapsed,
            daysInMonth: b.daysInMonth,
            totalLimit: units(b.totalLimitCents),
            totalSpent: units(b.totalSpentCents),
            lines: b.lines.map((l) => ({
              category: l.category,
              limit: units(l.limitCents),
              spent: units(l.spentCents),
              evenPaceByNow: units(l.paceCents),
              lastSixMonths: l.history.map(units),
              mostlyFixedPayments: l.fixed,
            })),
            unbudgetedCategories: b.categories
              .filter((c) => c.limitCents === null)
              .map((c) => ({ category: c.category, averageMonthly: units(c.averageCents) })),
          },
        };
      }

      case 'get_year_report': {
        const year = args.year === null ? undefined : Number(args.year);
        const r = await getReport(ctx.db, ctx.businessId, year, ctx.now);
        return {
          output: {
            year: r.year,
            asOf: r.asOf,
            revenue: units(r.summary.revenueCents),
            expenses: units(r.summary.expenseCents),
            net: units(r.summary.netCents),
            margin: r.summary.margin,
            // Added up here, so an overview never has to sum them itself.
            quarters: [0, 1, 2, 3].map((q) => {
              const sum = (type: 'INCOME' | 'EXPENSE') =>
                r.rows
                  .filter((row) => row.type === type)
                  .reduce((a, row) => a + row.quarters[q]!, 0);
              const income = sum('INCOME');
              const expense = sum('EXPENSE');
              return {
                quarter: `Q${q + 1}`,
                revenue: units(income),
                expenses: units(expense),
                net: units(income - expense),
              };
            }),
            quartersCover: `recorded transactions up to ${r.asOf}; later months are only in \`months\`, as projections`,
            byCategory: r.rows.map((row) => ({
              category: row.category,
              type: row.type,
              quarters: row.quarters.map(units),
              total: units(row.totalCents),
            })),
            months: r.months.map((m) => ({
              month: m.month,
              income: units(m.incomeCents),
              expenses: units(m.expenseCents),
              projected: m.projected,
            })),
            yearsWithData: r.years,
          },
        };
      }

      case 'run_scenario': {
        const rule = toRule(args as RuleArgs);
        if (Object.keys(rule).length === 0) return { output: problem('Give at least one change.') };
        const cashFlow = await getCashFlow(ctx.db, ctx.businessId, ctx.now);
        const settled = settleOneOff(rule, cashFlow.today);
        if ('error' in settled) return { output: problem(settled.error) };
        const parsed = scenarioRuleSchema.safeParse(settled.rule);
        if (!parsed.success) return { output: problem(parsed.error) };
        const s = await runSimulation(ctx.db, ctx.businessId, parsed.data, ctx.now);
        return {
          output: {
            ...whatIfFigures(s, cashFlow.settings.lowBalanceThresholdCents),
            ...(settled.note && { note: settled.note }),
          },
        };
      }

      case 'get_budget_recommendation': {
        const goal = z.enum(BUDGET_GOALS).safeParse(args.goal);
        if (!goal.success) return { output: problem(goal.error) };
        const r = await getBudgetRecommendation(ctx.db, ctx.businessId, goal.data, ctx.now);
        return {
          output: {
            goal: r.goal,
            monthsOfHistory: r.monthsOfHistory,
            expectedMonthlyIncome: units(r.expectedIncomeCents),
            monthlyTarget: r.targetCents === null ? null : units(r.targetCents),
            total: units(r.totalCents),
            stillOverTargetBy: units(r.overByCents),
            lines: r.lines.map((l) => ({
              category: l.category,
              limit: units(l.limitCents),
              usualMonth: units(l.usualCents),
              mostlyFixed: l.fixed,
              trimmedPct: l.trimmedPct,
            })),
          },
        };
      }

      case 'propose_budget_changes': {
        const changes = Array.isArray(args.changes) ? args.changes : [];
        return propose({
          kind: 'set_budgets',
          changes: changes.map((c: { category?: unknown; monthlyLimit?: unknown }) => ({
            category: c.category,
            limitCents: typeof c.monthlyLimit === 'number' ? cents(c.monthlyLimit) : null,
          })),
        });
      }

      case 'propose_new_transaction':
        return propose({
          kind: 'add_transaction',
          transaction: {
            type: args.type,
            amountCents: typeof args.amount === 'number' ? cents(args.amount) : args.amount,
            description: args.description,
            category: args.category,
            date: args.date,
          },
          ...(typeof args.receiptId === 'string' &&
            args.receiptId.trim() !== '' && { receiptId: args.receiptId.trim() }),
        });

      case 'propose_transaction_update': {
        const target = await findTransaction(ctx, args.transactionId);
        if (!target) return { output: problem(NOT_FOUND) };
        return propose({
          kind: 'update_transaction',
          target: transactionTarget(target),
          changes: {
            ...(args.type !== null && { type: args.type }),
            ...(typeof args.amount === 'number' && { amountCents: cents(args.amount) }),
            ...(args.description !== null && { description: args.description }),
            ...(args.category !== null && { category: args.category }),
            ...(args.date !== null && { date: args.date }),
          },
        });
      }

      case 'propose_transaction_delete': {
        const target = await findTransaction(ctx, args.transactionId);
        if (!target) return { output: problem(NOT_FOUND) };
        return propose({ kind: 'delete_transaction', target: transactionTarget(target) });
      }

      case 'propose_cash_settings': {
        const action: Record<string, unknown> = { kind: 'update_cash_settings' };
        if (typeof args.bankBalance === 'number') {
          action.balanceCents = cents(args.bankBalance);
          if (args.bankBalanceDate !== null) action.balanceDate = args.bankBalanceDate;
        }
        if (args.removeLowBalanceWarning === true) action.lowBalanceThresholdCents = null;
        else if (typeof args.lowBalanceWarning === 'number') {
          action.lowBalanceThresholdCents = cents(args.lowBalanceWarning);
        }
        if (Object.keys(action).length === 1) {
          return { output: problem('Change the bank balance, the warning level, or both.') };
        }
        return propose(action);
      }

      case 'propose_scenario': {
        const rule = toRule(args as RuleArgs);
        if (Object.keys(rule).length === 0) return { output: problem('Give at least one change.') };
        return propose({ kind: 'create_scenario', name: args.name, rule });
      }

      case 'show_chart': {
        const { output, chart } = await buildChart(ctx, args);
        return chart ? { output, chart } : { output };
      }

      default:
        return { output: problem(`There is no tool called ${name}.`) };
    }
  } catch (err) {
    // A service refusing the request (a future month, say) is for the model to read and fix.
    if (err instanceof AppError && err.statusCode < 500) return { output: problem(err.message) };
    throw err;
  }
}

function transactionTarget(t: {
  id: string;
  type: 'INCOME' | 'EXPENSE';
  amountCents: number;
  description: string;
  category: string;
  date: string;
}) {
  return {
    id: t.id,
    type: t.type,
    amountCents: t.amountCents,
    description: t.description,
    category: t.category,
    date: t.date,
  };
}
