import { screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCurrentMembership } from '../features/auth/currentUser';
import { FAKE_TODAY, ledgerServer, transaction } from '../test/ledgerApi';
import { polyfillRadix, renderTransactions } from '../test/renderTransactions';
import { BOOKS_CHECK_MS, useBooksWatcher } from './books';
import { resetSessionForTests } from './session';

/*
 * The stage moment: a receipt saved on the phone shows up on the website
 * that is open on the big screen, with nobody touching it.
 */

/** What the app shell does. */
function Watcher() {
  useBooksWatcher(useCurrentMembership().business.id);
  return null;
}

const sale = transaction({
  id: 't1',
  type: 'INCOME',
  amountCents: 150_000,
  description: 'Wholesale order',
  category: 'Sales',
  date: '2026-10-05',
});

beforeAll(polyfillRadix);
beforeEach(() => {
  resetSessionForTests();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
  resetSessionForTests();
});

describe('books watcher', () => {
  it('shows a transaction added on another device within seconds', async () => {
    const api = ledgerServer({ transactions: [sale] });
    renderTransactions('/transactions', <Watcher />);
    await screen.findByRole('row', { name: /^Wholesale order/ });

    // Saved from the phone: the API has it, this page has not asked.
    api.state.transactions = [
      transaction({
        id: 't2',
        type: 'EXPENSE',
        amountCents: 1_250,
        description: 'Receipt from the phone',
        category: 'Office supplies',
        date: FAKE_TODAY,
      }),
      ...api.state.transactions,
    ];
    await vi.advanceTimersByTimeAsync(BOOKS_CHECK_MS);

    expect(await screen.findByRole('row', { name: /^Receipt from the phone/ })).toBeInTheDocument();
  });

  it('reads nothing again while the books stay the same', async () => {
    const api = ledgerServer({ transactions: [sale] });
    renderTransactions('/transactions', <Watcher />);
    await screen.findByRole('row', { name: /^Wholesale order/ });
    const lists = api.listQueries().length;

    await vi.advanceTimersByTimeAsync(BOOKS_CHECK_MS * 3);

    expect(
      api.requests().filter((r) => r.includes('/transactions/version')).length,
    ).toBeGreaterThanOrEqual(3);
    expect(api.listQueries()).toHaveLength(lists);
  });
});
