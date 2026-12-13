import {
  budgetStanding,
  categoryKey,
  type BudgetLine,
  type PayoutSeries,
  type UpcomingPayment,
  type VatLevel,
  type VatThreshold,
} from '@montra/shared';
import type { Db } from '../../db';
import type { PushMessage, PushSender } from '../../lib/push';
import { getWatchlist } from '../finance/service';

/*
 * Push notifications to the phone app, about:
 * - a budget close to its limit this month (90% spent), and one gone over it,
 *   each once per category and month;
 * - a payment going out in the next three days, once per payment;
 * - the balance forecast to drop under the warning level: once for the first
 *   day it does, and again only when that day moves earlier;
 * - a payout (card processor, marketplace, courier) late on its rhythm, once
 *   for each one expected;
 * - the VAT registration threshold: 70% and 90% of it used, once a year each;
 *   forecast to be passed, maybe passed already, and passed (with the 7-day
 *   deadline), each again only when its day comes earlier than told before.
 * They are sent the moment a change on the website (a transaction added,
 * edited or imported, a budget changed) brings one about (notifyBusiness),
 * and each morning for payments that have come within three days
 * (sendPushAlerts). Each is told once (PushSent), in the phone's language.
 */

/** The Android channel the app creates; its name is what Settings shows. */
export const ALERTS_CHANNEL = 'alerts';
const DUE_SOON_DAYS = 3;
/** The largest payments only, so a busy week is not a stream of notifications. */
const MAX_PAYMENTS = 3;
const MAX_BUSINESSES = 10;
/** After an outage, a morning run is skipped rather than sent at night. */
const STALE_AFTER_MS = 6 * 3_600_000;
/** How long a notice is remembered as told. */
const FORGET_AFTER_MS = 120 * 86_400_000;
const DAY_MS = 86_400_000;

type Language = 'en' | 'bg';

const copy = {
  en: {
    locale: 'en-GB',
    due: (description: string) => `${description} is due soon`,
    dueBody: (amount: string, day: string) => `${amount} expected to go out on ${day}`,
    overBudget: (category: string) => `${category} is over budget`,
    nearBudget: (category: string) => `${category} is close to its budget`,
    overBudgetBody: (spent: string, limit: string) => `${spent} spent of ${limit} this month`,
    lowBalance: 'Cash is heading below your warning level',
    lowBalanceBody: (balance: string, day: string, threshold: string) =>
      `${balance} on ${day}, under the ${threshold} you set`,
    sooner: 'Cash runs low sooner than expected',
    soonerBody: (day: string, days: number, before: string, balance: string) =>
      `Now ${day}, ${days === 1 ? '1 day' : `${days} days`} earlier than ${before}: ${balance}`,
    payoutLate: (name: string) => `${name} payout is late`,
    payoutLateBody: (day: string, amount: string) => `Expected ${day}, usually about ${amount}`,
    vatNear: (pct: string) => `You’ve used ${pct}% of the VAT threshold`,
    vatNearBody: (counted: string, threshold: string) => `${counted} of ${threshold} this year`,
    vatForecast: (day: string) => `You may pass the VAT threshold on ${day}`,
    vatForecastBody: 'At this pace. Talk to your accountant about registering.',
    vatMaybe: 'You may already be over the VAT threshold',
    vatMaybeBody: (day: string) => `Your books run to ${day}. Import your latest statement.`,
    vatCrossed: (day: string) => `You passed the VAT threshold on ${day}`,
    vatCrossedBefore: 'You passed the VAT threshold',
    vatDue: (day: string) => `Registration is due by ${day}.`,
    vatOverdue: (day: string) =>
      `The registration deadline was ${day}. Contact your accountant now.`,
    vatBeforeRecords: 'Before your records start. Contact your accountant now.',
    vatEarlier: 'Earlier than we told you before.',
  },
  bg: {
    locale: 'bg-BG',
    due: (description: string) => `Скоро предстои: ${description}`,
    dueBody: (amount: string, day: string) => `Очаква се плащане от ${amount} на ${day}`,
    overBudget: (category: string) => `${category} е над бюджета`,
    nearBudget: (category: string) => `${category} е близо до бюджета`,
    overBudgetBody: (spent: string, limit: string) => `Изхарчени ${spent} от ${limit} този месец`,
    lowBalance: 'Наличността отива под нивото за предупреждение',
    lowBalanceBody: (balance: string, day: string, threshold: string) =>
      `${balance} на ${day}, под зададените ${threshold}`,
    sooner: 'Наличността намалява по-рано от очакваното',
    soonerBody: (day: string, days: number, before: string, balance: string) =>
      `Вече ${day}, с ${days === 1 ? '1 ден' : `${days} дни`} по-рано от ${before}: ${balance}`,
    payoutLate: (name: string) => `Преводът от ${name} закъснява`,
    payoutLateBody: (day: string, amount: string) =>
      `Очакваше се на ${day}, обикновено около ${amount}`,
    vatNear: (pct: string) => `Използвахте ${pct}% от прага за регистрация по ДДС`,
    vatNearBody: (counted: string, threshold: string) => `${counted} от ${threshold} тази година`,
    vatForecast: (day: string) => `Може да надхвърлите прага по ДДС на ${day}`,
    vatForecastBody: 'При това темпо. Говорете със счетоводителя си за регистрация.',
    vatMaybe: 'Може вече да сте над прага по ДДС',
    vatMaybeBody: (day: string) =>
      `Данните ви са до ${day}. Импортирайте последното си извлечение.`,
    vatCrossed: (day: string) => `Надхвърлихте прага по ДДС на ${day}`,
    vatCrossedBefore: 'Надхвърлихте прага по ДДС',
    vatDue: (day: string) => `Регистрацията е до ${day}.`,
    vatOverdue: (day: string) =>
      `Срокът за регистрация беше ${day}. Свържете се със счетоводителя си веднага.`,
    vatBeforeRecords:
      'Преди началото на данните ви в Montra. Свържете се със счетоводителя си веднага.',
    vatEarlier: 'По-рано, отколкото ви казахме.',
  },
} satisfies Record<Language, unknown>;

