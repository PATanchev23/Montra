import type { AssistantChart } from '@montra/shared';
import { useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { useFormat } from '../i18n/format';
import { useT } from '../i18n';
import { radius, space, useColors } from '../theme';
import { GestureDetector } from 'react-native-gesture-handler';
import { segments, useScrub } from './charts';
import { Text } from './Text';

/*
 * A chart under an Ask Montra answer. The model picks what to show; every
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
      {chart.kind === 'flow' && <Flow chart={chart} />}
      {chart.kind === 'categories' && <Categories chart={chart} currency={currency} />}
      {chart.kind === 'budgets' && <Budgets chart={chart} currency={currency} />}
    </View>
  );
}

type Of<K extends AssistantChart['kind']> = Extract<AssistantChart, { kind: K }>;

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

  return (
    <>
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
      {picked ? (
        <Text variant="footnote" numeric>
          {`${f.weekdayDayMonth(picked.date)} · ${f.money(picked.cents, currency, { whole: true })}`}
          {picked.projected ? ` · ${t.forecast}` : ''}
          {pickedScenario
            ? ` · ${t.withChange} ${f.money(pickedScenario.cents, currency, { whole: true })}`
            : ''}
        </Text>
      ) : (
        <Legend
          items={[
            { label: ahead ? `${t.balance} · ${t.forecast}` : t.balance, color: c.chart },
            ...(scenario.length > 1
              ? [{ label: t.withChange, color: c.chart2, dashed: true }]
              : []),
            ...(chart.thresholdCents !== null
              ? [{ label: t.warning, color: below ? c.negative : c.lineStrong, dashed: true }]
              : []),
          ]}
        />
      )}
    </>
  );
}

/** Money in and out month by month; forecast months faded. */
function Flow({ chart }: { chart: Of<'flow'> }) {
  const c = useColors();
  const t = useT().ask.chart;
  const f = useFormat();
  const height = 96;
  const max = Math.max(1, ...chart.months.flatMap((m) => [m.incomeCents, m.expenseCents]));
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
      <View
        style={styles.months}
        accessible
        accessibilityRole="image"
        accessibilityLabel={chart.title}
      >
        {chart.months.map((m) => (
          <View key={m.month} style={[styles.month, m.projected && { opacity: 0.45 }]}>
            <View style={[styles.pair, { height }]}>
              {bar(m.incomeCents, c.chart)}
              {bar(m.expenseCents, c.chart2)}
            </View>
            <Text variant="caption" tone="muted">
              {f.monthShort(m.month)}
            </Text>
          </View>
        ))}
      </View>
      <Legend
        items={[
          { label: t.moneyIn, color: c.chart },
          { label: t.moneyOut, color: c.chart2 },
        ]}
      />
      {chart.months.some((m) => m.projected) && (
        <Text variant="caption" tone="muted">
          {t.forecastNote}
        </Text>
      )}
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

/** Where money went (or came from), largest first. */
function Categories({ chart, currency }: { chart: Of<'categories'>; currency: string }) {
  const c = useColors();
  const t = useT().ask.chart;
  const f = useFormat();
  const rows = [
    ...chart.items,
    ...(chart.otherCents > 0 ? [{ category: t.other, cents: chart.otherCents }] : []),
  ];
  const max = Math.max(1, ...rows.map((r) => r.cents));
  return (
    <View style={styles.rows}>
      <Text variant="caption" tone="muted">
        {t.period(f.dayMonth(chart.from), f.dayMonth(chart.to))}
      </Text>
      {rows.map((r) => (
        <View key={r.category} style={styles.row}>
          <View style={styles.rowText}>
            <Text variant="footnote" numberOfLines={1} style={styles.shrink}>
              {r.category}
            </Text>
            <Text variant="footnote" tone="ink2" numeric>
              {f.money(r.cents, currency, { whole: true })}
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
              <Text variant="footnote" tone={over ? 'negative' : 'ink2'} numeric>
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
