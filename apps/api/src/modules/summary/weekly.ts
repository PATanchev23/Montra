import type { Db } from '../../db';
import type { Mailer } from '../../lib/email';
import { getAlerts, getCashFlow } from '../finance/service';
import { weeklySummaryEmail, type BusinessWeek } from './summaryEmail';

/*
 * Monday's summary: for everyone who switched it on (with a confirmed email),
 * each business they can open, with last week's money in and out, the balance
 * today, what is due in the next seven days and anything that needs looking
 * at. The figures come from the same services as the pages.
 */

const DAY_MS = 86_400_000;
/** The most businesses one email lists; the rest are a click away. */
const MAX_BUSINESSES = 10;
const UPCOMING_DAYS = 7;
const MAX_UPCOMING = 5;
/** Resend's free plan takes two emails a second. */
const SEND_GAP_MS = 600;
/** After an outage, late runs are skipped: a Monday summary on Thursday helps nobody. */
const STALE_AFTER_MS = 12 * 3_600_000;

const addDays = (isoDate: string, days: number) =>
  new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
const asDbDate = (isoDate: string) => new Date(`${isoDate}T00:00:00Z`);

/** Last Monday to Sunday, before the week `today` is in. */
export function lastWeek(today: string): { from: string; to: string } {
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay() || 7; // Monday 1 … Sunday 7
  const from = addDays(today, -(weekday - 1) - 7);
  return { from, to: addDays(from, 6) };
}

/** One business's week, in its own time zone. */
export async function businessWeek(
  db: Db,
  business: { id: string; name: string; currency: string },
  now: Date,
): Promise<BusinessWeek> {
  const [cashFlow, { alerts }] = await Promise.all([
    getCashFlow(db, business.id, now),
    getAlerts(db, business.id, now),
  ]);
  const week = lastWeek(cashFlow.today);
  const sums = await db.transaction.groupBy({
    by: ['type'],
    where: {
      businessId: business.id,
      isTransfer: false,
      date: { gte: asDbDate(week.from), lte: asDbDate(week.to) },
    },
    _sum: { amountCents: true },
  });
  const sum = (type: 'INCOME' | 'EXPENSE') =>
    sums.find((s) => s.type === type)?._sum.amountCents ?? 0;
  const horizon = addDays(cashFlow.today, UPCOMING_DAYS);
  const low = alerts.find((a) => a.kind === 'low-balance');
  const over = alerts.find((a) => a.kind === 'over-budget');

  return {
    name: business.name,
    currency: cashFlow.currency,
    week: { ...week, inCents: sum('INCOME'), outCents: sum('EXPENSE') },
    balanceCents: cashFlow.stats.closingCents,
    hasTransactions: cashFlow.transactionCount > 0,
    upcoming: cashFlow.upcoming
      .filter((u) => u.dueDate <= horizon)
      .slice(0, MAX_UPCOMING)
      .map((u) => ({
        date: u.dueDate,
        description: u.description,
        type: u.type,
        amountCents: u.amountCents,
      })),
    lowBalance: low?.kind === 'low-balance' ? { cents: low.balanceCents, date: low.date } : null,
    overBudget: over?.kind === 'over-budget' ? over.category : null,
  };
}

export interface SummaryRun {
  sent: number;
  failed: number;
  /** Turned on, but no business to tell about. */
  skipped: number;
}

/**
 * Sends this week's summaries. Safe to run twice for the same occurrence:
 * each email carries a key, so a second delivery sends nothing new.
 */
export async function sendWeeklySummaries(
  db: Db,
  mailer: Mailer,
  {
    webAppUrl,
    scheduledAt,
    now = new Date(),
    log = () => {},
    wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
  }: {
    webAppUrl: string;
    scheduledAt: Date;
    now?: Date;
    log?: (message: string, details: Record<string, unknown>) => void;
    wait?: (ms: number) => Promise<unknown>;
  },
): Promise<SummaryRun> {
  const run: SummaryRun = { sent: 0, failed: 0, skipped: 0 };
  if (now.getTime() - scheduledAt.getTime() > STALE_AFTER_MS) {
    log('weekly summary skipped: the run is late', { scheduledAt: scheduledAt.toISOString() });
    return run;
  }
  const occurrence = scheduledAt.toISOString().slice(0, 10);
  const users = await db.user.findMany({
    where: { weeklySummary: true, emailVerifiedAt: { not: null } },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      email: true,
      name: true,
      emailLanguage: true,
      memberships: {
        orderBy: { createdAt: 'asc' },
        take: MAX_BUSINESSES,
        select: { business: { select: { id: true, name: true, currency: true } } },
      },
    },
  });

  for (const user of users) {
    if (user.memberships.length === 0) {
      run.skipped += 1;
      continue;
    }
    try {
      const businesses = [];
      for (const { business } of user.memberships) {
        businesses.push(await businessWeek(db, business, now));
      }
      await mailer({
        ...weeklySummaryEmail({
          to: user.email,
          name: user.name,
          businesses,
          link: webAppUrl,
          settingsLink: `${webAppUrl}/settings#notifications`,
          language: user.emailLanguage === 'bg' ? 'bg' : 'en',
        }),
        idempotencyKey: `weekly-summary/${user.id}/${occurrence}`,
      });
      run.sent += 1;
    } catch (error) {
      run.failed += 1;
      log('weekly summary not sent', {
        userId: user.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    await wait(SEND_GAP_MS);
  }
  return run;
}
