import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import {
  GestureDetector,
  useExclusiveGestures,
  usePanGesture,
  useTapGesture,
} from 'react-native-gesture-handler';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import { radius, useColors } from '../theme';
import { Press } from './Pressable';
import { Text } from './Text';

/*
 * Montra's charts on a phone stay small and inline: one smooth outlook line
 * and paired month bars. Each draws itself in once, from the
 * baseline or the left edge, and simply appears under Reduce Motion. Every
 * chart carries a spoken summary; the figures beside it are the readout.
 */

const ease = Easing.bezier(0.22, 1, 0.36, 1);

export function useReveal(delay = 0, duration = 700) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) return;
    progress.value = withDelay(delay, withTiming(1, { duration, easing: ease }));
  }, [delay, duration, progress, reduced]);
  return progress;
}

export type OutlookPoint = { date: string; cents: number; projected: boolean };

/**
 * Reading a line with a finger: drag sideways along it (or tap) and the point
 * under the finger is picked, with a light tick at each new one. A vertical
 * drag still scrolls the page. The pick fades a moment after the finger lifts.
 */
export function useScrub(count: number, indexAt: (x: number) => number) {
  const [index, setIndex] = useState<number | null>(null);
  const at = useRef(indexAt);
  at.current = indexAt;
  const last = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const show = (x: number) => {
    clearTimeout(timer.current);
    if (count < 2) return;
    const i = Math.min(count - 1, Math.max(0, at.current(x)));
    if (i !== last.current) {
      last.current = i;
      Haptics.selectionAsync().catch(() => {});
    }
    setIndex(i);
  };
  const hideSoon = (ms: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      last.current = null;
      setIndex(null);
    }, ms);
  };
  const pan = usePanGesture({
    runOnJS: true,
    activeOffsetX: [-6, 6],
    failOffsetY: [-12, 12],
    onActivate: (e) => show(e.x),
    onUpdate: (e) => show(e.x),
    onFinalize: () => hideSoon(1500),
  });
  const tap = useTapGesture({
    runOnJS: true,
    onActivate: (e) => {
      show(e.x);
      hideSoon(2500);
    },
  });
  return { gesture: useExclusiveGestures(pan, tap), index };
}

