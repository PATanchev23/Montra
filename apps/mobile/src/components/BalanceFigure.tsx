import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  FadeOutUp,
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import type { BalanceChange } from '../balanceChange';
import { useT } from '../i18n';
import { useFormat } from '../i18n/format';
import { radius, tabular, type, useColors } from '../theme';
import { Text } from './Text';

/** How long the figure takes to move from the old balance to the new one. */
const ROLL_MS = 900;
/** How long the amount added stays in place of the label. */
const SHOW_MS = 2400;

/**
 * Home's balance, with its label above. When a transaction was just added
 * (`change`), it shows it once: the amount, green for money in and red for
 * money out, rises into the label's place; the figure counts from the old
 * balance to the new one, swells a little and glows in the same colour, then
 * settles. With reduced motion the amount still shows, without movement.
 */
export function BalanceFigure({
  cents,
  currency,
  label,
  change,
}: {
  cents: number;
  currency: string;
  label: string;
  change: BalanceChange | null;
}) {
  const f = useFormat();
  const t = useT();
  const c = useColors();
  const reduced = useReducedMotion();
  // The figure while it counts; the balance itself the rest of the time.
  const [rolling, setRolling] = useState<number | null>(null);
  const [shown, setShown] = useState<BalanceChange | null>(null);
  const glow = useSharedValue(0);
  const scale = useSharedValue(1);
  const tone = shown?.type === 'INCOME' ? c.positive : c.negative;

  useEffect(() => {
    if (!change) return;
    const signed = change.type === 'INCOME' ? change.amountCents : -change.amountCents;
    setShown(change);
    AccessibilityInfo.announceForAccessibility(
      t.home.changed(f.money(signed, currency, { sign: true }), f.money(cents, currency)),
    );
    const hide = setTimeout(() => setShown(null), SHOW_MS);
    if (reduced) return () => clearTimeout(hide);

    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    glow.value = withSequence(
      withTiming(1, { duration: 240 }),
      withDelay(ROLL_MS, withTiming(0, { duration: 700 })),
    );
    scale.value = withSequence(
      withTiming(1.06, { duration: 220, easing: Easing.out(Easing.quad) }),
      withSpring(1, { damping: 11, stiffness: 170 }),
    );

    // Counts only when the balance moved (a transaction dated ahead does not move it).
    let frame = 0;
    const from = change.fromCents;
    if (from !== null && from !== cents) {
      const start = Date.now();
      const tick = () => {
        const p = Math.min(1, (Date.now() - start) / ROLL_MS);
        const eased = 1 - Math.pow(1 - p, 3);
        setRolling(p < 1 ? Math.round(from + (cents - from) * eased) : null);
        if (p < 1) frame = requestAnimationFrame(tick);
      };
      setRolling(from);
      frame = requestAnimationFrame(tick);
    }
    return () => {
      clearTimeout(hide);
      cancelAnimationFrame(frame);
      setRolling(null);
    };
    // Plays once per change; the balance it ends on is the one fetched with it.
  }, [change]);

  const figureStyle = useAnimatedStyle(() => ({
    color: interpolateColor(glow.value, [0, 1], [c.ink, tone]),
    transform: [{ scale: scale.value }],
  }));

  const parts = f.moneyParts(rolling ?? cents, currency);
  const signed = shown && (shown.type === 'INCOME' ? shown.amountCents : -shown.amountCents);

  return (
    <>
      <View style={styles.slot}>
        {shown && signed !== null ? (
          <Animated.View
            key="change"
            entering={reduced ? undefined : FadeInDown.springify().damping(14)}
            exiting={reduced ? undefined : FadeOutUp.duration(260)}
            style={[styles.chip, { backgroundColor: c.hover }]}
          >
            <Text variant="subhead" weight="600" numeric style={{ color: tone }}>
              {f.money(signed, currency, { sign: true })}
            </Text>
          </Animated.View>
        ) : (
          <Animated.View
            key="label"
            entering={reduced ? undefined : FadeIn.duration(260)}
            exiting={reduced ? undefined : FadeOut.duration(160)}
          >
            <Text variant="subhead" style={{ color: c.muted }}>
              {label}
            </Text>
          </Animated.View>
        )}
      </View>
      <Animated.Text
        entering={reduced ? undefined : FadeIn.duration(320)}
        style={[type.balance, tabular, { color: c.ink }, figureStyle]}
        accessibilityLabel={f.money(cents, currency)}
        adjustsFontSizeToFit
        numberOfLines={1}
      >
        {parts.main}
        <Animated.Text style={[type.figure, { color: c.muted }]}>{parts.decimals}</Animated.Text>
      </Animated.Text>
    </>
  );
}

const styles = StyleSheet.create({
  // The label's line, kept the same height whichever of the two is in it.
  slot: { minHeight: 26, alignItems: 'center', justifyContent: 'center' },
  chip: { paddingHorizontal: 10, paddingVertical: 2, borderRadius: radius.pill },
});
