import type { ReactNode } from 'react';
import { CapsuleBarChart } from '../../components/charts/CapsuleBarChart';
import { Legend } from '../../components/charts/ChartTooltip';
import { Amount } from '../../components/finance/Amount';
import { CapsuleProgress } from '../../components/finance/CapsuleProgress';
import type { Translation } from '../../i18n';
import { cn } from '../../lib/cn';
import { formatDate, money } from '../../lib/format';
import { axisFormatter } from '../dashboard/axis';
import { TypeIcon } from '../transactions/TypeIcon';
import type { assistantMessages } from './messages';
import { closedMonths, dayMonth, duePayments, monthName, type AnswerData } from './steps';
import type { Intent } from './store';

/*
 * Ask Montra's built-in replies: for each of the four questions it knows,
 * what it says and the figures, chart or list beneath, worked out from the
 * same API figures the pages show. Answer (answers.tsx) renders them.
 */

type M = Translation<(typeof assistantMessages)['en']>;

/** One reply: what it says, and the figures, chart or list it shows beneath. */
export interface Reply {
  text: string;
  blocks?: ReactNode;
  action?: { label: string; to: string };
}

/**
 * What a built-in reply says, as plain text: how it is told to the language
 * model when the conversation continues there. Null without its figures.
 */
export function replyText(intent: Intent | null, data: AnswerData | undefined, m: M) {
  if (intent === null) return m.answers.fallback;
  if (
    !data?.cashFlow ||
    (intent === 'budget' && !data.budgets && data.cashFlow.transactionCount > 0)
  ) {
    return null;
  }
  return buildReply(intent, data, m).text;
}