/** Something worth a notification, with the key that makes it the same tomorrow. */
export type Notice =
  | {
      kind: 'over-budget' | 'near-budget';
      key: string;
      category: string;
      spentCents: number;
      limitCents: number;
    }
  | {
      kind: 'payment-due';
      key: string;
      description: string;
      dueDate: string;
      amountCents: number;
    }
  | {
      kind: 'low-balance';
      key: string;
      date: string;
      balanceCents: number;
      thresholdCents: number;
      /** The day told before, when this one is earlier. */
      before?: string;
    }
  | {
      kind: 'payout-late';
      key: string;
      name: string;
      expectedDate: string;
      amountCents: number;
    }
  | {
      kind: 'vat-threshold';
      key: string;
      level: Exclude<VatLevel, 'none'>;
      year: number;
      countedCents: number;
      thresholdCents: number;
      asOf: string;
      /** The forecast day (forecast, maybe-crossed) or the day crossed; null before the records. */
      date: string | null;
      deadlineDate: string | null;
      deadlinePassed: boolean;
      /** The day told before, when this one is earlier. */
      before?: string;
    };

/** Low-balance notices of a business share this start; the day follows it. */
const lowKey = (businessId: string) => `low:${businessId}:`;
/** Dated VAT notices of one level and year share this start; the day follows it. */
const vatKey = (businessId: string, year: number, level: VatLevel) =>
  `vat:${businessId}:${year}:${level}`;

function vatNotice(businessId: string, vat: VatThreshold, today: string): Notice | null {
  if (vat.level === 'none') return null;
  const base = {
    kind: 'vat-threshold' as const,
    level: vat.level,
    year: vat.year,
    countedCents: vat.countedCents,
    thresholdCents: vat.thresholdCents,
    asOf: vat.asOf,
    deadlineDate: vat.deadlineDate,
    deadlinePassed: vat.deadlineDate !== null && vat.deadlineDate < today,
  };
  const prefix = vatKey(businessId, vat.year, vat.level);
  if (vat.level === '70' || vat.level === '90') return { ...base, key: prefix, date: null };
  const date = vat.level === 'crossed' ? vat.crossedDate : vat.forecastDate;
  return { ...base, key: `${prefix}:${date ?? 'before'}`, date };
}

const addDays = (isoDate: string, days: number) =>
  new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/**
 * This month's budgets passed or close to their limits, and the largest
 * payments due in the next three days. Close and over have their own keys, so
 * a budget told it is close is told again when it goes over.
 */
