import { currencySchema, type ClientOverview } from '@montra/shared';
import type { Db } from '../../db';
import { getBudgets, getCashFlow } from '../finance/service';

/*
 * Every business an account can open, at a glance: what an accountant sees
 * first, to know which client needs them. The figures come from the same
 * services as the pages, so they always agree with them.
 */

async function overview(
  db: Db,
  membership: {
    role: ClientOverview['role'];
    business: { id: string; slug: string; name: string; currency: string; timezone: string };
  },
  now: Date,
): Promise<ClientOverview> {
  const businessId = membership.business.id;
  const [cashFlow, budgets, latest] = await Promise.all([
    getCashFlow(db, businessId, now),
    getBudgets(db, businessId, undefined, now),
    db.transaction.findFirst({
      where: { businessId },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      select: {
        createdAt: true,
        updatedAt: true,
        createdBy: { select: { name: true } },
        updatedBy: { select: { name: true } },
      },
    }),
  ]);
  const thisMonth = cashFlow.months.find(
    (m) => m.month === cashFlow.today.slice(0, 7) && !m.projected,
  );
  const threshold = cashFlow.settings.lowBalanceThresholdCents ?? 0;
  // An edit records its editor. A record's two timestamps can differ by a few
  // milliseconds when it is created, so time alone counts only when well apart.
  const edited =
    latest !== null &&
    (latest.updatedBy !== null || latest.updatedAt.getTime() - latest.createdAt.getTime() > 2_000);

  return {
    business: {
      ...membership.business,
      currency: currencySchema.parse(membership.business.currency),
    },
    role: membership.role,
    balanceCents: cashFlow.stats.closingCents,
    monthIncomeCents: thisMonth?.incomeCents ?? 0,
    monthExpenseCents: thisMonth?.expenseCents ?? 0,
    transactionCount: cashFlow.transactionCount,
    lastActivity: latest
      ? {
          at: (edited ? latest.updatedAt : latest.createdAt).toISOString(),
          by: (edited ? (latest.updatedBy ?? latest.createdBy) : latest.createdBy)?.name ?? null,
          kind: edited ? 'EDITED' : 'ADDED',
        }
      : null,
    alerts: {
      lowBalance:
        cashFlow.transactionCount > 0 && cashFlow.stats.lowestCents < threshold
          ? { cents: cashFlow.stats.lowestCents, date: cashFlow.stats.lowestDate }
          : null,
      overBudget: budgets.lines.filter((l) => l.spentCents > l.limitCents).length,
      vat: cashFlow.vatRegistered
        ? { registered: true, level: null, percent: null, forecastDate: null, deadlineDate: null }
        : cashFlow.vat && {
            registered: false,
            level: cashFlow.vat.level,
            percent: cashFlow.vat.percent,
            forecastDate: cashFlow.vat.forecastDate,
            deadlineDate: cashFlow.vat.deadlineDate,
          },
    },
  };
}

/** The account's businesses, in the order they joined them, each at a glance. */
export async function clientOverviews(
  db: Db,
  userId: string,
  now = new Date(),
): Promise<ClientOverview[]> {
  const memberships = await db.membership.findMany({
    where: { userId },
    orderBy: { createdAt: 'asc' },
    select: {
      role: true,
      business: { select: { id: true, slug: true, name: true, currency: true, timezone: true } },
    },
  });
  return Promise.all(memberships.map((m) => overview(db, m, now)));
}
