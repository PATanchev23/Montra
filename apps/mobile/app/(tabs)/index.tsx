import type { Alert, CashFlowResponse, Transaction } from '@montra/shared';
import { BlurView } from 'expo-blur';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  Platform,
  RefreshControl,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  Extrapolation,
  FadeIn,
  FadeInDown,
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
import { useAlerts, useCashFlow, useTransactions } from '../../src/api/queries';
import { OutlookLine, type OutlookPoint } from '../../src/components/charts';
import { Icon, type IconName } from '../../src/components/Icon';
import { Press } from '../../src/components/Pressable';
import { EmptyState, ErrorState, Skeleton } from '../../src/components/states';
import { Text } from '../../src/components/Text';
import { TransactionRow } from '../../src/components/TransactionRow';
import { useFormat } from '../../src/i18n/format';
import { useT } from '../../src/i18n';
import { useCurrent } from '../../src/session';
import { radius, space, tabular, type, useColors } from '../../src/theme';

/*
 * Home: where cash stands and where it is heading stays fixed at the top; what
 * moves the money rides a sheet that slides up over it. As the sheet covers
 * the header, the header eases back and the balance hands off to a compact
 * bar, so the number never leaves the screen.
 */

const PAST_WEEKS = 9;
const COMPACT_BAR = 52;

