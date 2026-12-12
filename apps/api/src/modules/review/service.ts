import {
  canEditBooks,
  currencySchema,
  REVIEW_DUPLICATE_DAYS,
  REVIEW_RECEIPT_DATE_DAYS,
  REVIEW_RECEIPT_MIN_CENTS,
  REVIEW_UNUSUAL_TIMES,
  type ClientReview,
  type ReviewItem,
  type ReviewKind,
  type Transaction,
} from '@montra/shared';
import type { Db } from '../../db';
import { fromDbDate, toDbDate, toTransaction, transactionSelect } from '../transactions/service';

/*
 * The review inbox: for one month of a client's books, what an accountant
 * should look at. Every rule reads the client's own history, so a flag can
 * be explained in a line ("filed under Advertising 9 times") and the inbox
 * is the same each time it is opened.
 */

const DAY = 86_400_000;
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY;
const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
/** The first day of the month `months` away from `month` (YYYY-MM). */
function monthStart(month: string, months = 0): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + months, 1)).toISOString().slice(0, 10);
}

/**
 * Who a transaction was with, as the first two words of its description
 * (letters only, any alphabet): "Meta campaign, winter" and "META CAMPAIGN
 * spring" are the same shop. Null when there is nothing to go by.
 */
export function shopOf(description: string): string | null {
  const words = description
    .toLowerCase()
    .normalize('NFKC')
    .split(/[^\p{L}]+/u)
    .filter((w) => w.length >= 2);
  return words.length > 0 ? words.slice(0, 2).join(' ') : null;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

/** What a kept receipt reads: its total and its date, each null when unclear. */
export interface ReceiptReadout {
  amountCents: number | null;
  date: string | null;
}

/**
 * The flags for one month, given the business's transactions around it and
 * what their receipts read (by transaction id).
 */
export function reviewItems(
  month: string,
  transactions: Transaction[],
  checked: Set<string>,
  receipts: ReadonlyMap<string, ReceiptReadout> = new Map(),
): ReviewItem[] {
  const from = monthStart(month);
  const to = addDays(monthStart(month, 1), -1);
  const inMonth = transactions.filter((t) => t.date >= from && t.date <= to);
  const isChecked = (t: Transaction, kind: ReviewKind) => checked.has(`${t.id}:${kind}`);
  const items: ReviewItem[] = [];
  const flagged = new Set<string>();

  // Entered twice: same type and amount, a few days apart, the same shop.
  const byAmount = new Map<string, Transaction[]>();
  for (const t of transactions) {
    if (
      t.date < addDays(from, -REVIEW_DUPLICATE_DAYS) ||
      t.date > addDays(to, REVIEW_DUPLICATE_DAYS)
    )
      continue;
    const key = `${t.type}:${t.amountCents}`;
    byAmount.set(key, [...(byAmount.get(key) ?? []), t]);
  }
  for (const same of byAmount.values()) {
    if (same.length < 2) continue;
    const sorted = same.sort(
      (a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt),
    );
    const used = new Set<string>();
    for (const first of sorted) {
      if (used.has(first.id)) continue;
      const shop = shopOf(first.description);
      const group = [
        first,
        ...sorted.filter(
          (t) =>
            t !== first &&
            !used.has(t.id) &&
            Math.abs(dayNumber(t.date) - dayNumber(first.date)) <= REVIEW_DUPLICATE_DAYS &&
            (shop !== null
              ? shopOf(t.description) === shop
              : t.description.trim().toLowerCase() === first.description.trim().toLowerCase()),
        ),
      ];
      if (group.length < 2) continue;
      group.forEach((t) => used.add(t.id));
      if (!group.some((t) => t.date >= from && t.date <= to)) continue;
      if (group.every((t) => isChecked(t, 'DUPLICATE'))) continue;
      const copies = [...group].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      copies.forEach((t) => flagged.add(t.id));
      items.push({ kind: 'DUPLICATE', id: `DUPLICATE:${copies[0]!.id}`, transactions: copies });
    }
  }

  // Money moved between own accounts has no shop, usual size or receipt to check.
  const before = transactions.filter((t) => t.date < from && !t.transfer);
  for (const t of inMonth
    .filter((t) => !t.transfer)
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))) {
    if (flagged.has(t.id)) continue;

    // The receipt kept with it reads another total, or a date days away.
    const read = receipts.get(t.id);
    if (read && !isChecked(t, 'RECEIPT_MISMATCH')) {
      const otherAmount = read.amountCents !== null && read.amountCents !== t.amountCents;
      const otherDate =
        read.date !== null &&
        Math.abs(dayNumber(read.date) - dayNumber(t.date)) > REVIEW_RECEIPT_DATE_DAYS;
      if (otherAmount || otherDate) {
        items.push({
          kind: 'RECEIPT_MISMATCH',
          id: `RECEIPT_MISMATCH:${t.id}`,
          transaction: t,
          receipt: { amountCents: read.amountCents, date: read.date },
        });
        continue;
      }
    }

    // Filed under another category than this shop usually is.
    const shop = shopOf(t.description);
    if (shop !== null && !isChecked(t, 'CATEGORY')) {
      const counts = new Map<string, number>();
      for (const o of transactions) {
        if (o.id === t.id || o.type !== t.type || shopOf(o.description) !== shop) continue;
        counts.set(o.category, (counts.get(o.category) ?? 0) + 1);
      }
      const total = [...counts.values()].reduce((s, n) => s + n, 0);
      const [suggested, seen] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
      if (seen >= 3 && seen / total >= 0.75 && suggested !== t.category) {
        items.push({ kind: 'CATEGORY', id: `CATEGORY:${t.id}`, transaction: t, suggested, seen });
        continue;
      }
    }
    if (t.type !== 'EXPENSE') continue;

    // Far above the category's usual over the six months before.
    if (!isChecked(t, 'UNUSUAL')) {
      const earlier = before
        .filter(
          (o) =>
            o.type === 'EXPENSE' && o.category === t.category && o.date >= monthStart(month, -6),
        )
        .map((o) => o.amountCents);
      if (earlier.length >= 4) {
        const usual = median(earlier);
        if (
          usual > 0 &&
          t.amountCents >= usual * REVIEW_UNUSUAL_TIMES &&
          t.amountCents - usual >= 10_000
        ) {
          items.push({ kind: 'UNUSUAL', id: `UNUSUAL:${t.id}`, transaction: t, usualCents: usual });
          continue;
        }
      }
    }

    // A large expense with no receipt, unless it repeats every month (rent, salaries).
    if (
      t.receiptId === null &&
      t.amountCents >= REVIEW_RECEIPT_MIN_CENTS &&
      !isChecked(t, 'NO_RECEIPT')
    ) {
      const months = new Set(
        before
          .filter(
            (o) =>
              o.type === 'EXPENSE' &&
              o.category === t.category &&
              Math.abs(o.amountCents - t.amountCents) <= t.amountCents * 0.25,
          )
          .map((o) => o.date.slice(0, 7)),
      );
      if (months.size < 2)
        items.push({ kind: 'NO_RECEIPT', id: `NO_RECEIPT:${t.id}`, transaction: t });
    }
  }

  const order: ReviewKind[] = [
    'DUPLICATE',
    'RECEIPT_MISMATCH',
    'CATEGORY',
    'UNUSUAL',
    'NO_RECEIPT',
  ];
  return items.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

