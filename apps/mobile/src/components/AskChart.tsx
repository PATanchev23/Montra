import type { AssistantChart } from '@montra/shared';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { useFormat } from '../i18n/format';
import { useT } from '../i18n';
import { radius, space, useColors } from '../theme';
import { GestureDetector } from 'react-native-gesture-handler';
import { segments, useScrub } from './charts';
import { Text } from './Text';

/*
 * A chart under a MAI answer, with its figures written out above it, so the
 * numbers read without a finger on the chart; a finger picks another week or month. The model picks what to show; every
 * figure comes from the business's own books (worked out by the API). Ink and
 * greys only, as the website draws them: red marks only a budget gone over.
 */
export function AskChart({ chart, currency }: { chart: AssistantChart; currency: string }) {
  const c = useColors();
  return (
    <View style={[styles.card, { backgroundColor: c.surface }]}>
      <Text variant="subhead" weight="600">
        {chart.title}
      </Text>
      {chart.kind === 'balance' && <Balance chart={chart} currency={currency} />}
      {chart.kind === 'flow' && <Flow chart={chart} currency={currency} />}
      {chart.kind === 'categories' && <Categories chart={chart} currency={currency} />}
      {chart.kind === 'budgets' && <Budgets chart={chart} currency={currency} />}
      {chart.kind === 'impact' && <Impact chart={chart} currency={currency} />}
    </View>
  );
}

type Of<K extends AssistantChart['kind']> = Extract<AssistantChart, { kind: K }>;

type Figure = { label: string; value: string; tone?: 'ink' | 'positive' | 'negative' };

/** The chart's figures, written out above it: a small label over each amount. */
function Readout({ items }: { items: Figure[] }) {
  return (
    <View style={styles.readout}>
      {items.map((item) => (
        <View key={item.label} style={styles.readoutItem}>
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {item.label}
          </Text>
          <Text
            variant="headline"
            tone={item.tone ?? 'ink'}
            numeric
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {item.value}
          </Text>
        </View>
      ))}
    </View>
  );
}

