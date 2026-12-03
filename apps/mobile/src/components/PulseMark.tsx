import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

/*
 * Ask Montra's presence, as on the website: four capsules on one line, like a
 * voice's waveform.
 *   idle       each breathes on its own slow cycle, out of step
 *   thinking   a wave runs through them while the figures are read
 *   speaking   a quicker, shallower flutter while the answer arrives
 * Under Reduce Motion they stand still at their resting heights.
 */
export type PulseMood = 'idle' | 'thinking' | 'speaking';

const SIZES = {
  sm: { height: 16, width: 3, gap: 2 },
  md: { height: 22, width: 4, gap: 2.5 },
  lg: { height: 48, width: 9, gap: 6 },
} as const;

/** Resting heights, as a share of the mark's height: uneven, tallest inside. */
const REST = [0.46, 1, 0.72, 0.58];
const soft = Easing.inOut(Easing.sin);

export function PulseMark({
  mood = 'idle',
  size = 'md',
  color,
}: {
  mood?: PulseMood;
  size?: keyof typeof SIZES;
  color: string;
}) {
  const dims = SIZES[size];
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{ flexDirection: 'row', alignItems: 'center', height: dims.height, gap: dims.gap }}
    >
      {REST.map((rest, i) => (
        <Capsule key={i} index={i} rest={rest} mood={mood} dims={dims} color={color} />
      ))}
    </View>
  );
}

function Capsule({
  index,
  rest,
  mood,
  dims,
  color,
}: {
  index: number;
  rest: number;
  mood: PulseMood;
  dims: { height: number; width: number };
  color: string;
}) {
  const reduced = useReducedMotion();
  const share = useSharedValue(rest);
  useEffect(() => {
    cancelAnimation(share);
    if (reduced) {
      share.value = rest;
      return;
    }
    if (mood === 'idle') {
      const half = 1500 + index * 260;
      share.value = withDelay(
        index * 350,
        withRepeat(
          withSequence(
            withTiming(rest * 0.68, { duration: half, easing: soft }),
            withTiming(rest, { duration: half, easing: soft }),
          ),
          -1,
        ),
      );
    } else if (mood === 'thinking') {
      share.value = withDelay(
        index * 130,
        withRepeat(
          withSequence(
            withTiming(1, { duration: 340, easing: soft }),
            withTiming(0.28, { duration: 340, easing: soft }),
          ),
          -1,
        ),
      );
    } else {
      share.value = withRepeat(
        withSequence(
          withTiming(rest * 0.62, { duration: 170 + index * 45, easing: soft }),
          withTiming(Math.min(1, rest * 1.12), { duration: 190 + index * 35, easing: soft }),
        ),
        -1,
      );
    }
    return () => cancelAnimation(share);
  }, [index, mood, reduced, rest, share]);
  const style = useAnimatedStyle(() => ({
    height: Math.max(share.value, 0.18) * dims.height,
  }));
  return (
    <Animated.View
      style={[{ width: dims.width, borderRadius: dims.width / 2, backgroundColor: color }, style]}
    />
  );
}
