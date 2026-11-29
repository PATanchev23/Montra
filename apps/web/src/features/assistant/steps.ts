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
