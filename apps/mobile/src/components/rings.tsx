import { useIsFocused } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { useColors } from '../theme';
import { CategoryTile } from './CategoryTile';
import { useReveal } from './charts';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** A category's face inside a ring that fills as its budget is used; red once past the limit. */
export function CategoryRing({
  category,
  value,
  limit,
  size = 56,
  delay = 0,
}: {
  category: string;
  value: number;
  limit: number;
  size?: number;
  delay?: number;
}) {
  const c = useColors();
  const stroke = 3;
  const r = (size - stroke) / 2;
  const around = 2 * Math.PI * r;
  const share = limit > 0 ? Math.min(value / limit, 1) : 0;
  const reveal = useReveal(delay, 800);
  const fill = useAnimatedProps(() => ({
    strokeDashoffset: around * (1 - share * reveal.value),
  }));
  return (
    <View
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={c.chartTrack}
          strokeWidth={stroke}
        />
        {share > 0 && (
          <AnimatedCircle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={value > limit ? c.negative : c.ink}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${around} ${around}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            animatedProps={fill}
          />
        )}
      </Svg>
      <CategoryTile category={category} size={size - 14} />
    </View>
  );
}

const DOTS = 37;
/** How long the dots take to light up to the month's reading. */
const FILL_MS = 1100;
/** One pass of the light along the arc while the budgets load. */
const WAVE_MS = 1500;
/** Whether the dots have lit up from the start once since the app opened. */
let filledOnce = false;

/**
 * The month's budget as an arc of dots, lit as far as it is used; its reading
 * sits inside. The first time it is seen after the app opens, the dots light
 * up in turn from the start of the arc to the reading; after that it is not
 * replayed, and a new reading (spending added) moves the lit end from where
 * it was to where it now is. While the budgets load (`loading`), the arc is
 * there unlit, with a soft light passing along it.
 */
export function DotGauge({
  value,
  limit,
  label,
  loading = false,
  children,
}: {
  value: number;
  limit: number;
  label: string;
  loading?: boolean;
  children: ReactNode;
}) {
  const c = useColors();
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  const [width, setWidth] = useState(0);
  const size = Math.min(width, 300);
  const r = size / 2 - 8;
  const share = !loading && limit > 0 && value > 0 ? Math.min(value / limit, 1) : 0;
  const over = value > limit;
  // A little past a half circle, so the arc cups what it holds.
  const from = Math.PI * 1.1;
  const sweep = Math.PI * 1.2;

  // How far along the arc the dots are lit (0 to `share`), and the loading light's place.
  const lit = useSharedValue(reduced || filledOnce ? share : 0);
  const wave = useSharedValue(0);
  useEffect(() => {
    if (reduced) {
      lit.value = share;
      return;
    }
    if (loading || !focused) return;
    const easing = Easing.inOut(Easing.cubic);
    if (!filledOnce) {
      filledOnce = true;
      lit.value = 0;
      lit.value = withTiming(share, { duration: FILL_MS, easing });
    } else if (lit.value !== share) {
      lit.value = withTiming(share, { duration: 600, easing });
    }
  }, [share, loading, focused, reduced, lit]);
  useEffect(() => {
    if (!loading || reduced) {
      cancelAnimation(wave);
      wave.value = 0;
      return;
    }
    wave.value = 0;
    wave.value = withRepeat(withTiming(1, { duration: WAVE_MS, easing: Easing.linear }), -1);
  }, [loading, reduced, wave]);

  return (
    <View
      style={{ alignItems: 'center' }}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityLabel={label}
      accessibilityState={{ busy: loading }}
    >
      {size > 0 && (
        <View style={{ width: size, height: size * 0.68 }}>
          <Svg width={size} height={size * 0.68} style={{ position: 'absolute' }}>
            {Array.from({ length: DOTS }, (_, i) => {
              const u = i / (DOTS - 1);
              const angle = from - u * sweep;
              return (
                <GaugeDot
                  key={i}
                  at={u}
                  reached={share > 0 && u <= share}
                  cx={size / 2 + Math.cos(angle) * r}
                  cy={size / 2 - Math.sin(angle) * r}
                  lit={lit}
                  wave={wave}
                  loading={loading && !reduced}
                  track={c.lineStrong}
                  ink={over ? c.negative : c.ink}
                />
              );
            })}
          </Svg>
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 34 }}>
            {children}
          </View>
        </View>
      )}
    </View>
  );
}

/**
 * One dot of the gauge: the unlit dot, and over it the lit one, which grows
 * in as the lit share passes this dot. While loading, the unlit dot brightens
 * as the light passes.
 */
function GaugeDot({
  at,
  reached,
  cx,
  cy,
  lit,
  wave,
  loading,
  track,
  ink,
}: {
  at: number;
  /** Whether the month's reading reaches this dot, so it ends lit. */
  reached: boolean;
  cx: number;
  cy: number;
  lit: SharedValue<number>;
  wave: SharedValue<number>;
  loading: boolean;
  track: string;
  ink: string;
}) {
  // 0 until the lit share comes to this dot, then 1 over one dot's step.
  const on = useDerivedValue(() =>
    !reached || lit.value <= 0 ? 0 : Math.min(1, Math.max(0, (lit.value - at) * (DOTS - 1) + 1)),
  );
  const base = useAnimatedProps(() => {
    if (!loading) return { opacity: 1 - on.value };
    // The light: brightest where it is, fading over a sixth of the arc either side.
    const distance = Math.abs(wave.value * 1.3 - 0.15 - at);
    return { opacity: 0.3 + 0.7 * Math.max(0, 1 - distance * 6) };
  });
  const top = useAnimatedProps(() => ({
    opacity: on.value,
    r: 3 + 1.5 * on.value,
  }));
  return (
    <>
      <AnimatedCircle cx={cx} cy={cy} r={3} fill={track} animatedProps={base} />
      <AnimatedCircle cx={cx} cy={cy} r={3} fill={ink} animatedProps={top} />
    </>
  );
}
