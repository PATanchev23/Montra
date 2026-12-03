import { BlurView } from 'expo-blur';
import { useState, type ReactNode } from 'react';
import { Platform, RefreshControl, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { space, useColors } from '../theme';
import { Press } from './Pressable';
import { Text } from './Text';

const COMPACT_BAR = 50;

/**
 * A screen that opens on its hero: one thing to read, centred, on the
 * page. Scrolling moves the hero back and away while its title and
 * figure hand off to a compact bar, so neither ever leaves the screen.
 */
export function HeroScreen({
  hero: content,
  title,
  figure,
  onRefresh,
  still = false,
  children,
}: {
  hero: ReactNode;
  /** What the compact bar says once the hero has scrolled away. */
  title: string;
  figure?: string;
  onRefresh: () => Promise<unknown>;
  /** Another page (MAI) is in front: this one takes no scrolling, not even the status bar's tap to the top. */
  still?: boolean;
  children: ReactNode;
}) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [refreshing, setRefreshing] = useState(false);
  const [height, setHeight] = useState(420);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const y = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    y.value = e.contentOffset.y;
  });

  const heroStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.value, [0, height * 0.75], [1, 0], Extrapolation.CLAMP),
    transform: reduced
      ? []
      : [{ scale: interpolate(y.value, [0, height], [1, 0.94], Extrapolation.CLAMP) }],
  }));

  // The bar takes over once the figure has gone under the status bar; until then it takes no touches.
  // A screen that fits has no hand-off; one that barely scrolls finishes it by its end.
  const [view, setView] = useState(0);
  const [total, setTotal] = useState(0);
  const start = Math.min(110, total - view - 50);
  const [barShown, setBarShown] = useState(false);
  useAnimatedReaction(
    () => start > 0 && y.value > start + 20,
    (shown, previous) => {
      if (shown !== previous) scheduleOnRN(setBarShown, shown);
    },
  );
  const barStyle = useAnimatedStyle(() => ({
    opacity: start > 0 ? interpolate(y.value, [start, start + 50], [0, 1], Extrapolation.CLAMP) : 0,
  }));

  return (
    <View style={{ flex: 1, backgroundColor: c.canvas }}>
      <Animated.ScrollView
        ref={scrollRef}
        onScroll={onScroll}
        onLayout={(e) => setView(e.nativeEvent.layout.height)}
        onContentSizeChange={(_, h) => setTotal(h)}
        scrollEventThrottle={16}
        scrollEnabled={!still}
        scrollsToTop={!still}
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={c.ink}
            progressViewOffset={insets.top}
            onRefresh={async () => {
              setRefreshing(true);
              await onRefresh();
              setRefreshing(false);
            }}
          />
        }
      >
        <Animated.View
          style={[{ paddingTop: insets.top + space.sm }, heroStyle]}
          onLayout={(e: LayoutChangeEvent) => setHeight(e.nativeEvent.layout.height)}
        >
          {content}
        </Animated.View>
        <View style={[styles.content, { paddingBottom: insets.bottom + 110 }]}>{children}</View>
      </Animated.ScrollView>

      <Animated.View
        pointerEvents={barShown ? 'box-none' : 'none'}
        accessibilityElementsHidden={!barShown}
        importantForAccessibility={barShown ? 'auto' : 'no-hide-descendants'}
        style={[
          styles.bar,
          { paddingTop: insets.top, height: insets.top + COMPACT_BAR },
          Platform.OS !== 'ios' && { backgroundColor: c.canvas },
          barStyle,
        ]}
      >
        {Platform.OS === 'ios' && (
          <BlurView
            tint={c.scheme === 'dark' ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'}
            intensity={100}
            style={StyleSheet.absoluteFill}
          />
        )}
        <Press
          scaleTo={0.99}
          onPress={() => scrollRef.current?.scrollTo({ y: 0, animated: true })}
          style={styles.barInner}
          accessibilityLabel={figure ? `${title}, ${figure}` : title}
        >
          <Text variant="headline" numberOfLines={1} style={{ flexShrink: 1 }}>
            {title}
          </Text>
          {figure && (
            <Text variant="headline" numeric>
              {figure}
            </Text>
          )}
        </Press>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.lg, gap: space.md },
  bar: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden' },
  barInner: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    gap: space.md,
  },
});
