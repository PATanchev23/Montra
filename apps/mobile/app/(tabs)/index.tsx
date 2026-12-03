import type { BudgetMonthResponse } from '@montra/shared';
import * as Haptics from 'expo-haptics';
import { router, useIsFocused } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { BackHandler, Keyboard, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useBudgets, useCashFlow } from '../../src/api/queries';
import { takeBalanceChange, type BalanceChange } from '../../src/balanceChange';
import { BalanceFigure } from '../../src/components/BalanceFigure';
import { DotField } from '../../src/components/DotField';
import { HeroScreen } from '../../src/components/HeroScreen';
import { Icon, type IconName } from '../../src/components/Icon';
import { MaiOrb } from '../../src/components/MaiOrb';
import { Press } from '../../src/components/Pressable';
import { CategoryRing } from '../../src/components/rings';
import { ErrorState, Skeleton } from '../../src/components/states';
import { Text } from '../../src/components/Text';
import { useFormat } from '../../src/i18n/format';
import { useT } from '../../src/i18n';
import { lineStatus, monthStatus, outlookOf, outlookStatus, sortLines } from '../../src/insights';
import { AskMontra } from '../../src/screens/AskMontra';
import { useCurrent } from '../../src/session';
import { radius, space, type, useColors } from '../../src/theme';

/*
 * Home: one number and a horizon. The balance stands in front of the owner's
 * own cash outlook, a sentence says whether it holds, round shortcuts lead on,
 * and the budget is told in faces and rings. No other figures live here.
 *
 * MAI (Montra AI) waits at Home's left edge: a swipe from left to right draws
 * out its orb, still at the left edge halfway down, growing with the finger
 * (a light tap as it appears, a firm one once letting go will open MAI), and
 * letting go brings MAI out of the orb. A swipe back (or its arrow, or
 * Android's back) folds MAI back into it.
 */

const PAST_WEEKS = 9;
const FACES = 4;

// The two pages, left to right: MAI, then Home, where the app opens.
const ASK = 0;
const HOME = 1;

