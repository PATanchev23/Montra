import {
  FORECAST_DAYS,
  isoAddDays,
  isoShiftMonth,
  Ledger,
  type CashSettings,
  type CategoryMethod,
  type LedgerEntry,
} from '@montra/shared';

/*
 * The demo books: two years of a small online shop's bank history, ending
 * yesterday, worked out from simple business rules and seeded noise. The same
 * day always gives the same books, and they move with the calendar, so the
 * 90-day forecast is never built on stale data.
 *
 * On top of the history, `plant` adds what the 10-minute demo shows: the four
 * things "To review" finds, a budget passed, a payment due within three days,
 * and a known payment that makes the forecast dip under the warning level
 * about two months out.
 */

export interface DemoEntry extends LedgerEntry {
  transfer: boolean;
}

interface Stream {
  description: string;
  category: string;
  /** Share of the month's revenue. */
  share: number;
  /** Noise: each amount is within ± this share of the expected one. */
  spread: number;
}

interface Monthly {
  day: number;
  description: string;
  category: string;
  /** A fixed amount, or `share` of the month's revenue. */
  euros?: number;
  share?: number;
  spread: number;
}

export interface Profile {
  seed: number;
  /** Revenue a month at the start of history, before the season. */
  revenueEuros: number;
  growth: number;
  /** January to December. */
  season: readonly number[];
  /** Deposits from card processors, marketplaces and couriers, on weekdays (0 Sunday). */
  payouts: (Stream & { weekdays: number[] })[];
  /** Orders paid by bank transfer, on these days. */
  orders?: Stream & { days: number[]; clients: string[] };
  /** Stock bought for next month's sales, paid 30 days after each issue day. */
  stock: { category: string; share: number; suppliers: string[]; issues: [number, number][] };
  /** Expenses billed every given weekday. */
  weekly: (Stream & { weekday: number })[];
  monthly: Monthly[];
  /** Payment fees, as a share of last month's revenue, on this day. */
  fees?: Stream & { day: number };
  /** Quarterly VAT, as a share of the quarter's revenue (registered shops). */
  vatShare?: number;
  openingEuros: number;
  /** At each month's end, cash above this goes to the savings account. */
  sweepAboveEuros: number;
}

const DAY_OF_WEEK = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const cents = (euros: number) => Math.round(euros * 100);
const pad = (n: number) => String(n).padStart(2, '0');

/** mulberry32: a tiny seeded generator, so the books are the same on every run. */
function createRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The month's days (YYYY-MM-DD) that fall on `weekday`. */
function weekdaysOf(monthStart: string, weekday: number): string[] {
  const days: string[] = [];
  for (let d = monthStart; d.slice(0, 7) === monthStart.slice(0, 7); d = isoAddDays(d, 1)) {
    if (DAY_OF_WEEK(d) === weekday) days.push(d);
  }
  return days;
}

/** The given day of the month, or its last day when the month is shorter. */
function dayOf(monthStart: string, day: number): string {
  const last = Number(isoAddDays(isoShiftMonth(monthStart, 1), -1).slice(8, 10));
  return `${monthStart.slice(0, 8)}${pad(Math.min(day, last))}`;
}

/** Revenue for the month starting `monthStart`, `index` months into the history. */
function revenueFor(profile: Profile, monthStart: string, index: number): number {
  const month = Number(monthStart.slice(5, 7)) - 1;
  return profile.revenueEuros * profile.season[month]! * (1 + profile.growth) ** index;
}

