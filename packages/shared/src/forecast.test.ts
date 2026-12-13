import { describe, expect, it } from 'vitest';
import { isoAddDays, isoShiftMonth } from './dashboard';
import {
  cashSettingsRequestSchema,
  updateForecastMethodRequestSchema,
  type CashSettings,
  type CategoryMethod,
  type VatThreshold,
} from './finance';
import {
  buildAlerts,
  buildBudgetMonth,
  buildCashFlow,
  buildForecastMethods,
  buildReport,
  recommendBudget,
  Ledger,
  scenarioPresets,
  seriesKey,
  simulate,
  type LedgerEntry,
} from './forecast';

const TODAY = '2026-11-19';
const noSettings: CashSettings = {
  balanceCents: null,
  balanceDate: null,
  lowBalanceThresholdCents: null,
};

const entry = (overrides: Partial<LedgerEntry> & { date: string }): LedgerEntry => ({
  type: 'EXPENSE',
  amountCents: 10_000,
  category: 'Other',
  description: 'Payment',
  ...overrides,
});

/**
 * Six months of a small shop: rent on the 5th, salaries on the 25th, a
 * subscription whose price changed, sales every third day and supplies
 * every week.
 */
function shop(): LedgerEntry[] {
  const entries: LedgerEntry[] = [];
  for (const m of ['05', '06', '07', '08', '09', '10', '11']) {
    entries.push(
      entry({
        date: `2026-${m}-05`,
        amountCents: 120_000,
        category: 'Rent',
        description: `Rent ${m}/2026`,
      }),
    );
    if (m !== '11') {
      entries.push(
        entry({
          date: `2026-${m}-25`,
          amountCents: 300_000,
          category: 'Payroll',
          description: 'Salaries',
        }),
        entry({
          date: `2026-${m}-12`,
          amountCents: m < '09' ? 4_900 : 5_900,
          category: 'Software',
          description: 'Accounting app',
        }),
      );
    }
  }
  for (let d = 0; d < 180; d += 3) {
    entries.push(
      entry({
        date: isoAddDays(TODAY, -d),
        type: 'INCOME',
        amountCents: 30_000,
        category: 'Sales',
        description: `Order #${1000 + d}`,
      }),
    );
  }
  for (let d = 1; d < 180; d += 7) {
    entries.push(
      entry({
        date: isoAddDays(TODAY, -d),
        amountCents: 20_000,
        category: d % 2 ? 'supplies' : 'Supplies',
        description: 'Packaging',
      }),
    );
  }
  return entries;
}

describe('seriesKey', () => {
  it('reads the same payment through dates, numbers and month names', () => {
    expect(seriesKey('Rent — October 2026')).toBe('rent');
    expect(seriesKey('RENT 11/2026')).toBe('rent');
    expect(seriesKey('Наем октомври')).toBe('наем');
    expect(seriesKey('Order #1042')).toBe('order');
  });
});

describe('Ledger', () => {
  it('starts from zero without a bank balance, and from the owner’s balance with one', () => {
    const entries = [
      entry({ date: '2026-11-01', type: 'INCOME', amountCents: 50_000 }),
      entry({ date: '2026-11-10', amountCents: 20_000 }),
    ];
    expect(new Ledger(entries, TODAY, noSettings).balanceAt(TODAY)).toBe(30_000);

    // 1 000 € in the bank on 5 November, before the expense on the 10th.
    const ledger = new Ledger(entries, TODAY, {
      ...noSettings,
      balanceCents: 100_000,
      balanceDate: '2026-11-05',
    });
    expect(ledger.openingCents).toBe(50_000);
    expect(ledger.firstDate).toBe('2026-11-01');
    expect(ledger.balanceAt('2026-11-05')).toBe(100_000);
    expect(ledger.balanceAt(TODAY)).toBe(80_000);
  });

  it('finds monthly payments and leaves weekly and ad-hoc ones alone', () => {
    const series = new Ledger(shop(), TODAY, noSettings).recurring();
    const found = Object.fromEntries(series.map((s) => [s.category, s]));

    expect(Object.keys(found).sort()).toEqual(['Payroll', 'Rent', 'Software']);
    expect(found.Rent).toMatchObject({
      amountCents: 120_000,
      day: 5,
      fixed: true,
      paidThisMonth: true,
    });
    expect(found.Payroll).toMatchObject({ amountCents: 300_000, day: 25, paidThisMonth: false });
    // The price went up in September: the median of the last three is the new one, and it varies.
    expect(found.Software).toMatchObject({ amountCents: 5_900, fixed: false });
  });

  it('counts this month: rent paid in September, October and November is monthly', () => {
    const entries = ['09', '10', '11'].map((m) =>
      entry({ date: `2026-${m}-01`, description: 'Shop rent', category: 'Rent' }),
    );
    expect(new Ledger(entries, TODAY, noSettings).recurring()).toMatchObject([
      { description: 'Shop rent', day: 1, paidThisMonth: true },
    ]);
    // Two months are not enough yet.
    expect(new Ledger(entries.slice(1), TODAY, noSettings).recurring()).toEqual([]);
  });

  it('stops expecting a payment that was not made last month or this one', () => {
    const entries = ['05', '06', '07', '08'].map((m) =>
      entry({ date: `2026-${m}-03`, description: 'Old lease', category: 'Rent' }),
    );
    expect(new Ledger(entries, TODAY, noSettings).recurring()).toEqual([]);
  });
});