export default function Home() {
  const { membership, canEdit } = useCurrent();
  const businessId = membership.business.id;
  const currency = membership.business.currency;
  const c = useColors();
  const t = useT();
  const f = useFormat();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const reduced = useReducedMotion();

  const cash = useCashFlow(businessId);
  const alerts = useAlerts(businessId);
  const recent = useTransactions(businessId, { pageSize: 30 });
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await Promise.allSettled([cash.refetch(), alerts.refetch(), recent.refetch()]);
    setRefreshing(false);
  };

  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const y = useSharedValue(0);
  const [headerHeight, setHeaderHeight] = useState(360);
  const onScroll = useAnimatedScrollHandler((e) => {
    y.value = e.contentOffset.y;
  });

  // The header stays pinned (it moves with the scroll offset) and steps back as the sheet covers it.
  const headerStyle = useAnimatedStyle(() => {
    const h = headerHeight;
    return {
      transform: [
        { translateY: Math.max(y.value, 0) * 0.92 },
        { scale: reduced ? 1 : interpolate(y.value, [0, h], [1, 0.94], Extrapolation.CLAMP) },
      ],
      opacity: interpolate(y.value, [0, h * 0.7], [1, 0], Extrapolation.CLAMP),
    };
  });
  // The compact bar takes touches only once it shows; until then the switcher beneath it does.
  const [compactShown, setCompactShown] = useState(false);
  useAnimatedReaction(
    () => y.value > headerHeight - insets.top - COMPACT_BAR - 40,
    (shown, previous) => {
      if (shown !== previous) scheduleOnRN(setCompactShown, shown);
    },
  );
  const compactStyle = useAnimatedStyle(() => {
    const start = headerHeight - insets.top - COMPACT_BAR - 70;
    return {
      opacity: interpolate(y.value, [start, start + 50], [0, 1], Extrapolation.CLAMP),
      transform: [
        {
          translateY: reduced
            ? 0
            : interpolate(y.value, [start, start + 50], [6, 0], Extrapolation.CLAMP),
        },
      ],
    };
  });

  const data = cash.data;
  const outlook = useMemo(() => (data ? outlookOf(data) : null), [data]);
  const thisMonth = data?.months.find((m) => m.month === data.today.slice(0, 7) && !m.projected);
  const change = thisMonth ? thisMonth.incomeCents - thisMonth.expenseCents : null;
  const balance = data ? f.moneyParts(data.stats.closingCents, currency) : null;
  const today = data?.today ?? new Date().toISOString().slice(0, 10);
  const items = useMemo(() => recent.data?.pages.flatMap((p) => p.items) ?? [], [recent.data]);
  const days = useMemo(() => groupByDay(items), [items]);
  const upcoming = (data?.upcoming ?? []).filter((u) => u.dueDate <= addDays(today, 7)).slice(0, 4);

  const actions: {
    key: string;
    icon: IconName;
    label: string;
    go: () => void;
    primary?: boolean;
  }[] = [
    ...(canEdit
      ? [
          {
            key: 'add',
            icon: 'add' as const,
            label: t.home.actions.add,
            go: () => router.push('/add'),
            primary: true,
          },
        ]
      : []),
    {
      key: 'search',
      icon: 'search',
      label: t.home.actions.search,
      go: () => router.navigate('/transactions'),
    },
    {
      key: 'outlook',
      icon: 'outlook',
      label: t.home.actions.outlook,
      go: () => router.push('/outlook'),
    },
    {
      key: 'budgets',
      icon: 'budgets',
      label: t.home.actions.budgets,
      go: () => router.navigate('/budgets'),
    },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: c.canvas }}>
      <Animated.ScrollView
        ref={scrollRef}
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={c.muted} />
        }
      >
        {/* The fixed reading: balance, the 90-day outlook and the quick actions. */}
        <Animated.View
          style={[{ paddingTop: insets.top + space.sm }, headerStyle]}
          onLayout={(e: LayoutChangeEvent) => setHeaderHeight(e.nativeEvent.layout.height)}
        >
          <View style={styles.topRow}>
            <Press
              haptic
              onPress={() => router.push('/businesses')}
              style={styles.switcher}
              accessibilityLabel={`${membership.business.name}. ${t.settings.switchBusiness}`}
            >
              <View style={[styles.avatar, { backgroundColor: c.accent }]}>
                <Text variant="footnote" tone="accentInk" weight="700">
                  {membership.business.name.trim().charAt(0).toUpperCase()}
                </Text>
              </View>
              <Text variant="headline" numberOfLines={1} style={{ flexShrink: 1 }}>
                {membership.business.name}
              </Text>
              <Icon name="chevronDown" size={13} color={c.muted} weight="semibold" />
            </Press>
            <Text variant="footnote" tone="muted" numeric>
              {f.weekdayDayMonth(today)}
            </Text>
          </View>

          <View style={styles.balanceBlock}>
            <Text variant="footnote" tone="muted">
              {t.home.balanceToday}
            </Text>
            {balance ? (
              <Animated.Text
                entering={reduced ? undefined : FadeIn.duration(320)}
                style={[type.balance, tabular, { color: c.ink }]}
                accessibilityLabel={f.money(data!.stats.closingCents, currency)}
                adjustsFontSizeToFit
                numberOfLines={1}
              >
                {balance.main}
                <Animated.Text style={[type.title, { color: c.muted }]}>
                  {balance.decimals}
                </Animated.Text>
              </Animated.Text>
            ) : cash.isError ? (
              <Text variant="largeTitle" tone="muted">
                —
              </Text>
            ) : (
              <Skeleton width={210} height={40} style={{ marginVertical: 6 }} />
            )}
            {change !== null && (
              <Text
                variant="subhead"
                numeric
                tone={change > 0 ? 'positive' : change < 0 ? 'negative' : 'muted'}
              >
                {t.home.thisMonth(f.money(change, currency, { sign: true, whole: true }))}
              </Text>
            )}
          </View>

          <Press
            scaleTo={0.99}
            onPress={() => router.push('/outlook')}
            style={styles.outlook}
            accessibilityLabel={
              outlook
                ? t.home.outlookLabel(
                    f.money(outlook.lowCents, currency, { whole: true }),
                    f.dayMonth(outlook.lowDate),
                  )
                : t.home.actions.outlook
            }
          >
            {outlook ? (
              <>
                <OutlookLine
                  points={outlook.points}
                  lowIndex={outlook.lowIndex}
                  lowIsWarning={outlook.lowIsWarning}
                  label={t.home.outlookLabel(
                    f.money(outlook.lowCents, currency, { whole: true }),
                    f.dayMonth(outlook.lowDate),
                  )}
                />
                <View style={styles.outlookCaption}>
                  <Text variant="caption" tone="muted">
                    {t.home.actions.outlook} · 90
                  </Text>
                  <View
                    style={[
                      styles.lowChip,
                      { backgroundColor: outlook.lowIsWarning ? c.negativeSoft : c.hover },
                    ]}
                  >
                    <Text
                      variant="caption"
                      numeric
                      weight="600"
                      tone={outlook.lowIsWarning ? 'negative' : 'ink2'}
                    >
                      {t.home.lowestAhead(
                        f.money(outlook.lowCents, currency, { whole: true }),
                        f.dayMonth(outlook.lowDate),
                      )}
                    </Text>
                  </View>
                </View>
              </>
            ) : (
              <Skeleton height={56} style={{ borderRadius: radius.control }} />
            )}
          </Press>

          <View style={styles.actions}>
            {actions.map((a) => (
              <Press
                key={a.key}
                haptic
                onPress={a.go}
                style={styles.action}
                accessibilityLabel={a.label}
              >
                <View
                  style={[
                    styles.actionDisc,
                    a.primary
                      ? { backgroundColor: c.accent }
                      : {
                          backgroundColor: c.surface,
                          borderColor: c.line,
                          borderWidth: StyleSheet.hairlineWidth,
                        },
                  ]}
                >
                  <Icon
                    name={a.icon}
                    size={20}
                    color={a.primary ? c.accentInk : c.ink}
                    weight="semibold"
                  />
                </View>
                <Text variant="caption" tone="ink2" numberOfLines={1}>
                  {a.label}
                </Text>
              </Press>
            ))}
          </View>
        </Animated.View>

        {/* The sheet: alerts, what is due this week, then the activity by day. */}
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: c.surface,
              minHeight: windowHeight - insets.top - COMPACT_BAR,
              shadowColor: c.shadow,
            },
          ]}
        >
          <View style={[styles.grabber, { backgroundColor: c.lineStrong }]} />

          {alerts.data && alerts.data.alerts.length > 0 && (
            <View style={styles.alerts}>
              {alerts.data.alerts.map((a) => (
                <AlertLine key={alertKey(a)} alert={a} currency={currency} />
              ))}
            </View>
          )}

          <SectionHeading title={t.home.comingUp} aside={t.home.nextSeven} />
          {data ? (
            upcoming.length > 0 ? (
              upcoming.map((u) => (
                <View key={u.id} style={styles.upcoming}>
                  <View style={[styles.dateTile, { backgroundColor: c.sunken }]}>
                    <Text variant="caption" tone="muted" numeric>
                      {f.monthShort(u.dueDate.slice(0, 7))}
                    </Text>
                    <Text variant="headline" numeric style={{ lineHeight: 20 }}>
                      {Number(u.dueDate.slice(8, 10))}
                    </Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text variant="callout" weight="500" numberOfLines={1}>
                      {u.description}
                    </Text>
                    <Text variant="footnote" tone="muted" numberOfLines={1}>
                      {f.weekdayDayMonth(u.dueDate)} ·{' '}
                      {u.certainty === 'scheduled' ? t.home.scheduled : t.home.estimated}
                    </Text>
                  </View>
                  <Text
                    variant="callout"
                    weight="600"
                    numeric
                    tone={u.type === 'INCOME' ? 'positive' : 'ink'}
                  >
                    {f.money(u.type === 'INCOME' ? u.amountCents : -u.amountCents, currency, {
                      sign: true,
                    })}
                  </Text>
                </View>
              ))
            ) : (
              <Text variant="subhead" tone="muted" style={styles.note}>
                {t.home.nothingDue}
              </Text>
            )
          ) : cash.isError ? (
            <ErrorState error={cash.error} onRetry={() => cash.refetch()} />
          ) : (
            <View style={styles.note}>
              <Skeleton width="70%" />
            </View>
          )}

          <SectionHeading
            title={t.home.activity}
            aside={items.length > 0 ? t.home.seeAll : undefined}
            onAside={() => router.navigate('/transactions')}
          />
          {recent.isError ? (
            <ErrorState error={recent.error} onRetry={() => recent.refetch()} />
          ) : !recent.data ? (
            <View style={{ gap: space.lg, padding: space.lg }}>
              <Skeleton width="85%" />
              <Skeleton width="60%" />
              <Skeleton width="75%" />
            </View>
          ) : items.length === 0 ? (
            <EmptyState title={t.home.empty} body={t.home.emptyBody} />
          ) : (
            days.map((day, i) => (
              <Animated.View
                key={day.date}
                entering={reduced ? undefined : FadeInDown.duration(260).delay(Math.min(i, 6) * 45)}
              >
                <Text variant="footnote" tone="muted" weight="600" style={styles.dayHeading}>
                  {f.dayHeading(day.date, today)}
                </Text>
                {day.items.map((tx) => (
                  <TransactionRow key={tx.id} transaction={tx} currency={currency} />
                ))}
              </Animated.View>
            ))
          )}
          <View style={{ height: insets.bottom + 96 }} />
        </View>
      </Animated.ScrollView>

      {/* The balance keeps its place once the sheet has covered the header. */}
      <Animated.View
        pointerEvents={compactShown ? 'box-none' : 'none'}
        accessibilityElementsHidden={!compactShown}
        importantForAccessibility={compactShown ? 'auto' : 'no-hide-descendants'}
        style={[
          styles.compact,
          { paddingTop: insets.top, height: insets.top + COMPACT_BAR },
          compactStyle,
        ]}
      >
        {Platform.OS === 'ios' ? (
          <BlurView tint="systemChromeMaterial" intensity={100} style={StyleSheet.absoluteFill} />
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: c.canvas }]} />
        )}
        <View
          style={[StyleSheet.absoluteFill, styles.compactRule, { borderColor: c.line }]}
          pointerEvents="none"
        />
        <Press
          scaleTo={0.99}
          onPress={() => scrollRef.current?.scrollTo({ y: 0, animated: true })}
          style={styles.compactInner}
          accessibilityLabel={membership.business.name}
        >
          <Text variant="subhead" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
            {membership.business.name}
          </Text>
          {data && (
            <Text variant="headline" numeric>
              {f.money(data.stats.closingCents, currency)}
            </Text>
          )}
        </Press>
      </Animated.View>
    </View>
  );
}

