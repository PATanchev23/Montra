import type { AssistantChart } from '@montra/shared';
import { useId, useState } from 'react';
import { CapsuleBarChart } from '../../components/charts/CapsuleBarChart';
import { Legend, TooltipRow, TooltipTitle } from '../../components/charts/ChartTooltip';
import { DonutChart } from '../../components/charts/DonutChart';
import { LineChart } from '../../components/charts/LineChart';
import { CapsuleProgress } from '../../components/finance/CapsuleProgress';
import { rankFills, rankSwatches } from '../../components/finance/categoryVisuals';
import { useMessages, type Translation } from '../../i18n';
import { cn } from '../../lib/cn';
import { formatDate, money } from '../../lib/format';
import { axisFormatter } from '../dashboard/axis';
import { assistantMessages } from './messages';

type M = Translation<(typeof assistantMessages)['en']>['chart'];
type Of<K extends AssistantChart['kind']> = Extract<AssistantChart, { kind: K }>;

/*
 * The charts Ask Montra draws in its answers, made of the same parts as the
 * pages (the balance line, the capsule bars, the breakdown ring), sized for
 * the panel. Their figures come from the API, never from the model.
 */

function BalanceChart({ chart, m, fmt }: { chart: Of<'balance'>; m: M; fmt: Money }) {
  const scenario = chart.scenario;
  const values = [...chart.points.map((p) => p.cents), ...(scenario ?? []).map((p) => p.cents)];
  const byDate = new Map(scenario?.map((p) => [p.date, p.cents]));
  const plan = new Map(chart.points.map((p) => [p.date, p.cents]));
  const projected = new Set(chart.points.filter((p) => p.projected).map((p) => p.date));

  return (
    <div className="space-y-2.5">
      <LineChart
        height={190}
        ariaLabel={chart.title}
        formatTick={axisFormatter(Math.max(...values.map(Math.abs), 0))}
        threshold={
          chart.thresholdCents === null
            ? undefined
            : { value: chart.thresholdCents, label: m.warning }
        }
        gap={scenario ? { from: 'plan', to: 'scenario' } : undefined}
        series={[
          {
            id: 'plan',
            label: scenario ? m.currentPlan : m.balance,
            tone: scenario ? 'secondary' : 'primary',
            area: !scenario,
            points: chart.points.map((p) => ({
              date: p.date,
              value: p.cents,
              projected: p.projected,
            })),
          },
          ...(scenario
            ? [
                {
                  id: 'scenario',
                  label: m.withChange,
                  tone: 'primary' as const,
                  points: scenario.map((p) => ({ date: p.date, value: p.cents })),
                },
              ]
            : []),
        ]}
        renderTooltip={(date) => (
          <>
            <TooltipTitle>{formatDate(date, 'EEE, d MMM yyyy')}</TooltipTitle>
            {plan.has(date) && (
              <TooltipRow
                swatch={scenario ? 'bg-chart-2' : 'bg-chart-1'}
                label={scenario ? m.currentPlan : projected.has(date) ? m.forecast : m.balance}
                value={fmt(plan.get(date)!)}
              />
            )}
            {byDate.has(date) && (
              <TooltipRow swatch="bg-chart-1" label={m.withChange} value={fmt(byDate.get(date)!)} />
            )}
          </>
        )}
      />
      <Legend
        items={
          scenario
            ? [
                { label: m.currentPlan, swatch: 'bg-chart-2' },
                { label: m.withChange, swatch: 'bg-chart-1' },
              ]
            : [
                { label: m.balance, swatch: 'bg-chart-1' },
                { label: m.forecast, swatch: 'border-chart-1', dashed: true },
              ]
        }
      />
    </div>
  );
}

