import { MONTRA_TEMPLATE_COLUMNS, TRANSACTION_DESCRIPTION_MAX_LENGTH } from '@montra/shared';
import { headerKey } from './mapping';
import { cellText, type Cell, type ParsedTable, type TableRow } from './types';
import { parseAmount } from './values';

/*
 * Statements exported from Revolut (Statements → CSV or Excel), personal or
 * Business. The file is read by its known columns and rewritten as a table in
 * the Montra template's shape, so the rest of the import (checks, duplicates,
 * preview, confirmation) is the template's:
 *
 *   - only completed rows count: pending ones arrive in a later statement,
 *     declined and reverted ones never moved money;
 *   - only the business currency's rows and the main account (not Savings)
 *     are kept;
 *   - Revolut's fee is taken off the amount, so each row is what the
 *     balance changed by;
 *   - the category comes from Revolut's transaction type, and Business
 *     statements' ID column recognises a row imported before.
 *
 * Revolut does not publish the columns, so they are matched loosely
 * (case, brackets and the time zone in "Date started (UTC)" are ignored).
 */

export type CategoryLanguage = 'en' | 'bg';

/** Names (as headerKey reads them) of each column Montra uses, preferred first. */
const COLUMNS = {
  started: ['started date', 'date started', 'transaction started'],
  completed: ['completed date', 'date completed', 'transaction completed'],
  description: ['description'],
  reference: ['reference'],
  amount: ['amount'],
  fee: ['fee'],
  currency: ['currency', 'payment currency'],
  state: ['state'],
  type: ['type'],
  product: ['product'],
  id: ['id', 'transaction id'],
} as const;

type Column = keyof typeof COLUMNS;

/** How a missing column is named in the error, as Revolut writes it. */
const REQUIRED: [Column[], string][] = [
  [['started', 'completed'], 'Started Date'],
  [['description'], 'Description'],
  [['amount'], 'Amount'],
  [['currency'], 'Currency'],
  [['state'], 'State'],
];

const CATEGORIES: Record<string, Record<CategoryLanguage, string>> = {
  CARD_PAYMENT: { en: 'Card payments', bg: 'Плащания с карта' },
  TRANSFER_IN: { en: 'Transfers in', bg: 'Входящи преводи' },
  TRANSFER_OUT: { en: 'Transfers out', bg: 'Изходящи преводи' },
  TOPUP: { en: 'Top-ups', bg: 'Зареждания' },
  ATM: { en: 'Cash withdrawals', bg: 'Теглене на пари' },
  FEE: { en: 'Bank fees', bg: 'Банкови такси' },
  EXCHANGE: { en: 'Currency exchange', bg: 'Обмяна на валута' },
  REFUND: { en: 'Refunds', bg: 'Възстановени суми' },
  CASHBACK: { en: 'Cashback', bg: 'Кешбек' },
  INTEREST: { en: 'Interest', bg: 'Лихви' },
  OTHER: { en: 'Other', bg: 'Други' },
};

const CATEGORY_OF_TYPE: Record<string, string> = {
  CARD_PAYMENT: 'CARD_PAYMENT',
  TOPUP: 'TOPUP',
  DEPOSIT: 'TOPUP',
  ATM: 'ATM',
  FEE: 'FEE',
  EXCHANGE: 'EXCHANGE',
  CARD_REFUND: 'REFUND',
  REFUND: 'REFUND',
  CASHBACK: 'CASHBACK',
  REWARD: 'CASHBACK',
  INTEREST: 'INTEREST',
};

/** Revolut's type ("CARD_PAYMENT", "Card Payment") as a category name. */
function categoryFor(type: string, income: boolean, language: CategoryLanguage): string {
  const key = type.toUpperCase().replace(/[\s-]+/g, '_');
  const category =
    key === 'TRANSFER' ? (income ? 'TRANSFER_IN' : 'TRANSFER_OUT') : CATEGORY_OF_TYPE[key];
  return CATEGORIES[category ?? 'OTHER']![language];
}

