import {
  alertsResponseSchema,
  budgetMonthResponseSchema,
  cashFlowResponseSchema,
  transactionCategoryListResponseSchema,
  transactionListResponseSchema,
  transactionSchema,
  type CreateTransactionRequest,
  type TransactionType,
} from '@montra/shared';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/** Everything the app reads, per business, through the shared contract. */

const base = (businessId: string) => `/businesses/${encodeURIComponent(businessId)}`;

export const keys = {
  all: (businessId: string) => ['business', businessId] as const,
  cashFlow: (businessId: string) => ['business', businessId, 'cash-flow'] as const,
  alerts: (businessId: string) => ['business', businessId, 'alerts'] as const,
  budgets: (businessId: string) => ['business', businessId, 'budgets'] as const,
  categories: (businessId: string) => ['business', businessId, 'categories'] as const,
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

export function useAlerts(businessId: string) {
  return useQuery({
    queryKey: keys.alerts(businessId),
    queryFn: () => api(`${base(businessId)}/alerts`, alertsResponseSchema),
  });
}

export function useBudgets(businessId: string) {
  return useQuery({
    queryKey: keys.budgets(businessId),
    queryFn: () => api(`${base(businessId)}/budgets`, budgetMonthResponseSchema),
  });
}

export function useCategories(businessId: string) {
  return useQuery({
    queryKey: keys.categories(businessId),
    queryFn: () =>
      api(`${base(businessId)}/transactions/categories`, transactionCategoryListResponseSchema),
    staleTime: 5 * 60_000,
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

/** A change to the books touches every figure: balance, outlook, budgets, lists. */
const refreshBusiness = (client: QueryClient, businessId: string) =>
  client.invalidateQueries({ queryKey: keys.all(businessId) });

export function useAddTransaction(businessId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTransactionRequest) =>
      api(`${base(businessId)}/transactions`, transactionSchema, { method: 'POST', body: input }),
    onSuccess: () => refreshBusiness(client, businessId),
  });
}

export function useDeleteTransaction(businessId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api(`${base(businessId)}/transactions/${encodeURIComponent(id)}`, z.unknown(), {
        method: 'DELETE',
      }),
    onSuccess: () => refreshBusiness(client, businessId),
  });
}