describe('buildCashFlow', () => {
  it('draws the lowest day on the balance line, even between the weekly points', () => {
    const dip = entry({
      date: isoAddDays(TODAY, 45),
      amountCents: 2_000_000,
      category: 'Inventory',
      description: 'Spring stock pre-order',
    });
    // A shop that grows every day, so the known payment is the only dip.
    const sales = Array.from({ length: 120 }, (_, d) =>
      entry({
        date: isoAddDays(TODAY, -d),
        type: 'INCOME',
        amountCents: 10_000,
        category: 'Sales',
      }),
    );
    const flow = buildCashFlow(new Ledger([...sales, dip], TODAY, noSettings));

    expect(flow.stats.lowestDate).toBe(isoAddDays(TODAY, 45));
    expect(flow.balance).toContainEqual(
      expect.objectContaining({
        date: flow.stats.lowestDate,
        balanceCents: flow.stats.lowestCents,
        projected: true,
      }),
    );
    const dates = flow.balance.map((p) => p.date);
    expect(new Set(dates).size).toBe(dates.length);
    expect([...dates].sort()).toEqual(dates);
  });

  it('adds no extra point when the lowest day is today', () => {
    const flow = buildCashFlow(
      new Ledger(
        [
          entry({ date: isoAddDays(TODAY, -3), type: 'INCOME', amountCents: 500_000 }),
          entry({ date: isoAddDays(TODAY, 20), type: 'INCOME', amountCents: 100_000 }),
        ],
        TODAY,
        noSettings,
      ),
    );
    const dates = flow.balance.map((p) => p.date);
    expect(flow.stats.lowestDate).toBe(TODAY);
    expect(new Set(dates).size).toBe(dates.length);
  });

  it('lists the month’s remaining recurring payments with the balance after each', () => {
    const flow = buildCashFlow(new Ledger(shop(), TODAY, noSettings));

    const salaries = flow.upcoming.find((u) => u.description === 'Salaries')!;
    expect(salaries).toMatchObject({
      dueDate: '2026-11-25',
      type: 'EXPENSE',
      amountCents: 300_000,
      certainty: 'scheduled',
    });
    // Rent was paid on 5 November, so the next one is in December.
    expect(flow.upcoming.find((u) => u.category === 'Rent')?.dueDate).toBe('2026-12-05');
    expect(flow.upcoming.every((u) => u.dueDate > TODAY)).toBe(true);
    expect(flow.upcoming.every((u) => u.dueDate <= isoAddDays(TODAY, 30))).toBe(true);
  });

  it('gives twelve months of history, then three projected', () => {
    const flow = buildCashFlow(new Ledger(shop(), TODAY, noSettings));

    expect(flow.months.map((m) => m.month)).toEqual([
      '2025-12',
      '2026-01',
      '2026-02',
      '2026-03',
      '2026-04',
      '2026-05',
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
    ]);
    expect(flow.months.slice(0, 12).every((m) => !m.projected)).toBe(true);
    expect(flow.months.slice(12).every((m) => m.projected)).toBe(true);

    // December: rent, salaries and the subscription, plus about a month of supplies and sales.
    const december = flow.months[12]!;
    const fixed = 120_000 + 300_000 + 5_900;
    expect(december.expenseCents).toBeGreaterThan(fixed + 60_000);
    expect(december.expenseCents).toBeLessThan(fixed + 110_000);
    expect(december.incomeCents).toBeGreaterThan(280_000);
    expect(december.incomeCents).toBeLessThan(330_000);
  });

  it('projects the balance weekly with a widening range, from today’s balance', () => {
    const ledger = new Ledger(shop(), TODAY, {
      ...noSettings,
      balanceCents: 1_000_000,
      balanceDate: TODAY,
    });
    const flow = buildCashFlow(ledger);
    const future = flow.balance.filter((p) => p.projected);

    expect(flow.stats.closingCents).toBe(1_000_000);
    expect(flow.balance.find((p) => p.date === TODAY)).toMatchObject({
      balanceCents: 1_000_000,
      projected: false,
    });
    expect(future.at(-1)!.date).toBe(isoAddDays(TODAY, 90));
    expect(flow.stats.projectedCents).toBe(future.at(-1)!.balanceCents);
    const width = (p: (typeof future)[number]) => p.highCents! - p.lowCents!;
    expect(width(future.at(-1)!)).toBeGreaterThan(width(future[0]!));
    expect(flow.stats.lowestCents).toBeLessThanOrEqual(flow.stats.closingCents);
  });

  it('includes transactions dated after today as scheduled', () => {
    const entries = [
      ...shop(),
      entry({
        date: '2026-11-28',
        type: 'INCOME',
        amountCents: 500_000,
        description: 'Grant',
        category: 'Grants',
      }),
    ];
    const flow = buildCashFlow(new Ledger(entries, TODAY, noSettings));
    expect(flow.upcoming.find((u) => u.description === 'Grant')).toMatchObject({
      dueDate: '2026-11-28',
      certainty: 'scheduled',
    });
    // Not yet in the bank.
    expect(flow.stats.closingCents).toBe(new Ledger(shop(), TODAY, noSettings).balanceAt(TODAY));
  });

  it('does not count a recurring payment twice when it is already entered ahead', () => {
    const base = buildCashFlow(new Ledger(shop(), TODAY, noSettings));
    const rentOf = (flow: typeof base) =>
      flow.upcoming.filter((u) => u.category === 'Rent').map((u) => [u.dueDate, u.certainty]);
    expect(rentOf(base)).toEqual([['2026-12-05', 'scheduled']]);

    // December's rent entered on the 4th: it replaces the 5th's projection.
    const entered = [
      ...shop(),
      entry({
        date: '2026-12-04',
        amountCents: 120_000,
        category: 'Rent',
        description: 'Rent 12/2026',
      }),
    ];
    const flow = buildCashFlow(new Ledger(entered, TODAY, noSettings));
    expect(rentOf(flow)).toEqual([['2026-12-04', 'scheduled']]);
    expect(flow.stats.projectedCents).toBe(base.stats.projectedCents);
  });

  it('shows where the ledger starts, below zero when the balance and the history disagree', () => {
    // The history earns 300 €, but the owner says only 100 € is in the bank.
    const entries = [entry({ date: '2026-11-01', type: 'INCOME', amountCents: 30_000 })];
    const ledger = new Ledger(entries, TODAY, {
      ...noSettings,
      balanceCents: 10_000,
      balanceDate: TODAY,
    });
    expect(buildCashFlow(ledger).ledgerStart).toEqual({ date: '2026-11-01', cents: -20_000 });
  });

  it('opens just before the first transaction when the records are younger than a year', () => {
    const entries = [entry({ date: '2026-08-01', amountCents: 180_000, category: 'Rent' })];
    // 10 000 € at the end of 1 August, after that day's rent.
    const ledger = new Ledger(entries, TODAY, {
      ...noSettings,
      balanceCents: 1_000_000,
      balanceDate: '2026-08-01',
    });
    expect(buildCashFlow(ledger).stats).toMatchObject({
      openingDate: '2026-07-31',
      openingCents: 1_180_000,
    });
    // With nothing recorded, the year's window decides.
    expect(buildCashFlow(new Ledger([], TODAY, noSettings)).stats.openingDate).toBe('2025-11-30');
  });

  it('is flat at zero for a business with no transactions', () => {
    const flow = buildCashFlow(new Ledger([], TODAY, noSettings));
    expect(flow.months.every((m) => m.incomeCents === 0 && m.expenseCents === 0)).toBe(true);
    expect(flow.balance.every((p) => p.balanceCents === 0)).toBe(true);
    expect(flow.upcoming).toEqual([]);
    expect(flow.ledgerStart).toBeNull();
    expect(flow.stats).toMatchObject({ closingCents: 0, projectedCents: 0, lowestCents: 0 });
  });
});