export function noticesFrom(
  businessId: string,
  watch: {
    today: string;
    lines: BudgetLine[];
    upcoming: UpcomingPayment[];
    payouts?: PayoutSeries[];
    lowBalance?: { date: string; balanceCents: number; thresholdCents: number } | null;
    vat?: VatThreshold | null;
  },
): Notice[] {
  const month = watch.today.slice(0, 7);
  const budgets = (standing: 'over' | 'near') =>
    watch.lines
      .filter((l) => budgetStanding(l) === standing)
      .map((l): Notice => ({
        kind: standing === 'over' ? 'over-budget' : 'near-budget',
        key: `${standing}:${businessId}:${month}:${categoryKey(l.category)}`,
        category: l.category,
        spentCents: l.spentCents,
        limitCents: l.limitCents,
      }));
  const told = [...budgets('over'), ...budgets('near')];
  const horizon = addDays(watch.today, DUE_SOON_DAYS);
  const due = watch.upcoming
    .filter((p) => p.type === 'EXPENSE' && p.dueDate >= watch.today && p.dueDate <= horizon)
    .sort((a, b) => b.amountCents - a.amountCents)
    .slice(0, MAX_PAYMENTS)
    .map((p): Notice => ({
      kind: 'payment-due',
      key: `due:${businessId}:${p.dueDate}:${p.description}`,
      description: p.description,
      dueDate: p.dueDate,
      amountCents: p.amountCents,
    }));
  const low: Notice[] = watch.lowBalance
    ? [
        {
          kind: 'low-balance',
          key: `${lowKey(businessId)}${watch.lowBalance.date}`,
          ...watch.lowBalance,
        },
      ]
    : [];
  const late = (watch.payouts ?? [])
    .filter((p) => p.late)
    .map((p): Notice => ({
      kind: 'payout-late',
      key: `payout:${businessId}:${p.provider}:${p.expectedDate}`,
      name: p.name,
      expectedDate: p.expectedDate,
      amountCents: p.amountCents,
    }));
  const vat = watch.vat ? vatNotice(businessId, watch.vat, watch.today) : null;
  return [...told, ...due, ...low, ...late, ...(vat ? [vat] : [])];
}

interface Business {
  id: string;
  name: string;
  currency: string;
}

/** One notice in words, for one phone. `named` adds the business when there are several. */
export function noticeMessage(
  notice: Notice,
  business: Business,
  { token, language, named }: { token: string; language: Language; named: boolean },
): PushMessage {
  const t = copy[language];
  const money = (cents: number) =>
    new Intl.NumberFormat(t.locale, {
      style: 'currency',
      currency: business.currency,
      maximumFractionDigits: 0,
    }).format(cents / 100);
  const day = (iso: string) =>
    new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
      new Date(`${iso}T00:00:00Z`),
    );
  const said = (() => {
    switch (notice.kind) {
      case 'over-budget':
      case 'near-budget':
        return {
          title:
            notice.kind === 'over-budget'
              ? t.overBudget(notice.category)
              : t.nearBudget(notice.category),
          body: t.overBudgetBody(money(notice.spentCents), money(notice.limitCents)),
          screen: 'budgets',
        };
      case 'payment-due':
        return {
          title: t.due(notice.description),
          body: t.dueBody(money(notice.amountCents), day(notice.dueDate)),
          screen: 'cashflow',
        };
      case 'low-balance':
        return notice.before
          ? {
              title: t.sooner,
              body: t.soonerBody(
                day(notice.date),
                Math.round((Date.parse(notice.before) - Date.parse(notice.date)) / DAY_MS),
                day(notice.before),
                money(notice.balanceCents),
              ),
              screen: 'cashflow',
            }
          : {
              title: t.lowBalance,
              body: t.lowBalanceBody(
                money(notice.balanceCents),
                day(notice.date),
                money(notice.thresholdCents),
              ),
              screen: 'cashflow',
            };
      case 'payout-late':
        return {
          title: t.payoutLate(notice.name),
          body: t.payoutLateBody(day(notice.expectedDate), money(notice.amountCents)),
          screen: 'cashflow',
        };
      case 'vat-threshold': {
        const said = vatWords(notice, t, money, day);
        return {
          title: said.title,
          body: notice.before ? `${t.vatEarlier} ${said.body}` : said.body,
          screen: 'cashflow',
        };
      }
    }
  })();
  return {
    to: token,
    title: said.title,
    body: named ? `${said.body} · ${business.name}` : said.body,
    data: { businessId: business.id, screen: said.screen },
    sound: 'default',
    channelId: ALERTS_CHANNEL,
    priority: 'high',
  };
}