const centsText = (cents: number) =>
  `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;

const header = (field: (typeof MONTRA_TEMPLATE_COLUMNS)[number]['field']) =>
  MONTRA_TEMPLATE_COLUMNS.find((column) => column.field === field)!.header;

/** The table a Revolut statement becomes, in the template's columns. */
const OUTPUT_COLUMNS = [
  header('date'),
  header('type'),
  header('amount'),
  header('description'),
  header('category'),
  header('externalId'),
];

export type RevolutRead =
  | { ok: true; table: ParsedTable }
  /** Not a Revolut statement: Revolut's names for the columns it lacks. */
  | { ok: false; reason: 'columns'; missing: string[] }
  /** Every row was left out (not completed, another currency…). */
  | { ok: false; reason: 'empty' };

/**
 * Rewrites a Revolut statement in the Montra template's columns, keeping the
 * file's row numbers, with notices saying which rows were left out and why.
 */
export function readRevolutStatement(
  table: ParsedTable,
  currency: string,
  language: CategoryLanguage,
): RevolutRead {
  const names = table.columns.map(headerKey);
  const index = {} as Record<Column, number | undefined>;
  for (const column of Object.keys(COLUMNS) as Column[]) {
    const found = COLUMNS[column]
      .map((name) => names.indexOf(name))
      .find((position) => position >= 0);
    index[column] = found;
  }
  const missing = REQUIRED.filter(([columns]) =>
    columns.every((column) => index[column] === undefined),
  ).map(([, name]) => name);
  if (missing.length > 0) return { ok: false, reason: 'columns', missing };

  const read = (cells: Cell[], column: Column) => {
    const position = index[column];
    return position === undefined ? '' : cellText(cells[position]);
  };

  let notCompleted = 0;
  let zero = 0;
  let withFee = 0;
  const otherCurrencies = new Set<string>();
  let otherCurrencyRows = 0;
  const otherProducts = new Set<string>();
  let otherProductRows = 0;

  const rows: TableRow[] = [];
  for (const { row, cells } of table.rows) {
    if (read(cells, 'state').toUpperCase() !== 'COMPLETED') {
      notCompleted += 1;
      continue;
    }
    const product = read(cells, 'product');
    if (product !== '' && product.toLowerCase() !== 'current') {
      otherProducts.add(product);
      otherProductRows += 1;
      continue;
    }
    const rowCurrency = read(cells, 'currency').toUpperCase();
    if (rowCurrency !== '' && rowCurrency !== currency) {
      otherCurrencies.add(rowCurrency);
      otherCurrencyRows += 1;
      continue;
    }

    const amountCell = index.amount === undefined ? undefined : cells[index.amount];
    const amount = parseAmount(amountCell, '.');
    const feeCell = index.fee === undefined ? undefined : cells[index.fee];
    const fee = cellText(feeCell) === '' ? null : parseAmount(feeCell, '.');

    let typeText = '';
    let amountText: Cell = cellText(amountCell);
    let income = false;
    if (amount.ok && (fee === null || fee.ok)) {
      const feeCents = fee?.ok ? Math.abs(fee.value.cents) : 0;
      const total = amount.value.cents - feeCents;
      if (total === 0) {
        zero += 1;
        continue;
      }
      if (feeCents > 0) withFee += 1;
      income = total > 0;
      typeText = income ? 'Income' : 'Expense';
      amountText = centsText(Math.abs(total));
    } else if (amount.ok) {
      // An unreadable fee: reported as the amount, since the two make the amount.
      amountText = cellText(feeCell);
    }
    // An unreadable amount stays as written, so the row is reported with its problem.

    // When the payment was made; a row without it (if any) falls back to when it settled.
    const started = index.started === undefined ? undefined : cells[index.started];
    const completed = index.completed === undefined ? undefined : cells[index.completed];
    const date = cellText(started) !== '' ? started! : (completed ?? '');
    const category = categoryFor(read(cells, 'type'), income, language);
    const description = read(cells, 'description');
    const reference = read(cells, 'reference');
    const text = [description, reference]
      .filter((part, i, parts) => part !== '' && (i === 0 || part !== parts[0]))
      .join(' · ');

    rows.push({
      row,
      cells: [
        date,
        typeText,
        amountText,
        (text || category).slice(0, TRANSACTION_DESCRIPTION_MAX_LENGTH),
        category,
        read(cells, 'id'),
      ],
    });
  }

  if (rows.length === 0) return { ok: false, reason: 'empty' };

  const notices: string[] = [];
  if (notCompleted > 0) {
    notices.push(
      `Left out ${notCompleted} ${notCompleted === 1 ? 'row' : 'rows'} not completed in Revolut (pending, declined or reverted).`,
    );
  }
  if (otherCurrencyRows > 0) {
    notices.push(
      `Left out ${otherCurrencyRows} ${otherCurrencyRows === 1 ? 'row' : 'rows'} in ${[...otherCurrencies].sort().join(', ')}: this business records amounts in ${currency}.`,
    );
  }
  if (otherProductRows > 0) {
    notices.push(
      `Left out ${otherProductRows} ${otherProductRows === 1 ? 'row' : 'rows'} from ${[...otherProducts].sort().join(', ')}: only the main account is imported.`,
    );
  }
  if (zero > 0) {
    notices.push(`Left out ${zero} ${zero === 1 ? 'row' : 'rows'} with a zero amount.`);
  }
  if (withFee > 0) notices.push('Revolut’s fees are taken off the amounts they belong to.');
  notices.push('Categories come from Revolut’s transaction types. You can change them later.');

  return { ok: true, table: { columns: OUTPUT_COLUMNS, rows, notices } };
}
