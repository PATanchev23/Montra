import {
  budgetMonthResponseSchema,
  budgetStanding,
  cashFlowResponseSchema,
  type BusinessSummary,
  type UpcomingPayment,
} from '@montra/shared';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { api } from '../api/client';
import { currentLanguage, localeOf } from '../i18n';
import { catalogs } from '../i18n/messages';
import { logoAttachments } from './logo';
import { CHANNEL, Notifications } from './module';

/*
 * Notifications made on the phone (Expo Go, or a build without an Expo
 * project), about the same two things as the server's push:
 * - a budget close to its limit this month (90% spent), and one gone over it:
 *   each told at once, once per budget and month;
 * - a payment going out within three days (the three largest): told at once,
 *   and a payment further ahead is scheduled for 08:00 three days before, so
 *   it arrives with Montra closed.
 * Expo Go cannot receive the server's push or wake in the background, so the
 * books are checked each time Montra opens and every minute while it is open:
 * a change made on the website shows up as soon as the app looks.
 */

const MORNING_HOUR = 8;
const DUE_SOON_DAYS = 3;
const MAX_PAYMENTS = 3;
const MAX_BUSINESSES = 10;
/** iOS keeps 64 scheduled notifications per app; stay well under. */
const MAX_SCHEDULED = 40;
const FORGET_AFTER_MIN = 60 * 24 * 60;
const MAX_TOLD = 80;
/** What is scheduled and what has been told: short key → minute, kept small for SecureStore. */
const STORE_KEY = 'montra.localAlerts';

type Memory = { scheduled: Record<string, number>; told: Record<string, number> };
const minute = (date: Date) => Math.round(date.getTime() / 60_000);
/** A short, stable name for an alert key (djb2). */
const short = (key: string) => {
  let h = 5381;
  for (let i = 0; i < key.length; i++) h = ((h * 33) ^ key.charCodeAt(i)) >>> 0;
  return h.toString(36);
};
/** `at` null: now. */
type Plan = {
  key: string;
  at: Date | null;
  title: string;
  body: string;
  data: Record<string, string>;
};

/** 08:00 on a calendar day (YYYY-MM-DD) less some days, in the phone's time. */
const morningOf = (iso: string, daysBefore = 0) => {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d - daysBefore, MORNING_HOUR);
};
const addDays = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

async function readMemory(): Promise<Memory> {
  try {
    const saved = JSON.parse(
      (await SecureStore.getItemAsync(STORE_KEY)) ?? '{}',
    ) as Partial<Memory>;
    return { scheduled: saved.scheduled ?? {}, told: saved.told ?? {} };
  } catch {
    return { scheduled: {}, told: {} };
  }
}

/** Scheduled alerts are named "alert-…", so only they are replaced. */
const PREFIX = 'alert-';
async function cancelScheduled() {
  if (!Notifications) return;
  const all = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    all
      .filter((n) => n.identifier.startsWith(PREFIX))
      .map((n) => Notifications!.cancelScheduledNotificationAsync(n.identifier)),
  );
}

/** Clears what is scheduled; with `forget`, also what has been told (signing out). */
export async function cancelLocalAlerts({ forget = false } = {}) {
  if (!Notifications) return;
  await cancelScheduled().catch(() => {});
  if (forget) await SecureStore.deleteItemAsync(STORE_KEY).catch(() => {});
}

let running: Promise<void> | null = null;

/** Tells what is new now and schedules the payment reminders ahead. One run at a time. */
export function scheduleLocalAlerts(businesses: BusinessSummary[]) {
  running ??= work(businesses).finally(() => {
    running = null;
  });
  return running;
}