function FlowChart({ chart, m, fmt }: { chart: Of<'flow'>; m: M; fmt: Money }) {
  const peak = Math.max(0, ...chart.months.flatMap((x) => [x.incomeCents, x.expenseCents]));
  return (
    <div className="space-y-2.5">
      <CapsuleBarChart
        layout="grouped"
        height={170}
        tickCount={3}
        maxBarWidth={14}
        ariaLabel={chart.title}
        formatTick={axisFormatter(peak)}
        formatValue={fmt}
        categories={chart.months.map((x) => ({
          key: x.month,
          label: formatDate(`${x.month}-01`, 'LLL'),
          projected: x.projected,
        }))}
        series={[
          {
            id: 'in',
            label: m.moneyIn,
            tone: 'primary',
            values: chart.months.map((x) => x.incomeCents),
          },
          {
            id: 'out',
            label: m.moneyOut,
            tone: 'secondary',
            values: chart.months.map((x) => x.expenseCents),
          },
        ]}
      />
      <Legend
        items={[
          { label: m.moneyIn, swatch: 'bg-chart-1' },
          { label: m.moneyOut, swatch: 'bg-chart-2' },
        ]}
      />
      {chart.months.some((x) => x.projected) && (
        <p className="text-caption text-muted">{m.forecastNote}</p>
      )}
    </div>
  );
}

