import {
  categoryKey,
  isoAddDays,
  REVIEW_KINDS,
  todayIn,
  type CategoryMethod,
  type ReviewKind,
} from '@montra/shared';
import type { Db } from '../../src/db';
import { reviewBusiness } from '../../src/modules/review/service';
import { toDbDate } from '../../src/modules/transactions/service';
import {
  balanceOn,
  budgetLimits,
  dipAmount,
  generateHistory,
  passedLimit,
  plantReviewItems,
  projection,
  thisMonthDay,
  type DemoEntry,
  type Profile,
} from './books';
import { TECHSTORE } from './techstore';

/*
 * `npm run db:demo`: puts the demo books back as the 10-minute presentation
 * expects them, dated from today. It replaces every transaction, import,
 * receipt, budget and forecast choice of TechStore and of the two demo
 * clients, so run it after each rehearsal and on the morning of the talk.
 * Accounts are `npm run db:seed`'s job; run that first.
 */

interface DemoBusiness {
  slug: string;
  name: string;
  industry: string;
  vatRegistered: boolean;
  lowBalanceThresholdCents: number;
  profile: Profile;
  /** Expense categories that get a monthly budget. */
  budgets: string[];
  /** A category whose budget this month's spending has passed. */
  overBudget?: string;
  /** Expense categories forecast as a share of revenue. */
  revenueShare: string[];
  /**
   * A known payment `days` ahead that takes the forecast's low point to
   * `targetCents`, with the balance no lower than `beforeCents` until then.
   */
  dip?: {
    days: number;
    description: string;
    category: string;
    beforeCents: number;
    targetCents: number;
  };
}

const ELECTRONICS_SEASON = [0.8, 0.74, 0.84, 0.88, 0.92, 0.9, 0.86, 0.9, 0.97, 1.02, 1.4, 1.58];

