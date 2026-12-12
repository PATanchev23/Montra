import { extractTextItems } from 'unpdf';
import { FileReadError, type ParsedTable, type TableRow } from './types';

/*
 * Revolut's PDF statements (Statements → PDF), personal or Business.
 *
 * A PDF has no columns, only words placed on a page, so the statement is read
 * by position: a table's header line gives where each column sits, and every
 * line below it that starts with a date is a transaction, with its smaller
 * detail lines ("Reference: …", "Card: …", "To: …") underneath. The result is
 * a table with the columns of Revolut's own CSV export, so the rest of the
 * import (readRevolutStatement, then the template's checks) treats both alike.
 *
 * Only the account's completed transactions are read: the tables with a
 * balance column. Pending transactions (no balance column), and sections for
 * pending, reverted or savings money, are left out and counted in a notice.
 * Revolut prints the date the transaction completed; its type is not printed,
 * so it is worked out from the description and the detail lines.
 */

interface Word {
  text: string;
  x: number;
  right: number;
  y: number;
  size: number;
}

interface Line {
  page: number;
  y: number;
  size: number;
  words: Word[];
}

/** Revolut's CSV columns, as readRevolutStatement knows them. */
export const PDF_COLUMNS = [
  'Type',
  'Product',
  'Completed Date',
  'Description',
  'Reference',
  'Amount',
  'Currency',
  'State',
] as const;

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
  яну: 1,
  фев: 2,
  мар: 3,
  апр: 4,
  май: 5,
  юни: 6,
  юли: 7,
  авг: 8,
  сеп: 9,
  окт: 10,
  ное: 11,
  дек: 12,
};

const iso = (year: number, month: number, day: number) => {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1) return null;
  return date.toISOString().slice(0, 10);
};

const monthOf = (name: string) => MONTHS[name.toLowerCase().replace(/\.$/, '').slice(0, 3)];

