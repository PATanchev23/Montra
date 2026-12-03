import { useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { ApiError } from '../../src/api/client';
import { useTransaction } from '../../src/api/queries';
import { CategoryTile } from '../../src/components/CategoryTile';
import { ReceiptCard } from '../../src/components/ReceiptCard';
import { EmptyState, ErrorState, Skeleton } from '../../src/components/states';
import { Text } from '../../src/components/Text';
import { useFormat } from '../../src/i18n/format';
import { useT } from '../../src/i18n';
import { useCurrent } from '../../src/session';
import { radius, space, tabular, type, useColors } from '../../src/theme';

/** One transaction, to read: the amount first, then what, when, from where and by whom. */
export default function TransactionDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { membership } = useCurrent();
  const currency = membership.business.currency;
  const c = useColors();
  const t = useT();
  const f = useFormat();
  const reduced = useReducedMotion();
  const tx = useTransaction(membership.business.id, id);

  if (tx.isError) {
    return tx.error instanceof ApiError && tx.error.status === 404 ? (
      <EmptyState title={t.detail.notFound} />
    ) : (
      <ErrorState error={tx.error} onRetry={() => tx.refetch()} />
    );
  }
  const d = tx.data;
  const income = d?.type === 'INCOME';

  return (
    <ScrollView
      style={{ backgroundColor: c.canvas }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
    >
      <View style={styles.hero}>
        {d ? (
          <Animated.View
            entering={reduced ? undefined : FadeIn.duration(240)}
            style={styles.summary}
          >
            <Text
              style={[type.largeTitle, tabular, { color: income ? c.positive : c.ink }]}
              adjustsFontSizeToFit
              numberOfLines={1}
            >
              {f.money(income ? d.amountCents : -d.amountCents, currency, { sign: true })}
            </Text>
            <Text variant="headline">{d.description}</Text>
            <Text variant="subhead" tone="muted" numeric>
              {f.weekdayDayMonth(d.date)}
            </Text>
          </Animated.View>
        ) : (
          <View style={[styles.summary, { gap: space.sm }]}>
            <Skeleton width={180} height={34} />
            <Skeleton width={140} />
          </View>
        )}
        {d && <CategoryTile category={d.category} size={56} />}
      </View>

      {d && (
        <View style={[styles.group, { backgroundColor: c.surface }]}>
          <Field label={t.detail.type} value={income ? t.detail.moneyIn : t.detail.moneyOut} />
          <Field label={t.detail.category} value={d.category} />
          <Field label={t.detail.date} value={f.fullDate(d.date)} />
          <Field
            label={t.detail.source}
            value={d.importSource ? t.detail.imported : t.detail.manual}
            last={!d.createdBy}
          />
          {d.createdBy && <Field label={t.detail.recorded} value={d.createdBy.name} last />}
        </View>
      )}

      {d?.receiptId && <ReceiptCard businessId={membership.business.id} receiptId={d.receiptId} />}
    </ScrollView>
  );
}

function Field({ label, value, last }: { label: string; value: string; last?: boolean }) {
  const c = useColors();
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${value}`}
      style={[
        styles.field,
        !last && { borderBottomColor: c.lineSoft, borderBottomWidth: StyleSheet.hairlineWidth },
      ]}
    >
      <Text variant="subhead" tone="muted">
        {label}
      </Text>
      <Text variant="subhead" numeric align="right" style={{ flex: 1 }}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.xl, paddingBottom: 80 },
  hero: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.lg,
    paddingHorizontal: space.xs,
    paddingVertical: space.sm,
  },
  summary: { flex: 1, minWidth: 0, gap: 2 },
  group: { borderRadius: radius.panel, paddingHorizontal: space.lg },
  field: {
    flexDirection: 'row',
    gap: space.lg,
    minHeight: 50,
    alignItems: 'center',
    paddingVertical: 12,
  },
});