describe('buildBudgetMonth', () => {
  const limits = [
    { category: 'Supplies', limitCents: 50_000 },
    { category: 'Rent', limitCents: 120_000 },
  ];

  it('compares spend with each limit, matching categories whatever their case', () => {
    const month = buildBudgetMonth(new Ledger(shop(), TODAY, noSettings), limits, '2026-11');
    const supplies = month.lines.find((l) => l.category === 'Supplies')!;

    // Packaging on 1, 8 and 15 November ('supplies' and 'Supplies').
    expect(supplies.spentCents).toBe(60_000);
    expect(supplies.paceCents).toBe(Math.round((50_000 * 19) / 30));
    expect(supplies.history).toHaveLength(6);
    expect(supplies.fixed).toBe(false);
    expect(month.lines.find((l) => l.category === 'Rent')).toMatchObject({
      spentCents: 120_000,
      fixed: true,
    });
    expect(month).toMatchObject({
      isCurrent: true,
      daysInMonth: 30,
      daysElapsed: 19,
      latestExpenseMonth: '2026-11',
    });
    expect(month.totalSpentCents).toBe(180_000);
  });

  it('offers every expense category to budget, with its recent monthly average', () => {
    const month = buildBudgetMonth(new Ledger(shop(), TODAY, noSettings), limits, '2026-11');
    const names = month.categories.map((c) => c.category);

    expect(names).toEqual(expect.arrayContaining(['Payroll', 'Rent', 'Software', 'Supplies']));
    expect(names).not.toContain('Sales');
    expect(month.categories.find((c) => c.category === 'Payroll')).toMatchObject({
      limitCents: null,
      averageCents: 300_000,
    });
  });

  it('points to the latest month with expenses when this one has none yet', () => {
    const october = [entry({ date: '2026-10-12', amountCents: 5_000, category: 'Rent' })];
    const month = buildBudgetMonth(new Ledger(october, TODAY, noSettings), limits, '2026-11');
    expect(month.totalSpentCents).toBe(0);
    expect(month.latestExpenseMonth).toBe('2026-10');
    expect(
      buildBudgetMonth(new Ledger([], TODAY, noSettings), [], '2026-11').latestExpenseMonth,
    ).toBeNull();
  });

  it('reads a past month in full', () => {
    const month = buildBudgetMonth(new Ledger(shop(), TODAY, noSettings), limits, '2026-10');
    expect(month).toMatchObject({ isCurrent: false, daysElapsed: 31, daysInMonth: 31 });
    expect(month.lines.find((l) => l.category === 'Rent')!.paceCents).toBe(120_000);
  });
});

