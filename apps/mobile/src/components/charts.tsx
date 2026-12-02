import { useEffect, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { radius, useColors } from '../theme';

/*
 * Montra's charts on a phone stay small and inline: an outlook line a thumb
 * tall, slim capsules. Each draws itself in once, from the baseline or the
 * left edge, and simply appears under Reduce Motion. Every chart carries a
 * spoken summary; the figures beside it are the readout.
 */

const ease = Easing.bezier(0.22, 1, 0.36, 1);

function useReveal(delay = 0, duration = 700) {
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
 * The balance from a few weeks back to 90 days ahead: solid for what
 * happened, dashed for the projection, a dot for today and one for the
 * lowest point ahead (red only when that is below the warning level or zero).
 */
export function OutlookLine({
  points,
  lowIndex,
  lowIsWarning,
  height = 56,
  label,
}: {
  points: OutlookPoint[];
  lowIndex: number;
  lowIsWarning: boolean;
  height?: number;
  label: string;
}) {
  const c = useColors();
  const [width, setWidth] = useState(0);
  const reveal = useReveal(120, 900);
  const clip = useAnimatedStyle(() => ({ width: `${reveal.value * 100}%` }));

  const values = points.map((p) => p.cents);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = 6;
  const x = (i: number) =>
    points.length < 2 ? 0 : (i / (points.length - 1)) * (width - pad * 2) + pad;
  const y = (v: number) =>
    max === min ? height / 2 : pad + (1 - (v - min) / (max - min)) * (height - pad * 2);
  const todayIndex = Math.max(0, points.findIndex((p) => p.projected) - 1);
  const coords = (from: number, to: number) =>
    points
      .slice(from, to + 1)
      .map((p, k) => `${x(from + k)},${y(p.cents)}`)
      .join(' ');
  const zeroInRange = min < 0 && max > 0;

  return (
    <View
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={{ height }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
    >
      {width > 0 && points.length > 1 && (
        <Animated.View style={[StyleSheet.absoluteFill, styles.clip, clip]}>
          <Svg width={width} height={height}>
            <Line
              x1={0}
              x2={width}
              y1={height - 1}
              y2={height - 1}
              stroke={c.lineSoft}
              strokeWidth={1}
            />
            {zeroInRange && (
              <Line
                x1={0}
                x2={width}
                y1={y(0)}
                y2={y(0)}
                stroke={c.lineStrong}
                strokeDasharray="2 4"
                strokeWidth={1}
              />
            )}
            <Polyline
              points={coords(0, todayIndex)}
              fill="none"
              stroke={c.chart}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <Polyline
              points={coords(todayIndex, points.length - 1)}
              fill="none"
              stroke={c.chart}
              strokeWidth={2}
              strokeDasharray="3 5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <Circle cx={x(todayIndex)} cy={y(points[todayIndex]!.cents)} r={4} fill={c.chart} />
            <Circle
              cx={x(lowIndex)}
              cy={y(points[lowIndex]!.cents)}
              r={4.5}
              fill={lowIsWarning ? c.negative : c.surface}
              stroke={lowIsWarning ? c.negative : c.chart}
              strokeWidth={2}
            />
          </Svg>
        </Animated.View>
      )}
    </View>
  );
}

/** A horizontal capsule: how much of a limit is used; ink, red once past the limit. */
export function CapsuleBar({
  value,
  limit,
  pace,
  delay = 0,
  height = 8,
}: {
  value: number;
  limit: number;
  /** Where spending would be if spread evenly over the month: a hairline tick. */
  pace?: number;
  delay?: number;
  height?: number;
}) {
  const c = useColors();
  const over = value > limit;
  const share = limit > 0 ? Math.min(value / limit, 1) : 0;
  const reveal = useReveal(delay, 650);
  const fill = useAnimatedStyle(() => ({ width: `${share * reveal.value * 100}%` }));
  return (
    <View style={[styles.track, { height, backgroundColor: c.chartTrack }]}>
      <Animated.View
        style={[
          styles.fill,
          { backgroundColor: over ? c.negative : c.chart, minWidth: value > 0 ? height : 0 },
          fill,
        ]}
      />
      {pace !== undefined && limit > 0 && pace < limit && (
        <View
          style={[
            styles.pace,
            { left: `${(pace / limit) * 100}%`, backgroundColor: c.surface, height: height + 4 },
          ]}
        />
      )}
    </View>
  );
}

/** Small paired capsules per month: money in (ink) beside money out (grey). */
export function MonthCapsules({
  months,
  height = 72,
  label,
}: {
  months: { key: string; inCents: number; outCents: number; projected?: boolean }[];
  height?: number;
  label: string;
}) {
  const c = useColors();
  const max = Math.max(1, ...months.flatMap((m) => [m.inCents, m.outCents]));
  return (
    <View
      style={[styles.months, { height }]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
    >
      {months.map((m, i) => (
        <View key={m.key} style={styles.pair}>
          <Capsule
            share={m.inCents / max}
            color={c.chart}
            track={c.chartTrack}
            delay={i * 40}
            projected={m.projected}
          />
          <Capsule
            share={m.outCents / max}
            color={c.chart2}
            track={c.chartTrack}
            delay={i * 40 + 20}
            projected={m.projected}
          />
        </View>
      ))}
    </View>
  );
}

function Capsule({
  share,
  color,
  track,
  delay,
  projected,
}: {
  share: number;
  color: string;
  track: string;
  delay: number;
  projected?: boolean;
}) {
  const reveal = useReveal(delay, 550);
  const fill = useAnimatedStyle(() => ({ height: `${Math.max(share, 0) * reveal.value * 100}%` }));
  return (
    <View style={[styles.capsule, { backgroundColor: track }]}>
      <Animated.View
        style={[
          styles.capsuleFill,
          { backgroundColor: color, minHeight: share > 0 ? 10 : 0, opacity: projected ? 0.45 : 1 },
          fill,
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  track: { borderRadius: radius.pill, overflow: 'hidden', justifyContent: 'center' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: radius.pill },
  pace: { position: 'absolute', width: 2, marginLeft: -1, top: -2 },
  months: { flexDirection: 'row', alignItems: 'stretch', justifyContent: 'space-between', gap: 10 },
  pair: { flex: 1, flexDirection: 'row', gap: 3, justifyContent: 'center' },
  capsule: { width: 10, borderRadius: radius.pill, justifyContent: 'flex-end', overflow: 'hidden' },
  capsuleFill: { width: '100%', borderRadius: radius.pill },
});