/** A smooth curve's segments through the points, never swinging past them (monotone cubic). */
export function segments(pts: { x: number; y: number }[]): string[] {
  const n = pts.length;
  const slope = pts.slice(1).map((p, i) => (p.y - pts[i]!.y) / (p.x - pts[i]!.x || 1));
  const tangent = pts.map((_, i) => {
    if (i === 0) return slope[0] ?? 0;
    if (i === n - 1) return slope[n - 2] ?? 0;
    const before = slope[i - 1]!;
    const after = slope[i]!;
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  return pts.slice(1).map((to, i) => {
    const from = pts[i]!;
    const third = (to.x - from.x) / 3;
    return `C ${from.x + third} ${from.y + tangent[i]! * third} ${to.x - third} ${to.y - tangent[i + 1]! * third} ${to.x} ${to.y}`;
  });
}

/**
 * The balance from a few weeks back to 90 days ahead: solid for what
 * happened, dotted for the projection, a dot for today and a ring for the
 * lowest point ahead (red only when that is below the warning level or zero).
 */
export function OutlookLine({
  points,
  lowIndex,
  lowIsWarning,
  height = 88,
  label,
  onScrub,
}: {
  points: OutlookPoint[];
  lowIndex: number;
  lowIsWarning: boolean;
  height?: number;
  label: string;
  /** The point under the reader's finger, or null once it has gone. */
  onScrub?: (point: OutlookPoint | null) => void;
}) {
  const c = useColors();
  const [width, setWidth] = useState(0);
  const reveal = useReveal(120, 900);
  const clip = useAnimatedStyle(() => ({ width: `${reveal.value * 100}%` }));

  const stroke = c.chart;
  const ground = c.surface;
  const padX = 7;
  const padY = 10;
  const values = points.map((p) => p.cents);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const at = points.map((p, i) => ({
    x: points.length < 2 ? 0 : (i / (points.length - 1)) * (width - padX * 2) + padX,
    y: max === min ? height / 2 : padY + (1 - (p.cents - min) / (max - min)) * (height - padY * 2),
  }));
  const todayIndex = Math.max(0, points.findIndex((p) => p.projected) - 1);
  const first = at[0];
  const today = at[todayIndex];
  const low = at[lowIndex];
  const last = at.at(-1);
  // One curve for the whole line, so past and outlook meet without a kink.
  const curve = segments(at);
  const zero = min < 0 && max > 0 ? padY + (max / (max - min)) * (height - padY * 2) : null;
  const step = points.length < 2 ? 1 : (width - padX * 2) / (points.length - 1);
  const { gesture, index } = useScrub(points.length, (x) => Math.round((x - padX) / step));
  const picked = index === null ? undefined : at[index];
  // Told only when the pick moves: the parent's points are rebuilt on each of its renders.
  const latest = useRef({ onScrub, points });
  latest.current = { onScrub, points };
  useEffect(() => {
    const { onScrub: report, points: all } = latest.current;
    report?.(index === null ? null : (all[index] ?? null));
  }, [index]);

  return (
    <GestureDetector gesture={gesture}>
      <View
        onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
        style={{ height }}
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
      >
        {width > 0 && points.length > 1 && first && today && low && last && (
          <Animated.View style={[StyleSheet.absoluteFill, styles.clip, clip]}>
            <Svg width={width} height={height}>
              <Defs>
                <LinearGradient id="outlook" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={stroke} stopOpacity={0.16} />
                  <Stop offset="1" stopColor={stroke} stopOpacity={0} />
                </LinearGradient>
              </Defs>
              <Path
                d={`M ${first.x} ${first.y} ${curve.join(' ')} L ${last.x} ${height} L ${first.x} ${height} Z`}
                fill="url(#outlook)"
              />
              {zero !== null && (
                <Line
                  x1={0}
                  x2={width}
                  y1={zero}
                  y2={zero}
                  stroke={c.lineStrong}
                  strokeDasharray="2 4"
                  strokeWidth={1}
                />
              )}
              <Path
                d={`M ${first.x} ${first.y} ${curve.slice(0, todayIndex).join(' ')}`}
                fill="none"
                stroke={stroke}
                strokeWidth={2.5}
                strokeLinecap="round"
              />
              <Path
                d={`M ${today.x} ${today.y} ${curve.slice(todayIndex).join(' ')}`}
                fill="none"
                stroke={stroke}
                strokeOpacity={0.75}
                strokeWidth={2.5}
                strokeDasharray="0.5 6"
                strokeLinecap="round"
              />
              <Circle
                cx={today.x}
                cy={today.y}
                r={6}
                fill={stroke}
                stroke={ground}
                strokeWidth={2.5}
              />
              <Circle
                cx={low.x}
                cy={low.y}
                r={5}
                fill={lowIsWarning ? c.negative : ground}
                stroke={lowIsWarning ? ground : stroke}
                strokeWidth={2.5}
              />
              {picked && (
                <>
                  <Line
                    x1={picked.x}
                    x2={picked.x}
                    y1={0}
                    y2={height}
                    stroke={c.lineStrong}
                    strokeWidth={1}
                  />
                  <Circle
                    cx={picked.x}
                    cy={picked.y}
                    r={6}
                    fill={stroke}
                    stroke={ground}
                    strokeWidth={2.5}
                  />
                </>
              )}
            </Svg>
          </Animated.View>
        )}
      </View>
    </GestureDetector>
  );
}

/**
 * The last months as paired bars, money in (ink) beside money out (grey), as on the website.
 * Tapping a month picks it; the others step back.
 */
export function MonthBars({
  months,
  selected,
  onSelect,
  height = 104,
}: {
  months: { key: string; label: string; spoken: string; inCents: number; outCents: number }[];
  selected: string;
  onSelect: (key: string) => void;
  height?: number;
}) {
  const c = useColors();
  const max = Math.max(1, ...months.flatMap((m) => [m.inCents, m.outCents]));
  return (
    <View style={styles.months}>
      {months.map((m, i) => {
        const on = m.key === selected;
        return (
          <Press
            key={m.key}
            onPress={() => onSelect(m.key)}
            accessibilityLabel={m.spoken}
            accessibilityState={{ selected: on }}
            style={[styles.month, on && { backgroundColor: c.selected }]}
          >
            <View style={[styles.pair, { height, opacity: on ? 1 : 0.7 }]}>
              <Bar share={m.inCents / max} color={c.chart} delay={i * 40} />
              <Bar share={m.outCents / max} color={c.chart2} delay={i * 40 + 20} />
            </View>
            <Text variant="caption" tone={on ? 'ink' : 'muted'} weight={on ? '600' : '400'}>
              {m.label}
            </Text>
          </Press>
        );
      })}
    </View>
  );
}

function Bar({ share, color, delay }: { share: number; color: string; delay: number }) {
  const reveal = useReveal(delay, 550);
  const fill = useAnimatedStyle(() => ({ height: `${Math.max(share, 0) * reveal.value * 100}%` }));
  return (
    <Animated.View
      style={[styles.bar, { backgroundColor: color, minHeight: share > 0 ? 4 : 0 }, fill]}
    />
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  months: { flexDirection: 'row' },
  month: {
    flex: 1,
    alignItems: 'center',
    gap: 8,
    paddingTop: 10,
    paddingBottom: 8,
    borderRadius: radius.control,
  },
  pair: { flexDirection: 'row', alignItems: 'flex-end', gap: 3 },
  bar: { width: 12, borderRadius: 6 },
});
