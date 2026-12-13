import { describe, expect, it } from 'vitest';
import { isoAddDays } from './dashboard';
import type { CashSettings } from './finance';
import { Ledger, type LedgerEntry } from './forecast';
import { buildVatThreshold, isDefaultCounted, vatThresholdFor, type VatSettings } from './vat';

const noSettings: CashSettings = {
  balanceCents: null,
  balanceDate: null,
  lowBalanceThresholdCents: null,
};
const base: VatSettings = { registered: false, currency: 'EUR', opening: null, categories: [] };

let order = 0;
const sale = (date: string, amountCents: number, category = 'Sales'): LedgerEntry => ({
  date,
  type: 'INCOME',
  amountCents,
  category,
  description: `Order ${++order}`,
});
/** A small cost on a day, so the books run to it. */
const fee = (date: string): LedgerEntry => ({
  date,
  type: 'EXPENSE',
  amountCents: 1_000,
  category: 'Fees',
  description: 'Bank fee',
});
/** A sale of `cents` every `step` days from `from` to `to`. */
function every(from: string, to: string, step: number, cents: number): LedgerEntry[] {
  const entries: LedgerEntry[] = [];
  for (let d = from; d <= to; d = isoAddDays(d, step)) entries.push(sale(d, cents));
  return entries;
}
const vatOf = (entries: LedgerEntry[], today: string, settings: Partial<VatSettings> = {}) =>
  buildVatThreshold(new Ledger(entries, today, noSettings), { ...base, ...settings });