export default function Home() {
  const focused = useIsFocused();
  const c = useColors();
  const reduced = useReducedMotion();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [page, setPage] = useState(HOME);
  // MAI is made the first time it is reached, not each time Home opens.
  const [asked, setAsked] = useState(false);

  // How far the swipe has pulled the orb out: 1 is the point where letting go opens MAI.
  const pull = useSharedValue(0);
  // 1 once past that point, eased.
  const armed = useSharedValue(0);
  // How far MAI has bloomed out of the orb: 0 on Home, 1 on MAI.
  const open = useSharedValue(0);
  // The orb's centre, and so the bloom's.
  const orbX = useSharedValue(0);
  const orbY = useSharedValue(0);
  const w = useSharedValue(0);
  const h = useSharedValue(0);
  useEffect(() => {
    w.value = size.w;
    h.value = size.h;
    orbX.value = ORB_X;
    orbY.value = size.h / 2;
  }, [size, w, h, orbX, orbY]);

  // MAI is coming in or going out: Home takes no touches until it is gone again.
  const [covering, setCovering] = useState(false);
  const settle = (next: number) => {
    setPage(next);
    setCovering(false);
  };

  const bloom = (delay = 0) => {
    'worklet';
    scheduleOnRN(setCovering, true);
    armed.value = withDelay(delay, withTiming(0, { duration: 300 }));
    open.value = withDelay(
      delay,
      withTiming(1, { duration: reduced ? 200 : 520, easing: BLOOM }, (done) => {
        if (done) scheduleOnRN(settle, ASK);
      }),
    );
  };
  // MAI closes back into the orb, which then shrinks away into the edge.
  const fold = () => {
    'worklet';
    armed.value = 0;
    pull.value = 1;
    pull.value = withDelay(reduced ? 0 : 320, withTiming(0, { duration: 260, easing: FOLD }));
    open.value = withTiming(0, { duration: reduced ? 200 : 420, easing: FOLD }, (done) => {
      if (done) scheduleOnRN(settle, HOME);
    });
  };

  // From Home: a swipe to the right brings out the orb at the left edge.
  const reach = () => {
    'worklet';
    return Math.min(170, w.value * 0.42);
  };
  const pullOut = usePanGesture({
    enabled: page === HOME,
    activeOffsetX: 14,
    failOffsetY: [-14, 14],
    onActivate: (e) => {
      scheduleOnRN(setAsked, true);
      scheduleOnRN(tap, 'appear');
    },
    onUpdate: (e) => {
      const before = pull.value >= 1;
      pull.value = Math.max(0, e.translationX / reach());
      const past = pull.value >= 1;
      if (past !== before) {
        armed.value = withTiming(past ? 1 : 0, { duration: 160 });
        scheduleOnRN(tap, past ? 'armed' : 'back');
      }
    },
    onDeactivate: (e) => {
      const flung = e.velocityX > 900 && pull.value > 0.45;
      if (!e.canceled && (pull.value >= 1 || flung)) {
        if (pull.value < 1) scheduleOnRN(tap, 'armed');
        bloom();
      } else {
        armed.value = withTiming(0, { duration: 160 });
        pull.value = withSpring(0, { damping: 18, stiffness: 220 });
      }
    },
  });

  // On MAI: a swipe to the left folds it back into the orb, under the finger.
  const pushBack = usePanGesture({
    enabled: page === ASK,
    activeOffsetX: -14,
    failOffsetY: [-14, 14],
    onActivate: (e) => {
      scheduleOnRN(dismissKeyboard);
    },
    onUpdate: (e) => {
      open.value = Math.min(1, Math.max(0, 1 + e.translationX / (w.value * 0.75)));
    },
    onDeactivate: (e) => {
      if (!e.canceled && (open.value < 0.65 || e.velocityX < -700)) {
        scheduleOnRN(tap, 'back');
        fold();
      } else {
        open.value = withTiming(1, { duration: 260, easing: BLOOM });
      }
    },
  });

  // A button, the screen reader's action or Android's back: the same bloom and fold.
  const show = (next: number) => {
    if (next === page) return;
    if (next === ASK) {
      setAsked(true);
      pull.value = withTiming(1, { duration: 200, easing: BLOOM });
      bloom(140);
    } else {
      Keyboard.dismiss();
      fold();
    }
  };

  // Android's back from MAI returns to Home rather than leaving the app.
  useEffect(() => {
    if (page !== ASK) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      show(HOME);
      return true;
    });
    return () => sub.remove();
    // `show` is remade each render; the page decides.
  }, [page]);

  // Home steps back as the orb comes out, and further as MAI blooms over it.
  const homeStyle = useAnimatedStyle(() => {
    if (reduced) return { opacity: 1 - 0.6 * open.value };
    const p = Math.min(1, pull.value);
    return {
      opacity: (1 - 0.12 * p) * (1 - 0.5 * open.value),
      transform: [{ scale: (1 - 0.03 * p) * (1 - 0.05 * open.value) }],
    };
  });

  // MAI comes out of the orb: it grows from the orb's point as it fades in.
  const maiStyle = useAnimatedStyle(() => {
    const o = open.value;
    if (reduced) return { opacity: o };
    return {
      opacity: interpolate(o, [0, 0.5], [0, 1], Extrapolation.CLAMP),
      transform: [{ scale: 0.8 + 0.2 * o }],
    };
  });

  return (
    <View
      style={[styles.pager, { backgroundColor: c.canvas }]}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      <GestureDetector gesture={pullOut}>
        <Animated.View
          style={[styles.pager, homeStyle]}
          pointerEvents={page === HOME && !covering ? 'auto' : 'none'}
          accessibilityElementsHidden={page !== HOME}
          importantForAccessibility={page === HOME ? 'auto' : 'no-hide-descendants'}
        >
          <HomePage away={page !== HOME} onAsk={() => show(ASK)} />
        </Animated.View>
      </GestureDetector>
      {asked && (
        <View
          style={StyleSheet.absoluteFill}
          pointerEvents={page === ASK ? 'auto' : 'none'}
          accessibilityElementsHidden={page !== ASK}
          importantForAccessibility={page === ASK ? 'auto' : 'no-hide-descendants'}
        >
          <GestureDetector gesture={pushBack}>
            <Animated.View
              style={[
                styles.pager,
                { backgroundColor: c.canvas, transformOrigin: [ORB_X, size.h / 2, 0] },
                maiStyle,
              ]}
            >
              <AskMontra open={open} active={page === ASK && focused} onClose={() => show(HOME)} />
            </Animated.View>
          </GestureDetector>
        </View>
      )}
      {!reduced && <MaiOrb pull={pull} armed={armed} open={open} x={orbX} y={orbY} />}
    </View>
  );
}

