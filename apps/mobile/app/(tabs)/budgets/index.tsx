import type { BudgetLine } from '@montra/shared';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, LinearTransition, useReducedMotion } from 'react-native-reanimated';
import { useBudgets, useCashFlow } from '../../../src/api/queries';
import { CapsuleBar, MonthCapsules } from '../../../src/components/charts';
import { Icon } from '../../../src/components/Icon';
import { Press } from '../../../src/components/Pressable';
import { EmptyState, ErrorState, Skeleton } from '../../../src/components/states';
import { Text } from '../../../src/components/Text';
import { useFormat } from '../../../src/i18n/format';
import { useT } from '../../../src/i18n';
import { useCurrent } from '../../../src/session';
import { radius, space, useColors } from '../../../src/theme';

/** This month's budgets (how much of each limit is used, against the pace), then the cash flow. */
export default function Budgets() {
  const { membership } = useCurrent();
  const businessId = membership.business.id;
  const currency = membership.business.currency;
  const c = useColors();
  const t = useT();
  const f = useFormat();
  const reduced = useReducedMotion();
  const budgets = useBudgets(businessId);
  const cash = useCashFlow(businessId);
  const [open, setOpen] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const b = budgets.data;
  const lines = b
    ? [...b.lines].sort((x, y) => y.spentCents / y.limitCents - x.spentCents / x.limitCents)
    : [];
  const left = b ? b.totalLimitCents - b.totalSpentCents : 0;
  const pastMonths = (cash.data?.months ?? []).filter((m) => !m.projected).slice(-6);
  const current = pastMonths.at(-1);

  return (
    <ScrollView
      style={{ backgroundColor: c.canvas }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={c.muted}
          onRefresh={async () => {
            setRefreshing(true);
            await Promise.allSettled([budgets.refetch(), cash.refetch()]);
            setRefreshing(false);
          }}
        />
      }
    >
      {budgets.isError ? (
        <ErrorState error={budgets.error} onRetry={() => budgets.refetch()} />
      ) : !b ? (
        <View style={[styles.panel, { backgroundColor: c.surface, gap: space.lg }]}>
          <Skeleton width="50%" />
          <Skeleton height={8} />
          <Skeleton width="70%" />
        </View>
      ) : b.lines.length === 0 ? (
        <EmptyState icon="budgets" title={t.budgets.none} body={t.budgets.noneBody} />
      ) : (
        <>
          <View style={styles.monthRow}>
            <Text variant="title">{capitalize(f.month(b.month))}</Text>
            {b.isCurrent && (
              <Text variant="subhead" tone="muted" numeric>
                {t.budgets.daysLeft(b.daysInMonth - b.daysElapsed)}
              </Text>
            )}
          </View>

          <View style={[styles.panel, { backgroundColor: c.surface }]}>
            <View style={styles.totalRow}>
              <Text variant="figure" numeric>
                {f.money(b.totalSpentCents, currency, { whole: true })}
              </Text>
              <Text variant="subhead" numeric tone={left < 0 ? 'negative' : 'muted'}>
                {left < 0
                  ? t.budgets.over(f.money(-left, currency, { whole: true }))
                  : t.budgets.left(f.money(left, currency, { whole: true }))}
              </Text>
            </View>
            <CapsuleBar
              value={b.totalSpentCents}
              limit={b.totalLimitCents}
              pace={
                b.isCurrent
                  ? Math.round((b.totalLimitCents * b.daysElapsed) / b.daysInMonth)
                  : undefined
              }
              height={10}
            />
            <Text variant="footnote" tone="muted" numeric>
              {t.budgets.spentOf(
                f.money(b.totalSpentCents, currency, { whole: true }),
                f.money(b.totalLimitCents, currency, { whole: true }),
              )}
            </Text>
          </View>

          <View style={[styles.list, { backgroundColor: c.surface }]}>
            {lines.map((line, i) => (
              <Animated.View
                key={line.category}
                layout={
                  reduced ? undefined : LinearTransition.springify().damping(20).stiffness(200)
                }
              >
                {i > 0 && <View style={[styles.rule, { backgroundColor: c.lineSoft }]} />}
                <BudgetRow
                  line={line}
                  currency={currency}
                  delay={i * 50}
                  open={open === line.category}
                  onToggle={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setOpen(open === line.category ? null : line.category);
                  }}
                  months={b.lines[0] ? historyMonths(b.month, line.history.length) : []}
                />
              </Animated.View>
            ))}
          </View>
        </>
      )}

      <View style={styles.monthRow}>
        <Text variant="title">{t.budgets.cashFlow}</Text>
        <Text variant="subhead" tone="muted">
          {t.budgets.lastMonths}
        </Text>
      </View>
      <View style={[styles.panel, { backgroundColor: c.surface }]}>
        {cash.isError ? (
          <ErrorState error={cash.error} onRetry={() => cash.refetch()} />
        ) : !cash.data ? (
          <Skeleton height={72} style={{ borderRadius: radius.control }} />
        ) : (
          <>
            <MonthCapsules
              months={pastMonths.map((m) => ({
                key: m.month,
                inCents: m.incomeCents,
                outCents: m.expenseCents,
              }))}
              label={pastMonths
                .map(
                  (m) =>
                    `${f.month(m.month)}: ${t.budgets.moneyIn} ${f.money(m.incomeCents, currency, { whole: true })}, ${t.budgets.moneyOut} ${f.money(m.expenseCents, currency, { whole: true })}`,
                )
                .join('. ')}
            />
            <View style={styles.monthLabels}>
              {pastMonths.map((m) => (
                <Text
                  key={m.month}
                  variant="caption"
                  tone="muted"
                  align="center"
                  style={{ flex: 1 }}
                >
                  {f.monthShort(m.month)}
                </Text>
              ))}
            </View>
            {current && (
              <View style={styles.legend}>
                <Legend
                  color={c.chart}
                  label={t.budgets.moneyIn}
                  value={f.money(current.incomeCents, currency, { whole: true })}
                />
                <Legend
                  color={c.chart2}
                  label={t.budgets.moneyOut}
                  value={f.money(current.expenseCents, currency, { whole: true })}
                />
              </View>
            )}
          </>
        )}
        <Press
          onPress={() => router.push('/outlook')}
          style={[styles.link, { borderTopColor: c.lineSoft }]}
          accessibilityRole="link"
        >
          <Icon name="outlook" size={17} color={c.ink} />
          <Text variant="callout" weight="500" style={{ flex: 1 }}>
            {t.budgets.outlook}
          </Text>
          <Icon name="chevronRight" size={13} color={c.muted} weight="semibold" />
        </Press>
      </View>
    </ScrollView>
  );
}