function SectionHeading({
  title,
  aside,
  onAside,
}: {
  title: string;
  aside?: string;
  onAside?: () => void;
}) {
  const c = useColors();
  return (
    <View style={styles.sectionHeading}>
      <Text variant="title">{title}</Text>
      {aside &&
        (onAside ? (
          <Press onPress={onAside} style={styles.asideButton} hitSlop={8}>
            <Text variant="subhead" tone="ink2">
              {aside}
            </Text>
            <Icon name="chevronRight" size={12} color={c.muted} weight="semibold" />
          </Press>
        ) : (
          <Text variant="subhead" tone="muted">
            {aside}
          </Text>
        ))}
    </View>
  );
}

/** One alert in words: a red line for money going wrong, amber for a payment close. */
function AlertLine({ alert, currency }: { alert: Alert; currency: string }) {
  const c = useColors();
  const t = useT();
  const f = useFormat();
  const text =
    alert.kind === 'low-balance'
      ? t.home.lowBalance(
          f.money(alert.balanceCents, currency, { whole: true }),
          f.dayMonth(alert.date),
        )
      : alert.kind === 'over-budget'
        ? t.home.overBudget(alert.category)
        : t.home.dueSoon(alert.description);
  const tone = alert.kind === 'due-soon' ? 'warning' : 'negative';
  return (
    <Press
      scaleTo={0.99}
      onPress={() => router.push(alert.kind === 'over-budget' ? '/budgets' : '/outlook')}
      style={[
        styles.alert,
        { backgroundColor: tone === 'warning' ? c.warningSoft : c.negativeSoft },
      ]}
    >
      <Icon
        name="warning"
        size={15}
        color={tone === 'warning' ? c.warning : c.negative}
        weight="semibold"
      />
      <Text variant="footnote" weight="500" tone={tone} style={{ flex: 1 }}>
        {text}
      </Text>
      <Icon
        name="chevronRight"
        size={11}
        color={tone === 'warning' ? c.warning : c.negative}
        weight="semibold"
      />
    </Press>
  );
}

