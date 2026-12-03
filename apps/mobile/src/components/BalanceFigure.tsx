import { useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import type { BalanceChange } from '../balanceChange';
import { useT } from '../i18n';
import { useFormat } from '../i18n/format';
import { radius, tabular, type, useColors } from '../theme';
import { Text } from './Text';

/** How long the figure takes to count from the old balance to the new one. */
const ROLL_MS = 1100;
/** How long the amount added stays in place of the label. */
const SHOW_MS = 2600;

/**
 * Home's balance, with its label above. When a transaction was just added
 * (`change`), it shows it once and quietly: the amount, green for money in
 * and red for money out, fades in where the label was; the figure counts
 * smoothly from the old balance to the new one, its colour easing towards
 * the same green or red and back. Nothing moves or bounces. With reduced
 * motion the amount still shows, and the figure simply changes.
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
  const tint = useSharedValue(0);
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

    const ease = Easing.inOut(Easing.cubic);
    tint.value = withSequence(
      withTiming(1, { duration: 400, easing: ease }),
      withDelay(ROLL_MS, withTiming(0, { duration: 900, easing: ease })),
    );

    // Counts only when the balance moved (a transaction dated ahead does not move it).
    let frame = 0;
    const from = change.fromCents;
    if (from !== null && from !== cents) {
      const start = Date.now();
      const tick = () => {
        const p = Math.min(1, (Date.now() - start) / ROLL_MS);
        // Ease in and out, so the count starts and lands softly.
        const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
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
    color: interpolateColor(tint.value, [0, 1], [c.ink, tone]),
  }));

  const parts = f.moneyParts(rolling ?? cents, currency);
  const signed = shown && (shown.type === 'INCOME' ? shown.amountCents : -shown.amountCents);

  return (
    <>
      <View style={styles.slot}>
        {shown && signed !== null ? (
          <Animated.View
            key="change"
            entering={reduced ? undefined : FadeIn.duration(400)}
            exiting={reduced ? undefined : FadeOut.duration(400)}
            style={styles.layer}
          >
            <View style={[styles.chip, { backgroundColor: c.hover }]}>
              <Text variant="subhead" weight="600" numeric style={{ color: tone }}>
                {f.money(signed, currency, { sign: true })}
              </Text>
            </View>
          </Animated.View>
        ) : (
          <Animated.View
            key="label"
            entering={reduced ? undefined : FadeIn.duration(400)}
            exiting={reduced ? undefined : FadeOut.duration(400)}
            style={styles.layer}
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
  // The label's line: a fixed height, the label and the amount laid over each
  // other, so the crossfade between them moves nothing.
  slot: { height: 26, alignSelf: 'stretch' },
  layer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: { paddingHorizontal: 10, paddingVertical: 2, borderRadius: radius.pill },
});