/** Two years of history for the shop, from the first of the month 24 months ago to `end`. */
export function generateHistory(profile: Profile, today: string): DemoEntry[] {
  const start = isoShiftMonth(today, -24);
  const end = isoAddDays(today, -1);
  const entries: DemoEntry[] = [];
  let invoice = 4100;
  let order = 10_020;

  for (let index = 0; index <= 24; index++) {
    const month = isoShiftMonth(start, index);
    const random = createRandom(profile.seed * 1000 + Number(month.slice(0, 4)) * 12 + index);
    const noisy = (euros: number, spread: number) =>
      cents(euros * (1 - spread + random() * spread * 2));
    const revenue = revenueFor(profile, month, index);
    const add = (
      date: string,
      type: 'INCOME' | 'EXPENSE',
      amountCents: number,
      description: string,
      category: string,
      transfer = false,
    ) => {
      if (amountCents > 0)
        entries.push({ date, type, amountCents, description, category, transfer });
    };

    for (const p of profile.payouts) {
      const days = p.weekdays.flatMap((w) => weekdaysOf(month, w)).sort();
      for (const d of days) {
        add(
          d,
          'INCOME',
          noisy((revenue * p.share) / days.length, p.spread),
          p.description,
          p.category,
        );
      }
    }
    if (profile.orders) {
      const o = profile.orders;
      o.days.forEach((day, i) => {
        const client = o.clients[(index + i) % o.clients.length]!;
        add(
          dayOf(month, day),
          'INCOME',
          noisy((revenue * o.share) / o.days.length, o.spread),
          `${client} order #${order++}`,
          o.category,
        );
      });
    }
    // Stock for next month's sales, paid net-30.
    const next = revenueFor(profile, isoShiftMonth(month, 1), index + 1);
    profile.stock.issues.forEach(([day, share], i) => {
      const supplier = profile.stock.suppliers[(index * 3 + i) % profile.stock.suppliers.length]!;
      add(
        isoAddDays(dayOf(month, day), 30),
        'EXPENSE',
        noisy(next * profile.stock.share * share, 0.12),
        `${supplier} invoice #${invoice++}`,
        profile.stock.category,
      );
    });
    for (const w of profile.weekly) {
      const days = weekdaysOf(month, w.weekday);
      for (const d of days) {
        add(
          d,
          'EXPENSE',
          noisy((revenue * w.share) / days.length, w.spread),
          w.description,
          w.category,
        );
      }
    }
    for (const m of profile.monthly) {
      const euros = m.euros ?? revenue * (m.share ?? 0);
      add(dayOf(month, m.day), 'EXPENSE', noisy(euros, m.spread), m.description, m.category);
    }
    if (profile.fees) {
      const previous = revenueFor(profile, isoShiftMonth(month, -1), index - 1);
      add(
        dayOf(month, profile.fees.day),
        'EXPENSE',
        noisy(previous * profile.fees.share, profile.fees.spread),
        profile.fees.description,
        profile.fees.category,
      );
    }
    const monthNumber = Number(month.slice(5, 7));
    if (profile.vatShare && monthNumber % 3 === 1) {
      const quarter = [1, 2, 3].reduce(
        (sum, back) => sum + revenueFor(profile, isoShiftMonth(month, -back), index - back),
        0,
      );
      const q = monthNumber === 1 ? 4 : (monthNumber - 1) / 3;
      add(
        dayOf(month, 14),
        'EXPENSE',
        noisy(quarter * profile.vatShare, 0.04),
        `VAT payment Q${q}`,
        'Taxes',
      );
    }
  }

  const history = entries
    .filter((e) => e.date >= start && e.date <= end)
    .sort((a, b) => a.date.localeCompare(b.date));

  // Cash above the buffer goes to savings at each month's end, as owners do,
  // so the account's balance stays the size of a small shop's.
  const sweeps: DemoEntry[] = [];
  let balance = cents(profile.openingEuros);
  let i = 0;
  for (let index = 0; index <= 24; index++) {
    const day = dayOf(isoShiftMonth(start, index), 28);
    if (day > end) break;
    while (i < history.length && history[i]!.date <= day) {
      const e = history[i++]!;
      balance += e.type === 'INCOME' ? e.amountCents : -e.amountCents;
    }
    const excess = Math.floor((balance - cents(profile.sweepAboveEuros)) / 10_000) * 10_000;
    if (excess >= 50_000) {
      balance -= excess;
      sweeps.push({
        date: day,
        type: 'EXPENSE',
        amountCents: excess,
        description: 'Transfer to savings account',
        category: 'Transfer',
        transfer: true,
      });
    }
  }
  return [...history, ...sweeps].sort((a, b) => a.date.localeCompare(b.date));
}

/** The balance at the end of `day`, from the opening balance and the entries up to it. */
export function balanceOn(profile: Profile, entries: DemoEntry[], day: string): number {
  return entries
    .filter((e) => e.date <= day)
    .reduce(
      (sum, e) => sum + (e.type === 'INCOME' ? e.amountCents : -e.amountCents),
      cents(profile.openingEuros),
    );
}