/** "Dec 1, 2026", "1 Dec 2026", "1 дек. 2026 г.", "01.12.2026" or "2026-12-01" as YYYY-MM-DD. */
export function parseStatementDate(text: string): string | null {
  const value = text.trim().replace(/\s+г\.?$/u, '');
  let match = /^(\p{L}{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/u.exec(value);
  if (match) {
    const month = monthOf(match[1]!);
    return month ? iso(Number(match[3]), month, Number(match[2])) : null;
  }
  match = /^(\d{1,2})\s+(\p{L}{3,9})\.?,?\s+(\d{4})$/u.exec(value);
  if (match) {
    const month = monthOf(match[2]!);
    return month ? iso(Number(match[3]), month, Number(match[1])) : null;
  }
  match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match) return iso(Number(match[1]), Number(match[2]), Number(match[3]));
  match = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(value);
  if (match) return iso(Number(match[3]), Number(match[2]), Number(match[1]));
  return null;
}

const SYMBOLS: Record<string, string> = { '€': 'EUR', $: 'USD', '£': 'GBP', лв: 'BGN' };

/** "€1,234.56", "1 234,56 €", "BGN 10.00" or "-$5.00" as cents and the currency it shows. */
export function parseStatementAmount(
  text: string,
): { cents: number; currency: string | null } | null {
  const value = text.replace(/[\u00a0\u202f]/g, ' ').trim();
  const match =
    /^([-−+]?)\s*(€|\$|£|[A-Z]{3})?\s*([-−]?)\s*(\d[\d\s.,']*[.,]\d{2})\s*(€|\$|£|[A-Z]{3}|лв\.?)?$/u.exec(
      value,
    );
  if (!match) return null;
  const [, sign, before, innerSign, digits, after] = match;
  const unit = (before ?? after ?? '').replace(/\.$/, '');
  const whole = digits!.slice(0, -3).replace(/[\s.,']/g, '');
  const cents = Number(whole) * 100 + Number(digits!.slice(-2));
  if (!Number.isSafeInteger(cents)) return null;
  const negative = sign === '-' || sign === '−' || innerSign === '-' || innerSign === '−';
  return {
    cents: negative ? -cents : cents,
    currency: unit === '' ? null : (SYMBOLS[unit] ?? unit),
  };
}

/** Sections that never belong in the books, in English and Bulgarian. */
const PENDING_SECTION = /pending|чакащ|изчакван|в процес/i;
const SKIPPED_SECTION =
  /reverted|declined|savings|pocket|vault|отменен|върнат|отказан|спестов|джоб/i;

/** Revolut's transaction type, from what the PDF prints about it. */
export function typeFor(description: string, details: string[]): string {
  const text = description.toLowerCase();
  if (details.some((detail) => /^(card|карта)\s*:/i.test(detail))) {
    return /refund|възстанов/i.test(text) ? 'CARD_REFUND' : 'CARD_PAYMENT';
  }
  if (/^(exchanged?|обмен|обмяна)/i.test(text)) return 'EXCHANGE';
  if (/cash withdrawal|\batm\b|теглене/i.test(text)) return 'ATM';
  if (/refund|възстанов/i.test(text)) return 'REFUND';
  if (/cashback|кешбек/i.test(text)) return 'CASHBACK';
  if (/interest|лихв/i.test(text)) return 'INTEREST';
  if (/\bfee\b|plan fee|такса/i.test(text)) return 'FEE';
  if (/top-?up|deposit|зарежд|депозит/i.test(text)) return 'TOPUP';
  if (/^(transfer|payment from|превод)|^(to|from|към|от)\b/i.test(text)) return 'TRANSFER';
  return 'OTHER';
}

async function readLines(file: Buffer): Promise<Line[]> {
  let pages;
  try {
    ({ items: pages } = await extractTextItems(new Uint8Array(file)));
  } catch {
    throw new FileReadError('This PDF cannot be read. Download the statement from Revolut again.');
  }
  const lines: Line[] = [];
  pages.forEach((items, page) => {
    const words = items
      .filter((item) => item.str.trim() !== '' && item.dir !== 'ttb')
      .map((item) => ({
        text: item.str.trim(),
        x: item.x,
        right: item.x + item.width,
        y: item.y,
        size: item.fontSize,
      }))
      // Top of the page first (PDF y grows upwards), then left to right.
      .sort((a, b) => b.y - a.y || a.x - b.x);
    for (const word of words) {
      const line = lines.at(-1);
      if (line && line.page === page && Math.abs(line.y - word.y) < 1.5) {
        line.words.push(word);
        line.size = Math.max(line.size, word.size);
      } else {
        lines.push({ page, y: word.y, size: word.size, words: [word] });
      }
    }
  });
  for (const line of lines) line.words.sort((a, b) => a.x - b.x);
  return lines;
}

/** Which header column a word sits under: aligned on its left or its right edge. */
function columnOf(word: Word, header: Word[]) {
  let best = 0;
  let distance = Infinity;
  header.forEach((column, index) => {
    const d = Math.min(Math.abs(word.x - column.x), Math.abs(word.right - column.right));
    if (d < distance) {
      distance = d;
      best = index;
    }
  });
  return best;
}

const isAmount = (text: string) => parseStatementAmount(text) !== null;

export interface RevolutPdf {
  /** The statement's currency, from its title or its amounts. */
  currency: string | null;
  table: ParsedTable;
}

/**
 * Reads a Revolut PDF statement into Revolut's CSV columns, or throws a
 * FileReadError saying why it cannot.
 */
export async function readRevolutPdf(file: Buffer): Promise<RevolutPdf> {
  const lines = await readLines(file);
  const all = lines.flatMap((line) => line.words.map((word) => word.text)).join(' ');
  if (!/revolut/i.test(all)) {
    throw new FileReadError(
      'Only Revolut statements can be imported from a PDF. For other files, upload a .csv or .xlsx.',
    );
  }

  // The body text's size: the most common size of lines that start with a
  // date (each transaction's first line; its detail lines are smaller and
  // outnumber it).
  const sizes = new Map<number, number>();
  const dated = lines.filter((line) => parseStatementDate(line.words[0]!.text) !== null);
  for (const line of dated.length > 0 ? dated : lines) {
    const size = Math.round(line.size * 10) / 10;
    sizes.set(size, (sizes.get(size) ?? 0) + 1);
  }
  const body = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 8;

  // "EUR Statement" / "Извлечение в EUR": the largest text on the first page.
  const title = lines
    .filter((line) => line.page === 0 && line.size > body * 1.8)
    .flatMap((line) => line.words.map((word) => word.text))
    .join(' ');
  let currency = /\b([A-Z]{3})\b/.exec(title)?.[1] ?? null;

  const rows: TableRow[] = [];
  let skipping: 'pending' | 'other' | null = null;
  let skippedRows = 0;
  let pendingRows = 0;
  let header: Word[] | null = null;
  let withBalance = false;
  let current: {
    row: TableRow;
    description: string[];
    details: string[];
    lastY: number;
    page: number;
    descriptionColumn: Word;
  } | null = null;
  let unbalanced = 0;
  let previousBalance: number | null = null;

  const finish = () => {
    if (!current) return;
    const description = current.description.join(' ').trim();
    const reference = current.details
      .map((detail) => /^(reference|основание|референция)\s*:\s*(.+)$/i.exec(detail)?.[2])
      .find((value) => value !== undefined);
    const cells = current.row.cells;
    cells[0] = typeFor(description, current.details);
    cells[3] = description;
    cells[4] = reference?.trim() ?? '';
    rows.push(current.row);
    current = null;
  };

  for (const line of lines) {
    const first = line.words[0]!;
    // A section title: larger than the body, smaller than the page title.
    if (line.size > body * 1.3 && line.size < body * 1.8) {
      finish();
      header = null;
      const text = line.words.map((word) => word.text).join(' ');
      skipping = PENDING_SECTION.test(text)
        ? 'pending'
        : SKIPPED_SECTION.test(text)
          ? 'other'
          : null;
      continue;
    }

    const date = parseStatementDate(first.text);
    const isHeader =
      line.words.length >= 4 &&
      Math.abs(line.size - body) < 0.6 &&
      date === null &&
      // Column names have no figures; "Page 1 of 2" does.
      line.words.every((word) => !/\d/.test(word.text) && !isAmount(word.text));
    if (isHeader) {
      finish();
      header = line.words;
      // Completed transactions carry the balance after each; pending ones do not.
      withBalance = header.length >= 5;
      continue;
    }
    if (!header) continue;

    if (date !== null && Math.abs(line.size - body) < 0.6) {
      finish();
      if (skipping || !withBalance) {
        if (skipping === 'other') skippedRows += 1;
        else pendingRows += 1;
        continue;
      }
      const description: string[] = [];
      let out = 0;
      let into = 0;
      let balance: number | null = null;
      let readable = false;
      for (const word of line.words.slice(1)) {
        const column = columnOf(word, header);
        const amount = parseStatementAmount(word.text);
        if (column === 1 || !amount) {
          if (column === 1) description.push(word.text);
          continue;
        }
        currency ??= amount.currency;
        const cents = Math.abs(amount.cents);
        if (column === 2) {
          out += cents;
          readable = true;
        } else if (column === 3) {
          into += cents;
          readable = true;
        } else if (column >= 4) balance = amount.cents;
      }
      const signedCents = into - out;
      if (readable && balance !== null) {
        if (previousBalance !== null && previousBalance + signedCents !== balance) unbalanced += 1;
        previousBalance = balance;
      }
      const amountText = readable
        ? `${signedCents < 0 ? '-' : ''}${Math.floor(Math.abs(signedCents) / 100)}.${String(Math.abs(signedCents) % 100).padStart(2, '0')}`
        : '';
      current = {
        row: {
          // The first transaction is row 2, as if under a header row.
          row: rows.length + 2,
          cells: ['', 'Current', date, '', '', amountText, currency ?? '', 'COMPLETED'],
        },
        description,
        details: [],
        lastY: line.y,
        page: line.page,
        descriptionColumn: header[1]!,
      };
      continue;
    }

    // Lines under a transaction, in its description column and close below it.
    if (
      current &&
      line.page === current.page &&
      current.lastY - line.y < body * 1.6 &&
      Math.abs(first.x - current.descriptionColumn.x) < 4
    ) {
      const text = line.words.map((word) => word.text).join(' ');
      if (Math.abs(line.size - body) < 0.6) current.description.push(text);
      else current.details.push(text);
      current.lastY = line.y;
      continue;
    }
    // Anything else (a footer, a page number) ends the transaction above it.
    finish();
  }
  finish();

  const notices: string[] = ['Read from a Revolut PDF statement.'];
  if (pendingRows > 0) {
    notices.push(
      `Left out ${pendingRows} pending ${pendingRows === 1 ? 'transaction' : 'transactions'}: ${pendingRows === 1 ? 'it arrives' : 'they arrive'} in a later statement once completed.`,
    );
  }
  if (skippedRows > 0) {
    notices.push(
      `Left out ${skippedRows} ${skippedRows === 1 ? 'row' : 'rows'} from reverted, declined or savings sections.`,
    );
  }
  if (unbalanced > 0) {
    notices.push(
      `The running balance does not add up on ${unbalanced} ${unbalanced === 1 ? 'row' : 'rows'}. Check the amounts below against the statement.`,
    );
  }

  return { currency, table: { columns: [...PDF_COLUMNS], rows, notices } };
}
