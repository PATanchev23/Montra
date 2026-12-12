import { describe, expect, it } from 'vitest';
import { pairTransfers, type PairCandidate } from '../src/modules/imports/transfers';

/*
 * Own-account transfers found on import: only exact, single-candidate pairs
 * across two sources, worded like a transfer on both sides.
 */

let n = 0;
const row = (overrides: Partial<PairCandidate>): PairCandidate => ({
  id: `t${++n}`,
  type: 'EXPENSE',
  amountCents: 50_000,
  date: '2026-11-10',
  description: 'Transfer to savings',
  category: 'Transfers out',
  batchId: 'new',
  ...overrides,
});

describe('pairTransfers', () => {
  it('pairs money out of one account with the same amount into another', () => {
    const out = row({});
    const into = row({
      type: 'INCOME',
      date: '2026-11-11',
      description: 'Превод от Revolut',
      category: 'Other',
      batchId: 'dsk',
    });
    expect(pairTransfers([out], [into])).toEqual([[out.id, into.id]]);
  });

  it('pairs with a transfer entered by hand', () => {
    const out = row({});
    const into = row({ type: 'INCOME', batchId: null, description: 'From my Revolut savings' });
    expect(pairTransfers([out], [into])).toHaveLength(1);
  });

  it('leaves alone a refund in the same statement', () => {
    const out = row({});
    const back = row({ type: 'INCOME', description: 'Transfer back' });
    expect(pairTransfers([out, back], [])).toEqual([]);
  });

  it('leaves alone what could pair with two', () => {
    const out = row({});
    const a = row({ type: 'INCOME', batchId: 'dsk' });
    const b = row({ type: 'INCOME', batchId: 'dsk', date: '2026-11-12' });
    expect(pairTransfers([out], [a, b])).toEqual([]);
  });

  it('needs the same amount, within two days, the other way', () => {
    const out = row({});
    expect(
      pairTransfers([out], [row({ type: 'INCOME', batchId: 'dsk', amountCents: 50_001 })]),
    ).toEqual([]);
    expect(
      pairTransfers([out], [row({ type: 'INCOME', batchId: 'dsk', date: '2026-11-13' })]),
    ).toEqual([]);
    expect(pairTransfers([out], [row({ batchId: 'dsk' })])).toEqual([]);
  });

  it('needs both sides worded like a transfer', () => {
    const out = row({});
    const sale = row({
      type: 'INCOME',
      batchId: 'dsk',
      description: 'Order #1042',
      category: 'Sales',
    });
    expect(pairTransfers([out], [sale])).toEqual([]);
  });

  it('does not take a bank’s “Transfers in/out” category as wording', () => {
    // Revolut files every bank transfer so: a customer's payment and a
    // contractor's bill on consecutive statements are not one transfer.
    const bill = row({ description: 'To Acme Hosting', category: 'Transfers out' });
    const payment = row({
      type: 'INCOME',
      batchId: 'january',
      description: 'Payment from Ivan Petrov',
      category: 'Входящи преводи',
    });
    expect(pairTransfers([bill], [payment])).toEqual([]);
  });
});
