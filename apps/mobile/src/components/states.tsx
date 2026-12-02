import { useEffect } from 'react';
import { StyleSheet, View, type DimensionValue, type ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { errorText } from '../api/client';
import { useT } from '../i18n';
import { radius, space, useColors } from '../theme';
import { Icon, type IconName } from './Icon';
import { Press } from './Pressable';
import { Text } from './Text';

/** A placeholder bar that breathes while its data loads; still under Reduce Motion. */
export function Skeleton({
  width = '100%',
  height = 14,
  style,
}: {
  width?: DimensionValue;
  height?: number;
  style?: ViewStyle;
}) {
  const c = useColors();
  const reduced = useReducedMotion();
  const pulse = useSharedValue(0);
  useEffect(() => {
    if (!reduced) pulse.value = withRepeat(withTiming(1, { duration: 900 }), -1, true);
  }, [pulse, reduced]);
  const animated = useAnimatedStyle(() => ({ opacity: 0.55 + pulse.value * 0.45 }));
  return (
    <Animated.View
      style={[
        { width, height, borderRadius: radius.pill, backgroundColor: c.hover },
        style,
        animated,
      ]}
    />
  );
}

/** What went wrong, in the reader's language, and a way to try again. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const c = useColors();
  const t = useT();
  return (
    <View style={styles.block} accessibilityRole="alert">
      <View style={[styles.disc, { backgroundColor: c.negativeSoft }]}>
        <Icon name="offline" size={20} color={c.negative} />
      </View>
      <Text variant="headline" align="center">
        {t.common.errorTitle}
      </Text>
      <Text variant="subhead" tone="muted" align="center">
        {errorText(error)}
      </Text>
      <Press
        onPress={onRetry}
        style={[styles.retry, { borderColor: c.lineStrong, backgroundColor: c.raised }]}
      >
        <Text variant="subhead" weight="600">
          {t.common.retry}
        </Text>
      </Press>
    </View>
  );
}

export function EmptyState({
  icon = 'empty',
  title,
  body,
  children,
}: {
  icon?: IconName;
  title: string;
  body?: string;
  children?: React.ReactNode;
}) {
  const c = useColors();
  return (
    <View style={styles.block}>
      <View style={[styles.disc, { backgroundColor: c.sunken }]}>
        <Icon name={icon} size={20} color={c.ink2} />
      </View>
      <Text variant="headline" align="center">
        {title}
      </Text>
      {body && (
        <Text variant="subhead" tone="muted" align="center">
          {body}
        </Text>
      )}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.xxl,
    paddingHorizontal: space.xxl,
  },
  disc: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.xs,
  },
  retry: {
    marginTop: space.sm,
    minHeight: 44,
    paddingHorizontal: space.xl,
    borderRadius: radius.control,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