/** The orb's centre, in from Home's left edge (it sits halfway down). */
const ORB_X = 40;

const dismissKeyboard = () => Keyboard.dismiss();

const BLOOM = Easing.bezier(0.2, 0.8, 0.2, 1);
const FOLD = Easing.bezier(0.4, 0, 0.6, 1);

/** The swipe's taps: light as the orb appears, firm once letting go opens MAI, light if drawn back. */
function tap(kind: 'appear' | 'armed' | 'back') {
  Haptics.impactAsync(
    kind === 'armed' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light,
  ).catch(() => {});
}

/** Home itself; `away` while MAI is in front, so the horizon rests. */
function HomePage({ away, onAsk }: { away: boolean; onAsk: () => void }) {
  const { me, membership } = useCurrent();
  const businessId = membership.business.id;
  const currency = membership.business.currency;
  const t = useT();
  const f = useFormat();
  const c = useColors();
  const focused = useIsFocused();
  const { height } = useWindowDimensions();
  // The horizon takes the spare height of a tall phone and gives it back on a short one.
  const ridge = Math.round(Math.min(150, Math.max(84, height * 0.155)));

  const cash = useCashFlow(businessId);
  const budgets = useBudgets(businessId);

  // A transaction just added on the phone shows on the balance once, when Home is next open.
  const [change, setChange] = useState<BalanceChange | null>(null);
  useEffect(() => {
    if (!focused || !cash.data) return;
    const next = takeBalanceChange(businessId, cash.dataUpdatedAt);
    if (next) setChange(next);
  }, [focused, cash.data, cash.dataUpdatedAt, businessId]);

  const data = cash.data;
  const started = data && data.transactionCount > 0 ? data : undefined;
  const outlook = useMemo(() => (started ? outlookOf(started, PAST_WEEKS) : null), [started]);
  const values = useMemo(() => outlook?.points.map((p) => p.cents), [outlook]);
  const today = outlook ? Math.max(0, outlook.points.findIndex((p) => p.projected) - 1) : undefined;
  const status = started ? outlookStatus(started) : null;
  const warning = status?.kind === 'tight' || status?.kind === 'runsOut';
  const sentence = !status
    ? data
      ? t.cashFlow.noData
      : ''
    : status.kind === 'runsOut'
      ? t.outlook.runsOut(f.dayMonth(status.date))
      : status.kind === 'tight'
        ? t.outlook.tight(f.dayMonth(status.date))
        : t.outlook[status.kind];
  // Names the ring on the horizon, unless the warning already gave that day.
  const lowest =
    started && outlook && !(warning && status?.date === started.stats.lowestDate)
      ? t.home.lowestAround(f.dayMonth(started.stats.lowestDate))
      : '';
  const many = me.memberships.length > 1;

  return (
    <HeroScreen
      still={away}
      title={membership.business.name}
      figure={data && f.money(data.stats.closingCents, currency)}
      onRefresh={() => Promise.allSettled([cash.refetch(), budgets.refetch()])}
      hero={
        <>
          <View>
            <DotField
              values={values}
              ridge={outlook ? ridge : undefined}
              today={today}
              low={outlook?.lowIndex}
              lowIsWarning={warning}
              still={!focused || away}
            />
            <View style={styles.topRow}>
              <Press
                haptic
                hitSlop={6}
                onPress={() => router.push('/settings')}
                style={[styles.avatar, { backgroundColor: c.hover }]}
                accessibilityLabel={t.home.settings}
                // The swipe to MAI, for those who cannot swipe.
                accessibilityActions={[{ name: 'ask', label: t.ask.title }]}
                onAccessibilityAction={(e) => e.nativeEvent.actionName === 'ask' && onAsk()}
              >
                <Text variant="subhead" weight="600">
                  {me.user.name.trim().charAt(0).toUpperCase()}
                </Text>
              </Press>
            </View>

            <View style={styles.balance}>
              {data ? (
                <BalanceFigure
                  cents={data.stats.closingCents}
                  currency={currency}
                  label={t.home.balanceToday}
                  change={change}
                />
              ) : (
                <>
                  <Text variant="subhead" style={{ color: c.muted }}>
                    {t.home.balanceToday}
                  </Text>
                  {cash.isError ? (
                    <Text style={[type.balance, { color: c.muted }]}>—</Text>
                  ) : (
                    <View style={[styles.balanceSkeleton, { backgroundColor: c.hover }]} />
                  )}
                </>
              )}
              <Press
                haptic={many}
                disabled={!many}
                accessibilityRole={many ? 'button' : 'text'}
                hitSlop={6}
                onPress={() => router.push('/businesses')}
                style={[styles.business, { backgroundColor: c.hover }]}
                accessibilityLabel={
                  many
                    ? `${membership.business.name}. ${t.home.switchBusiness}`
                    : membership.business.name
                }
              >
                <Text variant="subhead" weight="600" numberOfLines={1} style={{ flexShrink: 1 }}>
                  {membership.business.name}
                </Text>
                {many && <Icon name="chevronDown" size={12} color={c.muted} weight="semibold" />}
              </Press>
            </View>

            <Press
              scaleTo={1}
              onPress={() => router.navigate('/cashflow')}
              style={{ height: ridge + 22 }}
              accessibilityLabel={[t.home.outlook, sentence, lowest].filter(Boolean).join('. ')}
            >
              <View />
            </Press>
          </View>

          <View style={styles.sentence}>
            <Text variant="headline" align="center" style={{ color: warning ? c.negative : c.ink }}>
              {sentence}
            </Text>
            {lowest !== '' && (
              <Text variant="subhead" numeric align="center" style={{ color: c.muted }}>
                {lowest}
              </Text>
            )}
          </View>

          <View style={styles.shortcuts}>
            <Shortcut
              icon="list"
              label={t.tabs.transactions}
              onPress={() => router.navigate('/transactions')}
            />
            <Shortcut
              icon="budgets"
              label={t.tabs.budgets}
              onPress={() => router.navigate('/budgets')}
            />
            <Shortcut
              icon="outlook"
              label={t.tabs.cashFlow}
              onPress={() => router.navigate('/cashflow')}
            />
            <Shortcut
              icon="search"
              label={t.home.search}
              onPress={() =>
                router.navigate({
                  pathname: '/transactions',
                  params: { search: String(Date.now()) },
                })
              }
            />
          </View>
        </>
      }
    >
      {cash.isError && !data && (
        <View style={[styles.card, { backgroundColor: c.surface }]}>
          <ErrorState
            error={cash.error}
            onRetry={() => Promise.allSettled([cash.refetch(), budgets.refetch()])}
          />
        </View>
      )}
      {!(cash.isError && !data && budgets.isError && !budgets.data) && (
        <BudgetFaces data={budgets.data} error={budgets.error} onRetry={() => budgets.refetch()} />
      )}
    </HeroScreen>
  );
}

