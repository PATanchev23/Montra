import { buildCashFlow, isoAddDays, Ledger, type CashFlowResponse } from '@montra/shared';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { assistantMessages } from './messages';
import { buildReply } from './replies';
import { dayMonth } from './steps';

/*
 * "When will cash be tightest?" on stage: MAI's chart must show the day its
 * answer names, as the Cash flow page's line does.
 */

const TODAY = '2026-12-14';

/** A shop that grows every day, with one known payment 45 days out: the only dip. */
function cashFlow(): CashFlowResponse {
  const entries = Array.from({ length: 120 }, (_, d) => ({
    date: isoAddDays(TODAY, -d),
    type: 'INCOME' as 'INCOME' | 'EXPENSE',
    amountCents: 10_000,
    category: 'Sales',
    description: 'Shopify payout',
  }));
  entries.push({
    date: isoAddDays(TODAY, 45),
    type: 'EXPENSE' as 'INCOME' | 'EXPENSE',
    amountCents: 900_000,
    category: 'Inventory',
    description: 'Spring stock pre-order',
  });
  const ledger = new Ledger(entries, TODAY, {
    balanceCents: 500_000,
    balanceDate: TODAY,
    lowBalanceThresholdCents: 200_000,
  });
  return {
    currency: 'EUR',
    ...buildCashFlow(ledger),
    vatRegistered: false,
    vatOpening: null,
    vat: null,
  };
}

describe('MAI: when will cash be tightest', () => {
  it('shows the lowest day in its chart, between the every-second-week points', () => {
    const data = cashFlow();
    expect(data.stats.lowestDate).toBe(isoAddDays(TODAY, 45));

    const reply = buildReply(
      'lowest',
      { cashFlow: data, budgets: undefined },
      assistantMessages.en,
    );
    render(<>{reply.blocks}</>);

    const table = screen.getByRole('table', { name: 'Projected balance, every two weeks' });
    expect(within(table).getByText(dayMonth(data.stats.lowestDate))).toBeInTheDocument();
    // It takes the place of the nearest point: seven capsules are what fit the panel.
    expect(within(table).getAllByRole('row')).toHaveLength(1 + 7);
    expect(reply.text).toContain(dayMonth(data.stats.lowestDate));
  });
});
