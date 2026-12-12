import { describe, expect, it } from 'vitest';
import { makePdf, revolutStatementPdf, type StatementRow } from '../../../test/pdf';
import { readRevolutStatement } from './revolut';
import { parseStatementAmount, parseStatementDate, readRevolutPdf, typeFor } from './revolutPdf';
import { FileReadError } from './types';

const ROWS: StatementRow[] = [
  {
    date: 'Dec 1, 2026',
    description: 'Office Depot',
    out: '€8.00',
    balance: '€68.80',
    details: ['To: Office Depot, Sofia', 'Card: 400000******1234'],
  },
  {
    date: 'Dec 1, 2026',
    description: 'Coffee Corner',
    out: '€4.00',
    balance: '€64.80',
    details: ['To: Coffee Corner, Sofia', 'Card: 400000******1234'],
  },
  {
    date: 'Dec 2, 2026',
    description: 'Transfer to Nora Ivanova',
    out: '€10.00',
    balance: '€54.80',
    details: ['Reference: Invoice 42', 'To: Nora Ivanova'],
  },
  {
    date: 'Dec 2, 2026',
    description: 'Apple Pay deposit by *1111',
    in: '€1,250.00',
    balance: '€1,304.80',
    details: ['From: *2222'],
  },
  {
    date: 'Dec 3, 2026',
    description: 'Transfer from Acme Ltd',
    in: '€13.00',
    balance: '€1,317.80',
    details: ['Reference: Order 7', 'From: Acme Ltd'],
  },
  {
    date: 'Dec 4, 2026',
    description: 'Lidl',
    out: '€2.22',
    balance: '€1,315.58',
    details: ['To: Lidl Bulgaria, Burgas', 'Card: 400000******1234'],
  },
];