/** A day of this month `back` days ago, or the month's first day if that is earlier. */
export function thisMonthDay(today: string, back: number): string {
  const day = isoAddDays(today, -back);
  const first = `${today.slice(0, 8)}01`;
  return day < first ? first : day;
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/** The forecast's balance for each of the next 90 days (index 0 is today). */
export function projection(
  entries: DemoEntry[],
  today: string,
  settings: CashSettings,
  methods: CategoryMethod[],
): number[] {
  return new Ledger(entries, today, settings, methods).project(FORECAST_DAYS).map((d) => d.balance);
}

/**
 * The amount of a known payment `days` ahead that brings the forecast's
 * lowest point to `targetCents`, rounded to whole euros (at least `min`).
 */
export function dipAmount(
  entries: DemoEntry[],
  today: string,
  settings: CashSettings,
  methods: CategoryMethod[],
  days: number,
  targetCents: number,
  minCents: number,
): number {
  const points = projection(entries, today, settings, methods);
  const after = Math.min(...points.slice(days));
  return Math.max(minCents, Math.round((after - targetCents) / 100) * 100);
}

export interface Planted {
  entries: DemoEntry[];
  /** Descriptions of the four rows "To review" should find, by kind. */
  review: { duplicate: string; category: string; unusual: string; noReceipt: string };
}

/**
 * TechStore's demo moments, all in the current month: a payment entered
 * twice, Google Ads filed under Software, a freight bill far above the usual
 * shipping cost, and a €899 laptop with no receipt; plus an advertising boost
 * (the budget it passes is set by the caller) and insurance due in two days.
 */
export function plantReviewItems(history: DemoEntry[], today: string): Planted {
  const sixMonthsAgo = isoShiftMonth(today, -6);
  const first = `${today.slice(0, 8)}01`;
  const shipping = history
    .filter((e) => e.category === 'Shipping' && e.date >= sixMonthsAgo && e.date < first)
    .map((e) => e.amountCents);
  const freight = Math.ceil((median(shipping) * 3.4) / 1000) * 1000;
  const googleAds =
    history.filter((e) => e.description === 'Google Ads').at(-1)?.amountCents ?? 31_000;

  const review = {
    duplicate: 'PackRight Supplies, packing tape and boxes',
    category: 'Google Ads invoice, filed by hand',
    unusual: 'ParcelPoint pallet freight',
    noReceipt: 'CompuMax Electronics, laptop for the packing station',
  };
  const entry = (
    date: string,
    amountCents: number,
    description: string,
    category: string,
  ): DemoEntry => ({
    date,
    type: 'EXPENSE',
    amountCents,
    description,
    category,
    transfer: false,
  });
  return {
    review,
    entries: [
      entry(thisMonthDay(today, 6), 8_640, review.duplicate, 'Office supplies'),
      entry(thisMonthDay(today, 5), 8_640, review.duplicate, 'Office supplies'),
      entry(thisMonthDay(today, 4), googleAds + 1_250, review.category, 'Software'),
      entry(thisMonthDay(today, 3), 24_000, 'Meta Ads campaign boost', 'Advertising'),
      entry(thisMonthDay(today, 2), freight, review.unusual, 'Shipping'),
      entry(thisMonthDay(today, 1), 89_900, review.noReceipt, 'Equipment'),
      entry(isoAddDays(today, 2), 48_000, 'Business insurance premium', 'Insurance'),
    ],
  };
}

/**
 * Monthly limits in whole tens of euros: the last three full months' average
 * spend plus 20%, or a quarter more than this month has spent so far, so
 * only the category the caller passes is over.
 */
export function budgetLimits(entries: DemoEntry[], today: string, categories: string[]) {
  const from = isoShiftMonth(today, -3);
  const first = `${today.slice(0, 8)}01`;
  const spent = (category: string, start: string, end: string) =>
    entries
      .filter(
        (e) =>
          !e.transfer &&
          e.type === 'EXPENSE' &&
          e.category === category &&
          e.date >= start &&
          e.date <= end,
      )
      .reduce((sum, e) => sum + e.amountCents, 0);
  return categories.map((category) => {
    const usual = (spent(category, from, isoAddDays(first, -1)) / 3) * 1.2;
    const soFar = spent(category, first, today) * 1.25;
    return {
      category,
      limitCents: Math.max(5_000, Math.ceil(Math.max(usual, soFar) / 1000) * 1000),
    };
  });
}

/** A limit just under what the category has spent so far this month, so it shows as passed. */
export function passedLimit(entries: DemoEntry[], today: string, category: string): number {
  const first = `${today.slice(0, 8)}01`;
  const spent = entries
    .filter(
      (e) => e.type === 'EXPENSE' && e.category === category && e.date >= first && e.date <= today,
    )
    .reduce((sum, e) => sum + e.amountCents, 0);
  return Math.max(5_000, Math.floor((spent * 0.88) / 1000) * 1000);
}
