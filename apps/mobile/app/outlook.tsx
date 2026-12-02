import { ScrollView, StyleSheet, View } from 'react-native';
import { useCashFlow } from '../src/api/queries';
import { MonthCapsules, OutlookLine } from '../src/components/charts';
import { EmptyState, ErrorState, Skeleton } from '../src/components/states';
import { Text } from '../src/components/Text';
import { useFormat } from '../src/i18n/format';
import { useT } from '../src/i18n';
import { useCurrent } from '../src/session';
import { radius, space, useColors } from '../src/theme';

/** The next 90 days: where the balance goes, its low point, what is coming and the months ahead. */
export default function Outlook() {
  const { membership } = useCurrent();
  const currency = membership.business.currency;
  const c = useColors();
  const t = useT();
  const f = useFormat();
  const cash = useCashFlow(membership.business.id);

  if (cash.isError) return <ErrorState error={cash.error} onRetry={() => cash.refetch()} />;
  const d = cash.data;
  if (d && d.transactionCount === 0) return <EmptyState icon="outlook" title={t.outlook.noData} />;

  const firstProjected = d ? d.balance.findIndex((p) => p.projected) : -1;
  const points =
    d && firstProjected > 0
      ? d.balance
          .slice(Math.max(0, firstProjected - 13))
          .map((p) => ({ date: p.date, cents: p.balanceCents, projected: p.projected }))
      : [];
  let lowIndex = points.length - 1;
  if (d) {
    let best = Infinity;
    points.forEach((p, i) => {
      const gap = Math.abs(Date.parse(p.date) - Date.parse(d.stats.lowestDate));
      if (p.projected && gap < best) {
        best = gap;
        lowIndex = i;
      }
    });
  }
  const threshold = d?.settings.lowBalanceThresholdCents ?? 0;
  const warning = d ? d.stats.lowestCents < threshold : false;
  const ahead = d?.months.filter((m) => m.projected) ?? [];

  return (
    <ScrollView
      style={{ backgroundColor: c.canvas }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
    >
      <Text variant="subhead" tone="ink2">
        {t.outlook.lead}
      </Text>

      <View style={[styles.panel, { backgroundColor: c.surface }]}>
        <View style={styles.stats}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="footnote" tone="muted">
              {t.outlook.lowest}
            </Text>
            {d ? (
              <>
                <Text variant="figure" numeric tone={warning ? 'negative' : 'ink'}>
                  {f.money(d.stats.lowestCents, currency, { whole: true })}
                </Text>
                <Text variant="footnote" tone={warning ? 'negative' : 'muted'} numeric>
                  {warning
                    ? `${f.dayMonth(d.stats.lowestDate)} · ${t.outlook.belowWarning}`
                    : f.dayMonth(d.stats.lowestDate)}
                </Text>
              </>
            ) : (
              <Skeleton width={110} height={28} />
            )}
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="footnote" tone="muted">
              {t.outlook.inNinety}
            </Text>
            {d ? (
              <Text variant="figure" numeric>
                {f.money(d.stats.projectedCents, currency, { whole: true })}
              </Text>
            ) : (
              <Skeleton width={110} height={28} />
            )}
          </View>
        </View>
        {points.length > 1 ? (
          <OutlookLine
            points={points}
            lowIndex={lowIndex}
            lowIsWarning={warning}
            height={120}
            label={t.home.outlookLabel(
              f.money(d!.stats.lowestCents, currency, { whole: true }),
              f.dayMonth(d!.stats.lowestDate),
            )}
          />
        ) : (
          <Skeleton height={120} style={{ borderRadius: radius.control }} />
        )}
      </View>

      {ahead.length > 0 && (
        <>
          <Text variant="title">{t.outlook.months}</Text>
          <View style={[styles.panel, { backgroundColor: c.surface }]}>
            <MonthCapsules
              height={56}
              months={ahead.map((m) => ({
                key: m.month,
                inCents: m.incomeCents,
                outCents: m.expenseCents,
                projected: true,
              }))}
              label={ahead
                .map(
                  (m) =>
                    `${f.month(m.month)}: ${f.money(m.netCents, currency, { sign: true, whole: true })}`,
                )
                .join('. ')}
            />
            {ahead.map((m, i) => (
              <View
                key={m.month}
                style={[
                  styles.monthRow,
                  i > 0 && { borderTopColor: c.lineSoft, borderTopWidth: StyleSheet.hairlineWidth },
                ]}
              >
                <Text variant="callout" style={{ flex: 1 }}>
                  {f.month(m.month)}
                </Text>
                <Text variant="footnote" tone="positive" numeric>
                  {f.money(m.incomeCents, currency, { sign: true, whole: true })}
                </Text>
                <Text
                  variant="footnote"
                  tone="ink2"
                  numeric
                  style={{ minWidth: 72, textAlign: 'right' }}
                >
                  {f.money(-m.expenseCents, currency, { sign: true, whole: true })}
                </Text>
              </View>
            ))}
          </View>
        </>
      )}

      {d && d.upcoming.length > 0 && (
        <>
          <Text variant="title">{t.outlook.upcoming}</Text>
          <View style={[styles.panel, { backgroundColor: c.surface, gap: 0 }]}>
            {d.upcoming.map((u, i) => (
              <View
                key={u.id}
                style={[
                  styles.monthRow,
                  i > 0 && { borderTopColor: c.lineSoft, borderTopWidth: StyleSheet.hairlineWidth },
                ]}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text variant="callout" numberOfLines={1}>
                    {u.description}
                  </Text>
                  <Text variant="footnote" tone="muted" numeric>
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
            ))}
          </View>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.md, paddingBottom: 80 },
  panel: { borderRadius: radius.panel, padding: space.lg, gap: space.lg },
  stats: { flexDirection: 'row', gap: space.lg },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 48,
    paddingVertical: 8,
  },
});
