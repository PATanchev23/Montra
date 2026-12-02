import type { BudgetMonthResponse, CashFlowResponse } from '@montra/shared';
import type { Translation } from '../../i18n';
import { formatDate } from '../../lib/format';
import type { assistantMessages } from './messages';
import type { Intent } from './store';

type M = Translation<(typeof assistantMessages)['en']>;

export interface AnswerData {
  cashFlow: CashFlowResponse | undefined;
  budgets: BudgetMonthResponse | undefined;
}

export const dayMonth = (iso: string) => formatDate(iso, 'd MMM');
export const monthName = (month: string) => formatDate(`${month}-01`, 'LLLL');

/** The months with a full ledger behind them: every past month, not this one or the forecast. */
export function closedMonths(cashFlow: CashFlowResponse) {
  const actual = cashFlow.months.filter((m) => !m.projected);
  return actual.slice(0, -1);
}

/** The thinking steps shown before an answer, in the reader's language. */
export function stepsFor(intent: Intent | null, data: AnswerData, m: M): string[] {
  const cf = data.cashFlow;
  switch (intent) {
    case 'lowest':
      return [m.steps.reading(cf?.transactionCount ?? 0), m.steps.projecting];
    case 'due':
      return [m.steps.repeating, m.steps.nextDays];
    case 'month': {
      const closed = cf ? closedMonths(cf) : [];
      const last = closed.at(-1);
      const before = closed.at(-2);
      return [
        last ? m.steps.adding(monthName(last.month)) : m.steps.reading(cf?.transactionCount ?? 0),
        ...(before ? [m.steps.comparing(monthName(before.month))] : []),
      ];
    }
    case 'budget':
      return [m.steps.spending, m.steps.limits];
    default:
      return [m.steps.matching];
  }
}

/** Whether the figures an answer needs have arrived. */
export function isReady(intent: Intent | null, data: AnswerData) {
  if (intent === null) return true;
  if (!data.cashFlow) return false;
  return intent !== 'budget' || data.cashFlow.transactionCount === 0 || !!data.budgets;
}

/** Which requests have failed with nothing loaded to fall back on. */
export interface Failures {
  cashFlow: boolean;
  budgets: boolean;
}

/**
 * Whether the figures an answer needs could not be loaded, so it should offer
 * to try again rather than wait for them.
 */
export function hasFailed(intent: Intent | null, data: AnswerData, failures: Failures) {
  if (intent === null) return false;
  if (failures.cashFlow) return true;
  // An empty ledger answers a budget question without the budgets.
  return intent === 'budget' && failures.budgets && data.cashFlow?.transactionCount !== 0;
}

/**
 * What is due in the next 30 days, counted one way wherever it is told: the
 * payments going out, and what is expected to come in beside them.
 */
export function duePayments(cashFlow: CashFlowResponse) {
  const out = cashFlow.upcoming.filter((u) => u.type === 'EXPENSE');
  const incoming = cashFlow.upcoming.filter((u) => u.type === 'INCOME');
  const total = (items: typeof out) => items.reduce((sum, u) => sum + u.amountCents, 0);
  return { out, outCents: total(out), inCents: total(incoming) };
}