describe('simulations', () => {
  /** A profitable studio living off one client, with hosting climbing every month. */
  const studio = (): LedgerEntry[] =>
    ['06', '07', '08', '09', '10', '11'].flatMap((m, i) => [
      entry({
        date: `2026-${m}-03`,
        type: 'INCOME',
        amountCents: 600_000,
        category: 'Acme',
        description: 'Acme retainer',
      }),
      entry({
        date: `2026-${m}-15`,
        type: 'INCOME',
        amountCents: 200_000,
        category: 'Projects',
        description: `Project ${m}`,
      }),
      entry({ date: `2026-${m}-02`, amountCents: 150_000, category: 'Rent', description: 'Rent' }),
      entry({
        date: `2026-${m}-20`,
        amountCents: 20_000 + i * 15_000,
        category: 'Cloud',
        description: `Hosting ${m}`,
      }),
    ]);

  it('builds every scenario from the business’s own figures, and the same ones every time', () => {
    const ledger = () => new Ledger(studio(), TODAY, noSettings);
    const first = scenarioPresets(ledger());
    expect(scenarioPresets(ledger())).toEqual(first);

    expect(first.presets.slice(0, 3)).toEqual([
      // Hosting averaged 650 € over the last three full months against 350 € in July: 86% more.
      {
        id: 'rising-cost',
        rule: { category: 'Cloud', categoryChangePct: 86 },
        basis: { pct: 86 },
      },
      // Acme is 75% of the income: what if it stopped?
      {
        id: 'top-income-loss',
        rule: { category: 'Acme', categoryChangePct: -100 },
        basis: { pct: 75 },
      },
      // Another commitment the size of the rent it already pays.
      { id: 'new-monthly-cost', rule: { monthlyCostCents: 150_000 }, basis: { category: 'Rent' } },
    ]);
    const all = [...first.presets, ...first.suggested].map((p) => p.id);
    // Its income never strayed from a usual month, so nothing is sized to a stock percentage.
    expect(all).not.toContain('income-drop');
    expect(all).not.toContain('income-growth');
    expect(new Set(all).size).toBe(all.length);
    // Its cheapest month gives two more, offered in "New scenario".
    expect(first.suggested).toEqual([
      {
        id: 'costs-fall',
        rule: { expenseChangePct: -11 },
        basis: { month: '2026-07', pct: 11 },
      },
      {
        id: 'trim-cost',
        rule: { category: 'Cloud', categoryChangePct: -39 },
        basis: { month: '2026-07', cents: 35_000 },
      },
    ]);

    expect(scenarioPresets(new Ledger([], TODAY, noSettings))).toEqual({
      presets: [],
      suggested: [],
    });
  });

  it('sizes a slowdown to the business’s own weakest month', () => {
    const entries = studio().map((e) =>
      e.category === 'Projects' && e.date.startsWith('2026-08') ? { ...e, amountCents: 40_000 } : e,
    );
    const { presets, suggested } = scenarioPresets(new Ledger(entries, TODAY, noSettings));
    // August brought in 6 400 € against a usual 8 000 €: 20% less.
    expect([...presets, ...suggested].find((p) => p.id === 'income-drop')).toEqual({
      id: 'income-drop',
      rule: { incomeChangePct: -20 },
      basis: { month: '2026-08', pct: 20 },
    });
  });

  it('closes the gap where the shop spends more than it earns', () => {
    const { presets, suggested } = scenarioPresets(new Ledger(shop(), TODAY, noSettings));
    const injection = presets.find((p) => p.id === 'cash-injection')!;
    // Three months of its own monthly shortfall, which the basis names.
    expect(injection.rule.oneOffCents).toBe(
      Math.ceil((injection.basis.cents! * 3) / 10_000) * 10_000,
    );
    expect(injection.basis.cents).toBeGreaterThan(0);
    // With three to go round, the third is suggested in "New scenario".
    expect(suggested).toEqual([
      {
        id: 'new-monthly-cost',
        rule: { monthlyCostCents: 300_000 },
        basis: { category: 'Payroll' },
      },
    ]);
  });

  it('repeats the largest one-off payment of the past year on its anniversary', () => {
    const entries = [
      ...studio(),
      entry({
        date: '2025-12-08',
        amountCents: 400_000,
        category: 'Equipment',
        description: 'Laptops',
      }),
    ];
    const { presets, suggested } = scenarioPresets(new Ledger(entries, TODAY, noSettings));
    expect([...presets, ...suggested].find((p) => p.id === 'one-off-purchase')).toEqual({
      id: 'one-off-purchase',
      rule: { oneOffType: 'EXPENSE', oneOffCents: 400_000, oneOffDate: '2026-12-08' },
      basis: { description: 'Laptops', date: '2025-12-08' },
    });
  });

  /**
   * A shop open since Monday 28 September: one full month, so its pattern is
   * read week by week. A sale a week, a slow week of 19 October and one big
   * order on 11 November; supplies every week.
   */
  const newShop = (): LedgerEntry[] => [
    ...[100_000, 100_000, 100_000, 70_000, 100_000, 100_000].map((amountCents, i) =>
      entry({
        date: isoAddDays('2026-09-29', 7 * i),
        type: 'INCOME',
        amountCents,
        category: 'Sales',
        description: `Order ${i + 1}`,
      }),
    ),
    entry({
      date: '2026-11-11',
      type: 'INCOME',
      amountCents: 400_000,
      category: 'Sales',
      description: 'Office fit-out',
    }),
    ...Array.from({ length: 8 }, (_, i) =>
      entry({
        date: isoAddDays('2026-09-30', 7 * i),
        amountCents: 30_000,
        category: 'Supplies',
        description: 'Supplies',
      }),
    ),
  ];

  it('reads a business too new for a usual month week by week', () => {
    const { presets, suggested } = scenarioPresets(new Ledger(newShop(), TODAY, noSettings));
    const all = [...presets, ...suggested];
    // The week of 19 October brought in 70 000 against a usual 100 000.
    expect(all.find((p) => p.id === 'income-drop')).toEqual({
      id: 'income-drop',
      rule: { incomeChangePct: -30 },
      basis: { week: '2026-10-19', pct: 30 },
    });
    // The week of 9 November, with the big order, brought in four times a usual week.
    expect(all.find((p) => p.id === 'income-growth')).toEqual({
      id: 'income-growth',
      rule: { incomeChangePct: 300 },
      basis: { week: '2026-11-09', pct: 300 },
    });
    // Its weekly supplies never changed: nothing to size a cost scenario to.
    expect(all.map((p) => p.id)).not.toContain('top-cost-up');

    // Three weeks are not yet a pattern.
    const threeWeeks = newShop().filter((e) => e.date >= '2026-10-26');
    const young = scenarioPresets(new Ledger(threeWeeks, TODAY, noSettings));
    expect([...young.presets, ...young.suggested].map((p) => p.id)).not.toContain('income-drop');
  });

  it('offers the biggest sale again, from a handful of sales', () => {
    const { presets, suggested } = scenarioPresets(new Ledger(newShop(), TODAY, noSettings));
    // 4 000 € against a usual sale of 1 000 €; its anniversary is beyond the plan.
    expect([...presets, ...suggested].find((p) => p.id === 'big-sale')).toEqual({
      id: 'big-sale',
      rule: { oneOffType: 'INCOME', oneOffCents: 400_000, oneOffDate: '2026-12-19' },
      basis: { description: 'Office fit-out', date: '2026-11-11', pct: 400 },
    });
    // Sales all the same size have no big one.
    const all = [...scenarioPresets(new Ledger(shop(), TODAY, noSettings)).presets];
    expect(all.map((p) => p.id)).not.toContain('big-sale');
  });

  it('stocks up ahead of the busy season of what the business sells', () => {
    const find = (industry: string | null, entries = shop()) => {
      const { presets, suggested } = scenarioPresets(new Ledger(entries, TODAY, noSettings), {
        industry,
      });
      return [...presets, ...suggested].find((p) => p.id === 'peak-stock-up');
    };
    // December is the gift season for electronics: an extra month of supplies, bought tomorrow.
    expect(find('Consumer electronics')).toEqual({
      id: 'peak-stock-up',
      rule: { oneOffType: 'EXPENSE', oneOffCents: expect.any(Number), oneOffDate: '2026-11-20' },
      basis: { industry: 'electronics', month: '2026-12', category: 'supplies' },
    });
    // Outdoor gear sells in spring; and a business with no industry gets no season.
    expect(find('Спорт и туризъм')).toBeUndefined();
    expect(find(null)).toBeUndefined();

    // Its own sales last December say more than the industry does.
    const quietDecember = [
      ...shop(),
      entry({ date: '2025-12-01', type: 'INCOME', amountCents: 10_000, category: 'Sales' }),
    ];
    expect(find('Electronics', quietDecember)).toBeUndefined();
    const busyDecember = [
      ...shop(),
      entry({ date: '2025-12-01', type: 'INCOME', amountCents: 450_000, category: 'Sales' }),
    ];
    expect(find('Electronics', busyDecember)?.basis.pct).toBe(50);
  });

  it('puts the money needed first when the plan dips below the low-balance line', () => {
    const ledger = new Ledger(shop(), TODAY, {
      balanceCents: 500_000,
      balanceDate: TODAY,
      lowBalanceThresholdCents: 200_000,
    });
    const [first] = scenarioPresets(ledger).presets;
    expect(first!.id).toBe('cash-injection');
    // Enough to keep the plan above the line, a week before it would cross it.
    const result = simulate(ledger, first!.rule);
    expect(result.scenarioLowCents).toBeGreaterThanOrEqual(200_000);
    expect(first!.rule.oneOffDate! > TODAY).toBe(true);
  });

  it('applies a rule on top of the current plan', () => {
    const ledger = new Ledger(shop(), TODAY, noSettings);
    const none = simulate(ledger, {});
    expect(none.scenarioEndCents).toBe(none.baselineEndCents);

    const cost = simulate(ledger, { monthlyCostCents: 100_000 });
    // 1 December, 1 January and 1 February fall within 90 days of 19 November.
    expect(cost.baselineEndCents - cost.scenarioEndCents).toBe(300_000);
    expect(cost.months.map((m) => m.baselineNetCents - m.scenarioNetCents)).toEqual([
      100_000, 100_000, 100_000,
    ]);

    const oneOff = simulate(ledger, {
      oneOffType: 'EXPENSE',
      oneOffCents: 250_000,
      oneOffDate: '2026-12-10',
    });
    expect(oneOff.baselineEndCents - oneOff.scenarioEndCents).toBe(250_000);

    const drop = simulate(ledger, { incomeChangePct: -100 });
    expect(drop.months.every((m) => m.scenarioNetCents < m.baselineNetCents)).toBe(true);
  });
});

describe('buildReport', () => {
  it('sums the year by category and quarter, and projects the months to come', () => {
    const report = buildReport(new Ledger(shop(), TODAY, noSettings), 2026);
    const rent = report.rows.find((r) => r.category === 'Rent')!;

    expect(rent).toMatchObject({ type: 'EXPENSE', totalCents: 7 * 120_000 });
    // May–June, July–September, October–November.
    expect(rent.quarters).toEqual([0, 2 * 120_000, 3 * 120_000, 2 * 120_000]);
    // Both spellings, one row.
    expect(report.rows.filter((r) => r.category.toLowerCase() === 'supplies')).toHaveLength(1);
    expect(report.months.map((m) => m.projected)).toEqual([...Array(11).fill(false), true]);
    expect(report.channels).toEqual([
      { category: 'Sales', cents: report.summary.revenueCents, shareBasisPoints: 10_000 },
    ]);
    expect(report.asOf).toBe(TODAY);
    expect(report.years).toEqual([2026]);
  });

  it('has no margin without revenue', () => {
    expect(buildReport(new Ledger([], TODAY, noSettings), 2026).summary.margin).toBeNull();
  });
});