const alertKey = (a: Alert) =>
  a.kind === 'low-balance'
    ? `low-${a.date}`
    : a.kind === 'over-budget'
      ? `over-${a.category}`
      : `due-${a.description}`;

const addDays = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** A few weeks back to 90 days ahead, and where the lowest point ahead falls. */
function outlookOf(data: CashFlowResponse) {
  const firstProjected = data.balance.findIndex((p) => p.projected);
  if (firstProjected < 1) return null;
  const slice = data.balance.slice(Math.max(0, firstProjected - PAST_WEEKS));
  const points: OutlookPoint[] = slice.map((p) => ({
    date: p.date,
    cents: p.balanceCents,
    projected: p.projected,
  }));
  const lowDate = data.stats.lowestDate;
  let lowIndex = points.length - 1;
  let best = Infinity;
  points.forEach((p, i) => {
    if (!p.projected) return;
    const gap = Math.abs(Date.parse(p.date) - Date.parse(lowDate));
    if (gap < best) {
      best = gap;
      lowIndex = i;
    }
  });
  const threshold = data.settings.lowBalanceThresholdCents ?? 0;
  return {
    points,
    lowIndex,
    lowCents: data.stats.lowestCents,
    lowDate,
    lowIsWarning: data.stats.lowestCents < threshold,
  };
}