async function work(businesses: BusinessSummary[]) {
  if (!Notifications) return;
  const now = new Date();
  const language = currentLanguage();
  const t = catalogs[language].notify;
  const locale = localeOf(language);
  const day = (iso: string) =>
    new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
      new Date(`${iso}T12:00:00Z`),
    );

  // A scheduled reminder whose time has passed has been told.
  const memory = await readMemory();
  const nowMin = minute(now);
  for (const [key, when] of Object.entries(memory.scheduled)) {
    if (when <= nowMin) memory.told[key] = when;
  }

  const plans: Plan[] = [];
  const named = businesses.length > 1;
  const open = businesses.slice(0, MAX_BUSINESSES);
  let unread = 0;
  for (const business of open) {
    const base = `/businesses/${encodeURIComponent(business.id)}`;
    let read;
    try {
      read = await Promise.all([
        api(`${base}/budgets`, budgetMonthResponseSchema),
        api(`${base}/cash-flow`, cashFlowResponseSchema),
      ]);
    } catch {
      unread += 1; // the others are still told
      continue;
    }
    const [budgets, flow] = read;
    const { today } = budgets;
    const money = (cents: number) =>
      new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: business.currency,
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      }).format(cents / 100);
    const plan = (
      key: string,
      at: Date | null,
      title: string,
      body: string,
      screen: 'cashflow' | 'budgets',
    ) => {
      if (memory.told[short(key)] !== undefined) return;
      plans.push({
        key,
        at,
        title,
        body: named ? `${body} · ${business.name}` : body,
        data: { businessId: business.id, screen },
      });
    };

    // Every budget this month that is over its limit or close to it: now.
    // Close and over are told apart, so one that goes on past its limit is told again.
    for (const line of budgets.isCurrent ? budgets.lines : []) {
      const standing = budgetStanding(line);
      if (!standing) continue;
      plan(
        `${standing}:${business.id}:${budgets.month}:${line.category}`,
        null,
        standing === 'over' ? t.overBudget(line.category) : t.nearBudget(line.category),
        t.overBudgetBody(money(line.spentCents), money(line.limitCents)),
        'budgets',
      );
    }

    // Payments: the largest within three days now; further ahead, the largest
    // of each day three mornings before.
    const due = (p: UpcomingPayment, at: Date | null) =>
      plan(
        `due:${business.id}:${p.dueDate}:${p.description}`,
        at,
        t.due(p.description),
        t.dueBody(money(p.amountCents), day(p.dueDate)),
        'cashflow',
      );
    const horizon = addDays(today, DUE_SOON_DAYS);
    const payments = flow.upcoming.filter((p) => p.type === 'EXPENSE' && p.dueDate >= today);
    payments
      .filter((p) => p.dueDate <= horizon)
      .sort((a, b) => b.amountCents - a.amountCents)
      .slice(0, MAX_PAYMENTS)
      .forEach((p) => due(p, null));
    const largest = new Map<string, UpcomingPayment>();
    for (const p of payments) {
      if (p.dueDate <= horizon) continue;
      const kept = largest.get(p.dueDate);
      if (!kept || p.amountCents > kept.amountCents) largest.set(p.dueDate, p);
    }
    for (const p of largest.values()) {
      const at = morningOf(p.dueDate, DUE_SOON_DAYS);
      if (at > now) due(p, at);
    }
  }

  // Offline: keep what is already scheduled and try again next time.
  if (open.length > 0 && unread === open.length) throw new Error('Montra could not be reached');

  const atOf = (p: Plan) => p.at?.getTime() ?? 0;
  const chosen = new Map<string, Plan>();
  for (const p of plans.sort((a, b) => atOf(a) - atOf(b))) {
    if (!chosen.has(p.key)) chosen.set(p.key, p);
  }
  const coming = [...chosen.values()].slice(0, MAX_SCHEDULED);

  await cancelScheduled();
  memory.scheduled = {};
  for (const p of coming) {
    await Notifications.scheduleNotificationAsync({
      identifier: `${PREFIX}${short(p.key)}`,
      content: {
        title: p.title,
        body: p.body,
        data: p.data,
        attachments: await logoAttachments(),
      },
      trigger: p.at
        ? {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: p.at,
            channelId: CHANNEL,
          }
        : Platform.OS === 'android'
          ? { channelId: CHANNEL }
          : null,
    });
    if (p.at) memory.scheduled[short(p.key)] = minute(p.at);
    else memory.told[short(p.key)] = nowMin;
  }
  memory.told = Object.fromEntries(
    Object.entries(memory.told)
      .filter(([, when]) => nowMin - when < FORGET_AFTER_MIN)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_TOLD),
  );
  await SecureStore.setItemAsync(STORE_KEY, JSON.stringify(memory)).catch(() => {});
}
