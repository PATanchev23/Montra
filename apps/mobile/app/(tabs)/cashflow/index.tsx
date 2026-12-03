import * as Haptics from 'expo-haptics';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { useCashFlow } from '../../../src/api/queries';
import { CategoryTile } from '../../../src/components/CategoryTile';
import { MonthBars, OutlookLine, type OutlookPoint } from '../../../src/components/charts';
import { HeroScreen } from '../../../src/components/HeroScreen';
import { Icon } from '../../../src/components/Icon';
import { Press } from '../../../src/components/Pressable';
import { EmptyState, ErrorState, Skeleton } from '../../../src/components/states';
import { Text } from '../../../src/components/Text';
import { useFormat } from '../../../src/i18n/format';
import { useT } from '../../../src/i18n';
import { outlookOf, outlookStatus } from '../../../src/insights';
import { useCurrent } from '../../../src/session';
import { radius, space, touch, useColors } from '../../../src/theme';
import { useCountTo } from '../../../src/useCountTo';

/*
 * Cash flow: whether a month earns more than it spends (this one first; any of
 * the last six with a tap), where the next ninety days lead in words and a
 * line, and the next payments.
 */

const PAST_WEEKS = 13;
const UPCOMING = 3;

export default function CashFlow() {
  const { membership } = useCurrent();
  const currency = membership.business.currency;
  const c = useColors();
  const t = useT();
  const f = useFormat();
  const cash = useCashFlow(membership.business.id);
  const [picked, setPicked] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [scrubbed, setScrubbed] = useState<OutlookPoint | null>(null);
  const whole = (cents: number, sign = false) => f.money(cents, currency, { whole: true, sign });

  const d = cash.data && cash.data.transactionCount > 0 ? cash.data : undefined;
  const months = d ? d.months.filter((m) => !m.projected).slice(-6) : [];
  const now = months.at(-1);
  const shown = months.find((m) => m.month === picked) ?? now;
  const current = shown?.month === now?.month;
  const profit = shown ? shown.incomeCents - shown.expenseCents : 0;
  // Picking another month counts the figure over to it, rather than swapping it.
  const counted = useCountTo(profit);
  const reduced = useReducedMotion();
  const fade = reduced ? undefined : FadeIn.duration(300);
  const sentences = current ? t.cashFlow.now : t.cashFlow.then;

  const body = () => {
    if (cash.isError && !cash.data)
      return <ErrorState error={cash.error} onRetry={() => cash.refetch()} />;
    if (!cash.data) return <Loading />;
    if (!d) return <EmptyState icon="outlook" title={t.cashFlow.noData} />;

    const outlook = outlookOf(d, PAST_WEEKS);
    const status = outlookStatus(d);
    const warning = status.kind === 'tight' || status.kind === 'runsOut';
    const sentence =
      status.kind === 'runsOut'
        ? t.outlook.runsOut(f.dayMonth(status.date))
        : status.kind === 'tight'
          ? t.outlook.tight(f.dayMonth(status.date))
          : t.outlook[status.kind];
    const payments = all ? d.upcoming : d.upcoming.slice(0, UPCOMING);

    return (
      <>
        <Section title={t.cashFlow.outlook}>
          <View style={[styles.card, styles.padded, { backgroundColor: c.surface }]}>
            <Text variant="headline" tone={warning ? 'negative' : 'ink'}>
              {sentence}
            </Text>
            {outlook && (
              <OutlookLine
                points={outlook.points}
                lowIndex={outlook.lowIndex}
                lowIsWarning={warning}
                height={104}
                onScrub={setScrubbed}
                label={t.home.outlookLabel(
                  whole(d.stats.lowestCents),
                  f.dayMonth(d.stats.lowestDate),
                )}
              />
            )}
            <Text variant="subhead" tone={scrubbed ? 'ink' : 'muted'} numeric>
              {scrubbed
                ? t.cashFlow.on(
                    f.weekdayDayMonth(scrubbed.date),
                    whole(scrubbed.cents),
                    scrubbed.projected,
                  )
                : t.home.lowestAround(f.dayMonth(d.stats.lowestDate))}
            </Text>
          </View>
        </Section>

        <Section title={t.cashFlow.comingUp}>
          <View style={[styles.card, styles.list, { backgroundColor: c.surface }]}>
            {payments.length === 0 && (
              <Text variant="subhead" tone="muted" style={styles.row}>
                {t.cashFlow.nothingDue}
              </Text>
            )}
            {payments.map((u) => (
              <View key={u.id} style={styles.row}>
                <CategoryTile category={u.category} size={44} />
                <View style={styles.rowText}>
                  <Text variant="callout" weight="600" numberOfLines={1}>
                    {u.description}
                  </Text>
                  <Text variant="subhead" tone="muted" numeric numberOfLines={1}>
                    {f.weekdayDayMonth(u.dueDate)}
                    {u.certainty === 'estimated' && `, ${t.cashFlow.estimated}`}
                  </Text>
                </View>
                <Text
                  variant="callout"
                  weight="500"
                  numeric
                  tone={u.type === 'INCOME' ? 'positive' : 'ink'}
                >
                  {whole(u.type === 'INCOME' ? u.amountCents : -u.amountCents, true)}
                </Text>
              </View>
            ))}
            {!all && d.upcoming.length > UPCOMING && (
              <Press onPress={() => setAll(true)} style={styles.seeAll}>
                <Text variant="subhead" weight="600">
                  {t.cashFlow.seeAll}
                </Text>
              </Press>
            )}
          </View>
        </Section>
      </>
    );
  };

  return (
    <HeroScreen
      title={t.cashFlow.title}
      figure={shown && whole(profit, true)}
      onRefresh={() => cash.refetch()}
      hero={
        <View style={styles.hero}>
          <Text variant="headline" align="center" accessibilityRole="header">
            {t.cashFlow.title}
          </Text>
          {shown && (
            <>
              <View style={styles.figure}>
                <Animated.View key={shown.month} entering={fade}>
                  <Text variant="subhead" align="center" tone="muted">
                    {current
                      ? t.cashFlow.soFar(capitalize(f.month(shown.month)))
                      : capitalize(f.month(shown.month))}
                  </Text>
                </Animated.View>
                <Text
                  variant="balance"
                  numeric
                  align="center"
                  adjustsFontSizeToFit
                  numberOfLines={1}
                  tone={counted > 0 ? 'positive' : counted < 0 ? 'negative' : 'ink'}
                  accessibilityLabel={whole(profit, true)}
                >
                  {whole(counted, true)}
                </Text>
                <Animated.View key={Math.sign(profit)} entering={fade}>
                  <Text variant="headline" align="center">
                    {profit > 0 ? sentences.ahead : profit < 0 ? sentences.behind : sentences.even}
                  </Text>
                </Animated.View>
              </View>
              <MonthBars
                months={months.map((m) => ({
                  key: m.month,
                  label: f.monthShort(m.month),
                  spoken: `${f.month(m.month)}: ${t.cashFlow.inOut(whole(m.incomeCents), whole(m.expenseCents))}`,
                  inCents: m.incomeCents,
                  outCents: m.expenseCents,
                }))}
                selected={shown.month}
                onSelect={(month) => {
                  Haptics.selectionAsync().catch(() => {});
                  setPicked(month);
                }}
              />
              <Key inCents={shown.incomeCents} outCents={shown.expenseCents} whole={whole} />
            </>
          )}
        </View>
      }
    >
      {body()}
    </HeroScreen>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text variant="title" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** The bars' colour key; a tap adds the picked month's two amounts, which count as months change. */
function Key({
  inCents,
  outCents,
  whole,
}: {
  inCents: number;
  outCents: number;
  whole: (cents: number) => string;
}) {
  const c = useColors();
  const t = useT();
  const [open, setOpen] = useState(false);
  const countedIn = useCountTo(inCents);
  const countedOut = useCountTo(outCents);
  const moneyIn = whole(inCents);
  const moneyOut = whole(outCents);
  const entry = (color: string, label: string, amount: string) => (
    <View style={styles.entry}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text variant="subhead" tone="muted">
        {label}
      </Text>
      {open && (
        <Text variant="subhead" weight="600" numeric>
          {amount}
        </Text>
      )}
    </View>
  );
  return (
    <Press
      scaleTo={0.985}
      haptic
      onPress={() => setOpen(!open)}
      style={styles.key}
      accessibilityState={{ expanded: open }}
      accessibilityLabel={`${t.cashFlow.moneyIn}: ${moneyIn}. ${t.cashFlow.moneyOut}: ${moneyOut}`}
    >
      {entry(c.chart, t.cashFlow.moneyIn, whole(countedIn))}
      {entry(c.chart2, t.cashFlow.moneyOut, whole(countedOut))}
      <View style={open && styles.turned}>
        <Icon name="chevronDown" size={14} color={c.muted} weight="semibold" />
      </View>
    </Press>
  );
}

const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);

function Loading() {
  const c = useColors();
  return (
    <View style={[styles.card, styles.padded, { backgroundColor: c.surface }]}>
      <Skeleton width="60%" />
      <Skeleton height={120} style={{ borderRadius: radius.control }} />
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    gap: space.xxl,
  },
  figure: { gap: 2 },
  key: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    columnGap: space.lg,
    marginTop: -space.md,
    minHeight: touch,
  },
  entry: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 10, height: 10, borderRadius: radius.pill },
  turned: { transform: [{ rotate: '180deg' }] },
  section: { gap: space.md, paddingTop: space.lg },
  card: { borderRadius: radius.panel, overflow: 'hidden' },
  padded: { padding: space.xl, gap: space.md },
  list: { paddingVertical: space.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 64,
    paddingHorizontal: space.lg,
    paddingVertical: 10,
  },
  rowText: { flex: 1, minWidth: 0, gap: 1 },
  seeAll: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
});
