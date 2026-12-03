import type { BudgetLine } from '@montra/shared';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, LinearTransition, useReducedMotion } from 'react-native-reanimated';
import { useBudgets } from '../../../src/api/queries';
import { HeroScreen } from '../../../src/components/HeroScreen';
import { Icon } from '../../../src/components/Icon';
import { Press } from '../../../src/components/Pressable';
import { CategoryRing, DotGauge } from '../../../src/components/rings';
import { EmptyState, ErrorState, Skeleton } from '../../../src/components/states';
import { Text } from '../../../src/components/Text';
import { useFormat } from '../../../src/i18n/format';
import { useT } from '../../../src/i18n';
import { lineStatus, monthStatus, sortLines, statusTone, usage } from '../../../src/insights';
import { useCurrent } from '../../../src/session';
import { radius, space, useColors } from '../../../src/theme';

/**
 * This month's budgets: an arc of dots with what is left, then every category
 * as a ringed face and a few words. The amounts and the last six months wait
 * behind a tap.
 */
export default function Budgets() {
  const { membership } = useCurrent();
  const currency = membership.business.currency;
  const c = useColors();
  const t = useT();
  const f = useFormat();
  const reduced = useReducedMotion();
  const budgets = useBudgets(membership.business.id);
  const [open, setOpen] = useState<string | null>(null);
  const whole = (cents: number) => f.money(cents, currency, { whole: true });

  const b = budgets.data;
  const month = b ? monthStatus(b) : null;
  const headline = !month
    ? ''
    : month.kind === 'over'
      ? t.budgets.month.over(month.first, month.more)
      : t.budgets.month[month.kind];
  const left = b ? b.totalLimitCents - b.totalSpentCents : 0;
  const days = b
    ? b.isCurrent
      ? t.budgets.daysLeft(b.daysInMonth - b.daysElapsed)
      : capitalize(f.month(b.month))
    : '';
  const lines = b ? sortLines(b.lines, b.isCurrent) : [];
  const of = (line: BudgetLine) => lineStatus(line, b?.isCurrent ?? true);
  const groups = [
    {
      title: t.budgets.groups.look,
      lines: lines.filter((l) => of(l) !== 'onTrack' && of(l) !== 'fixed'),
    },
    { title: t.budgets.groups.onTrack, lines: lines.filter((l) => of(l) === 'onTrack') },
    { title: t.budgets.groups.fixed, lines: lines.filter((l) => of(l) === 'fixed') },
  ].filter((g) => g.lines.length > 0);

  return (
    <HeroScreen
      title={t.budgets.title}
      figure={
        lines.length > 0
          ? left < 0
            ? t.budgets.overBy(whole(-left))
            : t.budgets.left(whole(left))
          : undefined
      }
      onRefresh={() => budgets.refetch()}
      hero={
        <View style={styles.hero}>
          <Text variant="headline" align="center" accessibilityRole="header">
            {t.budgets.title}
          </Text>
          {!b && !budgets.isError && (
            // The arc is there at once, with a light passing along it until the budgets arrive.
            <DotGauge value={0} limit={0} label={t.budgets.loading} loading>
              <Skeleton width={150} height={34} />
              <Skeleton width={70} height={12} style={{ marginTop: space.sm }} />
            </DotGauge>
          )}
          {b && lines.length > 0 && (
            <>
              <DotGauge
                value={b.totalSpentCents}
                limit={b.totalLimitCents}
                label={`${headline}. ${t.budgets.usedOf(whole(b.totalSpentCents), whole(b.totalLimitCents))}`}
              >
                <Text
                  variant="largeTitle"
                  numeric
                  align="center"
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={{ maxWidth: '70%' }}
                  tone={left < 0 ? 'negative' : 'ink'}
                >
                  {whole(Math.abs(left))}
                </Text>
                <Text variant="subhead" tone="muted">
                  {left < 0 ? t.budgets.overLabel : t.budgets.leftLabel}
                </Text>
              </DotGauge>
              <Text variant="headline" align="center">
                {headline}
              </Text>
              <Text variant="subhead" numeric align="center" tone="muted">
                {days}
              </Text>
            </>
          )}
        </View>
      }
    >
      {budgets.isError && !b ? (
        <ErrorState error={budgets.error} onRetry={() => budgets.refetch()} />
      ) : !b ? (
        <View style={[styles.card, styles.loading, { backgroundColor: c.surface }]}>
          <Skeleton width="55%" />
          <Skeleton width="80%" />
          <Skeleton width="65%" />
        </View>
      ) : lines.length === 0 ? (
        <EmptyState icon="budgets" title={t.budgets.none} body={t.budgets.noneBody} />
      ) : (
        groups.map((group, g) => (
          <Animated.View
            key={group.title}
            style={[styles.group, g > 0 && { paddingTop: space.lg }]}
            layout={reduced ? undefined : LinearTransition.duration(220)}
          >
            <Text variant="title" accessibilityRole="header">
              {group.title}
            </Text>
            <View style={[styles.card, styles.list, { backgroundColor: c.surface }]}>
              {group.lines.map((line, i) => (
                <BudgetRow
                  key={line.category}
                  line={line}
                  isCurrent={b.isCurrent}
                  currency={currency}
                  delay={i * 70}
                  open={open === line.category}
                  months={historyMonths(b.month, line.history.length)}
                  onToggle={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setOpen(open === line.category ? null : line.category);
                  }}
                />
              ))}
            </View>
          </Animated.View>
        ))
      )}
    </HeroScreen>
  );
}