function vatWords(
  notice: Extract<Notice, { kind: 'vat-threshold' }>,
  t: (typeof copy)[Language],
  money: (cents: number) => string,
  day: (iso: string) => string,
): { title: string; body: string } {
  switch (notice.level) {
    case '70':
    case '90':
      return {
        title: t.vatNear(notice.level),
        body: t.vatNearBody(money(notice.countedCents), money(notice.thresholdCents)),
      };
    case 'forecast':
      return { title: t.vatForecast(day(notice.date!)), body: t.vatForecastBody };
    case 'maybe-crossed':
      return { title: t.vatMaybe, body: t.vatMaybeBody(day(notice.asOf)) };
    case 'crossed':
      if (notice.date === null || notice.deadlineDate === null) {
        return { title: t.vatCrossedBefore, body: t.vatBeforeRecords };
      }
      return {
        title: t.vatCrossed(day(notice.date)),
        body: notice.deadlinePassed
          ? t.vatOverdue(day(notice.deadlineDate))
          : t.vatDue(day(notice.deadlineDate)),
      };
  }
}

/**
 * A dated notice is news only the first time, or when its day comes earlier
 * than told before; then it says so. Low balance counts only the days told
 * that are still ahead (one passed is history); a VAT crossing or forecast
 * counts every day told for its level and year, since those days may be past.
 * Other notices pass as they are. Null: not worth telling.
 */
async function datedNews(
  db: Db,
  userId: string,
  businessId: string,
  notice: Notice,
  now: Date,
): Promise<Notice | null> {
  let prefix: string;
  let date: string;
  if (notice.kind === 'low-balance') {
    prefix = lowKey(businessId);
    date = notice.date;
  } else if (
    notice.kind === 'vat-threshold' &&
    notice.date !== null &&
    notice.key !== vatKey(businessId, notice.year, notice.level)
  ) {
    prefix = `${vatKey(businessId, notice.year, notice.level)}:`;
    date = notice.date;
  } else {
    return notice;
  }
  const told = await db.pushSent.findMany({
    where: { userId, key: { startsWith: prefix } },
    select: { key: true },
  });
  const today = now.toISOString().slice(0, 10);
  const days = told
    .map((t) => t.key.slice(prefix.length))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && (notice.kind !== 'low-balance' || d >= today));
  if (days.length === 0) return notice;
  const soonest = days.sort()[0]!;
  return date < soonest ? { ...notice, before: soonest } : null;
}

export interface PushRun {
  /** Notifications the push service accepted. */
  sent: number;
  failed: number;
  /** Phones dropped because the app is gone or its notifications refused. */
  removed: number;
}

interface Recipient {
  id: string;
  devices: { token: string; language: string }[];
  businesses: Business[];
  named: boolean;
}
type Log = (message: string, details: Record<string, unknown>) => void;

/**
 * Tells each recipient what is new about their businesses. Safe to run twice
 * at once: a notice is claimed (PushSent) before it is sent, and given back
 * only when no phone got it, so the next change or morning tries again.
 */