export function buildReply(intent: Intent, data: AnswerData, m: M): Reply {
  const cf = data.cashFlow!;
  const fmt = (cents: number) => money(cents, { decimals: 0, currency: cf.currency });
  const a = m.answers;

  if (cf.transactionCount === 0) {
    return { text: a.empty, action: { label: a.emptyAction, to: '/transactions' } };
  }

  switch (intent) {
    case 'lowest': {
      const { lowestCents, lowestDate, closingCents, projectedCents } = cf.stats;
      const threshold = cf.settings.lowBalanceThresholdCents;
      const date = dayMonth(lowestDate);
      const lead =
        threshold === null
          ? a.lowest.noThreshold(date, fmt(lowestCents))
          : lowestCents < threshold
            ? a.lowest.below(date, fmt(lowestCents), fmt(threshold))
            : a.lowest.above(date, fmt(lowestCents), fmt(threshold));
      // Every second week: seven capsules leave room for each date label in a 400px panel.
      // The lowest day takes the place of the nearest of them, so the chart
      // shows the day the answer names.
      const projected = cf.balance.filter((p) => p.projected);
      const kept = projected.filter((_, i, all) => (all.length - 1 - i) % 2 === 0);
      const low = projected.find((p) => p.date === lowestDate);
      const gap = (p: { date: string }) => Math.abs(Date.parse(p.date) - Date.parse(lowestDate));
      const nearest = kept.reduce((a, b) => (gap(b) < gap(a) ? b : a), kept[0]!);
      const ahead = !low || kept.includes(low) ? kept : kept.map((p) => (p === nearest ? low : p));
      const chartable = ahead.length > 1 && ahead.every((p) => p.balanceCents >= 0);
      return {
        text: `${lead} ${a.lowest.then(fmt(projectedCents))}`,
        blocks: (
          <>
            {figures([
              { label: a.lowest.today, value: fmt(closingCents) },
              {
                label: `${a.lowest.lowest} · ${date}`,
                value: fmt(lowestCents),
                tone: threshold !== null && lowestCents < threshold ? 'negative' : undefined,
              },
              { label: a.lowest.in90, value: fmt(projectedCents) },
            ])}
            {chartable && (
              <CapsuleBarChart
                height={132}
                tickCount={2}
                maxBarWidth={18}
                ariaLabel={a.lowest.chart}
                formatTick={axisFormatter(Math.max(...ahead.map((p) => p.balanceCents)))}
                formatValue={fmt}
                categories={ahead.map((p) => ({ key: p.date, label: dayMonth(p.date) }))}
                series={[
                  {
                    id: 'balance',
                    label: a.lowest.chart,
                    tone: 'primary',
                    values: ahead.map((p) => p.balanceCents),
                  },
                ]}
              />
            )}
          </>
        ),
        action: { label: a.lowest.action, to: '/cash-flow' },
      };
    }

    case 'due': {
      const items = cf.upcoming;
      if (items.length === 0) return { text: a.due.none };
      // Counted as the welcome counts it: payments going out, with money coming in beside them.
      const { out, outCents, inCents } = duePayments(cf);
      const largest = out.reduce<(typeof out)[number] | undefined>(
        (max, u) => (!max || u.amountCents > max.amountCents ? u : max),
        undefined,
      );
      const shown = items.slice(0, 4);
      return {
        text: [
          out.length > 0 ? a.due.summary(out.length, fmt(outCents)) : a.due.nothingOut,
          ...(largest ? [a.due.largest(largest.description, dayMonth(largest.dueDate))] : []),
          ...(inCents > 0 ? [a.due.incoming(fmt(inCents))] : []),
        ].join(' '),
        blocks: (
          <div>
            <ul className="divide-y divide-line-soft">
              {shown.map((u) => (
                <li key={u.id} className="flex items-center gap-3 py-2.5">
                  <TypeIcon type={u.type} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-body-sm font-medium text-ink" title={u.description}>
                      {u.description}
                    </p>
                    <p className="truncate text-caption text-muted">
                      {u.category} ·{' '}
                      {u.certainty === 'scheduled' ? a.due.scheduled : a.due.estimated}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <Amount
                      cents={u.amountCents}
                      type={u.type === 'INCOME' ? 'income' : 'expense'}
                      decimals={0}
                      quietExpense
                      currency={cf.currency}
                      className="text-body-sm"
                    />
                    <p className="tabular text-caption text-muted">{dayMonth(u.dueDate)}</p>
                  </div>
                </li>
              ))}
            </ul>
            {items.length > shown.length && (
              <p className="pt-2 text-caption text-muted">
                {a.due.more(items.length - shown.length)}
              </p>
            )}
          </div>
        ),
        action: { label: a.due.action, to: '/cash-flow#upcoming' },
      };
    }

    case 'month': {
      const closed = closedMonths(cf);
      const last = closed.at(-1);
      if (!last) return { text: a.month.none };
      const before = closed.at(-2);
      const name = monthName(last.month);
      const lead =
        last.netCents >= 0
          ? a.month.kept(name, fmt(last.incomeCents), fmt(last.expenseCents), fmt(last.netCents))
          : a.month.over(name, fmt(last.incomeCents), fmt(last.expenseCents), fmt(-last.netCents));
      let compare = '';
      if (before) {
        const diff = last.netCents - before.netCents;
        const beforeName = monthName(before.month);
        compare =
          Math.abs(diff) < 100
            ? a.month.same(beforeName)
            : diff > 0
              ? a.month.better(beforeName, fmt(diff))
              : a.month.worse(beforeName, fmt(-diff));
      }
      const six = closed.slice(-6);
      return {
        text: compare ? `${lead} ${compare}` : lead,
        blocks: (
          <>
            {figures([
              { label: a.month.income, value: fmt(last.incomeCents) },
              { label: a.month.expenses, value: fmt(last.expenseCents) },
              last.netCents >= 0
                ? { label: a.month.net, value: fmt(last.netCents) }
                : { label: a.month.overNet, value: fmt(-last.netCents), tone: 'negative' },
            ])}
            {six.length > 1 && (
              <div className="space-y-2">
                <CapsuleBarChart
                  layout="kept"
                  height={140}
                  tickCount={3}
                  maxBarWidth={28}
                  ariaLabel={a.month.chart}
                  formatTick={axisFormatter(
                    Math.max(0, ...six.flatMap((x) => [x.incomeCents, x.expenseCents])),
                  )}
                  formatValue={fmt}
                  categories={six.map((x) => ({
                    key: x.month,
                    label: formatDate(`${x.month}-01`, 'LLL'),
                  }))}
                  series={[
                    {
                      id: 'income',
                      label: a.month.income,
                      tone: 'primary',
                      values: six.map((x) => x.incomeCents),
                    },
                    {
                      id: 'expenses',
                      label: a.month.expenses,
                      tone: 'secondary',
                      values: six.map((x) => x.expenseCents),
                    },
                  ]}
                />
                <Legend
                  items={[
                    { label: a.month.expenses, swatch: 'bg-chart-1' },
                    { label: a.month.net, swatch: 'bg-chart-2' },
                    { label: a.month.overNet, swatch: 'bg-negative' },
                  ]}
                />
              </div>
            )}
          </>
        ),
        action: { label: a.month.action, to: '/cash-flow' },
      };
    }

    case 'budget': {
      const b = data.budgets!;
      if (b.lines.length === 0) {
        return { text: a.budget.none, action: { label: a.budget.action, to: '/budgets' } };
      }
      const left = Math.max(0, b.daysInMonth - b.daysElapsed);
      const over = b.lines.filter((l) => l.spentCents > l.limitCents);
      const worst = over.reduce<(typeof over)[number] | undefined>(
        (max, l) =>
          !max || l.spentCents - l.limitCents > max.spentCents - max.limitCents ? l : max,
        undefined,
      );
      const verdict =
        over.length === 0
          ? a.budget.allWithin
          : over.length === 1
            ? a.budget.over(worst!.category, fmt(worst!.spentCents - worst!.limitCents))
            : `${a.budget.overMany(over.length)} ${a.budget.over(
                worst!.category,
                fmt(worst!.spentCents - worst!.limitCents),
              )}`;
      const ranked = [...b.lines]
        .sort((x, y) => y.spentCents / y.limitCents - x.spentCents / x.limitCents)
        .slice(0, 4);
      return {
        text: `${a.budget.summary(fmt(b.totalSpentCents), fmt(b.totalLimitCents), left)} ${verdict}`,
        blocks: (
          <ul className="space-y-3.5">
            {ranked.map((l) => (
              <li key={l.category}>
                <div className="mb-1.5 flex items-baseline justify-between gap-3">
                  <span className="truncate text-body-sm font-medium text-ink">{l.category}</span>
                  <span
                    className={cn(
                      'tabular shrink-0 text-caption',
                      l.spentCents > l.limitCents ? 'text-negative' : 'text-muted',
                    )}
                  >
                    {a.budget.of(fmt(l.spentCents), fmt(l.limitCents))}
                  </span>
                </div>
                <CapsuleProgress
                  size="sm"
                  value={l.spentCents}
                  max={l.limitCents}
                  pace={b.isCurrent ? l.paceCents : undefined}
                  label={`${l.category}: ${a.budget.of(fmt(l.spentCents), fmt(l.limitCents))}`}
                />
              </li>
            ))}
          </ul>
        ),
        action: { label: a.budget.action, to: '/budgets' },
      };
    }
  }
}

/** Three figures side by side, above a reply's chart. Markup only, so a function, not a component. */
function figures(items: { label: string; value: string; tone?: 'negative' }[]) {
  return (
    <dl className="grid grid-cols-3 gap-3 rounded-field bg-sunken px-3.5 py-3">
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="truncate text-caption text-muted" title={item.label}>
            {item.label}
          </dt>
          <dd
            className={cn(
              'tabular mt-0.5 truncate text-[15px] leading-6 font-semibold tracking-[-0.01em]',
              item.tone === 'negative' ? 'text-negative' : 'text-ink',
            )}
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