describe('buildAlerts', () => {
  it('warns about a payment due within three days, an overspent budget and a low balance', () => {
    const ledger = new Ledger(shop(), '2026-11-23', {
      balanceCents: 200_000,
      balanceDate: '2026-11-23',
      lowBalanceThresholdCents: 150_000,
    });
    const alerts = buildAlerts(ledger, [{ category: 'Supplies', limitCents: 10_000 }]);

    expect(alerts.map((a) => a.kind)).toEqual(['due-soon', 'over-budget', 'low-balance']);
    expect(alerts[0]).toMatchObject({ dueDate: '2026-11-25', description: 'Salaries' });
    expect(alerts[2]).toMatchObject({ date: '2026-11-25', thresholdCents: 150_000 });
  });

  it('says nothing about the balance until the owner has entered it', () => {
    const ledger = new Ledger(shop(), TODAY, { ...noSettings, lowBalanceThresholdCents: 1 });
    expect(buildAlerts(ledger, []).some((a) => a.kind === 'low-balance')).toBe(false);
  });
});

describe('recommendBudget', () => {
  /** A café that earns more than it spends: weekly takings, rent, coffee beans with one big order. */
  function cafe(): LedgerEntry[] {
    const entries: LedgerEntry[] = [];
    for (let d = 0; d < 200; d += 7) {
      entries.push(
        entry({
          date: isoAddDays(TODAY, -d),
          type: 'INCOME',
          amountCents: 150_000,
          category: 'Sales',
          description: 'Weekly takings',
        }),
      );
    }
    for (const m of ['05', '06', '07', '08', '09', '10', '11']) {
      entries.push(
        entry({
          date: `2026-${m}-02`,
          amountCents: 100_000,
          category: 'Rent',
          description: 'Rent',
        }),
        entry({
          date: `2026-${m}-15`,
          amountCents: m === '08' ? 90_000 : 30_000,
          category: 'Beans',
          description: `Bean order ${m}`,
        }),
      );
    }
    return entries;
  }

  it('keeps usual spending when it fits the income, leaving one unusual order out', () => {
    const plan = recommendBudget(new Ledger(cafe(), TODAY, noSettings), 'within-income');

    expect(plan.monthsOfHistory).toBe(6);
    expect(plan.expectedIncomeCents).toBeGreaterThan(600_000);
    expect(plan.overByCents).toBe(0);
    expect(plan.lines).toEqual([
      {
        category: 'Rent',
        limitCents: 100_000,
        usualCents: 100_000,
        recurringCents: 100_000,
        fixed: true,
        trimmedPct: 0,
        unusual: null,
      },
      {
        category: 'Beans',
        limitCents: 30_000,
        usualCents: 30_000,
        recurringCents: 30_000,
        fixed: true,
        trimmedPct: 0,
        // August's order was three times the usual month.
        unusual: { amountCents: 90_000, date: '2026-08-15' },
      },
    ]);
  });

  it('trims flexible categories to meet the goal, and never the recurring ones', () => {
    const plan = recommendBudget(new Ledger(shop(), TODAY, noSettings), 'within-income');
    const line = (name: string) =>
      plan.lines.find((l) => l.category.toLowerCase() === name.toLowerCase())!;

    // Rent, salaries and the subscription repeat every month: commitments, kept whole.
    expect(line('Rent')).toMatchObject({ limitCents: 120_000, fixed: true, trimmedPct: 0 });
    expect(line('Payroll')).toMatchObject({ limitCents: 300_000, fixed: true, trimmedPct: 0 });
    // Packaging is flexible, and is cut as far as a trim goes.
    expect(line('Supplies')).toMatchObject({ fixed: false, trimmedPct: 50 });
    // Even so, this shop spends more than it earns: the gap is reported, not hidden.
    expect(plan.targetCents).toBe(plan.expectedIncomeCents);
    expect(plan.overByCents).toBe(plan.totalCents - plan.targetCents!);
    expect(plan.overByCents).toBeGreaterThan(0);
  });

  it('treats a monthly payment whose amount moves as flexible, not a commitment', () => {
    const stock = ['06', '07', '08', '09', '10'].map((m, i) =>
      entry({
        date: `2026-${m}-20`,
        amountCents: [400_000, 900_000, 500_000, 800_000, 600_000][i]!,
        category: 'Inventory',
        description: 'Stock order',
      }),
    );
    const plan = recommendBudget(new Ledger([...cafe(), ...stock], TODAY, noSettings), 'save-20');
    const inventory = plan.lines.find((l) => l.category === 'Inventory')!;

    // It repeats every month, but its size is a choice: trimmed like any flexible cost.
    expect(inventory.fixed).toBe(false);
    expect(inventory.recurringCents).toBe(0);
    expect(inventory.trimmedPct).toBeGreaterThan(0);
    expect(plan.lines.find((l) => l.category === 'Rent')).toMatchObject({
      fixed: true,
      trimmedPct: 0,
    });
  });

  it('asks for less as the goal saves more', () => {
    const ledger = new Ledger(shop(), TODAY, noSettings);
    const [within, save10, save20] = (['within-income', 'save-10', 'save-20'] as const).map(
      (goal) => recommendBudget(ledger, goal),
    );
    expect(save10!.targetCents!).toBeLessThan(within!.targetCents!);
    expect(save20!.targetCents!).toBe(Math.round(within!.targetCents! * 0.8));
  });

  it('trims flexible costs by the saving share even when income already covers it', () => {
    const pastries = ['05', '06', '07', '08', '09', '10'].map((m, i) =>
      entry({
        date: `2026-${m}-10`,
        amountCents: [50_000, 40_000, 55_000, 45_000, 60_000, 50_000][i]!,
        category: 'Pastries',
        description: `Pastry order ${m}`,
      }),
    );
    const ledger = new Ledger([...cafe(), ...pastries], TODAY, noSettings);
    const [within, save10, save20] = (['within-income', 'save-10', 'save-20'] as const).map(
      (goal) => recommendBudget(ledger, goal),
    );
    const pastry = (plan: typeof within) => plan!.lines.find((l) => l.category === 'Pastries')!;

    // The café earns far more than it spends, so spending within income cuts nothing.
    expect(pastry(within)).toMatchObject({ limitCents: 50_000, trimmedPct: 0 });
    expect(within!.totalCents).toBe(within!.usualTotalCents);
    // Saving still asks the flexible costs for its share; rent is kept whole.
    expect(pastry(save10)).toMatchObject({ limitCents: 45_000, trimmedPct: 10 });
    expect(pastry(save20)).toMatchObject({ limitCents: 40_000, trimmedPct: 20 });
    expect(save10!.lines.find((l) => l.category === 'Rent')!.limitCents).toBe(100_000);
    expect(save10!.usualTotalCents).toBe(within!.totalCents);
    expect(save10!.totalCents).toBe(within!.totalCents - 5_000);
    expect(save10!.overByCents).toBe(0);
  });

  it('leaves room to climb back above the warning level', () => {
    const below = new Ledger(cafe(), TODAY, {
      balanceCents: 100_000,
      balanceDate: TODAY,
      lowBalanceThresholdCents: 400_000,
    });
    const plan = recommendBudget(below, 'within-income');
    const plain = recommendBudget(new Ledger(cafe(), TODAY, noSettings), 'within-income');

    expect(plan.recovering).toBe(true);
    expect(plan.targetCents).toBe(plain.targetCents! - 100_000);
  });

  it('has nothing to recommend without history', () => {
    const plan = recommendBudget(new Ledger([], TODAY, noSettings), 'save-10');
    expect(plan).toMatchObject({ monthsOfHistory: 0, lines: [], targetCents: null, totalCents: 0 });
  });
});