function groupByDay(items: Transaction[]) {
  const days: { date: string; items: Transaction[] }[] = [];
  for (const tx of items) {
    const last = days.at(-1);
    if (last?.date === tx.date) last.items.push(tx);
    else days.push({ date: tx.date, items: [tx] });
  }
  return days;
}

const styles = StyleSheet.create({
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    minHeight: 44,
    gap: space.md,
  },
  switcher: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 44,
    flexShrink: 1,
  },
  avatar: {
    width: 30,
    height: 30,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  balanceBlock: { paddingHorizontal: space.lg, paddingTop: space.xl, gap: 2 },
  outlook: { marginHorizontal: space.lg, marginTop: space.lg, gap: space.sm },
  outlookCaption: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  lowChip: { borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 3 },
  actions: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingHorizontal: space.md,
    paddingTop: space.xl,
    paddingBottom: space.xxl,
  },
  action: { alignItems: 'center', gap: 6, minWidth: 64 },
  actionDisc: {
    width: 54,
    height: 54,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheet: {
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingTop: 8,
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.07,
    shadowRadius: 18,
    elevation: 8,
  },
  grabber: {
    width: 36,
    height: 5,
    borderRadius: radius.pill,
    alignSelf: 'center',
    marginBottom: space.sm,
  },
  alerts: { paddingHorizontal: space.lg, paddingTop: space.sm, gap: space.sm },
  alert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderRadius: radius.field,
    paddingHorizontal: space.md,
    paddingVertical: 10,
    minHeight: 44,
  },
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    paddingTop: space.xl,
    paddingBottom: space.xs,
  },
  asideButton: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 },
  upcoming: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: 8,
    minHeight: 60,
  },
  dateTile: {
    width: 42,
    height: 46,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  note: { paddingHorizontal: space.lg, paddingVertical: space.md },
  dayHeading: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: 2 },
  compact: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden' },
  compactRule: { borderBottomWidth: StyleSheet.hairlineWidth },
  compactInner: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    gap: space.md,
  },
});