/** One business's flags for the month. */
export async function reviewBusiness(
  db: Db,
  businessId: string,
  month: string,
): Promise<ReviewItem[]> {
  const rows = await db.transaction.findMany({
    where: {
      businessId,
      date: {
        gte: toDbDate(monthStart(month, -12)),
        lte: toDbDate(addDays(monthStart(month, 1), REVIEW_DUPLICATE_DAYS - 1)),
      },
    },
    select: transactionSelect,
  });
  const transactions = rows.map(toTransaction);
  const from = monthStart(month);
  const checks = await db.reviewCheck.findMany({
    where: {
      businessId,
      transaction: {
        date: {
          gte: toDbDate(addDays(from, -REVIEW_DUPLICATE_DAYS)),
          lt: toDbDate(addDays(monthStart(month, 1), REVIEW_DUPLICATE_DAYS)),
        },
      },
    },
    select: { transactionId: true, kind: true },
  });
  // What the month's receipts read, where the AI read anything.
  const read = await db.receipt.findMany({
    where: {
      businessId,
      transactionId: { not: null },
      OR: [{ readAmountCents: { not: null } }, { readDate: { not: null } }],
      transaction: { date: { gte: toDbDate(from), lt: toDbDate(monthStart(month, 1)) } },
    },
    select: { transactionId: true, readAmountCents: true, readDate: true },
  });
  return reviewItems(
    month,
    transactions,
    new Set(checks.map((c) => `${c.transactionId}:${c.kind}`)),
    new Map(
      read.map((r) => [
        r.transactionId!,
        {
          amountCents: r.readAmountCents,
          date: r.readDate === null ? null : fromDbDate(r.readDate),
        },
      ]),
    ),
  );
}

/** Every business whose books the account keeps, with its flags for the month. */
export async function reviewClients(
  db: Db,
  userId: string,
  month: string,
): Promise<ClientReview[]> {
  const memberships = await db.membership.findMany({
    where: { userId },
    orderBy: { createdAt: 'asc' },
    select: {
      role: true,
      business: { select: { id: true, slug: true, name: true, currency: true, timezone: true } },
    },
  });
  return Promise.all(
    memberships
      .filter((m) => canEditBooks(m.role))
      .map(async (m) => ({
        business: { ...m.business, currency: currencySchema.parse(m.business.currency) },
        role: m.role,
        items: await reviewBusiness(db, m.business.id, month),
      })),
  );
}