describe('VAT threshold', () => {
  it('uses the threshold of each year', () => {
    expect(vatThresholdFor(2025)).toBeNull();
    expect(vatThresholdFor(2026)).toBe(5_113_000);
    expect(vatThresholdFor(2027)).toBe(6_000_000);
    expect(vatThresholdFor(2028)).toBe(7_000_000);
    expect(vatThresholdFor(2029)).toBe(7_500_000);
    expect(vatThresholdFor(2035)).toBe(7_500_000);
  });

  it('suggests leaving out loans, owner money, refunds, interest, grants and insurance', () => {
    for (const name of [
      'Loan',
      'Bank loan',
      'Заем',
      'Кредит',
      'Owner top-up',
      'Capital',
      'Вноска от собственика',
      'Refunds',
      'Възстановяване',
      'Interest',
      'Лихви',
      'Grant',
      'Субсидия',
      'Insurance payout',
      'Обезщетение',
    ]) {
      expect(isDefaultCounted(name), name).toBe(false);
    }
    for (const name of ['Sales', 'Online sales', 'Продажби', 'Stripe payouts']) {
      expect(isDefaultCounted(name), name).toBe(true);
    }
  });

  it("counts this year's income up to today and leaves out transfers and other years", () => {
    const vat = vatOf(
      [
        sale('2025-12-31', 1_000_000),
        sale('2026-03-01', 1_000_000),
        sale('2026-07-10', 1_000_000),
        { ...sale('2026-04-01', 2_000_000), transfer: true },
        fee('2026-06-30'),
      ],
      '2026-06-30',
    );
    expect(vat).toMatchObject({
      year: 2026,
      thresholdCents: 5_113_000,
      countedCents: 1_000_000,
      percent: 19,
      leftCents: 4_113_000,
      level: 'none',
      asOf: '2026-06-30',
    });
  });

  it('matches choices by category key', () => {
    const vat = vatOf([sale('2026-03-01', 1_000_000), fee('2026-06-30')], '2026-06-30', {
      categories: [{ category: ' sales ', counted: false }],
    });
    expect(vat?.countedCents).toBe(0);
    expect(vat?.categories).toEqual([
      { category: 'Sales', totalCents: 1_000_000, counted: false, defaultCounted: true },
    ]);
  });

  it('counts nothing when every income category is excluded', () => {
    const vat = vatOf([sale('2026-03-01', 1_000_000, 'Loan'), fee('2026-06-30')], '2026-06-30');
    expect(vat).toMatchObject({ countedCents: 0, level: 'none', forecastDate: null });
    expect(vat?.categories).toEqual([
      { category: 'Loan', totalCents: 1_000_000, counted: false, defaultCounted: false },
    ]);
  });

  it('warns at 70 and 90 percent', () => {
    const at = (cents: number) =>
      vatOf([sale('2026-01-15', cents), fee('2026-12-20')], '2026-12-20')?.level;
    expect(at(3_579_099)).toBe('none');
    expect(at(3_579_100)).toBe('70');
    expect(at(4_601_700)).toBe('90');
  });

  it('dates the crossing and its 7-day deadline', () => {
    const vat = vatOf(
      [sale('2026-02-01', 2_000_000), sale('2026-05-01', 2_000_000), sale('2026-11-03', 2_000_000)],
      '2026-11-20',
    );
    expect(vat).toMatchObject({
      level: 'crossed',
      crossedDate: '2026-11-03',
      deadlineDate: '2026-11-10',
      crossedBeforeRecords: false,
      leftCents: 0,
      percent: 117,
    });
  });

  it('counts as crossed on reaching the threshold exactly', () => {
    const vat = vatOf([sale('2026-05-01', 5_113_000), fee('2026-06-30')], '2026-06-30');
    expect(vat).toMatchObject({ level: 'crossed', crossedDate: '2026-05-01' });
  });

  it('forecasts the crossing from the pace of sales', () => {
    const vat = vatOf(every('2026-01-01', '2026-06-30', 3, 50_000), '2026-06-30');
    expect(vat?.level).toBe('forecast');
    expect(vat?.asOf).toBe('2026-06-30');
    expect(vat!.forecastDate! > '2026-06-30').toBe(true);
    expect(vat!.forecastDate! <= '2026-12-31').toBe(true);
  });

  it('starts the forecast from the last transaction when the books are old', () => {
    const vat = vatOf(
      [...every('2026-01-01', '2026-03-31', 3, 100_000), fee('2026-03-31')],
      '2026-11-20',
    );
    expect(vat?.level).toBe('maybe-crossed');
    expect(vat?.asOf).toBe('2026-03-31');
    expect(vat!.forecastDate! > '2026-03-31').toBe(true);
    expect(vat!.forecastDate! <= '2026-11-20').toBe(true);
  });

  it('says when the records start after New Year, until an opening figure is given', () => {
    const entries = [sale('2026-06-01', 1_000_000), fee('2026-06-30')];
    expect(vatOf(entries, '2026-06-30')).toMatchObject({
      recordsStart: '2026-06-01',
      incomplete: true,
      openingCents: 0,
    });
    expect(
      vatOf(entries, '2026-06-30', { opening: { year: 2026, cents: 1_000_000 } }),
    ).toMatchObject({ incomplete: false, openingCents: 1_000_000, countedCents: 2_000_000 });
  });

  it('ignores an opening figure for another year', () => {
    const vat = vatOf([sale('2026-06-01', 1_000_000), fee('2026-06-30')], '2026-06-30', {
      opening: { year: 2025, cents: 9_000_000 },
    });
    expect(vat).toMatchObject({ openingCents: 0, incomplete: true, countedCents: 1_000_000 });
  });

  it('says the crossing came before the records when the opening figure alone reaches it', () => {
    const vat = vatOf([sale('2026-06-01', 1_000), fee('2026-06-30')], '2026-06-30', {
      opening: { year: 2026, cents: 5_200_000 },
    });
    expect(vat).toMatchObject({
      level: 'crossed',
      crossedBeforeRecords: true,
      crossedDate: null,
      deadlineDate: null,
    });
  });

  it('keeps last year in view after New Year until registered', () => {
    const entries = [sale('2026-06-01', 3_000_000), sale('2026-12-15', 3_000_000)];
    expect(vatOf(entries, '2027-01-02')).toMatchObject({
      year: 2026,
      level: 'crossed',
      crossedDate: '2026-12-15',
      deadlineDate: '2026-12-22',
    });
    expect(vatOf(entries, '2027-01-02', { registered: true })).toBeNull();
  });

  it('moves on to the new year when last year never crossed', () => {
    const vat = vatOf([sale('2026-06-01', 1_000_000), fee('2027-01-02')], '2027-01-02');
    expect(vat).toMatchObject({ year: 2027, thresholdCents: 6_000_000, countedCents: 0 });
  });

  it('does not count last December toward the new year when the books stop in the old one', () => {
    // €155 a day from April, books to the end of November, looked at on 10 January.
    const vat = vatOf(every('2026-04-01', '2026-11-30', 1, 15_500), '2027-01-10');
    expect(vat).toMatchObject({ year: 2027, countedCents: 0, level: 'none', forecastDate: null });
  });

  it('is off for a business not in euro', () => {
    expect(vatOf([sale('2026-03-01', 1_000_000)], '2026-06-30', { currency: 'BGN' })).toBeNull();
  });

  it('is off before 2026, and without transactions', () => {
    expect(vatOf([sale('2025-03-01', 1_000_000)], '2025-06-01')).toBeNull();
    expect(vatOf([], '2026-06-30')).toBeNull();
  });
});
