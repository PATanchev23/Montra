import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { templateMapping } from './mapping';
import { buildPreview } from './preview';
import { readRevolutStatement } from './revolut';
import { readTable } from './table';
import type { ParsedTable } from './types';

const fixture = (name: string) =>
  readTable(readFileSync(new URL(`../../../test/fixtures/${name}`, import.meta.url)), 'CSV');

/** Reads a statement as an upload would, then previews it as the API does. */
function preview(table: ParsedTable, currency = 'EUR', language: 'en' | 'bg' = 'en') {
  const read = readRevolutStatement(table, currency, language);
  if (!read.ok) throw new Error(`Not read: ${JSON.stringify(read)}`);
  return buildPreview(
    'REVOLUT_STATEMENT',
    read.table,
    templateMapping(read.table.columns).mapping,
    currency,
  );
}

const rows = (drafts: ReturnType<typeof preview>['drafts']) =>
  drafts!.map((draft) =>
    draft.transaction
      ? [
          draft.row,
          draft.transaction.date,
          draft.transaction.type,
          draft.transaction.amountCents,
          draft.transaction.description,
          draft.transaction.category,
          draft.transaction.externalId,
        ]
      : [draft.row, draft.status, draft.issues.map((issue) => issue.message)],
  );

describe('Revolut statements', () => {
  it('imports the completed main-account rows of a personal statement, fees included', () => {
    const result = preview(fixture('revolut-personal.csv'));
    expect(result.missing).toEqual([]);
    expect(rows(result.drafts)).toEqual([
      [2, '2026-11-02', 'INCOME', 150000, 'Payment from Ivan Petrov', 'Top-ups', null],
      [3, '2026-11-03', 'EXPENSE', 4290, 'Office Supplies Ltd', 'Card payments', null],
      [4, '2026-11-05', 'EXPENSE', 12050, 'To Acme Hosting', 'Transfers out', null],
      [7, '2026-11-07', 'EXPENSE', 10000, 'Exchanged to USD', 'Currency exchange', null],
      [11, '2026-11-10', 'EXPENSE', 799, 'Plan fee', 'Bank fees', null],
      [12, '2026-11-11', 'INCOME', 1200, 'Office Supplies Ltd', 'Refunds', null],
    ]);
    expect(result.notices).toEqual([
      'Left out 2 rows not completed in Revolut (pending, declined or reverted).',
      'Left out 1 row in USD: this business records amounts in EUR.',
      'Left out 1 row from Savings: only the main account is imported.',
      'Left out 1 row with a zero amount.',
      'Revolut’s fees are taken off the amounts they belong to.',
      'Categories come from Revolut’s transaction types. You can change them later.',
    ]);
  });

  it('reads a Business statement with its ids, references and signed fees', () => {
    const result = preview(fixture('revolut-business.csv'));
    expect(rows(result.drafts)).toEqual([
      [
        2,
        '2026-11-02',
        'INCOME',
        240000,
        'Payment from Client Co · Invoice 104',
        'Transfers in',
        '6f1c2a10-0000-4000-8000-000000000001',
      ],
      [
        3,
        '2026-11-03',
        'EXPENSE',
        8500,
        'Google Ads',
        'Card payments',
        '6f1c2a10-0000-4000-8000-000000000002',
      ],
      [
        4,
        '2026-11-04',
        'EXPENSE',
        64020,
        'To Supplier OOD · Order 77',
        'Transfers out',
        '6f1c2a10-0000-4000-8000-000000000003',
      ],
    ]);
  });

  it('names categories in the owner’s language', () => {
    const categories = preview(fixture('revolut-personal.csv'), 'EUR', 'bg').drafts!.map(
      (draft) => draft.transaction?.category,
    );
    expect(categories).toEqual([
      'Зареждания',
      'Плащания с карта',
      'Изходящи преводи',
      'Обмяна на валута',
      'Банкови такси',
      'Възстановени суми',
    ]);
  });

  it('reads Excel cells: numbers and dates', () => {
    const table: ParsedTable = {
      columns: ['Type', 'Started Date', 'Description', 'Amount', 'Fee', 'Currency', 'State'],
      rows: [{ row: 2, cells: ['ATM', '2026-11-12', 'Cash', -50, 1, 'EUR', 'COMPLETED'] }],
    };
    expect(rows(preview(table).drafts)).toEqual([
      [2, '2026-11-12', 'EXPENSE', 5100, 'Cash', 'Cash withdrawals', null],
    ]);
  });

  it('reports a row it cannot read instead of guessing', () => {
    const table: ParsedTable = {
      columns: ['Started Date', 'Description', 'Amount', 'Currency', 'State'],
      rows: [{ row: 2, cells: ['2026-11-12', 'Odd', 'twelve', 'EUR', 'COMPLETED'] }],
    };
    expect(rows(preview(table).drafts)).toEqual([
      [2, 'INVALID', ['The type is missing. Use Income or Expense.', '“twelve” is not an amount.']],
    ]);
  });

  it('refuses a file that is not a Revolut statement, naming what is missing', () => {
    expect(readRevolutStatement(fixture('bank-statement.csv'), 'EUR', 'en')).toMatchObject({
      ok: false,
      reason: 'columns',
    });
    expect(
      readRevolutStatement({ columns: ['Date', 'Description', 'Amount'], rows: [] }, 'EUR', 'en'),
    ).toEqual({ ok: false, reason: 'columns', missing: ['Started Date', 'Currency', 'State'] });
  });

  it('says so when nothing in the statement can be imported', () => {
    expect(readRevolutStatement(fixture('revolut-personal.csv'), 'GBP', 'en')).toEqual({
      ok: false,
      reason: 'empty',
    });
  });
});
