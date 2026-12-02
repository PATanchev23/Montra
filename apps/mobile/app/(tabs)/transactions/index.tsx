import type { Transaction, TransactionType } from '@montra/shared';
import { router, Stack } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, RefreshControl, SectionList, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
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
import { space, useColors } from '../../../src/theme';

const FILTERS: (TransactionType | undefined)[] = [undefined, 'INCOME', 'EXPENSE'];

/** Every transaction, newest first by day, with the platform's search and a type filter. */
export default function Transactions() {
  const { membership, canEdit } = useCurrent();
  const businessId = membership.business.id;
  const currency = membership.business.currency;
  const c = useColors();
  const t = useT();
  const f = useFormat();
  const reduced = useReducedMotion();

  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const list = useTransactions(businessId, { q: q || undefined, type: FILTERS[filter] });
  const items = useMemo(() => list.data?.pages.flatMap((p) => p.items) ?? [], [list.data]);
  const total = list.data?.pages[0]?.total ?? 0;
  const today = new Date().toISOString().slice(0, 10);
  const sections = useMemo(() => {
    const out: { date: string; net: number; data: Transaction[] }[] = [];
    for (const tx of items) {
      const signed = tx.type === 'INCOME' ? tx.amountCents : -tx.amountCents;
      const last = out.at(-1);
      if (last?.date === tx.date) {
        last.data.push(tx);
        last.net += signed;
      } else out.push({ date: tx.date, net: signed, data: [tx] });
    }
    return out;
  }, [items]);
  const [refreshing, setRefreshing] = useState(false);

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: t.transactions.search,
            onChangeText: (e) => setSearch(e.nativeEvent.text),
            onCancelButtonPress: () => setSearch(''),
            hideWhenScrolling: false,
            autoCapitalize: 'none',
          },
          headerRight: canEdit
            ? () => (
                <Press
                  haptic
                  onPress={() => router.push('/add')}
                  accessibilityLabel={t.transactions.add}
                  style={styles.headerButton}
                  hitSlop={6}
                >
                  <Icon name="add" size={22} color={c.ink} weight="semibold" />
                </Press>
              )
            : undefined,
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
            <Text variant="footnote" weight="600" tone="muted">
              {f.dayHeading(section.date, today)}
            </Text>
            <Text variant="footnote" numeric tone={section.net > 0 ? 'positive' : 'muted'}>
              {f.money(section.net, currency, { sign: true })}
            </Text>
          </View>
        )}
        renderItem={({ item, index }) => (
          <Animated.View
            entering={reduced || index > 8 ? undefined : FadeIn.duration(220)}
            style={{ backgroundColor: c.surface }}
          >
            <TransactionRow transaction={item} currency={currency} />
          </Animated.View>
        )}
        ItemSeparatorComponent={() => (
          <View style={{ backgroundColor: c.surface }}>
            <View style={[styles.separator, { backgroundColor: c.lineSoft }]} />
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
            <EmptyState title={t.home.empty} body={t.home.emptyBody} />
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
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  filters: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: 6,
  },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: 66 },
});
