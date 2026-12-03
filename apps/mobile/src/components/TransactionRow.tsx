import type { Transaction } from '@montra/shared';
import { router } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useFormat } from '../i18n/format';
import { space } from '../theme';
import { CategoryTile } from './CategoryTile';
import { Press } from './Pressable';
import { Text } from './Text';

/**
 * One line of the ledger: the category's face, what it was and its
 * category, the amount (green only when money came in). Opens its details.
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
  const f = useFormat();
  // At large text sizes the amount moves under the words instead of squeezing them.
  const stacked = useWindowDimensions().fontScale > 1.35;
  const income = tx.type === 'INCOME';
  const amount = f.money(income ? tx.amountCents : -tx.amountCents, currency, { sign: true });
  const money = (
    <Text variant="callout" weight="500" numeric tone={income ? 'positive' : 'ink'}>
      {amount}
    </Text>
  );
  return (
    <Press
      scaleTo={0.985}
      onPress={() => router.push({ pathname: '/transaction/[id]', params: { id: tx.id } })}
      accessibilityLabel={`${tx.description}, ${subtitle ?? tx.category}, ${amount}`}
      style={styles.row}
    >
      <CategoryTile category={tx.category} size={44} />
      <View style={styles.text}>
        <Text variant="callout" weight="600" numberOfLines={2}>
          {tx.description}
        </Text>
        <Text variant="footnote" tone="muted" numberOfLines={1}>
          {subtitle ?? tx.category}
        </Text>
        {stacked && money}
      </View>
      {!stacked && money}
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
    minHeight: 64,
  },
  text: { flex: 1, minWidth: 0, gap: 1 },
});
