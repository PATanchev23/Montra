import { isoAddDays, isoDaysBetween } from './dashboard';
import type { VatCategoryChoice, VatLevel, VatOpening, VatThreshold } from './finance';
import { categoryKey, type Ledger, type LedgerEntry } from './forecast';

/*
 * The VAT registration threshold (ЗДДС чл. 96). Since 2026 a business must
 * register once its taxable turnover in the calendar year reaches the
 * threshold, and apply within 7 days of the day it does. Montra counts the
 * year's income, without transfers and without the categories that are not
 * sales, and warns ahead: at 70% and 90%, when the pace of sales will reach
 * it by 31 December, and when it has.
 *
 * Montra learns of sales only as statements are imported, so the forecast
 * starts from the latest transaction, not from today: weeks not yet imported
 * are filled with the expected pace instead of counting as nothing. When in
 * doubt it counts more, never less: an early warning costs nothing, a late
 * registration costs a fine.
 */

/** The threshold of each calendar year, in euro cents (ЗДДС чл. 96, ал. 7, ДВ бр. 110/2026). */
export const VAT_THRESHOLD_CENTS: Readonly<Record<number, number>> = {
  2026: 5_113_000,
  2027: 6_000_000,
  2028: 7_000_000,
  2029: 7_500_000,
};
const LAST_KNOWN_YEAR = 2029;
const FIRST_YEAR = 2026;

/** Days from crossing the threshold to the registration deadline. */
export const VAT_DEADLINE_DAYS = 7;

/** The threshold of a year; null before 2026, the calendar-year rule's start. */
export function vatThresholdFor(year: number): number | null {
  if (year < FIRST_YEAR) return null;
  return VAT_THRESHOLD_CENTS[Math.min(year, LAST_KNOWN_YEAR)]!;
}

// \b only knows Latin letters, so the Bulgarian stems are matched as they are.
const NON_SALES =
  /\bloans?\b|\bowner|\bcapital\b|\brefund|\breturns?\b|\binterest\b|\bgrants?\b|\binsurance\b|заем|кредит|собственик|капитал|вноск|възстанов|връщан|лихв|субсид|грант|обезщет|застрах/iu;

/** Whether Montra suggests counting an income category as sales, by its name. */
export function isDefaultCounted(category: string): boolean {
  return !NON_SALES.test(category);
}

export interface VatSettings {
  registered: boolean;
  /** The business currency: the tracker works in euro only. */
  currency: string;
  opening: VatOpening | null;
  /** Choices that differ from the suggestion; the rest follow isDefaultCounted. */
  categories: VatCategoryChoice[];
}

/** Where the business stands against the threshold; null when the tracker does not apply. */
export function buildVatThreshold(ledger: Ledger, settings: VatSettings): VatThreshold | null {
  if (settings.registered || settings.currency !== 'EUR' || ledger.transactionCount === 0) {
    return null;
  }
  const year = Number(ledger.today.slice(0, 4));
  // Last year's crossing still needs registering after New Year.
  if (year - 1 >= FIRST_YEAR) {
    const last = evaluate(ledger, settings, year - 1);
    if (last.level === 'crossed' || last.level === 'maybe-crossed') return last;
  }
  return year < FIRST_YEAR ? null : evaluate(ledger, settings, year);
}

function evaluate(ledger: Ledger, settings: VatSettings, year: number): VatThreshold {
  const threshold = vatThresholdFor(year)!;
  const start = `${year}-01-01`;
  const end = `${year}-12-31`;
  const choices = new Map(settings.categories.map((c) => [categoryKey(c.category), c.counted]));
  const counted = (category: string) =>
    choices.get(categoryKey(category)) ?? isDefaultCounted(category);
  const hasOpening = settings.opening?.year === year;
  const openingCents = hasOpening ? settings.opening!.cents : 0;

  const income = ledger
    .entriesBetween(start, end < ledger.today ? end : ledger.today)
    .filter((e) => e.type === 'INCOME');
  let total = openingCents;
  let crossedDate: string | null = null;
  const crossedBeforeRecords = openingCents >= threshold;
  const byKey = new Map<string, number>();
  for (const e of income) {
    const key = categoryKey(e.category);
    byKey.set(key, (byKey.get(key) ?? 0) + e.amountCents);
    if (!counted(e.category)) continue;
    total += e.amountCents;
    if (crossedDate === null && !crossedBeforeRecords && total >= threshold) crossedDate = e.date;
  }
  const crossed = crossedBeforeRecords || crossedDate !== null;

  const last = ledger.lastDate!;
  const asOf = last < end ? last : end;
  let forecastDate: string | null = null;
  if (!crossed && asOf < end) {
    const keep = (e: LedgerEntry) => e.type === 'INCOME' && counted(e.category);
    const days = ledger.rebase(asOf, keep).project(isoDaysBetween(asOf, end));
    let running = total;
    for (const day of days.slice(1)) {
      // Books that stop in the old year project its last days too; they are not this year's sales.
      if (day.date < start) continue;
      running += day.incomeCents;
      if (running >= threshold) {
        forecastDate = day.date;
        break;
      }
    }
  }

  const level: VatLevel = crossed
    ? 'crossed'
    : forecastDate !== null && forecastDate <= ledger.today
      ? 'maybe-crossed'
      : forecastDate !== null
        ? 'forecast'
        : total * 10 >= threshold * 9
          ? '90'
          : total * 10 >= threshold * 7
            ? '70'
            : 'none';
  const recordsStart = ledger.firstDate!;

  return {
    year,
    thresholdCents: threshold,
    countedCents: total,
    openingCents,
    leftCents: Math.max(0, threshold - total),
    percent: Math.floor((total * 100) / threshold),
    asOf,
    recordsStart,
    incomplete: recordsStart > start && !hasOpening,
    crossedDate,
    crossedBeforeRecords,
    deadlineDate: crossedDate === null ? null : isoAddDays(crossedDate, VAT_DEADLINE_DAYS),
    forecastDate,
    level,
    categories: [...byKey.entries()]
      .map(([key, totalCents]) => {
        const category = ledger.displayName(key);
        return {
          category,
          totalCents,
          counted: counted(category),
          defaultCounted: isDefaultCounted(category),
        };
      })
      .sort((a, b) => b.totalCents - a.totalCents || a.category.localeCompare(b.category)),
  };
}