export const DEMO_BUSINESSES: DemoBusiness[] = [
  {
    slug: TECHSTORE.slug,
    name: TECHSTORE.name,
    industry: TECHSTORE.industry,
    vatRegistered: true,
    lowBalanceThresholdCents: TECHSTORE.lowBalanceThresholdCents,
    budgets: [
      'Inventory',
      'Advertising',
      'Shipping',
      'Payroll',
      'Rent',
      'Software',
      'Payment fees',
      'Utilities',
    ],
    overBudget: 'Advertising',
    revenueShare: ['Inventory', 'Advertising', 'Shipping', 'Payment fees'],
    // "If cash gets tight in February, you know it in December."
    dip: {
      days: 65,
      description: 'Kestrel Peripherals spring stock pre-order',
      category: 'Inventory',
      beforeCents: 700_000,
      targetCents: 360_000,
    },
    profile: {
      seed: 7,
      revenueEuros: 14_200,
      growth: 0.011,
      season: ELECTRONICS_SEASON,
      payouts: [
        {
          description: 'Shopify Payments payout',
          category: 'Online store',
          share: 0.45,
          spread: 0.28,
          weekdays: [1, 4],
        },
        {
          description: 'Econt cash on delivery',
          category: 'Online store',
          share: 0.2,
          spread: 0.25,
          weekdays: [2],
        },
        {
          description: 'eMAG marketplace payout',
          category: 'Marketplace',
          share: 0.22,
          spread: 0.22,
          weekdays: [3],
        },
      ],
      orders: {
        description: 'order',
        category: 'B2B orders',
        share: 0.13,
        spread: 0.45,
        days: [7, 17, 27],
        clients: ['Novatek Office', 'BrightDesk Coworking', 'Pixel School', 'Orbit Dental'],
      },
      stock: {
        category: 'Inventory',
        share: 0.37,
        suppliers: [
          'Nordic Components',
          'VoltLine Distribution',
          'Kestrel Peripherals',
          'Arcadia Mobile',
        ],
        issues: [
          [4, 0.4],
          [13, 0.35],
          [22, 0.25],
        ],
      },
      weekly: [
        {
          description: 'Meta Ads',
          category: 'Advertising',
          share: 0.072,
          spread: 0.18,
          weekday: 1,
        },
        {
          description: 'ParcelPoint courier invoice',
          category: 'Shipping',
          share: 0.058,
          spread: 0.15,
          weekday: 5,
        },
      ],
      monthly: [
        { day: 1, description: 'Warehouse rent', category: 'Rent', euros: 720, spread: 0 },
        { day: 1, description: 'Google Ads', category: 'Advertising', share: 0.0225, spread: 0.15 },
        {
          day: 15,
          description: 'Google Ads',
          category: 'Advertising',
          share: 0.0225,
          spread: 0.15,
        },
        { day: 25, description: 'Payroll', category: 'Payroll', euros: 3_400, spread: 0 },
        {
          day: 16,
          description: 'Internet and power',
          category: 'Utilities',
          euros: 110,
          spread: 0.15,
        },
        { day: 5, description: 'Shopify plan', category: 'Software', euros: 79, spread: 0 },
        { day: 8, description: 'Klaviyo', category: 'Software', euros: 60, spread: 0 },
        { day: 12, description: 'Google Workspace', category: 'Software', euros: 28, spread: 0 },
        { day: 20, description: 'Canva Pro', category: 'Software', euros: 12, spread: 0 },
      ],
      fees: {
        description: 'Shopify Payments fees',
        category: 'Payment fees',
        share: 0.019,
        spread: 0.05,
        day: 3,
      },
      vatShare: 0.034,
      openingEuros: 9_000,
      sweepAboveEuros: 12_000,
    },
  },
  {
    // The client heading for trouble: its quiet winter, and a deposit for the summer stock.
    slug: 'rila-outdoor',
    name: 'Rila Outdoor',
    industry: 'Outdoor and camping gear',
    vatRegistered: true,
    lowBalanceThresholdCents: 300_000,
    budgets: ['Inventory', 'Advertising', 'Shipping', 'Payroll', 'Rent'],
    overBudget: 'Advertising',
    revenueShare: ['Inventory', 'Advertising', 'Shipping'],
    dip: {
      days: 24,
      description: 'Alpina Gear summer collection deposit',
      category: 'Inventory',
      beforeCents: 380_000,
      targetCents: -90_000,
    },
    profile: {
      seed: 11,
      revenueEuros: 7_200,
      growth: 0.004,
      season: [0.7, 0.65, 0.8, 1.0, 1.15, 1.3, 1.35, 1.25, 1.0, 0.85, 0.9, 1.05],
      payouts: [
        {
          description: 'Stripe payout',
          category: 'Online store',
          share: 0.6,
          spread: 0.25,
          weekdays: [1, 4],
        },
        {
          description: 'Speedy cash on delivery',
          category: 'Online store',
          share: 0.4,
          spread: 0.3,
          weekdays: [2],
        },
      ],
      stock: {
        category: 'Inventory',
        share: 0.38,
        suppliers: ['Alpina Gear', 'Vertex Outdoor', 'Planina Supply'],
        issues: [
          [6, 0.6],
          [20, 0.4],
        ],
      },
      weekly: [
        { description: 'Meta Ads', category: 'Advertising', share: 0.09, spread: 0.2, weekday: 1 },
        {
          description: 'Courier invoice',
          category: 'Shipping',
          share: 0.06,
          spread: 0.15,
          weekday: 5,
        },
      ],
      monthly: [
        { day: 1, description: 'Shop rent, Bansko', category: 'Rent', euros: 650, spread: 0 },
        { day: 25, description: 'Payroll', category: 'Payroll', euros: 1_800, spread: 0 },
        { day: 6, description: 'WooCommerce hosting', category: 'Software', euros: 45, spread: 0 },
        { day: 16, description: 'Electricity', category: 'Utilities', euros: 140, spread: 0.2 },
      ],
      vatShare: 0.03,
      openingEuros: 4_000,
      sweepAboveEuros: 6_000,
    },
  },
  {
    // The healthy client, not registered for VAT and nearing the threshold.
    slug: 'bloom-cosmetics',
    name: 'Bloom Cosmetics',
    industry: 'Handmade cosmetics',
    vatRegistered: false,
    lowBalanceThresholdCents: 200_000,
    budgets: ['Ingredients', 'Advertising', 'Shipping', 'Rent'],
    revenueShare: ['Ingredients', 'Shipping'],
    profile: {
      seed: 23,
      revenueEuros: 3_550,
      growth: 0.006,
      season: [0.85, 0.95, 1.05, 0.95, 1.0, 0.9, 0.85, 0.85, 0.95, 1.0, 1.15, 1.5],
      payouts: [
        {
          description: 'Stripe payout',
          category: 'Online store',
          share: 0.5,
          spread: 0.25,
          weekdays: [1, 4],
        },
        {
          description: 'Econt cash on delivery',
          category: 'Online store',
          share: 0.4,
          spread: 0.3,
          weekdays: [3],
        },
        { description: 'Etsy payout', category: 'Etsy', share: 0.1, spread: 0.3, weekdays: [5] },
      ],
      stock: {
        category: 'Ingredients',
        share: 0.3,
        suppliers: ['Rose Oil Kazanlak', 'Natura Pack', 'Bio Base'],
        issues: [
          [6, 0.6],
          [20, 0.4],
        ],
      },
      weekly: [
        {
          description: 'Courier invoice',
          category: 'Shipping',
          share: 0.05,
          spread: 0.15,
          weekday: 5,
        },
      ],
      monthly: [
        { day: 10, description: 'Meta Ads', category: 'Advertising', share: 0.06, spread: 0.2 },
        { day: 1, description: 'Studio rent', category: 'Rent', euros: 450, spread: 0 },
        { day: 5, description: 'Shopify plan', category: 'Software', euros: 39, spread: 0 },
        { day: 16, description: 'Electricity', category: 'Utilities', euros: 70, spread: 0.2 },
      ],
      openingEuros: 3_000,
      sweepAboveEuros: 7_000,
    },
  },
];

