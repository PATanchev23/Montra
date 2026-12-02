import type { Transaction } from '@montra/shared';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useFormat } from '../i18n/format';
import { useT } from '../i18n';
import { radius, space, useColors } from '../theme';
import { Icon } from './Icon';
import { Press } from './Pressable';
import { Text } from './Text';

/**
 * One line of the ledger: a direction tile, what it was and where it came
 * from, the amount (green only when money came in). Opens its details.
 */
export function TransactionRow({
  transaction: tx,
  currency,
  subtitle,
}: {
  transaction: Transaction;
  currency: string;
  /** Replaces the category line, e.g. with the date in a search result. */
  subtitle?: string;
}) {
  const c = useColors();
  const t = useT();
  const f = useFormat();
  const income = tx.type === 'INCOME';
  const source = tx.importSource ? t.transactions.imported : t.transactions.manual;
  const author = tx.createdBy?.name.split(' ')[0];
  const amount = f.money(income ? tx.amountCents : -tx.amountCents, currency, { sign: true });
  return (
    <Press
      scaleTo={0.985}
      onPress={() => router.push({ pathname: '/transaction/[id]', params: { id: tx.id } })}
      accessibilityLabel={`${tx.description}, ${amount}`}
      style={styles.row}
    >
      <View style={[styles.tile, { backgroundColor: c.sunken }]}>
        <Icon name={income ? 'moneyIn' : 'moneyOut'} size={15} color={c.ink2} weight="semibold" />
      </View>
      <View style={styles.text}>
        <Text variant="callout" weight="500" numberOfLines={1}>
          {tx.description}
        </Text>
        <Text variant="footnote" tone="muted" numberOfLines={1}>
          {subtitle ??
            [tx.category, author ? `${source} · ${author}` : null].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <Text variant="callout" weight="600" numeric tone={income ? 'positive' : 'ink'}>
        {amount}
      </Text>
    </Press>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: 10,
    minHeight: 60,
  },
  tile: {
    width: 38,
    height: 38,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, minWidth: 0, gap: 1 },
});