describe('reading a Revolut PDF statement', () => {
  it('reads every completed transaction across pages, in Revolut’s CSV columns', async () => {
    const pdf = await readRevolutPdf(
      revolutStatementPdf({
        rows: ROWS,
        perPage: 4,
        pending: [
          {
            date: 'Dec 4, 2026',
            description: 'Bakery',
            out: '€4.00',
            details: ['Card: 400000******1234'],
          },
        ],
      }),
    );
    expect(pdf.currency).toBe('EUR');
    expect(pdf.table.rows.map(({ row, cells }) => [row, ...cells])).toEqual([
      [2, 'CARD_PAYMENT', 'Current', '2026-12-01', 'Office Depot', '', '-8.00', 'EUR', 'COMPLETED'],
      [
        3,
        'CARD_PAYMENT',
        'Current',
        '2026-12-01',
        'Coffee Corner',
        '',
        '-4.00',
        'EUR',
        'COMPLETED',
      ],
      [
        4,
        'TRANSFER',
        'Current',
        '2026-12-02',
        'Transfer to Nora Ivanova',
        'Invoice 42',
        '-10.00',
        'EUR',
        'COMPLETED',
      ],
      [
        5,
        'TOPUP',
        'Current',
        '2026-12-02',
        'Apple Pay deposit by *1111',
        '',
        '1250.00',
        'EUR',
        'COMPLETED',
      ],
      [
        6,
        'TRANSFER',
        'Current',
        '2026-12-03',
        'Transfer from Acme Ltd',
        'Order 7',
        '13.00',
        'EUR',
        'COMPLETED',
      ],
      [7, 'CARD_PAYMENT', 'Current', '2026-12-04', 'Lidl', '', '-2.22', 'EUR', 'COMPLETED'],
    ]);
    expect(pdf.table.notices).toEqual([
      'Read from a Revolut PDF statement.',
      'Left out 1 pending transaction: it arrives in a later statement once completed.',
    ]);

    // …which the Revolut reader turns into the template's rows.
    const read = readRevolutStatement(pdf.table, 'EUR', 'en');
    expect(read.ok && read.table.rows.map((r) => r.cells)).toEqual([
      ['2026-12-01', 'Expense', '8.00', 'Office Depot', 'Card payments', ''],
      ['2026-12-01', 'Expense', '4.00', 'Coffee Corner', 'Card payments', ''],
      [
        '2026-12-02',
        'Expense',
        '10.00',
        'Transfer to Nora Ivanova · Invoice 42',
        'Transfers out',
        '',
      ],
      ['2026-12-02', 'Income', '1250.00', 'Apple Pay deposit by *1111', 'Top-ups', ''],
      ['2026-12-03', 'Income', '13.00', 'Transfer from Acme Ltd · Order 7', 'Transfers in', ''],
      ['2026-12-04', 'Expense', '2.22', 'Lidl', 'Card payments', ''],
    ]);
  });

  it('says when the running balance does not add up', async () => {
    const rows = ROWS.map((row, i) => (i === 2 ? { ...row, balance: '€50.00' } : row));
    const pdf = await readRevolutPdf(revolutStatementPdf({ rows }));
    // The wrong balance breaks its own row and the next.
    expect(pdf.table.notices).toContain(
      'The running balance does not add up on 2 rows. Check the amounts below against the statement.',
    );
  });

  it('reads the currency from the title, and from the amounts without one', async () => {
    const usd = await readRevolutPdf(
      revolutStatementPdf({
        currency: 'USD',
        rows: [{ date: 'Dec 1, 2026', description: 'Shop', out: '$5.00', balance: '$95.00' }],
      }),
    );
    expect(usd.currency).toBe('USD');
  });

  it('refuses a PDF that is not a Revolut statement', async () => {
    const other = makePdf([[{ x: 40, y: 700, size: 12, text: 'Invoice 2026-001 from Acme' }]]);
    await expect(readRevolutPdf(other)).rejects.toThrow(FileReadError);
    await expect(readRevolutPdf(Buffer.from('%PDF-1.4 broken'))).rejects.toThrow(FileReadError);
  });

  it('reads Revolut’s dates and amounts in English and Bulgarian formats', () => {
    expect(parseStatementDate('Dec 1, 2026')).toBe('2026-12-01');
    expect(parseStatementDate('1 Dec 2026')).toBe('2026-12-01');
    expect(parseStatementDate('1 дек. 2026 г.')).toBe('2026-12-01');
    expect(parseStatementDate('01.12.2026')).toBe('2026-12-01');
    expect(parseStatementDate('Feb 30, 2026')).toBeNull();
    expect(parseStatementDate('Generated on Dec 5, 2026')).toBeNull();

    expect(parseStatementAmount('€1,234.56')).toEqual({ cents: 123_456, currency: 'EUR' });
    expect(parseStatementAmount('1 234,56 €')).toEqual({ cents: 123_456, currency: 'EUR' });
    expect(parseStatementAmount('-€5.00')).toEqual({ cents: -500, currency: 'EUR' });
    expect(parseStatementAmount('BGN 10.00')).toEqual({ cents: 1_000, currency: 'BGN' });
    expect(parseStatementAmount('10,00 лв.')).toEqual({ cents: 1_000, currency: 'BGN' });
    expect(parseStatementAmount('2026')).toBeNull();
    expect(parseStatementAmount('Card: 400000******1234')).toBeNull();
  });

  it('works out the transaction type from what is printed', () => {
    expect(typeFor('Lidl', ['Card: 4000******1234'])).toBe('CARD_PAYMENT');
    expect(typeFor('Transfer to Nora', [])).toBe('TRANSFER');
    expect(typeFor('Payment from Acme Ltd', [])).toBe('TRANSFER');
    expect(typeFor('Exchanged to USD', [])).toBe('EXCHANGE');
    expect(typeFor('Cash withdrawal at Main St', [])).toBe('ATM');
    expect(typeFor('Premium plan fee', [])).toBe('FEE');
    expect(typeFor('Google Pay deposit by *4424', [])).toBe('TOPUP');
    expect(typeFor('Something new', [])).toBe('OTHER');
  });
});