describe('payouts', () => {
  /** Stripe pays out every Monday (TODAY is a Thursday; the last was on 16 Nov). */
  function stripeMondays(amountCents = 50_000): LedgerEntry[] {
    const entries: LedgerEntry[] = [];
    for (let d = 3; d < 200; d += 7) {
      entries.push(
        entry({
          date: isoAddDays(TODAY, -d),
          type: 'INCOME',
          amountCents,
          category: 'Sales',
          description: 'STRIPE PAYMENTS UK LTD',
        }),
      );
    }
    return entries;
  }
  const withBalance = { balanceCents: 100_000, balanceDate: TODAY, lowBalanceThresholdCents: null };

  it('reads a provider’s rhythm, size and next date from its deposits', () => {
    const ledger = new Ledger([...shop(), ...stripeMondays()], TODAY, withBalance);
    const [stripe, ...rest] = ledger.payouts();
    expect(rest).toEqual([]);
    expect(stripe).toMatchObject({
      provider: 'stripe',
      name: 'Stripe',
      cashOnDelivery: false,
      everyDays: 7,
      amountCents: 50_000,
      lastDate: '2026-11-16',
      expectedDate: '2026-11-23',
      late: false,
    });
  });

  it('projects each payout on its rhythm, not as a daily rate, and keeps them out of the payments list', () => {
    const ledger = new Ledger(stripeMondays(), TODAY, withBalance);
    const flows = ledger.scheduledFlows(30).filter((f) => f.payout);
    expect(flows.map((f) => f.date)).toEqual([
      '2026-11-23',
      '2026-11-30',
      '2026-12-07',
      '2026-12-14',
    ]);

    const days = ledger.project(90);
    // Thirteen Mondays from 23 Nov to 15 Feb, and nothing in between: no daily rate as well.
    expect(days.at(-1)!.balance).toBe(100_000 + 13 * 50_000);
    expect(days.find((d) => d.date === '2026-11-22')!.balance).toBe(100_000);

    const cash = buildCashFlow(ledger);
    expect(cash.upcoming).toEqual([]);
    expect(cash.payouts).toHaveLength(1);
    expect(cash.payouts[0]).not.toHaveProperty('weekdaysOnly');
  });

  it('is not mistaken for a monthly payment when it comes monthly', () => {
    const monthly = ['06', '07', '08', '09', '10', '11'].map((m) =>
      entry({
        date: `2026-${m}-02`,
        type: 'INCOME',
        amountCents: 120_000,
        category: 'Sales',
        description: 'eMAG payout',
      }),
    );
    const ledger = new Ledger(monthly, TODAY, withBalance);
    expect(ledger.recurring()).toEqual([]);
    expect(ledger.payouts()[0]).toMatchObject({ provider: 'emag', expectedDate: '2026-12-02' });
  });

  it('moves a weekday payout due at a weekend to the Monday after', () => {
    // Every 8 days, on weekdays; the next falls on Saturday 21 Nov.
    const entries = ['2026-10-30', '2026-11-09', '2026-11-13'].map((date) =>
      entry({ date, type: 'INCOME', amountCents: 10_000, description: 'myPOS settlement' }),
    );
    const [mypos] = new Ledger(entries, TODAY, withBalance).payouts();
    expect(mypos).toMatchObject({ everyDays: 7, expectedDate: '2026-11-20' });

    const shifted = ['2026-10-29', '2026-11-05', '2026-11-13'].map((date) =>
      entry({ date, type: 'INCOME', amountCents: 10_000, description: 'myPOS settlement' }),
    );
    expect(new Ledger(shifted, TODAY, withBalance).payouts()[0]).toMatchObject({
      everyDays: 8,
      expectedDate: '2026-11-23',
    });
  });

  it('flags a late payout and alerts about it, and still expects it from tomorrow', () => {
    // A courier's cash on delivery, twice a week until 9 Nov.
    const econt = ['2026-10-26', '2026-10-29', '2026-11-02', '2026-11-05', '2026-11-09'].map(
      (date) =>
        entry({ date, type: 'INCOME', amountCents: 8_000, description: 'ЕКОНТ ЕКСПРЕС ООД НП' }),
    );
    const ledger = new Ledger(econt, TODAY, withBalance);
    const [late] = ledger.payouts();
    expect(late).toMatchObject({
      provider: 'econt',
      cashOnDelivery: true,
      everyDays: 4,
      expectedDate: '2026-11-13',
      late: true,
    });
    expect(buildAlerts(ledger, [])).toEqual([
      {
        kind: 'payout-late',
        provider: 'Econt',
        cashOnDelivery: true,
        expectedDate: '2026-11-13',
        lastDate: '2026-11-09',
        amountCents: 8_000,
      },
    ]);
    // Tomorrow, then every 4 days from the 9th: the 21st is a Saturday, paid on Monday.
    expect(ledger.scheduledFlows(7).map((f) => f.date)).toEqual([
      '2026-11-20',
      '2026-11-23',
      '2026-11-25',
    ]);
  });

  it('forgets a provider that has stopped paying out, and one with too few deposits', () => {
    const stopped = stripeMondays().filter((e) => e.date < '2026-09-01');
    expect(new Ledger(stopped, TODAY, withBalance).payouts()).toEqual([]);
    const two = stripeMondays().slice(0, 2);
    expect(new Ledger(two, TODAY, withBalance).payouts()).toEqual([]);
  });

  it('leaves other income alone', () => {
    expect(new Ledger(shop(), TODAY, withBalance).payouts()).toEqual([]);
  });
});

