import { API_PREFIX, booksVersionResponseSchema } from '@montra/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { memberKeys } from './members';
import { reviewKeys } from './review';
import { authorizedRequest } from './session';
import { transactionKeys } from './transactions';

/*
 * Changes made somewhere else (a receipt saved on the phone, the accountant
 * fixing a category, MAI applying a budget in another tab) reach the pages
 * open here within a few seconds: a tiny request asks whether the books have
 * changed, and only when they have is anything read again.
 */

/** How often a visible page checks. A hidden tab does not check at all. */
export const BOOKS_CHECK_MS = 5_000;

export const booksKeys = {
  /** Kept apart from the transactions' keys, so their invalidation does not set it off. */
  version: (businessId: string) => ['books-version', businessId] as const,
};

/** Reads the business's pages again whenever its books change elsewhere. */
export function useBooksWatcher(businessId: string) {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: booksKeys.version(businessId),
    queryFn: ({ signal }) =>
      authorizedRequest(
        `${API_PREFIX}/businesses/${encodeURIComponent(businessId)}/transactions/version`,
        { schema: booksVersionResponseSchema, signal },
      ),
    refetchInterval: BOOKS_CHECK_MS,
  });

  const seen = useRef<{ businessId: string; version: string } | null>(null);
  useEffect(() => {
    if (!data) return;
    const last = seen.current;
    seen.current = { businessId, version: data.version };
    // The first answer for a business is where it starts, not a change.
    if (last?.businessId !== businessId || last.version === data.version) return;
    // Everything read from the books sits under the transactions' key: the
    // history, the dashboard, cash flow, budgets, reports and alerts.
    void queryClient.invalidateQueries({ queryKey: transactionKeys.all(businessId) });
    void queryClient.invalidateQueries({ queryKey: reviewKeys.all });
    void queryClient.invalidateQueries({ queryKey: memberKeys.clients });
  }, [businessId, data, queryClient]);
}