function BudgetRow({
  line,
  isCurrent,
  currency,
  delay,
  open,
  months,
  onToggle,
}: {
  line: BudgetLine;
  isCurrent: boolean;
  currency: string;
  delay: number;
  open: boolean;
  months: string[];
  onToggle: () => void;
}) {
  const t = useT();
  const f = useFormat();
  const c = useColors();
  const whole = (cents: number) => f.money(cents, currency, { whole: true });
  const status = lineStatus(line, isCurrent);
  const words =
    status === 'onTrack' || status === 'fixed'
      ? t.budgets.usage[usage(line, status === 'fixed')]
      : t.budgets.status[status];
  const spent = t.budgets.spentOf(whole(line.spentCents), whole(line.limitCents));
  const max = Math.max(1, ...line.history, line.limitCents);
  return (
    <Press
      scaleTo={0.985}
      onPress={onToggle}
      style={styles.row}
      accessibilityState={{ expanded: open }}
      accessibilityLabel={[
        `${line.category}, ${words}, ${spent}`,
        ...(open
          ? line.history.map(
              (cents, i) => `${months[i] ? f.month(months[i]!) : ''}: ${whole(cents)}`,
            )
          : []),
      ].join('. ')}
    >
      <View style={styles.rowTop}>
        <CategoryRing
          category={line.category}
          value={line.spentCents}
          limit={line.limitCents}
          size={52}
          delay={delay}
        />
        <View style={styles.rowText}>
          <Text variant="callout" weight="600" numberOfLines={1}>
            {line.category}
          </Text>
          <Text variant="subhead" tone={statusTone(status)}>
            {words}
          </Text>
        </View>
        <View style={open && styles.turned}>
          <Icon name="chevronDown" size={14} color={c.muted} weight="semibold" />
        </View>
      </View>
      {open && (
        <Animated.View entering={FadeIn.duration(200)} style={styles.detail}>
          <Text variant="subhead" weight="600" numeric>
            {spent}
          </Text>
          <View style={styles.history}>
            {line.history.map((cents, i) => (
              <View key={months[i] ?? i} style={styles.historyCol}>
                <View style={styles.historyPlot}>
                  <View
                    style={[
                      styles.limit,
                      {
                        bottom: `${(line.limitCents / max) * 100}%`,
                        backgroundColor: c.lineStrong,
                      },
                    ]}
                  />
                  <View
                    style={[
                      styles.historyBar,
                      {
                        height: `${(cents / max) * 100}%`,
                        minHeight: cents > 0 ? 4 : 0,
                        backgroundColor: cents > line.limitCents ? c.negative : c.ink,
                        opacity: i === line.history.length - 1 ? 1 : 0.7,
                      },
                    ]}
                  />
                </View>
                <Text variant="caption" tone="muted">
                  {months[i] ? f.monthShort(months[i]!) : ''}
                </Text>
              </View>
            ))}
          </View>
        </Animated.View>
      )}
    </Press>
  );
}

/** The months a budget line's history covers, ending with the shown month. */
function historyMonths(month: string, count: number) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(y, m - 1 - (count - 1 - i), 1)).toISOString().slice(0, 7),
  );
}

const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);

const styles = StyleSheet.create({
  hero: {
    paddingHorizontal: space.xl,
    paddingTop: space.md,
    paddingBottom: space.xxl,
    gap: space.xs,
  },
  card: { borderRadius: radius.panel, overflow: 'hidden' },
  loading: { padding: space.xl, gap: space.lg },
  group: { gap: space.md },
  list: { paddingVertical: space.sm },
  row: { paddingHorizontal: space.lg, paddingVertical: 10, gap: space.md },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  rowText: { flex: 1, minWidth: 0, gap: 1 },
  turned: { transform: [{ rotate: '180deg' }] },
  detail: { gap: space.md, marginLeft: 52 + space.md },
  history: { flexDirection: 'row', height: 92 },
  historyCol: { flex: 1, alignItems: 'center', gap: 6 },
  historyPlot: {
    flex: 1,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  // The limit runs across the months, so going over it shows by height as well as colour.
  limit: { position: 'absolute', left: 0, right: 0, height: 1.5 },
  historyBar: { width: 16, borderRadius: 4 },
});
