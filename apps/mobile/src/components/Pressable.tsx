import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { motion } from '../theme';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * A press that answers the finger: the surface settles a little under it and
 * springs back, with an optional light tick.
 */
export function Press({
  children,
  style,
  haptic,
  onPress,
  scaleTo = 0.97,
  ...props
}: Omit<PressableProps, 'style' | 'children'> & {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  haptic?: boolean;
  scaleTo?: number;
}) {
  const reduced = useReducedMotion();
  const pressed = useSharedValue(0);
  const animated = useAnimatedStyle(() =>
    reduced
      ? { opacity: 1 - pressed.value * 0.35 }
      : {
          transform: [{ scale: 1 - pressed.value * (1 - scaleTo) }],
          opacity: 1 - pressed.value * 0.12,
        },
  );
  return (
    <AnimatedPressable
      {...props}
      accessibilityRole={props.accessibilityRole ?? 'button'}
      onPressIn={(e) => {
        pressed.value = withTiming(1, { duration: 90 });
        props.onPressIn?.(e);
      }}
      onPressOut={(e) => {
        pressed.value = withSpring(0, motion.spring);
        props.onPressOut?.(e);
      }}
      onPress={(e) => {
        if (haptic) Haptics.selectionAsync().catch(() => {});
        onPress?.(e);
      }}
      style={[style, animated]}
    >
      {children}
    </AnimatedPressable>
  );
}
