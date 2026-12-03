import { describe, expect, it } from 'vitest';
import { receiptNote, receiptOutcome, type ReceiptUploadResponse } from './receipts';

const read = (suggestion: Partial<NonNullable<ReceiptUploadResponse['suggestion']>>) => ({
  receiptId: 'rcpt-1',
  unread: null,
  suggestion: {
    type: 'EXPENSE' as const,
    amountCents: 4260,
    description: 'Office Depot',
    category: 'Supplies',
    date: '2026-11-08',
    currency: 'EUR',
    ...suggestion,
  },
});

describe('a receipt added in a conversation', () => {
  it('is offered as a transaction when everything was read', () => {
    expect(receiptOutcome(read({}), 'EUR')).toEqual({
      kind: 'ready',
      transaction: {
        type: 'EXPENSE',
        amountCents: 4260,
        description: 'Office Depot',
        category: 'Supplies',
        date: '2026-11-08',
      },
    });
  });

  it('asks for the amount when the receipt is in another currency', () => {
    expect(receiptOutcome(read({ amountCents: null, currency: 'USD' }), 'EUR')).toEqual({
      kind: 'otherCurrency',
      currency: 'USD',
    });
  });

  it('asks for what is missing', () => {
    expect(receiptOutcome(read({ date: null }), 'EUR')).toEqual({ kind: 'missing' });
    expect(receiptOutcome(read({ amountCents: null }), 'EUR')).toEqual({ kind: 'missing' });
  });

  it('says why a receipt was not read', () => {
    const unread = { receiptId: 'rcpt-1', suggestion: null, unread: 'UNREADABLE' as const };
    expect(receiptOutcome(unread, 'EUR')).toEqual({ kind: 'unread', reason: 'UNREADABLE' });
    expect(receiptNote('rcpt-1', unread)).toBe(
      '[Receipt added: receiptId rcpt-1; read as nothing could be read]',
    );
  });

  it('tells the model what was read, with the id to keep the receipt by', () => {
    expect(receiptNote('rcpt-1', read({ category: null }))).toBe(
      '[Receipt added: receiptId rcpt-1; read as expense, 42.60, "Office Depot", no category, 2026-11-08]',
    );
  });
});
