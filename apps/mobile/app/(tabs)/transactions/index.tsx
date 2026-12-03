import type { Transaction, TransactionType } from '@montra/shared';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, SectionList, StyleSheet, View } from 'react-native';
import type { SearchBarCommands } from 'react-native-screens';
import { useTransactions } from '../../../src/api/queries';
import { Icon } from '../../../src/components/Icon';
import { Press } from '../../../src/components/Pressable';
import { Segmented } from '../../../src/components/Segmented';
import { EmptyState, ErrorState, Skeleton } from '../../../src/components/states';
import { Text } from '../../../src/components/Text';
import { TransactionRow } from '../../../src/components/TransactionRow';
import { useFormat } from '../../../src/i18n/format';
import { useT } from '../../../src/i18n';
import { useCurrent } from '../../../src/session';
import { radius, space, useColors } from '../../../src/theme';

const FILTERS: (TransactionType | undefined)[] = [undefined, 'INCOME', 'EXPENSE'];

/** Every transaction, newest first by day, with the platform's search and a type filter. */
export default function Transactions() {
  const { membership, canEdit } = useCurrent();
  const businessId = membership.business.id;
  const currency = membership.business.currency;
  const c = useColors();
  const t = useT();
  const f = useFormat();
  const router = useRouter();

  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const searchBar = useRef<SearchBarCommands>(null);
  // Home's Search shortcut passes a fresh stamp each time it is pressed.
  const { search: stamp } = useLocalSearchParams<{ search?: string }>();
  useEffect(() => {
    if (!stamp) return;
    const timer = setTimeout(() => searchBar.current?.focus(), 350);
    return () => clearTimeout(timer);
  }, [stamp]);

  const list = useTransactions(businessId, { q: q || undefined, type: FILTERS[filter] });
  const items = useMemo(() => list.data?.pages.flatMap((p) => p.items) ?? [], [list.data]);
  const total = list.data?.pages[0]?.total ?? 0;
  const today = new Date().toISOString().slice(0, 10);
  const sections = useMemo(() => {
    const out: { date: string; data: Transaction[] }[] = [];
    for (const tx of items) {
      const last = out.at(-1);
      if (last?.date === tx.date) last.data.push(tx);
      else out.push({ date: tx.date, data: [tx] });
    }
    return out;
  }, [items]);
  const [refreshing, setRefreshing] = useState(false);

  return (
    <>
      <Stack.Screen
        options={{
          // Only those who keep the books may add; viewers read.
          headerRight: canEdit
            ? () => (
                <Press
                  haptic
                  onPress={() => router.push('/add-transaction')}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={t.add.open}
                  style={styles.add}
                >
                  <Icon name="plus" size={20} color={c.ink} weight="semibold" />
                </Press>
              )
            : undefined,
          headerSearchBarOptions: {
            ref: searchBar,
            textColor: c.ink,
            hintTextColor: c.muted,
            headerIconColor: c.ink,
            placeholder: t.transactions.search,
            onChangeText: (e) => setSearch(e.nativeEvent.text),
            onCancelButtonPress: () => setSearch(''),
            hideWhenScrolling: false,
            autoCapitalize: 'none',
          },
        }}
      />
      <SectionList
        style={{ backgroundColor: c.canvas }}
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        sections={sections}
        keyExtractor={(tx) => tx.id}
        stickySectionHeadersEnabled
        ListHeaderComponent={
          <View style={styles.filters}>
            <Segmented
              values={[t.transactions.all, t.transactions.moneyIn, t.transactions.moneyOut]}
              selected={filter}
              onChange={setFilter}
            />
          </View>
        }
        renderSectionHeader={({ section }) => (
          <View style={[styles.sectionHeader, { backgroundColor: c.canvas }]}>
            <Text variant="subhead" weight="600" tone="ink2">
              {f.dayHeading(section.date, today)}
            </Text>
          </View>
        )}
        renderItem={({ item, index, section }) => (
          <View
            style={[
              styles.item,
              { backgroundColor: c.surface },
              index === 0 && styles.first,
              index === section.data.length - 1 && styles.last,
            ]}
          >
            <TransactionRow transaction={item} currency={currency} />
          </View>
        )}
        renderSectionFooter={() => <View style={{ height: space.sm }} />}
        ListEmptyComponent={
          list.isError ? (
            <ErrorState error={list.error} onRetry={() => list.refetch()} />
          ) : list.isPending ? (
            <View style={{ gap: space.lg, padding: space.lg }}>
              <Skeleton width="80%" />
              <Skeleton width="65%" />
              <Skeleton width="72%" />
              <Skeleton width="55%" />
            </View>
          ) : q || filter ? (
            <EmptyState
              icon="search"
              title={t.transactions.noMatch}
              body={t.transactions.noMatchBody}
            />
          ) : (
            <EmptyState title={t.transactions.empty} body={t.transactions.emptyBody} />
          )
        }
        ListFooterComponent={
          list.isFetchingNextPage ? (
            <ActivityIndicator style={{ padding: space.lg }} color={c.muted} />
          ) : items.length > 0 && items.length >= total ? (
            <View style={{ height: space.xxl }} />
          ) : undefined
        }
        onEndReachedThreshold={0.6}
        onEndReached={() => {
          if (list.hasNextPage && !list.isFetchingNextPage) list.fetchNextPage();
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={c.muted}
            onRefresh={async () => {
              setRefreshing(true);
              await list.refetch();
              setRefreshing(false);
            }}
          />
        }
      />
    </>
  );
}

const styles = StyleSheet.create({
  add: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  filters: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.sm,
  },
  item: { marginHorizontal: space.lg },
  first: {
    borderTopLeftRadius: radius.panel,
    borderTopRightRadius: radius.panel,
    paddingTop: space.xs,
  },
  last: {
    borderBottomLeftRadius: radius.panel,
    borderBottomRightRadius: radius.panel,
    paddingBottom: space.xs,
  },
});