function Legend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <View style={styles.legend}>
      {items.map((item) => (
        <View key={item.label} style={styles.legendItem}>
          <View
            style={[
              styles.swatch,
              item.dashed
                ? { borderColor: item.color, borderWidth: 1.5, borderStyle: 'dashed' }
                : { backgroundColor: item.color },
            ]}
          />
          <Text variant="caption" tone="muted">
            {item.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** The balance week by week: solid for what happened, dotted ahead; a what-if dashed beside it. */
function Balance({ chart, currency }: { chart: Of<'balance'>; currency: string }) {
  const c = useColors();
  const t = useT().ask.chart;
  const f = useFormat();
  const [width, setWidth] = useState(0);
  const height = 120;
  const pad = { x: 6, y: 12 };
  const all = [
    ...chart.points.map((p) => p.cents),
    ...(chart.scenario ?? []).map((p) => p.cents),
    ...(chart.thresholdCents !== null ? [chart.thresholdCents] : []),
  ];
  const step = chart.points.length < 2 ? 1 : (width - pad.x * 2) / (chart.points.length - 1);
  const { gesture, index } = useScrub(chart.points.length, (px) => Math.round((px - pad.x) / step));
  if (chart.points.length < 2) return null;
  const min = Math.min(...all);
  const max = Math.max(...all);
  const dates = chart.points.map((p) => p.date);
  const x = (date: string) => {
    const i = dates.indexOf(date);
    return pad.x + (Math.max(i, 0) / (dates.length - 1)) * (width - pad.x * 2);
  };
  const y = (cents: number) =>
    max === min ? height / 2 : pad.y + (1 - (cents - min) / (max - min)) * (height - pad.y * 2);
  const at = chart.points.map((p) => ({ x: x(p.date), y: y(p.cents) }));
  const curve = segments(at);
  const today = Math.max(0, chart.points.findIndex((p) => p.projected) - 1);
  const ahead = chart.points.some((p) => p.projected);
  const scenario = (chart.scenario ?? []).map((p) => ({ x: x(p.date), y: y(p.cents) }));
  const low = chart.points.reduce((a, b) => (b.cents < a.cents ? b : a));
  const below = chart.thresholdCents !== null && low.cents < chart.thresholdCents;
  const picked = index === null ? undefined : chart.points[index];
  const pickedAt = index === null ? undefined : at[index];
  const pickedScenario = picked && chart.scenario?.find((p) => p.date === picked.date);
  const now = chart.points[ahead ? today : chart.points.length - 1]!;
  const lowWith =
    chart.scenario && chart.scenario.length > 0
      ? chart.scenario.reduce((a, b) => (b.cents < a.cents ? b : a))
      : undefined;
  const whole = (cents: number) => f.money(cents, currency, { whole: true });
  const under = (cents: number) =>
    chart.thresholdCents !== null && cents < chart.thresholdCents ? 'negative' : 'ink';
  // Without a finger on it: today and the lowest point. With one: that week.
  const figures: Figure[] = picked
    ? [
        {
          label: picked.projected
            ? `${f.weekdayDayMonth(picked.date)} · ${t.forecast}`
            : f.weekdayDayMonth(picked.date),
          value: whole(picked.cents),
          tone: under(picked.cents),
        },
        ...(pickedScenario
          ? [
              {
                label: t.withChange,
                value: whole(pickedScenario.cents),
                tone: under(pickedScenario.cents),
              } as Figure,
            ]
          : []),
      ]
    : [
        { label: t.today, value: whole(now.cents) },
        { label: t.lowest(f.dayMonth(low.date)), value: whole(low.cents), tone: under(low.cents) },
        ...(lowWith
          ? [
              {
                label: t.lowestWithChange,
                value: whole(lowWith.cents),
                tone: under(lowWith.cents),
              } as Figure,
            ]
          : []),
      ];

  return (
    <>
      <Readout items={figures} />
      <GestureDetector gesture={gesture}>
        <View
          style={{ height }}
          onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
          accessible
          accessibilityRole="image"
          accessibilityLabel={`${chart.title}. ${f.money(low.cents, currency, { whole: true })}, ${f.dayMonth(low.date)}`}
        >
          {width > 0 && (
            <Svg width={width} height={height}>
              {chart.thresholdCents !== null && (
                <Line
                  x1={0}
                  x2={width}
                  y1={y(chart.thresholdCents)}
                  y2={y(chart.thresholdCents)}
                  stroke={c.lineStrong}
                  strokeDasharray="3 4"
                />
              )}
              {scenario.length > 1 && (
                <Path
                  d={`M ${scenario[0]!.x} ${scenario[0]!.y} ${segments(scenario).join(' ')}`}
                  fill="none"
                  stroke={c.chart2}
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  strokeLinecap="round"
                />
              )}
              <Path
                d={`M ${at[0]!.x} ${at[0]!.y} ${curve.slice(0, ahead ? today : undefined).join(' ')}`}
                fill="none"
                stroke={c.chart}
                strokeWidth={2.5}
                strokeLinecap="round"
              />
              {ahead && (
                <Path
                  d={`M ${at[today]!.x} ${at[today]!.y} ${curve.slice(today).join(' ')}`}
                  fill="none"
                  stroke={c.chart}
                  strokeOpacity={0.75}
                  strokeWidth={2.5}
                  strokeDasharray="0.5 6"
                  strokeLinecap="round"
                />
              )}
              {ahead && (
                <Circle
                  cx={at[today]!.x}
                  cy={at[today]!.y}
                  r={5}
                  fill={c.chart}
                  stroke={c.surface}
                  strokeWidth={2}
                />
              )}
              {!pickedAt && (
                <Circle
                  cx={x(low.date)}
                  cy={y(low.cents)}
                  r={4}
                  fill={c.surface}
                  stroke={below ? c.negative : c.chart}
                  strokeWidth={2}
                />
              )}
              {pickedAt && (
                <>
                  <Line x1={pickedAt.x} x2={pickedAt.x} y1={0} y2={height} stroke={c.lineStrong} />
                  <Circle
                    cx={pickedAt.x}
                    cy={pickedAt.y}
                    r={5}
                    fill={c.chart}
                    stroke={c.surface}
                    strokeWidth={2}
                  />
                </>
              )}
            </Svg>
          )}
        </View>
      </GestureDetector>
      <Legend
        items={[
          { label: ahead ? `${t.balance} · ${t.forecast}` : t.balance, color: c.chart },
          ...(scenario.length > 1 ? [{ label: t.withChange, color: c.chart2, dashed: true }] : []),
          ...(chart.thresholdCents !== null
            ? [{ label: t.warning, color: below ? c.negative : c.lineStrong, dashed: true }]
            : []),
        ]}
      />
      <Text variant="caption" tone="muted">
        {t.touch}
      </Text>
    </>
  );
}

/** Money in and out month by month, one month's figures written out above; forecast months faded. */
function Flow({ chart, currency }: { chart: Of<'flow'>; currency: string }) {
  const c = useColors();
  const t = useT().ask.chart;
  const f = useFormat();
  const [width, setWidth] = useState(0);
  const height = 96;
  const count = chart.months.length;
  const { gesture, index } = useScrub(count, (px) =>
    Math.min(count - 1, Math.max(0, Math.floor(px / Math.max(1, width / count)))),
  );
  if (count === 0) return null;
  const max = Math.max(1, ...chart.months.flatMap((m) => [m.incomeCents, m.expenseCents]));
  // Until a finger picks one: the latest month that has happened.
  const lastDone = chart.months.map((m) => m.projected).lastIndexOf(false);
  const shown = index ?? (lastDone >= 0 ? lastDone : count - 1);
  const m = chart.months[shown]!;
  const net = m.incomeCents - m.expenseCents;
  const whole = (cents: number, sign = false) => f.money(cents, currency, { whole: true, sign });
  const bar = (cents: number, color: string) => (
    <View
      style={[
        styles.bar,
        { height: Math.max((cents / max) * height, cents > 0 ? 3 : 0), backgroundColor: color },
      ]}
    />
  );
  return (
    <>
      <View style={styles.readoutBlock}>
        <Text variant="footnote" weight="600">
          {m.projected ? `${f.month(m.month)} · ${t.forecast}` : f.month(m.month)}
        </Text>
        <Readout
          items={[
            { label: t.moneyIn, value: whole(m.incomeCents) },
            { label: t.moneyOut, value: whole(m.expenseCents) },
            {
              label: t.net,
              value: whole(net, true),
              tone: net > 0 ? 'positive' : net < 0 ? 'negative' : 'ink',
            },
          ]}
        />
      </View>
      <GestureDetector gesture={gesture}>
        <View
          style={styles.months}
          onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
          accessible
          accessibilityRole="image"
          accessibilityLabel={`${chart.title}. ${chart.months
            .map(
              (x) =>
                `${f.month(x.month)}: ${t.moneyIn} ${whole(x.incomeCents)}, ${t.moneyOut} ${whole(x.expenseCents)}`,
            )
            .join('; ')}`}
        >
          {chart.months.map((x, i) => (
            <View
              key={x.month}
              style={[styles.month, { opacity: (i === shown ? 1 : 0.4) * (x.projected ? 0.6 : 1) }]}
            >
              <View style={[styles.pair, { height }]}>
                {bar(x.incomeCents, c.chart)}
                {bar(x.expenseCents, c.chart2)}
              </View>
              <Text
                variant="caption"
                tone={i === shown ? 'ink' : 'muted'}
                weight={i === shown ? '600' : undefined}
              >
                {f.monthShort(x.month)}
              </Text>
            </View>
          ))}
        </View>
      </GestureDetector>
      <Legend
        items={[
          { label: t.moneyIn, color: c.chart },
          { label: t.moneyOut, color: c.chart2 },
        ]}
      />
      <Text variant="caption" tone="muted">
        {chart.months.some((x) => x.projected) ? `${t.touchMonth} ${t.forecastNote}` : t.touchMonth}
      </Text>
    </>
  );
}

/** A ring of parts, each its share of the whole, with a small gap between them; words in the middle. */
function Ring({
  parts,
  size = 104,
  thickness = 12,
  children,
}: {
  parts: { value: number; color: string; opacity?: number }[];
  size?: number;
  thickness?: number;
  children?: ReactNode;
}) {
  const c = useColors();
  const r = (size - thickness) / 2;
  const around = 2 * Math.PI * r;
  const total = parts.reduce((sum, p) => sum + Math.max(0, p.value), 0);
  const shown = parts.filter((p) => p.value > 0);
  const gap = shown.length > 1 ? thickness * 0.9 : 0;
  let start = 0;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={c.chartTrack}
          strokeWidth={thickness}
        />
        {total > 0 &&
          shown.map((p, i) => {
            const length = (p.value / total) * around;
            const drawn = Math.max(0.5, length - gap);
            const offset = start;
            start += length;
            return (
              <Circle
                key={i}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={p.color}
                strokeOpacity={p.opacity ?? 1}
                strokeWidth={thickness}
                strokeLinecap={shown.length > 1 ? 'round' : 'butt'}
                strokeDasharray={`${drawn} ${around}`}
                strokeDashoffset={-offset - gap / 2}
              />
            );
          })}
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.ringMiddle]}>{children}</View>
    </View>
  );
}

/**
 * One payment against the balance today, as a ring: a payment out takes its
 * share and the rest is what is left; one coming in adds its share to what
 * is there. Beside it the figures, and under it the lowest point ahead.
 */
function Impact({ chart, currency }: { chart: Of<'impact'>; currency: string }) {
  const c = useColors();
  const t = useT().ask.chart;
  const f = useFormat();
  const whole = (cents: number) => f.money(cents, currency, { whole: true });
  const out = chart.type === 'EXPENSE';
  const base = out ? chart.balanceCents : chart.afterCents;
  const fits = base > 0 && (!out || chart.amountCents <= chart.balanceCents);
  const share = fits ? Math.round((chart.amountCents / base) * 100) : null;
  const parts = !fits
    ? [{ value: 1, color: out ? c.negative : c.chart }]
    : out
      ? [
          { value: chart.amountCents, color: c.chart },
          { value: Math.max(0, chart.afterCents), color: c.chart2 },
        ]
      : [
          { value: Math.max(0, chart.balanceCents), color: c.chart2 },
          { value: chart.amountCents, color: c.chart },
        ];
  const below = chart.thresholdCents !== null && chart.lowestCents < chart.thresholdCents;
  const rows: { label: string; value: string; tone?: 'negative'; swatch?: string }[] = [
    { label: t.balanceToday, value: whole(chart.balanceCents) },
    {
      label: chart.monthly ? t.monthly : out ? t.payment : t.paymentIn,
      value: `${out ? '−' : '+'}${whole(chart.amountCents)}`,
      swatch: c.chart,
    },
    {
      label: t.after,
      value: whole(chart.afterCents),
      ...(chart.afterCents < 0 && { tone: 'negative' as const }),
      ...(out && fits && { swatch: c.chart2 }),
    },
  ];
  return (
    <>
      <View
        style={styles.ringRow}
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${chart.title}. ${rows.map((r) => `${r.label} ${r.value}`).join(', ')}`}
      >
        <Ring parts={parts}>
          <Text variant="headline" numeric>
            {share === null ? '–' : `${share}%`}
          </Text>
          <Text variant="caption" tone="muted" align="center" numberOfLines={2}>
            {out ? t.ofToday : t.ofAfter}
          </Text>
        </Ring>
        <View style={styles.ringFigures}>
          {rows.map((r) => (
            <View key={r.label} style={styles.ringFigure}>
              <View style={styles.legendItem}>
                {r.swatch && <View style={[styles.dot, { backgroundColor: r.swatch }]} />}
                <Text variant="caption" tone="muted" numberOfLines={1}>
                  {r.label}
                </Text>
              </View>
              <Text
                variant="headline"
                tone={r.tone ?? 'ink'}
                numeric
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {r.value}
              </Text>
            </View>
          ))}
        </View>
      </View>
      <Text variant="footnote" tone={below ? 'negative' : 'muted'}>
        {t.lowestAhead(
          whole(chart.lowestCents),
          f.dayMonth(chart.lowestDate),
          whole(chart.baselineLowestCents),
        )}
      </Text>
    </>
  );
}

function Meter({ share, color }: { share: number; color: string }) {
  const c = useColors();
  return (
    <View style={[styles.track, { backgroundColor: c.chartTrack }]}>
      <View
        style={[
          styles.fill,
          { width: `${Math.min(Math.max(share, 0), 1) * 100}%`, backgroundColor: color },
        ]}
      />
    </View>
  );
}

/** Shades of the chart ink for the categories, largest first. */
const SHADES = [1, 0.72, 0.52, 0.38, 0.27, 0.19, 0.12];

/** Where money went (or came from), largest first: a ring with the total, and each one's share. */
function Categories({ chart, currency }: { chart: Of<'categories'>; currency: string }) {
  const c = useColors();
  const t = useT().ask.chart;
  const f = useFormat();
  const rows = [
    ...chart.items,
    ...(chart.otherCents > 0 ? [{ category: t.other, cents: chart.otherCents }] : []),
  ].filter((r) => r.cents > 0);
  const total = rows.reduce((sum, r) => sum + r.cents, 0);
  const max = Math.max(1, ...rows.map((r) => r.cents));
  const whole = (cents: number) => f.money(cents, currency, { whole: true });
  return (
    <View style={styles.rows}>
      <View style={styles.ringRow}>
        <Ring
          parts={rows.map((r, i) => ({ value: r.cents, color: c.chart, opacity: SHADES[i] }))}
          size={96}
          thickness={11}
        />
        <View style={styles.ringFigures}>
          <Text variant="caption" tone="muted">
            {t.period(f.dayMonth(chart.from), f.dayMonth(chart.to))}
          </Text>
          <Text variant="headline" numeric numberOfLines={1} adjustsFontSizeToFit>
            {whole(total)}
          </Text>
          <Text variant="caption" tone="muted">
            {t.total}
          </Text>
        </View>
      </View>
      {rows.map((r, i) => (
        <View key={r.category} style={styles.row}>
          <View style={styles.rowText}>
            <View style={[styles.legendItem, styles.shrink]}>
              <View
                style={[styles.dot, { backgroundColor: c.chart, opacity: SHADES[i] ?? 0.12 }]}
              />
              <Text variant="footnote" numberOfLines={1} style={styles.shrink}>
                {r.category}
              </Text>
            </View>
            <Text variant="footnote" numeric>
              <Text variant="footnote" weight="600" numeric>
                {whole(r.cents)}
              </Text>
              <Text variant="caption" tone="muted" numeric>
                {`  ${total > 0 ? Math.round((r.cents / total) * 100) : 0}%`}
              </Text>
            </Text>
          </View>
          <Meter share={r.cents / max} color={c.chart} />
        </View>
      ))}
    </View>
  );
}

/** Spent against each limit; red only for a budget gone over. */
function Budgets({ chart, currency }: { chart: Of<'budgets'>; currency: string }) {
  const c = useColors();
  const t = useT().ask.chart;
  const f = useFormat();
  return (
    <View style={styles.rows}>
      {chart.lines.map((l) => {
        const over = l.spentCents > l.limitCents;
        return (
          <View key={l.category} style={styles.row}>
            <View style={styles.rowText}>
              <Text variant="footnote" numberOfLines={1} style={styles.shrink}>
                {l.category}
              </Text>
              <Text variant="footnote" weight="600" tone={over ? 'negative' : 'ink'} numeric>
                {t.of(
                  f.money(l.spentCents, currency, { whole: true }),
                  f.money(l.limitCents, currency, { whole: true }),
                )}
              </Text>
            </View>
            <Meter share={l.spentCents / l.limitCents} color={over ? c.negative : c.chart} />
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.panel, padding: space.lg, gap: space.md },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg, rowGap: space.xs },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 12, height: 4, borderRadius: 2 },
  readoutBlock: { gap: space.xs },
  ringRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  ringMiddle: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  ringFigures: { flex: 1, gap: space.sm },
  ringFigure: { gap: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  readout: { flexDirection: 'row', gap: space.lg },
  readoutItem: { flex: 1, gap: 2 },
  months: { flexDirection: 'row' },
  month: { flex: 1, alignItems: 'center', gap: 6 },
  pair: { flexDirection: 'row', alignItems: 'flex-end', gap: 3 },
  bar: { width: 8, borderRadius: 4 },
  rows: { gap: space.md },
  row: { gap: 6 },
  rowText: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
  shrink: { flexShrink: 1 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
});