/** A round button with its name beneath, as a way into the rest of the app. */
function Shortcut({
  icon,
  label,
  onPress,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
}) {
  const c = useColors();
  return (
    <Press haptic onPress={onPress} style={styles.shortcut} accessibilityLabel={label}>
      <View style={[styles.shortcutDisc, { backgroundColor: c.hover }]}>
        <Icon name={icon} size={22} color={c.ink} weight="semibold" />
      </View>
      <Text variant="caption" weight="500" align="center" numberOfLines={2}>
        {label}
      </Text>
    </Press>
  );
}

/** The month's budget without figures: a sentence, then the categories to watch as ringed faces. */
function BudgetFaces({
  data,
  error,
  onRetry,
}: {
  data: BudgetMonthResponse | undefined;
  error: unknown;
  onRetry: () => void;
}) {
  const c = useColors();
  const t = useT();
  const card = [styles.card, { backgroundColor: c.surface }];

  if (!data)
    return (
      <View style={card}>
        {error ? (
          <ErrorState error={error} onRetry={onRetry} />
        ) : (
          <View style={styles.padded}>
            <Skeleton width="45%" height={18} />
            <Skeleton height={56} style={{ marginTop: space.md }} />
          </View>
        )}
      </View>
    );

  const month = monthStatus(data);
  const headline =
    month.kind === 'over'
      ? t.budgets.month.over(month.first, month.more)
      : t.budgets.month[month.kind];
  const lines = sortLines(data.lines, data.isCurrent).slice(0, FACES);

  return (
    <Press
      scaleTo={0.985}
      onPress={() => router.navigate('/budgets')}
      style={[card, styles.padded]}
      accessibilityRole="link"
      accessibilityLabel={
        lines.length === 0
          ? `${t.home.budget}. ${t.home.noBudgets}`
          : [
              t.home.budget,
              headline,
              ...lines.map(
                (l) => `${l.category}: ${t.budgets.status[lineStatus(l, data.isCurrent)]}`,
              ),
            ].join('. ')
      }
    >
      <View style={styles.spread}>
        <Text variant="title">{t.home.budget}</Text>
        <Icon name="chevronRight" size={14} color={c.muted} weight="semibold" />
      </View>
      <Text variant="subhead" tone="ink2">
        {lines.length === 0 ? t.home.noBudgets : headline}
      </Text>
      {lines.length > 0 && (
        <View style={styles.faces}>
          {lines.map((line, i) => (
            <View key={line.category} style={styles.face}>
              <CategoryRing
                category={line.category}
                value={line.spentCents}
                limit={line.limitCents}
                size={60}
                delay={120 + i * 80}
              />
              <Text variant="caption" tone="ink2" align="center" numberOfLines={2}>
                {line.category}
              </Text>
            </View>
          ))}
        </View>
      )}
    </Press>
  );
}

