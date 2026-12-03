import type { BudgetMonthResponse } from '@montra/shared';
import { router, useIsFocused } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useBudgets, useCashFlow } from '../../src/api/queries';
import { takeBalanceChange, type BalanceChange } from '../../src/balanceChange';
import { BalanceFigure } from '../../src/components/BalanceFigure';
import { DotField } from '../../src/components/DotField';
import { HeroScreen } from '../../src/components/HeroScreen';
import { Icon, type IconName } from '../../src/components/Icon';
import { Press } from '../../src/components/Pressable';
import { CategoryRing } from '../../src/components/rings';
import { ErrorState, Skeleton } from '../../src/components/states';
import { Text } from '../../src/components/Text';
import { useFormat } from '../../src/i18n/format';
import { useT } from '../../src/i18n';
import { lineStatus, monthStatus, outlookOf, outlookStatus, sortLines } from '../../src/insights';
import { useCurrent } from '../../src/session';
import { radius, space, type, useColors } from '../../src/theme';

/*
 * Home: one number and a horizon. The balance stands in front of the owner's
 * own cash outlook, a sentence says whether it holds, round shortcuts lead on,
 * and the budget is told in faces and rings. No other figures live here.
 */

const PAST_WEEKS = 9;
const FACES = 4;

export default function Home() {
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
              still={!focused}
            />
            <View style={styles.topRow}>
              <Press
                haptic
                hitSlop={6}
                onPress={() => router.push('/settings')}
                style={[styles.avatar, { backgroundColor: c.hover }]}
                accessibilityLabel={t.home.settings}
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
