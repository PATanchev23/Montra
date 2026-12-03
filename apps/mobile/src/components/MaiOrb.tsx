import { StyleSheet, View } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { useColors } from '../theme';

/** The orb's own size; the swipe scales it up to this. */
export const ORB = 56;
/** The glow around it. */
const GLOW = 168;

/** A few of MAI's waveform columns, small, inside the orb: how tall each stands. */
const VOICE = [1, 2, 3, 2, 1];

/**
 * MAI's orb: what a swipe from Home's left edge brings out. An ink disc with a
 * soft glow and MAI's dot waveform inside, in the app's own monochrome. It
 * grows from nothing in place as the finger travels (`pull`, 0 to 1 at the point where
 * letting go opens MAI); past that point it is `armed`, glows more and its
 * dots wake. Then MAI blooms out of it (`open`), and it fades into MAI.
 * It stays where the caller puts its centre (`x`, `y`). Drawn with transforms
 * and opacity only, so it never holds up the finger.
 */
export function MaiOrb({
  pull,
  armed,
  open,
  x,
  y,
}: {
  pull: SharedValue<number>;
  armed: SharedValue<number>;
  open: SharedValue<number>;
  x: SharedValue<number>;
  y: SharedValue<number>;
}) {
  const c = useColors();

  const place = useAnimatedStyle(() => {
    const grow = Math.min(1, pull.value);
    // Past the point, it stretches only a little further: it is ready.
    const over = Math.max(0, pull.value - 1);
    const size = 0.15 + 0.85 * grow + 0.12 * (over / (1 + over));
    const bloom = 1 + 0.5 * open.value;
    return {
      opacity:
        interpolate(pull.value, [0, 0.12], [0, 1], Extrapolation.CLAMP) *
        interpolate(open.value, [0.2, 0.7], [1, 0], Extrapolation.CLAMP),
      transform: [
        { translateX: x.value - GLOW / 2 },
        { translateY: y.value - GLOW / 2 },
        { scale: size * bloom * (1 + 0.08 * armed.value) },
      ],
    };
  });

  const glow = useAnimatedStyle(() => ({
    opacity: 0.45 + 0.55 * armed.value,
    transform: [{ scale: 0.8 + 0.3 * armed.value }],
  }));

  return (
    <Animated.View style={[styles.frame, place]} pointerEvents="none">
      <Animated.View style={[StyleSheet.absoluteFill, glow]}>
        <Svg width={GLOW} height={GLOW}>
          <Defs>
            <RadialGradient id="maiGlow" cx="50%" cy="50%" r="50%">
              <Stop offset="0.3" stopColor={c.ink} stopOpacity={0.28} />
              <Stop offset="1" stopColor={c.ink} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={GLOW / 2} cy={GLOW / 2} r={GLOW / 2} fill="url(#maiGlow)" />
        </Svg>
      </Animated.View>
      <View style={[styles.disc, { backgroundColor: c.ink }]}>
        {VOICE.map((tall, i) => (
          <VoiceColumn key={i} tall={tall} armed={armed} ink={c.canvas} index={i} />
        ))}
      </View>
    </Animated.View>
  );
}

/** One column of the orb's voice; it stands up when the orb is armed. */
function VoiceColumn({
  tall,
  armed,
  ink,
  index,
}: {
  tall: number;
  armed: SharedValue<number>;
  ink: string;
  index: number;
}) {
  const style = useAnimatedStyle(() => ({
    transform: [{ scaleY: 0.45 + 0.55 * armed.value }],
    opacity: 0.55 + 0.45 * armed.value,
  }));
  return (
    <Animated.View style={[styles.column, style]}>
      {Array.from({ length: tall * 2 - 1 }, (_, k) => (
        <View
          key={k}
          style={[
            styles.dot,
            { backgroundColor: ink, opacity: index === 2 && k === tall - 1 ? 1 : 0.85 },
          ]}
        />
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  frame: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: GLOW,
    height: GLOW,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disc: {
    width: ORB,
    height: ORB,
    borderRadius: ORB / 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  column: { alignItems: 'center', gap: 2 },
  dot: { width: 4, height: 4, borderRadius: 2 },
});