describe('low point and warning level', () => {
  const settings = {
    balanceCents: 200_000,
    balanceDate: '2026-11-23',
    lowBalanceThresholdCents: 150_000,
  };

  it('gives the bottom of the likely range and the first days under the warning level', () => {
    const { stats } = buildCashFlow(new Ledger(shop(), '2026-11-23', settings));
    expect(stats.lowestLikelyCents).toBeLessThan(stats.lowestCents);
    expect(stats.belowThresholdDate).toBe('2026-11-25');
    expect(stats.mayGoBelowThresholdDate! <= stats.belowThresholdDate!).toBe(true);
  });

  it('says when the range first reaches the warning level, even if the line stays above it', () => {
    const { stats } = buildCashFlow(
      new Ledger(shop(), '2026-11-23', { ...settings, lowBalanceThresholdCents: -1_000_000 }),
    );
    expect(stats.belowThresholdDate).toBeNull();
    expect(stats.lowestLikelyCents).toBeLessThanOrEqual(stats.lowestCents);
  });

  it('has no dates without a warning level', () => {
    const { stats } = buildCashFlow(
      new Ledger(shop(), '2026-11-23', { ...settings, lowBalanceThresholdCents: null }),
    );
    expect(stats).toMatchObject({ belowThresholdDate: null, mayGoBelowThresholdDate: null });
  });

  it('accepts a negative warning level, for an overdraft', () => {
    const request = { balanceCents: 0, balanceDate: null, lowBalanceThresholdCents: -200_000 };
    expect(cashSettingsRequestSchema.safeParse(request).success).toBe(true);
  });
});

describe('transfers between own accounts', () => {
  const settings: CashSettings = { ...noSettings, balanceCents: 500_000, balanceDate: TODAY };
  const withTransfers = () => [
    ...shop(),
    entry({
      date: isoAddDays(TODAY, -10),
      amountCents: 200_000,
      category: 'Transfers out',
      description: 'To savings',
      transfer: true,
    }),
    entry({
      date: isoAddDays(TODAY, -40),
      type: 'INCOME',
      amountCents: 90_000,
      category: 'Transfers in',
      description: 'From DSK account',
      transfer: true,
    }),
  ];

  it('moves the balance but is neither income nor an expense', () => {
    const plain = new Ledger(shop(), TODAY, settings);
    const ledger = new Ledger(withTransfers(), TODAY, settings);
    const from = isoAddDays(TODAY, -60);
    expect(ledger.totals(from, TODAY)).toEqual(plain.totals(from, TODAY));
    // Both balances are anchored today, so before the transfers they differ by their net.
    expect(ledger.balanceAt(isoAddDays(TODAY, -50)) - plain.balanceAt(isoAddDays(TODAY, -50))).toBe(
      110_000,
    );
    expect(ledger.balanceAt(TODAY)).toBe(plain.balanceAt(TODAY));
  });

  it('leaves the forecast, budgets and report as they would be without it', () => {
    const plain = new Ledger(shop(), TODAY, settings);
    const ledger = new Ledger(withTransfers(), TODAY, settings);
    const a = buildCashFlow(ledger);
    const b = buildCashFlow(plain);
    expect(a.months.slice(-4)).toEqual(b.months.slice(-4));
    expect(a.stats.projectedCents).toBe(b.stats.projectedCents);
    expect(a.upcoming).toEqual(b.upcoming);
    expect(buildBudgetMonth(ledger, [], '2026-11')).toEqual(buildBudgetMonth(plain, [], '2026-11'));
    expect(buildReport(ledger, 2026)).toEqual(buildReport(plain, 2026));
  });

  it('is never read as a recurring payment or a payout', () => {
    const monthly = ['2026-08-02', '2026-09-02', '2026-10-02', '2026-11-02'].map((date) =>
      entry({ date, amountCents: 50_000, description: 'To savings', transfer: true }),
    );
    const stripe = [-30, -23, -16, -9, -2].map((d) =>
      entry({
        date: isoAddDays(TODAY, d),
        type: 'INCOME',
        amountCents: 40_000,
        description: 'Stripe payout',
        transfer: true,
      }),
    );
    const ledger = new Ledger([...monthly, ...stripe], TODAY, noSettings);
    expect(ledger.recurring()).toEqual([]);
    expect(ledger.payouts()).toEqual([]);
    expect(ledger.scheduledFlows(90)).toEqual([]);
  });

  it('is not projected when dated ahead', () => {
    const ledger = new Ledger(
      [entry({ date: isoAddDays(TODAY, 5), amountCents: 70_000, transfer: true })],
      TODAY,
      settings,
    );
    expect(ledger.scheduledFlows(30)).toEqual([]);
  });
});