function CategoryChart({ chart, m, fmt }: { chart: Of<'categories'>; m: M; fmt: Money }) {
  const [active, setActive] = useState<string | null>(null);
  const items = [
    ...chart.items.map((i) => ({ id: i.category, value: i.cents })),
    ...(chart.otherCents > 0 ? [{ id: m.other, value: chart.otherCents }] : []),
  ].filter((i) => i.value > 0);
  const total = items.reduce((sum, i) => sum + i.value, 0);
  const shown = items.find((i) => i.id === active);

  return (
    <div className="space-y-3">
      <p className="text-caption text-muted">
        {m.period(formatDate(chart.from, 'd MMM'), formatDate(chart.to, 'd MMM yyyy'))}
      </p>
      <div className="flex items-center gap-4">
        <DonutChart
          ariaLabel={chart.title}
          size={112}
          thickness={13}
          active={active}
          onActiveChange={setActive}
          items={items.map((item, i) => ({
            id: item.id,
            label: item.id,
            value: item.value,
            fill: rankFills[i] ?? 'fill-chart-6',
          }))}
          center={
            <>
              <span className="tabular text-body-sm font-semibold text-ink">
                {fmt(shown?.value ?? total)}
              </span>
              <span className="max-w-18 truncate text-caption text-muted">
                {shown?.id ?? m.total}
              </span>
            </>
          }
        />
        <ul className="min-w-0 flex-1 space-y-1.5">
          {items.map((item, i) => (
            <li
              key={item.id}
              className={cn(
                'flex items-center gap-2 text-body-sm transition-opacity duration-150',
                active && active !== item.id && 'opacity-50',
              )}
            >
              <span
                aria-hidden
                className={cn('size-2.5 shrink-0 rounded-full', rankSwatches[i] ?? 'bg-chart-6')}
              />
              <span className="min-w-0 flex-1 truncate text-ink-2" title={item.id}>
                {item.id}
              </span>
              <span className="tabular shrink-0 text-ink">{fmt(item.value)}</span>
              <span className="tabular w-9 shrink-0 text-right text-caption text-muted">
                {total > 0 ? `${Math.round((item.value / total) * 100)}%` : '–'}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function BudgetChart({ chart, m, fmt }: { chart: Of<'budgets'>; m: M; fmt: Money }) {
  return (
    <ul className="space-y-3">
      {chart.lines.map((l) => (
        <li key={l.category}>
          <div className="mb-1.5 flex items-baseline justify-between gap-3">
            <span className="truncate text-body-sm font-medium text-ink">{l.category}</span>
            <span
              className={cn(
                'tabular shrink-0 text-caption',
                l.spentCents > l.limitCents ? 'text-negative' : 'text-muted',
              )}
            >
              {m.of(fmt(l.spentCents), fmt(l.limitCents))}
            </span>
          </div>
          <CapsuleProgress
            size="sm"
            value={l.spentCents}
            max={l.limitCents}
            pace={chart.isCurrent ? l.paceCents : undefined}
            label={`${l.category}: ${m.of(fmt(l.spentCents), fmt(l.limitCents))}`}
          />
        </li>
      ))}
    </ul>
  );
}

/**
 * One payment against the balance today, as a ring: a payment out takes its
 * share of the ring and the rest is what is left; one coming in adds its share
 * to what is there. Beside it, the figures, and the lowest point ahead.
 */
function ImpactChart({ chart, m, fmt }: { chart: Of<'impact'>; m: M; fmt: Money }) {
  const out = chart.type === 'EXPENSE';
  const whole = out ? chart.balanceCents : chart.afterCents;
  const fits = whole > 0 && (!out || chart.amountCents <= chart.balanceCents);
  const items = !fits
    ? [{ id: m.payment, label: m.payment, value: 1, fill: out ? 'fill-negative' : 'fill-chart-1' }]
    : out
      ? [
          { id: m.payment, label: m.payment, value: chart.amountCents, fill: 'fill-chart-1' },
          { id: m.left, label: m.left, value: Math.max(0, chart.afterCents), fill: 'fill-chart-6' },
        ]
      : [
          {
            id: m.today,
            label: m.today,
            value: Math.max(0, chart.balanceCents),
            fill: 'fill-chart-6',
          },
          { id: m.payment, label: m.payment, value: chart.amountCents, fill: 'fill-chart-1' },
        ];
  const share = fits ? Math.round((chart.amountCents / whole) * 100) : null;
  const below = chart.thresholdCents !== null && chart.lowestCents < chart.thresholdCents;
  const rows: [string, string, string?][] = [
    [m.today, fmt(chart.balanceCents)],
    [
      chart.monthly ? m.monthly : out ? m.payment : m.paymentIn,
      `${out ? '−' : '+'}${fmt(chart.amountCents)}`,
    ],
    [m.after, fmt(chart.afterCents), chart.afterCents < 0 ? 'text-negative' : undefined],
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4">
        <DonutChart
          ariaLabel={chart.title}
          size={112}
          thickness={13}
          items={items}
          center={
            <>
              <span className="tabular text-body-sm font-semibold text-ink">
                {share === null ? '–' : `${share}%`}
              </span>
              <span className="max-w-18 truncate text-caption text-muted">
                {out ? m.ofToday : m.ofAfter}
              </span>
            </>
          }
        />
        <dl className="min-w-0 flex-1 space-y-1.5">
          {rows.map(([label, value, tone]) => (
            <div key={label} className="flex items-baseline justify-between gap-3 text-body-sm">
              <dt className="truncate text-ink-2">{label}</dt>
              <dd className={cn('tabular shrink-0 font-semibold text-ink', tone)}>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <p className={cn('text-caption', below ? 'text-negative' : 'text-muted')}>
        {m.lowestAhead(
          fmt(chart.lowestCents),
          formatDate(chart.lowestDate, 'd MMM'),
          fmt(chart.baselineLowestCents),
        )}
      </p>
    </div>
  );
}

type Money = (cents: number) => string;

/** One chart in an answer, titled as the assistant named it. */
export function AssistantChartView({
  chart,
  currency,
}: {
  chart: AssistantChart;
  currency: string;
}) {
  const m = useMessages(assistantMessages).chart;
  const fmt: Money = (cents) => money(cents, { decimals: 0, currency });
  const captionId = useId();

  return (
    <figure
      aria-labelledby={captionId}
      className="rounded-field border border-line-soft bg-raised px-3.5 pt-3 pb-3.5"
    >
      <figcaption id={captionId} className="mb-3 text-body-sm font-semibold text-ink">
        {chart.title}
      </figcaption>
      {chart.kind === 'balance' ? (
        <BalanceChart chart={chart} m={m} fmt={fmt} />
      ) : chart.kind === 'flow' ? (
        <FlowChart chart={chart} m={m} fmt={fmt} />
      ) : chart.kind === 'categories' ? (
        <CategoryChart chart={chart} m={m} fmt={fmt} />
      ) : chart.kind === 'impact' ? (
        <ImpactChart chart={chart} m={m} fmt={fmt} />
      ) : (
        <BudgetChart chart={chart} m={m} fmt={fmt} />
      )}
    </figure>
  );
}
