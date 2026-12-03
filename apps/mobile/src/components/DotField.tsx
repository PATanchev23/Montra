import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { useColors } from '../theme';
import { segments } from './charts';

/*
 * Montra's horizon: rows of light dots receding into the dark, shaped by the
 * owner's own cash outlook. The nearest ridge is the real line (solid for
 * what happened, dotted for the 90 days ahead); the rows behind it are its
 * echo. They drift slowly, and stay still under Reduce Motion.
 */

const ROWS = 15;
const SAMPLES = 34;
const BLEED = 28;

/** A resting shape for screens whose field carries no outlook. */
const CALM = [0.35, 0.5, 0.62, 0.55, 0.4, 0.3, 0.38, 0.56, 0.7, 0.64, 0.5, 0.42, 0.52];

export function DotField({
  values = CALM,
  ridge,
  today,
  low,
  lowIsWarning = false,
  still = false,
  strength = 1,
}: {
  /** The shape, any scale; equal steps from left to right. */
  values?: number[];
  /** Height of the line at the foot of the field ('fill' takes what there is); without it, only dots. */
  ridge?: number | 'fill';
  today?: number;
  low?: number;
  lowIsWarning?: boolean;
  /** Holds the drift, for instance while the screen is not in front. */
  still?: boolean;
  strength?: number;
}) {
  const c = useColors();
  const reduced = useReducedMotion();
  const [{ w, h }, setSize] = useState({ w: 0, h: 0 });
  const depth = ridge === 'fill' ? Math.max(120, h * 0.6) : (ridge ?? Math.min(h * 0.5, 150));

  const { even, odd, line } = useMemo(() => {
    const min = Math.min(...values);
    const span = Math.max(...values) - min || 1;
    const shape = values.map((v) => (v - min) / span);
    const read = (x: number) => {
      const at = Math.min(Math.max(x, 0), 1) * (shape.length - 1);
      const i = Math.min(Math.floor(at), shape.length - 2);
      const share = at - i;
      const eased = share * share * (3 - 2 * share);
      return shape[i]! + (shape[i + 1]! - shape[i]!) * eased;
    };
    const foot = h - 26;
    const rows = Array.from({ length: ROWS }, (_, r) => {
      const near = 1 - r / ROWS;
      const lift = 14 * r * (0.55 + near * 0.45);
      const amplitude = (depth - 24) * (0.35 + near * 0.55);
      const points = Array.from({ length: SAMPLES }, (_, i) => {
        const u = i / (SAMPLES - 1);
        const ripple = Math.sin(u * 9 + r * 0.75) * 5 + Math.sin(u * 4 - r * 0.4) * 6 * (1 - near);
        return {
          x: -BLEED + u * (w + BLEED * 2),
          y: foot - 6 - lift - read(u + r * 0.018) * amplitude + ripple,
        };
      });
      return {
        d: `M ${points[0]!.x} ${points[0]!.y} ${segments(points).join(' ')}`,
        opacity: Math.pow(near, 1.4) * 0.62 * strength,
        width: 1 + near * 0.9,
      };
    });
    const top = h - depth + 10;
    return {
      even: rows.filter((_, r) => r % 2 === 0),
      odd: rows.filter((_, r) => r % 2 === 1),
      line: shape.map((v, i) => ({
        x: (i / (shape.length - 1)) * w,
        y: top + (1 - v) * (depth - 28),
      })),
    };
  }, [values, w, h, depth, strength]);

  const curve = useMemo(() => segments(line), [line]);
  const first = line[0];
  const last = line.at(-1);
  const now = today === undefined ? undefined : line[today];
  const lowest = low === undefined ? undefined : line[low];

  return (
    <View
      style={[StyleSheet.absoluteFill, styles.clip]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {w > 0 && h > 0 && first && last && (
        <>
          <Drift rows={even} w={w} h={h} dx={10} dy={3} duration={7000} still={still || reduced} />
          <Drift rows={odd} w={w} h={h} dx={-12} dy={-4} duration={9000} still={still || reduced} />
          {ridge !== undefined && now && today !== undefined && (
            <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
              <Defs>
                <LinearGradient id="ridge-ground" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={c.canvas} stopOpacity={0.8} />
                  <Stop offset="0.6" stopColor={c.canvas} stopOpacity={0.8} />
                  <Stop offset="1" stopColor={c.canvas} stopOpacity={0} />
                </LinearGradient>
                <LinearGradient id="ridge-light" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={c.ink} stopOpacity={0.2} />
                  <Stop offset="1" stopColor={c.ink} stopOpacity={0} />
                </LinearGradient>
              </Defs>
              {['ridge-ground', 'ridge-light'].map((fill) => (
                <Path
                  key={fill}
                  d={`M ${first.x} ${first.y} ${curve.join(' ')} L ${last.x} ${h} L ${first.x} ${h} Z`}
                  fill={`url(#${fill})`}
                />
              ))}
              <Path
                d={`M ${first.x} ${first.y} ${curve.slice(0, today).join(' ')}`}
                fill="none"
                stroke={c.ink}
                strokeWidth={2.5}
                strokeLinecap="round"
              />
              <Path
                d={`M ${now.x} ${now.y} ${curve.slice(today).join(' ')}`}
                fill="none"
                stroke={c.ink}
                strokeWidth={2.5}
                strokeDasharray="0.5 6"
                strokeLinecap="round"
              />
              <Circle cx={now.x} cy={now.y} r={11} fill={c.ink} fillOpacity={0.18} />
              <Circle cx={now.x} cy={now.y} r={5} fill={c.ink} />
              {lowest && (
                <Circle
                  cx={lowest.x}
                  cy={lowest.y}
                  r={5}
                  fill={lowIsWarning ? c.negative : c.canvas}
                  stroke={lowIsWarning ? c.canvas : c.ink}
                  strokeWidth={2.5}
                />
              )}
            </Svg>
          )}
        </>
      )}
    </View>
  );
}

type Row = { d: string; opacity: number; width: number };

/** One layer of rows, drifting a few points back and forth as a whole. */
function Drift({
  rows,
  w,
  h,
  dx,
  dy,
  duration,
  still,
}: {
  rows: Row[];
  w: number;
  h: number;
  dx: number;
  dy: number;
  duration: number;
  still: boolean;
}) {
  const c = useColors();
  const phase = useSharedValue(0);
  useEffect(() => {
    if (still) return;
    phase.value = withRepeat(
      withTiming(1, { duration, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
    return () => {
      phase.value = withTiming(0, { duration: 600 });
    };
  }, [duration, phase, still]);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: (phase.value - 0.5) * dx * 2 }, { translateY: phase.value * dy }],
  }));
  return (
    <Animated.View style={[styles.layer, { width: w + BLEED * 2, height: h }, style]}>
      <Svg width={w + BLEED * 2} height={h} viewBox={`${-BLEED} 0 ${w + BLEED * 2} ${h}`}>
        {rows.map((row) => (
          <Path
            key={row.d}
            d={row.d}
            fill="none"
            stroke={c.ink}
            strokeOpacity={row.opacity}
            strokeWidth={row.width}
            strokeDasharray="0.1 7"
            strokeLinecap="round"
          />
        ))}
      </Svg>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  layer: { position: 'absolute', top: 0, left: -BLEED },
});
