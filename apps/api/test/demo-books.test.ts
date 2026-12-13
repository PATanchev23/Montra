import { isoAddDays, isoDaysBetween } from '@montra/shared';
import { describe, expect, it } from 'vitest';
import type { SeedConfig } from '../prisma/seed/config';
import { resetDemoBooks } from '../prisma/seed/demo';
import { seedDatabase, TECHSTORE } from '../prisma/seed/techstore';
import { getAlerts, getBudgets, getCashFlow } from '../src/modules/finance/service';
import { clientOverviews } from '../src/modules/members/clients';
import { reviewBusiness } from '../src/modules/review/service';
import { useTestDb } from './db';

/*
 * `npm run db:demo` must give the presentation what it shows, whatever day it
 * is run: checked here on days spread over the year, through the same
 * services the pages read.
 */

const config: SeedConfig = {
  owner: { email: 'owner@demo.example', password: 'owner-demo-password', name: 'Presiyan' },
  accountant: {
    email: 'accountant@demo.example',
    password: 'accountant-password',
    name: 'Maria Ivanova',
  },
};

// Midday in Sofia, on days that start, sit inside and end months, in and out of season.
const DAYS = ['2026-12-14', '2027-01-01', '2027-02-27', '2027-05-19', '2027-08-31', '2027-10-07'];
const at = (day: string) => new Date(`${day}T10:00:00Z`);

describe('demo books', () => {
  const db = useTestDb();

  it.each(DAYS)('gives the presentation its moments on %s', async (day) => {
    const now = at(day);
    await seedDatabase(db, config);
    const summary = await resetDemoBooks(db, { now, accountantEmail: config.accountant!.email });
    expect(summary.today).toBe(day);
    const techstore = summary.businesses.find((b) => b.slug === TECHSTORE.slug)!;

    // The history runs to yesterday, two years back.
    const cashFlow = await getCashFlow(db, techstore.id, now);
    expect(cashFlow.transactionCount).toBeGreaterThan(900);
    const latest = await db.transaction.findFirst({
      where: { businessId: techstore.id, date: { lte: new Date(`${day}T00:00:00Z`) } },
      orderBy: { date: 'desc' },
    });
    expect(isoDaysBetween(latest!.date.toISOString().slice(0, 10), day)).toBeLessThanOrEqual(1);

    // Cash gets tight about two months out, under the warning level.
    const { stats } = cashFlow;
    expect(stats.closingCents).toBeGreaterThan(TECHSTORE.lowBalanceThresholdCents);
    expect(stats.lowestCents).toBeLessThan(TECHSTORE.lowBalanceThresholdCents);
    expect(stats.lowestCents).toBeGreaterThan(0);
    expect(stats.lowestDate >= isoAddDays(day, 65)).toBe(true);
    expect(stats.belowThresholdDate! >= isoAddDays(day, 65)).toBe(true);
    expect(techstore.dipCents).toBeLessThan(1_500_000);
    // Two years of history that never runs the account dry.
    for (const point of cashFlow.balance.filter((p) => !p.projected)) {
      expect(point.balanceCents).toBeGreaterThan(0);
    }

    // Needs your attention: a payment due within three days, a budget passed, cash low ahead.
    const kinds = (await getAlerts(db, techstore.id, now)).alerts.map((a) => a.kind);
    expect(kinds).toEqual(expect.arrayContaining(['due-soon', 'over-budget', 'low-balance']));
    expect(kinds).not.toContain('payout-late');
    const budgets = await getBudgets(db, techstore.id, undefined, now);
    expect(budgets.lines.filter((l) => l.spentCents > l.limitCents).map((l) => l.category)).toEqual(
      ['Advertising'],
    );

    // To review: exactly the four the talk fixes.
    const items = await reviewBusiness(db, techstore.id, day.slice(0, 7));
    expect(items.map((i) => i.kind)).toEqual(['DUPLICATE', 'CATEGORY', 'UNUSUAL', 'NO_RECEIPT']);
    const noReceipt = items.find((i) => i.kind === 'NO_RECEIPT');
    expect(noReceipt && 'transaction' in noReceipt && noReceipt.transaction.amountCents).toBe(
      89_900,
    );

    // The accountant's clients: Rila Outdoor heading for trouble, Bloom near the VAT threshold.
    const accountant = await db.user.findUniqueOrThrow({
      where: { email: 'accountant@demo.example' },
    });
    expect(accountant.accountType).toBe('ACCOUNTANT');
    const clients = await clientOverviews(db, accountant.id, now);
    const bySlug = new Map(clients.map((c) => [c.business.slug, c]));
    expect([...bySlug.keys()].sort()).toEqual(['bloom-cosmetics', 'rila-outdoor', 'techstore']);
    for (const c of clients) expect(c.role).toBe('ACCOUNTANT');
    expect(bySlug.get('rila-outdoor')!.alerts.lowBalance).not.toBeNull();
    expect(bySlug.get('rila-outdoor')!.alerts.overBudget).toBe(1);
    expect(bySlug.get('bloom-cosmetics')!.alerts).toMatchObject({
      lowBalance: null,
      overBudget: 0,
    });
    expect(bySlug.get('bloom-cosmetics')!.alerts.vat).toMatchObject({ registered: false });
    expect(bySlug.get('techstore')!.alerts.vat).toMatchObject({ registered: true });
    for (const slug of ['rila-outdoor', 'bloom-cosmetics']) {
      expect(await reviewBusiness(db, bySlug.get(slug)!.business.id, day.slice(0, 7))).toEqual([]);
    }
  });

  it('puts the same books back on every run, after a rehearsal has changed them', async () => {
    const now = at('2026-12-14');
    await seedDatabase(db, config);
    const first = await resetDemoBooks(db, { now, accountantEmail: config.accountant!.email });
    const techstore = first.businesses[0]!.id;
    const before = await getCashFlow(db, techstore, now);

    // A rehearsal: a receipt saved, a budget raised by MAI.
    await db.transaction.create({
      data: {
        businessId: techstore,
        type: 'EXPENSE',
        amountCents: 1_250,
        description: 'Receipt from the stage',
        category: 'Office supplies',
        date: new Date('2026-12-14T00:00:00Z'),
      },
    });
    await db.budget.updateMany({
      where: { businessId: techstore },
      data: { limitCents: 50_000_00 },
    });

    const second = await resetDemoBooks(db, { now, accountantEmail: config.accountant!.email });
    expect(second).toEqual(first);
    expect(second.businesses.map((b) => b.id)).toEqual(first.businesses.map((b) => b.id));
    const after = await getCashFlow(db, techstore, now);
    expect(after.stats).toEqual(before.stats);
    expect(await db.transaction.count({ where: { description: 'Receipt from the stage' } })).toBe(
      0,
    );
    expect(
      await db.membership.count({ where: { user: { email: 'accountant@demo.example' } } }),
    ).toBe(3);
  });

  it('links no accountant when there is none', async () => {
    const summary = await resetDemoBooks(db, { now: at('2026-12-14') });
    expect(summary.accountantLinked).toBe(false);
    expect(await db.membership.count()).toBe(0);
    expect(summary.businesses).toHaveLength(3);
  });
});