async function tell(
  db: Db,
  send: PushSender,
  recipients: Recipient[],
  now: Date,
  log: Log,
): Promise<PushRun> {
  const run: PushRun = { sent: 0, failed: 0, removed: 0 };
  // People in the same business share its notices: work them out once.
  const watched = new Map<string, Promise<Notice[]>>();
  const noticesOf = (businessId: string) => {
    let notices = watched.get(businessId);
    if (!notices) {
      notices = getWatchlist(db, businessId, now).then((w) => noticesFrom(businessId, w));
      watched.set(businessId, notices);
    }
    return notices;
  };

  for (const user of recipients) {
    const claimed: { key: string; messages: PushMessage[] }[] = [];
    try {
      for (const business of user.businesses) {
        for (const found of await noticesOf(business.id)) {
          const notice = await datedNews(db, user.id, business.id, found, now);
          if (!notice) continue;
          const { count } = await db.pushSent.createMany({
            data: [{ userId: user.id, key: notice.key }],
            skipDuplicates: true,
          });
          if (count === 0) continue; // told before
          claimed.push({
            key: notice.key,
            messages: user.devices.map((device) =>
              noticeMessage(notice, business, {
                token: device.token,
                language: device.language === 'bg' ? 'bg' : 'en',
                named: user.named,
              }),
            ),
          });
        }
      }
      if (claimed.length === 0) continue;

      const tickets = await send(claimed.flatMap((c) => c.messages));
      const gone = new Set<string>();
      const delivered = new Set<string>();
      let i = 0;
      for (const { key, messages } of claimed) {
        for (const message of messages) {
          const ticket = tickets[i++];
          if (ticket?.status === 'ok') {
            delivered.add(key);
            run.sent += 1;
          } else {
            run.failed += 1;
            if (ticket?.details?.error === 'DeviceNotRegistered') gone.add(message.to);
            else log('push alert not sent', { userId: user.id, error: ticket?.message });
          }
        }
      }
      const untold = claimed.filter((c) => !delivered.has(c.key)).map((c) => c.key);
      if (untold.length > 0) {
        await db.pushSent.deleteMany({ where: { userId: user.id, key: { in: untold } } });
      }
      if (gone.size > 0) {
        const { count } = await db.pushDevice.deleteMany({ where: { token: { in: [...gone] } } });
        run.removed += count;
      }
    } catch (error) {
      run.failed += claimed.reduce((n, c) => n + c.messages.length, 0);
      if (claimed.length > 0) {
        await db.pushSent
          .deleteMany({ where: { userId: user.id, key: { in: claimed.map((c) => c.key) } } })
          .catch(() => {});
      }
      log('push alerts not sent', {
        userId: user.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return run;
}

const recipientSelect = {
  id: true,
  pushDevices: { select: { token: true, language: true } },
  memberships: {
    orderBy: { createdAt: 'asc' as const },
    take: MAX_BUSINESSES,
    select: { business: { select: { id: true, name: true, currency: true } } },
  },
};

/**
 * Right after a change to a business's books or budgets: tells its people
 * (those with notifications on) about a budget it took over the limit or a
 * payment it put within three days.
 */
export async function notifyBusiness(
  db: Db,
  send: PushSender,
  businessId: string,
  { now = new Date(), log = () => {} }: { now?: Date; log?: Log } = {},
): Promise<PushRun> {
  const users = await db.user.findMany({
    where: { pushDevices: { some: {} }, memberships: { some: { businessId } } },
    select: { ...recipientSelect, _count: { select: { memberships: true } } },
  });
  const recipients = users.flatMap((u): Recipient[] => {
    const business = u.memberships.find((m) => m.business.id === businessId)?.business;
    return business
      ? [
          {
            id: u.id,
            devices: u.pushDevices,
            businesses: [business],
            named: u._count.memberships > 1,
          },
        ]
      : [];
  });
  return tell(db, send, recipients, now, log);
}

/** Each morning: payments that have come within three days, and anything missed. */
export async function sendPushAlerts(
  db: Db,
  send: PushSender,
  {
    scheduledAt,
    now = new Date(),
    log = () => {},
  }: {
    scheduledAt: Date;
    now?: Date;
    log?: Log;
  },
): Promise<PushRun> {
  if (now.getTime() - scheduledAt.getTime() > STALE_AFTER_MS) {
    log('push alerts skipped: the run is late', { scheduledAt: scheduledAt.toISOString() });
    return { sent: 0, failed: 0, removed: 0 };
  }
  await db.pushSent.deleteMany({
    where: { sentAt: { lt: new Date(now.getTime() - FORGET_AFTER_MS) } },
  });
  const users = await db.user.findMany({
    where: { pushDevices: { some: {} } },
    orderBy: { createdAt: 'asc' },
    select: recipientSelect,
  });
  const recipients = users.map((u): Recipient => ({
    id: u.id,
    devices: u.pushDevices,
    businesses: u.memberships.map((m) => m.business),
    named: u.memberships.length > 1,
  }));
  return tell(db, send, recipients, now, log);
}
