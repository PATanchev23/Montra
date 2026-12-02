import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { ApiError, errorText } from '../../src/api/client';
import { useDeleteTransaction, useTransaction } from '../../src/api/queries';
import { Icon } from '../../src/components/Icon';
import { Press } from '../../src/components/Pressable';
import { EmptyState, ErrorState, Skeleton } from '../../src/components/states';
import { Text } from '../../src/components/Text';
import { useFormat } from '../../src/i18n/format';
import { useT } from '../../src/i18n';
import { useCurrent } from '../../src/session';
import { radius, space, tabular, type, useColors } from '../../src/theme';

/** One transaction: the amount first, then what, when, from where and who; owners can delete it. */
export default function TransactionDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { membership, canEdit } = useCurrent();
  const businessId = membership.business.id;
  const currency = membership.business.currency;
  const c = useColors();
  const t = useT();
  const f = useFormat();
  const reduced = useReducedMotion();
  const tx = useTransaction(businessId, id);
  const remove = useDeleteTransaction(businessId);

  if (tx.isError) {
    return tx.error instanceof ApiError && tx.error.status === 404 ? (
      <EmptyState title={t.detail.notFound} />
    ) : (
      <ErrorState error={tx.error} onRetry={() => tx.refetch()} />
    );
  }
  const d = tx.data;
  const income = d?.type === 'INCOME';

  const confirmDelete = () =>
    Alert.alert(t.detail.deleteTitle, t.detail.deleteBody, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.detail.delete,
        style: 'destructive',
        onPress: () =>
          remove.mutate(id, {
            onSuccess: () => {
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
              router.back();
            },
            onError: (error) => Alert.alert(t.common.errorTitle, errorText(error)),
          }),
      },
    ]);

  return (
    <ScrollView
      style={{ backgroundColor: c.canvas }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
    >
      <View style={styles.hero}>
        <View style={[styles.tile, { backgroundColor: c.surface }]}>
          {d && (
            <Icon
              name={income ? 'moneyIn' : 'moneyOut'}
              size={22}
              color={c.ink}
              weight="semibold"
            />
          )}
        </View>
        {d ? (
          <Animated.View
            entering={reduced ? undefined : FadeIn.duration(240)}
            style={{ alignItems: 'center', gap: 4 }}
          >
            <Text
              style={[type.balance, tabular, { color: income ? c.positive : c.ink }]}
              adjustsFontSizeToFit
              numberOfLines={1}
            >
              {f.money(income ? d.amountCents : -d.amountCents, currency, { sign: true })}
            </Text>
            <Text variant="headline" align="center">
              {d.description}
            </Text>
            <Text variant="subhead" tone="muted">
              {income ? t.detail.moneyIn : t.detail.moneyOut}
            </Text>
          </Animated.View>
        ) : (
          <View style={{ alignItems: 'center', gap: space.sm }}>
            <Skeleton width={180} height={40} />
            <Skeleton width={140} />
          </View>
        )}
      </View>

      {d && (
        <View style={[styles.group, { backgroundColor: c.surface }]}>
          <Field label={t.detail.category} value={d.category} />
          <Field label={t.detail.date} value={f.fullDate(d.date)} />
          <Field
            label={t.detail.source}
            value={d.importSource ? t.transactions.imported : t.transactions.manual}
          />
          <Field
            label={t.detail.recorded}
            value={
              d.createdBy
                ? t.detail.by(f.dateTime(d.createdAt), d.createdBy.name)
                : f.dateTime(d.createdAt)
            }
          />
          {d.updatedBy && (
            <Field
              label={t.detail.edited}
              value={t.detail.by(f.dateTime(d.updatedAt), d.updatedBy.name)}
              last
            />
          )}
        </View>
      )}

      {d &&
        (canEdit ? (
          <Press
            onPress={confirmDelete}
            disabled={remove.isPending}
            style={[styles.danger, { backgroundColor: c.surface }]}
          >
            <Icon name="trash" size={17} color={c.negative} />
            <Text variant="callout" tone="negative" weight="500">
              {t.detail.delete}
            </Text>
          </Press>
        ) : (
          <Text variant="footnote" tone="muted" align="center">
            {t.detail.viewOnly}
          </Text>
        ))}
    </ScrollView>
  );
}

function Field({ label, value, last }: { label: string; value: string; last?: boolean }) {
  const c = useColors();
  return (
    <View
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
  hero: { alignItems: 'center', gap: space.md, paddingVertical: space.lg },
  tile: {
    width: 52,
    height: 52,
    borderRadius: radius.field,
    alignItems: 'center',
    justifyContent: 'center',
  },
  group: { borderRadius: radius.panel, paddingHorizontal: space.lg },
  field: {
    flexDirection: 'row',
    gap: space.lg,
    minHeight: 50,
    alignItems: 'center',
    paddingVertical: 12,
  },
  danger: {
    flexDirection: 'row',
    gap: space.sm,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
    borderRadius: radius.panel,
  },
});