const styles = StyleSheet.create({
  pager: { flex: 1 },
  topRow: {
    flexDirection: 'row',
    paddingHorizontal: space.lg,
    minHeight: 46,
    alignItems: 'center',
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  balance: { alignItems: 'center', paddingHorizontal: space.xl, paddingTop: space.lg },
  balanceSkeleton: { width: 210, height: 42, borderRadius: radius.pill, marginVertical: 8 },
  business: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    maxWidth: '80%',
    paddingHorizontal: space.lg,
    marginTop: space.sm,
    borderRadius: radius.pill,
  },
  sentence: { minHeight: 22, paddingHorizontal: space.xxl, paddingTop: space.xs },
  shortcuts: {
    flexDirection: 'row',
    paddingHorizontal: space.sm,
    paddingTop: space.xl,
    paddingBottom: space.xl,
  },
  shortcut: { flex: 1, alignItems: 'center', gap: space.sm },
  shortcutDisc: {
    width: 54,
    height: 54,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: { borderRadius: radius.panel, overflow: 'hidden' },
  padded: { padding: space.lg, gap: space.xs },
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  faces: { flexDirection: 'row', paddingTop: space.lg },
  face: { flex: 1, alignItems: 'center', gap: space.sm, paddingHorizontal: 2 },
});