export interface DemoSummary {
  today: string;
  businesses: {
    slug: string;
    id: string;
    transactions: number;
    balanceCents: number;
    dipCents: number | null;
  }[];
  accountantLinked: boolean;
}

/** Puts back the demo businesses' books for `now`; `accountantEmail` is linked to the clients. */
export async function resetDemoBooks(
  db: Db,
  options: { now?: Date; accountantEmail?: string } = {},
): Promise<DemoSummary> {
  const today = todayIn(TECHSTORE.timezone, options.now ?? new Date());
  const yesterday = isoAddDays(today, -1);
  const owner = await db.membership.findFirst({
    where: { business: { slug: TECHSTORE.slug }, role: 'OWNER' },
    select: { userId: true },
  });
  const accountant = options.accountantEmail
    ? await db.user.findUnique({
        where: { email: options.accountantEmail.trim().toLowerCase() },
        select: { id: true },
      })
    : null;

  // The reset deletes books, so a client slug someone else's business took
  // first (onboarding gives out plain slugs) is refused before anything is
  // written: its members may be only the demo accountant and TechStore's team.
  const team = new Set(
    (
      await db.membership.findMany({
        where: { business: { slug: TECHSTORE.slug } },
        select: { userId: true },
      })
    ).map((m) => m.userId),
  );
  if (accountant) team.add(accountant.id);
  const taken = await db.business.findMany({
    where: {
      slug: { in: DEMO_BUSINESSES.map((b) => b.slug).filter((slug) => slug !== TECHSTORE.slug) },
      memberships: { some: { userId: { notIn: [...team] } } },
    },
    select: { slug: true },
  });
  if (taken.length > 0) {
    throw new Error(
      `Not resetting: ${taken.map((b) => b.slug).join(', ')} belongs to someone outside the demo accounts.`,
    );
  }

  const summary: DemoSummary = { today, businesses: [], accountantLinked: accountant !== null };
  for (const demo of DEMO_BUSINESSES) {
    const details = {
      name: demo.name,
      industry: demo.industry,
      currency: 'EUR',
      timezone: TECHSTORE.timezone,
      vatRegistered: demo.vatRegistered,
      vatOpeningYear: null,
      vatOpeningCents: null,
      lowBalanceThresholdCents: demo.lowBalanceThresholdCents,
    };
    const business = await db.business.upsert({
      where: { slug: demo.slug },
      update: details,
      create: { slug: demo.slug, ...details },
      select: { id: true },
    });
    const businessId = business.id;
    const isTechStore = demo.slug === TECHSTORE.slug;
    // The owner keeps TechStore's books; the accountant keeps the clients'.
    const author = isTechStore ? (owner?.userId ?? null) : (accountant?.id ?? null);

    if (accountant) {
      await db.membership.upsert({
        where: { userId_businessId: { userId: accountant.id, businessId } },
        update: {},
        create: { userId: accountant.id, businessId, role: 'ACCOUNTANT' },
      });
    }

    const history = generateHistory(demo.profile, today);
    const planted = isTechStore ? plantReviewItems(history, today) : null;
    const entries: DemoEntry[] = [...history, ...(planted?.entries ?? [])];
    if (!isTechStore && demo.overBudget) {
      // A campaign this month that takes the category past its budget.
      entries.push({
        date: today.slice(8, 10) === '01' ? today : yesterday,
        type: 'EXPENSE',
        amountCents: 21_000,
        description: 'Meta Ads winter campaign',
        category: demo.overBudget,
        transfer: false,
      });
    }

    const settingsFor = (books: DemoEntry[]) => ({
      balanceCents: balanceOn(demo.profile, books, yesterday),
      balanceDate: yesterday,
      lowBalanceThresholdCents: demo.lowBalanceThresholdCents,
    });
    const methods: CategoryMethod[] = demo.revenueShare.map((category) => ({
      type: 'EXPENSE',
      category,
      method: 'revenueShare',
      value: null,
    }));
    let settings = settingsFor(entries);
    let dipCents: number | null = null;
    if (demo.dip) {
      // Money moved to or from savings this month sets how low cash runs
      // before the known payment; the payment's size sets how low after it.
      const points = projection(entries, today, settings, methods);
      const shift =
        Math.round((demo.dip.beforeCents - Math.min(...points.slice(0, demo.dip.days))) / 10_000) *
        10_000;
      if (shift !== 0) {
        entries.push({
          date: thisMonthDay(today, 7),
          type: shift > 0 ? 'INCOME' : 'EXPENSE',
          amountCents: Math.abs(shift),
          description: shift > 0 ? 'Transfer from savings account' : 'Transfer to savings account',
          category: 'Transfer',
          transfer: true,
        });
        settings = settingsFor(entries);
      }
      dipCents = dipAmount(
        entries,
        today,
        settings,
        methods,
        demo.dip.days,
        demo.dip.targetCents,
        300_000,
      );
      entries.push({
        date: isoAddDays(today, demo.dip.days),
        type: 'EXPENSE',
        amountCents: dipCents,
        description: demo.dip.description,
        category: demo.dip.category,
        transfer: false,
      });
    }

    const limits = budgetLimits(entries, today, demo.budgets).map((l) =>
      l.category === demo.overBudget
        ? { ...l, limitCents: passedLimit(entries, today, l.category) }
        : l,
    );

    await db.$transaction(
      async (tx) => {
        // Receipts kept with transactions go with them; the rest are removed too.
        await tx.transaction.deleteMany({ where: { businessId } });
        await tx.receipt.deleteMany({ where: { businessId } });
        await tx.importBatch.deleteMany({ where: { businessId } });
        await tx.budget.deleteMany({ where: { businessId } });
        await tx.categoryForecast.deleteMany({ where: { businessId } });
        await tx.categoryRule.deleteMany({ where: { businessId } });
        await tx.vatCategory.deleteMany({ where: { businessId } });
        // Alerts already pushed about these books are told again for the new ones.
        await tx.pushSent.deleteMany({ where: { key: { contains: businessId } } });

        await tx.business.update({
          where: { id: businessId },
          data: { cashBalanceCents: settings.balanceCents, cashBalanceDate: toDbDate(yesterday) },
        });
        await tx.transaction.createMany({
          data: entries.map((e) => ({
            businessId,
            type: e.type,
            amountCents: e.amountCents,
            description: e.description,
            category: e.category,
            date: toDbDate(e.date),
            isTransfer: e.transfer,
            createdById: author,
          })),
        });
        await tx.budget.createMany({
          data: limits.map((l) => ({ businessId, categoryKey: categoryKey(l.category), ...l })),
        });
        await tx.categoryForecast.createMany({
          data: methods.map((m) => ({
            businessId,
            type: m.type,
            categoryKey: categoryKey(m.category),
            category: m.category,
            method: 'REVENUE_SHARE' as const,
            value: null,
          })),
        });
      },
      { timeout: 60_000 },
    );

    // "To review" shows only the planted four: anything else it would ask
    // about this month is marked as already checked, as an accountant would have.
    // Each planted row is asked about only what it is planted for: cleared on
    // stage with "Looks right", it must not come back as something else (the
    // freight bill is also large, with no receipt).
    if (planted) {
      const intended: Record<keyof typeof planted.review, ReviewKind> = {
        duplicate: 'DUPLICATE',
        category: 'CATEGORY',
        unusual: 'UNUSUAL',
        noReceipt: 'NO_RECEIPT',
      };
      const rows = await db.transaction.findMany({
        where: { businessId, description: { in: Object.values(planted.review) } },
        select: { id: true, description: true },
      });
      await db.reviewCheck.createMany({
        data: rows.flatMap((row) => {
          const own = (Object.keys(planted.review) as (keyof typeof planted.review)[]).find(
            (key) => planted.review[key] === row.description,
          )!;
          return REVIEW_KINDS.filter((kind) => kind !== intended[own]).map((kind) => ({
            businessId,
            transactionId: row.id,
            kind,
            checkedById: accountant?.id ?? author,
          }));
        }),
      });
    }

    // A row checked for one thing can still be asked about the next, so this
    // goes on until only the planted ones are left.
    const plantedDescriptions = new Set(planted ? Object.values(planted.review) : []);
    for (let round = 0; round < 6; round++) {
      const items = await reviewBusiness(db, businessId, today.slice(0, 7));
      const checks = items
        .map((item) => ({
          kind: item.kind,
          rows: 'transactions' in item ? item.transactions : [item.transaction],
        }))
        .filter(({ rows }) => !rows.some((t) => plantedDescriptions.has(t.description)))
        .flatMap(({ kind, rows }) =>
          rows.map((t) => ({
            businessId,
            transactionId: t.id,
            kind,
            checkedById: accountant?.id ?? author,
          })),
        );
      if (checks.length === 0) break;
      await db.reviewCheck.createMany({ data: checks, skipDuplicates: true });
    }

    summary.businesses.push({
      slug: demo.slug,
      id: businessId,
      transactions: entries.length,
      balanceCents: settings.balanceCents,
      dipCents,
    });
  }
  return summary;
}
