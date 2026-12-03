import { useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { useColors } from '../theme';

/*
 * MAI's presence: Home's horizon dots gathered into a voice. Columns of ink
 * dots stand tallest and darkest at the centre and fade outwards, like a
 * waveform seen through the horizon. They breathe while MAI waits, a wave runs
 * through them while it reads the figures, and they flutter while it answers.
 * They rise with the swipe that brings MAI in (`open`), and fold into a thin
 * band once a conversation starts (`folded`), where they keep speaking for it.
 * Under Reduce Motion they stand still at their resting shape.
 */

/** What MAI is doing: waiting, reading the figures, or answering. */
export type MaiMood = 'idle' | 'thinking' | 'speaking';

const COLS = 17;
/** Dots above (and below) a column's middle dot at full height. */
const HALF = 4;
const BAND = 40;
/** The clock's lap; every mood's period divides it, so the lap never shows. */
const LAP_S = 60;

/** The waveform's resting outline across the columns: uneven, tallest just left of centre. */
const OUTLINE = [1, 2, 1, 3, 4, 6, 7, 9, 6, 8, 5, 5, 4, 3, 1, 2, 1].map((n) => n / 9);

export function MaiDots({
  mood,
  open,
  folded,
  active,
}: {
  mood: MaiMood;
  /** 0 on Home to 1 on MAI: the dots rise with the swipe. */
  open: SharedValue<number>;
  /** A conversation is on: a thin band at the top. */
  folded: boolean;
  /** False while MAI is not in front, so nothing moves out of sight. */
  active: boolean;
}) {
  const c = useColors();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  // A short phone gives the dots' room back to the greeting and the questions.
  const tall = Math.round(Math.min(196, Math.max(140, useWindowDimensions().height * 0.23)));

  const clock = useSharedValue(0);
  const idle = useSharedValue(mood === 'idle' ? 1 : 0);
  const thinking = useSharedValue(mood === 'thinking' ? 1 : 0);
  const speaking = useSharedValue(mood === 'speaking' ? 1 : 0);
  const fold = useSharedValue(folded ? 1 : 0);

  useEffect(() => {
    const blend = { duration: 450, easing: Easing.inOut(Easing.cubic) };
    idle.value = withTiming(mood === 'idle' ? 1 : 0, blend);
    thinking.value = withTiming(mood === 'thinking' ? 1 : 0, blend);
    speaking.value = withTiming(mood === 'speaking' ? 1 : 0, blend);
  }, [mood, idle, thinking, speaking]);

  useEffect(() => {
    const duration = reduced ? 0 : 520;
    fold.value = withTiming(folded ? 1 : 0, { duration, easing: Easing.inOut(Easing.cubic) });
  }, [folded, reduced, fold]);

  useEffect(() => {
    if (reduced || !active) {
      cancelAnimation(clock);
      return;
    }
    clock.value = withRepeat(
      withTiming(clock.value + 1, { duration: LAP_S * 1000, easing: Easing.linear }),
      -1,
    );
    return () => cancelAnimation(clock);
  }, [reduced, active, clock]);

  const frame = useAnimatedStyle(() => ({
    height: tall + (BAND - tall) * fold.value,
  }));

  const gap = width > 0 ? Math.min(20, (width - 40) / (COLS - 1)) : 18;
  const left = width > 0 ? (width - gap * (COLS - 1)) / 2 : 0;

  return (
    <Animated.View
      style={[styles.frame, frame]}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
    >
      {/* One shape per column, redrawn on the UI thread: light enough to leave scrolling smooth. */}
      {width > 0 && (
        <Svg width={width} height={tall} style={StyleSheet.absoluteFill}>
          {OUTLINE.map((outline, col) => (
            <Column
              key={col}
              col={col}
              x={left + col * gap}
              outline={outline}
              tall={tall}
              ink={c.ink}
              still={reduced}
              clock={clock}
              idle={idle}
              thinking={thinking}
              speaking={speaking}
              fold={fold}
              open={open}
            />
          ))}
        </Svg>
      )}
    </Animated.View>
  );
}

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** One column of dots, drawn as a single path whose dots grow and shrink with MAI's state. */
function Column({
  col,
  x,
  outline,
  tall,
  ink,
  still,
  clock,
  idle,
  thinking,
  speaking,
  fold,
  open,
}: {
  col: number;
  x: number;
  outline: number;
  tall: number;
  ink: string;
  still: boolean;
  clock: SharedValue<number>;
  idle: SharedValue<number>;
  thinking: SharedValue<number>;
  speaking: SharedValue<number>;
  fold: SharedValue<number>;
  open: SharedValue<number>;
}) {
  // Nearer the middle column: larger and darker dots.
  const centre = 1 - Math.abs(col - (COLS - 1) / 2) / ((COLS - 1) / 2);
  const size = 4 + 4 * centre;
  const shade = 0.22 + 0.78 * centre;

  const shape = useAnimatedProps(() => {
    const t = clock.value * LAP_S;
    const tau = Math.PI * 2;
    // Each mood's height for this column, between 0 and 1.
    const breathe = 0.78 + 0.22 * Math.sin((tau * t) / 5 + col * 0.55);
    const wave = 0.3 + 0.7 * Math.max(0, Math.sin((tau * t) / 1.5 - col * 0.48));
    const flutter = 0.62 + 0.38 * Math.sin((tau * t) / 0.6 + col * 1.9);
    const level = still
      ? 1
      : idle.value * breathe + thinking.value * wave + speaking.value * flutter;
    const folded = fold.value;
    const rise = Math.min(1, open.value * 1.15);
    // How many dots this column lights, out from its middle one.
    const lit = outline * level * (HALF - (HALF - 1) * folded) * rise;
    const step = (tall / 196) * 20;
    const spacing = step - (step - 9) * folded;
    const height = tall + (BAND - tall) * folded;
    // Every other column sits half a step lower, as dot screens do; flat when folded.
    const offset = col % 2 === 1 ? (spacing / 2) * (1 - folded) : 0;
    let d = '';
    for (let k = -HALF; k <= HALF; k++) {
      const reach = Math.abs(k);
      // The middle dot always shows, swelling with the level, so the folded band still moves.
      const on =
        reach === 0
          ? (0.55 + 0.45 * Math.min(1, level)) * rise
          : Math.min(1, Math.max(0, lit - reach + 1));
      if (on < 0.05) continue;
      const r = (size / 2) * (0.45 + 0.55 * on);
      const y = height / 2 + k * spacing + offset;
      d += `M${x - r},${y}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0`;
    }
    return { d: d || 'M0,0' };
  });

  return <AnimatedPath animatedProps={shape} fill={ink} fillOpacity={shade} />;
}

const styles = StyleSheet.create({
  frame: { alignSelf: 'stretch', overflow: 'hidden' },
});
