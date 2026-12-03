import type { CashFlowResponse } from '@montra/shared';
import type { QueryClient } from '@tanstack/react-query';
import { keys } from './api/queries';

/*
 * A transaction added on the phone (in the Add transaction sheet, or applied
 * from Ask Montra), remembered until Home is next open with the new balance,
 * which then shows it once: the figure moves from the old balance to the new
 * one and the amount rises beneath it, green for money in, red for money out.
 */

export interface BalanceChange {
  businessId: string;
  type: 'INCOME' | 'EXPENSE';
  amountCents: number;
  /** The balance Home last had, to move from; null when it had none yet. */
  fromCents: number | null;
  /** When it was added: Home waits for a balance fetched after this. */
  at: number;
}

let pending: BalanceChange | null = null;

/** Call once the transaction is saved, before the books are fetched again. */
export function noteBalanceChange(
  queryClient: QueryClient,
  businessId: string,
  type: 'INCOME' | 'EXPENSE',
  amountCents: number,
) {
  const cached = queryClient.getQueryData<CashFlowResponse>(keys.cashFlow(businessId));
  pending = {
    businessId,
    type,
    amountCents,
    fromCents: cached?.stats.closingCents ?? null,
    at: Date.now(),
  };
}

/**
 * The change to show, if there is one for this business and the balance on
 * screen was fetched after it. Taking it clears it, so it plays only once.
 */
export function takeBalanceChange(businessId: string, fetchedAt: number): BalanceChange | null {
  if (!pending || pending.businessId !== businessId || fetchedAt < pending.at) return null;
  const change = pending;
  pending = null;
  return change;
}
