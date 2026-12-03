import {
  budgetMonthResponseSchema,
  cashFlowResponseSchema,
  transactionListResponseSchema,
  transactionSchema,
  type TransactionType,
} from '@montra/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from './client';

/** Everything the app reads, per business, through the shared contract. The app only reads. */

const base = (businessId: string) => `/businesses/${encodeURIComponent(businessId)}`;

export const keys = {
  all: (businessId: string) => ['business', businessId] as const,
  cashFlow: (businessId: string) => ['business', businessId, 'cash-flow'] as const,
  budgets: (businessId: string) => ['business', businessId, 'budgets'] as const,
  transactions: (businessId: string, filter: object) =>
    ['business', businessId, 'transactions', filter] as const,
  transaction: (businessId: string, id: string) =>
    ['business', businessId, 'transaction', id] as const,
};

export const PAGE_SIZE = 40;

export function useCashFlow(businessId: string) {
  return useQuery({
    queryKey: keys.cashFlow(businessId),
    queryFn: () => api(`${base(businessId)}/cash-flow`, cashFlowResponseSchema),
  });
}

export function useBudgets(businessId: string) {
  return useQuery({
    queryKey: keys.budgets(businessId),
    queryFn: () => api(`${base(businessId)}/budgets`, budgetMonthResponseSchema),
  });
}

/** Newest first, a page at a time; filtered by type and a search text. */
export function useTransactions(
  businessId: string,
  filter: { q?: string; type?: TransactionType; pageSize?: number },
) {
  return useInfiniteQuery({
    queryKey: keys.transactions(businessId, filter),
    initialPageParam: 1,
    queryFn: ({ pageParam }) => {
      // Built by hand: React Native's URLSearchParams lacks parts of the standard (set, get).
      const params: Record<string, string | undefined> = {
        page: String(pageParam),
        pageSize: String(filter.pageSize ?? PAGE_SIZE),
        sort: 'date_desc',
        q: filter.q,
        type: filter.type,
      };
      const query = Object.entries(params)
        .filter((entry): entry is [string, string] => entry[1] !== undefined && entry[1] !== '')
        .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
        .join('&');
      return api(`${base(businessId)}/transactions?${query}`, transactionListResponseSchema);
    },
    getNextPageParam: (last) => (last.page < last.pageCount ? last.page + 1 : undefined),
  });
}

export function useTransaction(businessId: string, id: string) {
  return useQuery({
    queryKey: keys.transaction(businessId, id),
    queryFn: () =>
      api(`${base(businessId)}/transactions/${encodeURIComponent(id)}`, transactionSchema),
  });
}