describe('forecast method per category', () => {
  /**
   * Daily decorations from January 2025: 1 a day in 2025 (10 a day in
   * December), 1.20 a day in 2026, so this year runs 20% above last.
   */
  function decor(start = '2025-01-01', extra: LedgerEntry[] = []): LedgerEntry[] {
    const entries: LedgerEntry[] = [...extra];
    for (let d = start; d <= TODAY; d = isoAddDays(d, 1)) {
      entries.push(
        entry({
          date: d,
          amountCents: d < '2026-01-01' ? (d >= '2025-12-01' ? 1_000 : 100) : 120,
          category: 'Decor',
          description: 'Decorations',
        }),
      );
    }
    return entries;
  }
  const december = (ledger: Ledger) =>
    buildCashFlow(ledger).months.find((m) => m.month === '2026-12')!.expenseCents;
  const method = (overrides: Partial<CategoryMethod>): CategoryMethod => ({
    type: 'EXPENSE',
    category: 'Decor',
    method: 'average',
    value: null,
    ...overrides,
  });

  it('keeps the 90-day rate by default', () => {
    const plain = new Ledger(decor(), TODAY, noSettings);
    const average = new Ledger(decor(), TODAY, noSettings, [method({})]);
    expect(average.project(60)).toEqual(plain.project(60));
    expect(december(plain)).toBe(120 * 31);
  });

  it('projects a month from the same month last year, grown as this year has', () => {
    const ledger = new Ledger(decor(), TODAY, noSettings, [method({ method: 'lastYear' })]);
    expect(december(ledger)).toBe(37_200);
    const flat = new Ledger(decor(), TODAY, noSettings, [method({ method: 'lastYear', value: 0 })]);
    expect(december(flat)).toBe(31_000);
  });

  it('keeps the 90-day rate where there is no year of history', () => {
    const young = decor('2026-03-01');
    const plain = new Ledger(young, TODAY, noSettings);
    const ledger = new Ledger(young, TODAY, noSettings, [method({ method: 'lastYear' })]);
    expect(ledger.project(60)).toEqual(plain.project(60));
  });

  it('does not count a recurring payment in the category twice', () => {
    const rent: LedgerEntry[] = [];
    for (let i = 0; i < 23; i++) {
      const date = `${isoShiftMonth('2025-01-01', i).slice(0, 8)}05`;
      rent.push(entry({ date, amountCents: 50_000, category: 'Decor', description: 'Shop rent' }));
    }
    const ledger = new Ledger(decor('2025-01-01', rent), TODAY, noSettings, [
      method({ method: 'lastYear' }),
    ]);
    expect(december(ledger)).toBe(37_200 + 50_000);
  });

  it('spends a share of the income projected each day, payouts included', () => {
    const entries: LedgerEntry[] = [];
    for (let d = isoAddDays(TODAY, -89); d <= TODAY; d = isoAddDays(d, 1)) {
      entries.push(
        entry({
          date: d,
          type: 'INCOME',
          amountCents: 10_000,
          category: 'Sales',
          description: 'Shop sales',
        }),
        entry({ date: d, amountCents: 300, category: 'Card fees', description: 'Fees' }),
      );
    }
    for (let d = -84; d <= 0; d += 7) {
      entries.push(
        entry({
          date: isoAddDays(TODAY, d),
          type: 'INCOME',
          amountCents: 70_000,
          category: 'Payouts',
          description: 'Stripe payout',
        }),
      );
    }
    const fees = {
      type: 'EXPENSE' as const,
      category: 'Card fees',
      method: 'revenueShare' as const,
    };
    const ledger = new Ledger(entries, TODAY, noSettings, [{ ...fees, value: 500 }]);
    const total = (days: ReturnType<Ledger['project']>, key: 'incomeCents' | 'expenseCents') =>
      days.slice(1).reduce((sum, d) => sum + d[key], 0);
    const base = ledger.project(30);
    expect(total(base, 'expenseCents')).toBeCloseTo(total(base, 'incomeCents') * 0.05, 3);
    const doubled = ledger.project(30, { incomeChangePct: 100 });
    expect(total(doubled, 'expenseCents')).toBeCloseTo(total(base, 'expenseCents') * 2, 3);

    const listed = buildForecastMethods(new Ledger(entries, TODAY, noSettings));
    const card = listed.find((c) => c.category === 'Card fees')!;
    // 90 days of 300 in fees against 90 days of 10,000 in sales and 13 payouts of 70,000.
    expect(card.suggestedShareBp).toBe(Math.round((27_000 / (900_000 + 13 * 70_000)) * 10_000));
    expect(listed.find((c) => c.category === 'Sales')!.suggestedShareBp).toBeNull();
  });

  it('spreads a fixed amount over each month', () => {
    const ledger = new Ledger(decor(), TODAY, noSettings, [
      method({ method: 'fixed', value: 31_000 }),
    ]);
    expect(december(ledger)).toBe(31_000);
  });

  it('lists every category it spreads, with its method and what history suggests', () => {
    const ledger = new Ledger(decor(), TODAY, noSettings, [method({ method: 'lastYear' })]);
    expect(buildForecastMethods(ledger)).toEqual([
      {
        type: 'EXPENSE',
        category: 'Decor',
        method: 'lastYear',
        value: null,
        averageMonthlyCents: 120 * 30,
        lastYearAvailable: true,
        suggestedGrowthPct: 20,
        suggestedShareBp: null,
        nextDaysCents: expect.any(Number),
      },
    ]);
  });

  it('accepts only methods that fit the category', () => {
    const ok = (body: object) => updateForecastMethodRequestSchema.safeParse(body).success;
    const base = { type: 'EXPENSE', category: 'Fees' };
    expect(ok({ ...base, method: 'revenueShare', value: 250 })).toBe(true);
    expect(ok({ ...base, type: 'INCOME', method: 'revenueShare', value: 250 })).toBe(false);
    expect(ok({ ...base, method: 'fixed', value: null })).toBe(false);
    expect(ok({ ...base, method: 'lastYear', value: 1_000 })).toBe(false);
    expect(ok({ ...base, method: 'average', value: null })).toBe(true);
  });
});

describe('ledger helpers for the VAT threshold', () => {
  it('rebases a ledger to an earlier day over the entries kept', () => {
    const ledger = new Ledger(
      [
        entry({ date: '2026-01-10', type: 'INCOME', amountCents: 50_000, category: 'Sales' }),
        entry({ date: '2026-02-10' }),
        entry({ date: '2026-03-01', type: 'INCOME', amountCents: 70_000, transfer: true }),
        entry({ date: '2026-12-01', type: 'INCOME', amountCents: 30_000, category: 'Sales' }),
      ],
      TODAY,
      { balanceCents: 100_000, balanceDate: null, lowBalanceThresholdCents: 5_000 },
    );
    const rebased = ledger.rebase('2026-02-01', (e) => e.type === 'INCOME');
    expect(rebased.today).toBe('2026-02-01');
    expect(rebased.transactionCount).toBe(2);
    expect(rebased.settings).toEqual(noSettings);
    expect(rebased.totals('2026-01-01', '2026-12-31').income).toBe(50_000);
  });

  it('knows the last day with a transaction', () => {
    const ledger = new Ledger(
      [
        entry({ date: '2026-11-01' }),
        entry({ date: '2026-11-10', type: 'INCOME', transfer: true }),
        entry({ date: '2026-12-01' }),
      ],
      TODAY,
      noSettings,
    );
    expect(ledger.lastDate).toBe('2026-11-10');
    expect(new Ledger([], TODAY, noSettings).lastDate).toBeNull();
  });

  it('adds the VAT warning to the alerts', () => {
    const ledger = new Ledger([], TODAY, noSettings);
    const vatAt = (level: VatThreshold['level']): VatThreshold => ({
      year: 2026,
      thresholdCents: 5_113_000,
      countedCents: 4_700_000,
      openingCents: 0,
      leftCents: 413_000,
      percent: 91,
      asOf: TODAY,
      recordsStart: '2026-01-02',
      incomplete: false,
      crossedDate: null,
      crossedBeforeRecords: false,
      deadlineDate: null,
      forecastDate: null,
      level,
      categories: [],
    });
    const vatAlerts = (vat: VatThreshold | null) =>
      buildAlerts(ledger, [], vat).filter((a) => a.kind === 'vat-threshold');
    expect(vatAlerts(vatAt('90'))).toEqual([
      {
        kind: 'vat-threshold',
        level: '90',
        year: 2026,
        countedCents: 4_700_000,
        thresholdCents: 5_113_000,
        asOf: TODAY,
        forecastDate: null,
        crossedDate: null,
        deadlineDate: null,
      },
    ]);
    expect(vatAlerts(vatAt('none'))).toEqual([]);
    expect(vatAlerts(null)).toEqual([]);
  });
});