function BudgetRow({
  line,
  currency,
  delay,
  open,
  onToggle,
  months,
}: {
  line: BudgetLine;
  currency: string;
  delay: number;
  open: boolean;
  onToggle: () => void;
  months: string[];
}) {
  const t = useT();
  const f = useFormat();
  const c = useColors();
  const over = line.spentCents > line.limitCents;
  const max = Math.max(1, ...line.history, line.limitCents);
  return (
    <Press
      scaleTo={0.99}
      onPress={onToggle}
      style={styles.budget}
      accessibilityState={{ expanded: open }}
      accessibilityLabel={`${line.category}, ${t.budgets.spentOf(
        f.money(line.spentCents, currency, { whole: true }),
        f.money(line.limitCents, currency, { whole: true }),
      )}`}
    >
      <View style={styles.budgetTop}>
        <Text variant="callout" weight="500" numberOfLines={1} style={{ flex: 1 }}>
          {line.category}
        </Text>
        <Text variant="subhead" numeric tone={over ? 'negative' : 'ink2'}>
          {t.budgets.spentOf(
            f.money(line.spentCents, currency, { whole: true }),
            f.money(line.limitCents, currency, { whole: true }),
          )}
        </Text>
      </View>
      <CapsuleBar
        value={line.spentCents}
        limit={line.limitCents}
        pace={line.paceCents}
        delay={delay}
      />
      <View style={styles.budgetTop}>
        <Text variant="footnote" numeric tone={over ? 'negative' : 'muted'}>
          {over
            ? t.budgets.over(f.money(line.spentCents - line.limitCents, currency, { whole: true }))
            : t.budgets.left(f.money(line.limitCents - line.spentCents, currency, { whole: true }))}
        </Text>
        {line.fixed && (
          <View style={styles.fixed}>
            <Icon name="repeat" size={11} color={c.muted} />
            <Text variant="footnote" tone="muted">
              {t.budgets.fixed}
            </Text>
          </View>
        )}
      </View>
      {open && (
        <Animated.View entering={FadeIn.duration(200)} style={styles.history}>
          {line.history.map((cents, i) => (
            <View key={months[i] ?? i} style={styles.historyCol}>
              <View style={[styles.historyTrack, { backgroundColor: c.chartTrack }]}>
                <View
                  style={[
                    styles.historyFill,
                    {
                      height: `${Math.max(cents / max, cents > 0 ? 0.12 : 0) * 100}%`,
                      backgroundColor: cents > line.limitCents ? c.negative : c.chart,
                    },
                  ]}
                />
              </View>
              <Text variant="caption" tone="muted">
                {months[i] ? f.monthShort(months[i]!) : ''}
              </Text>
            </View>
          ))}
        </Animated.View>
      )}
    </Press>
  );
}

function Legend({ color, label, value }: { color: string; label: string; value: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.swatch, { backgroundColor: color }]} />
      <Text variant="footnote" tone="muted">
        {label}
      </Text>
      <Text variant="footnote" weight="600" numeric>
        {value}
      </Text>
    </View>
  );
}

/** The six months a budget line's history covers, ending with the shown month. */
function historyMonths(month: string, count: number) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (count - 1 - i), 1));
    return d.toISOString().slice(0, 7);
  });
}

const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.lg, paddingBottom: 120, gap: space.md },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingTop: space.lg,
  },
  panel: { borderRadius: radius.panel, padding: space.lg, gap: space.md },
  totalRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  list: { borderRadius: radius.panel, overflow: 'hidden' },
  rule: { height: StyleSheet.hairlineWidth, marginLeft: space.lg },
  budget: { paddingHorizontal: space.lg, paddingVertical: 14, gap: 8, minHeight: 44 },
  budgetTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
  },
  fixed: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  history: { flexDirection: 'row', justifyContent: 'space-between', height: 64, marginTop: 6 },
  historyCol: { alignItems: 'center', gap: 4, flex: 1 },
  historyTrack: {
    width: 10,
    flex: 1,
    borderRadius: 999,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  historyFill: { width: '100%', borderRadius: 999 },
  monthLabels: { flexDirection: 'row', gap: 10 },
  legend: { flexDirection: 'row', gap: space.xl },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 8, height: 8, borderRadius: 999 },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 48,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.md,
    marginTop: space.xs,
  },
});
