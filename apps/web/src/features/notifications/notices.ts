import { format, parseISO } from 'date-fns';
import { useAlerts } from '../../api/finance';
import { useActivity } from '../../api/members';
import { useMessages } from '../../i18n';
import { common } from '../../i18n/common';
import { formatDate, money, relativeDay } from '../../lib/format';
import { useUiStore, type NotificationPrefs } from '../../stores/ui';
import { vatTone } from '../cashflow/vatTone';
import { memberMessages } from '../members/messages';
import { useCurrentMembership } from '../auth/currentUser';

/**
 * What an alert is about, so a list can mark it: a payment close, money over
 * a line, or (info) something another person did.
 */
export type NoticeTone = 'warning' | 'negative' | 'info';

export interface Notice {
  /** Stable for one occurrence, so the desktop shows it once. */
  id: string;
  /** The Settings switch for this kind of alert. */
  pref: keyof NotificationPrefs;
  title: string;
  body: string;
  time: string;
  tone: NoticeTone;
  /** The page that resolves it. */
  to: string;
}

/**
 * The API's alerts, in words: a payment due soon, an overspent budget, a low
 * balance ahead. Shared by the notification bell and the dashboard's
 * "Needs your attention", so both say the same thing. `loading` is true
 * until the alerts have arrived once.
 */
export function useNotices(): { notices: Notice[]; loading: boolean; failed: boolean } {
  const { business } = useCurrentMembership();
  const { data, isPending, isError } = useAlerts(business.id);
  const m = useMessages(common).topBar.alerts;
  if (!data) return { notices: [], loading: isPending && !isError, failed: isError };
  const today = parseISO(data.today);
  const fmt = (cents: number) => money(cents, { decimals: 0, currency: business.currency });
  const day = (iso: string) => formatDate(iso, 'd MMM');
  const notices = data.alerts.map((alert): Notice => {
    switch (alert.kind) {
      case 'due-soon':
        return {
          id: `due-soon:${alert.description}:${alert.dueDate}`,
          pref: 'dueReminders',
          title: m.due(alert.description),
          body: m.dueBody(fmt(alert.amountCents)),
          time: relativeDay(alert.dueDate, today, 'EEE d MMM'),
          tone: 'warning',
          to: '/cash-flow#upcoming',
        };
      case 'over-budget':
        return {
          id: `over-budget:${alert.category}:${data.today.slice(0, 7)}`,
          pref: 'budgetAlerts',
          title: m.overBudget(alert.category),
          body: m.overBudgetBody(fmt(alert.spentCents), fmt(alert.limitCents)),
          time: m.thisMonth,
          tone: 'negative',
          to: '/budgets',
        };
      case 'low-balance':
        return {
          id: `low-balance:${alert.date}`,
          pref: 'lowBalance',
          title: m.lowBalance,
          body: m.lowBalanceBody(fmt(alert.balanceCents), fmt(alert.thresholdCents)),
          time: relativeDay(alert.date, today, 'd MMM'),
          tone: 'negative',
          to: '/cash-flow',
        };
      case 'payout-late':
        return {
          id: `payout-late:${alert.provider}:${alert.expectedDate}`,
          // Money expected on a day, like a payment due: the same switch.
          pref: 'dueReminders',
          title: m.payoutLate(alert.provider),
          body: m.payoutLateBody(fmt(alert.amountCents), formatDate(alert.lastDate, 'd MMM')),
          time: relativeDay(alert.expectedDate, today, 'd MMM'),
          tone: 'warning',
          to: '/cash-flow#payouts',
        };
      case 'vat-threshold': {
        const date = alert.crossedDate ?? alert.forecastDate;
        const words =
          alert.level === 'crossed'
            ? {
                title: alert.crossedDate
                  ? m.vatCrossed(day(alert.crossedDate))
                  : m.vatCrossedBefore,
                body:
                  alert.deadlineDate === null
                    ? m.vatBeforeRecords
                    : alert.deadlineDate < data.today
                      ? m.vatOverdue(day(alert.deadlineDate))
                      : m.vatDue(day(alert.deadlineDate)),
              }
            : alert.level === 'maybe-crossed'
              ? { title: m.vatMaybe, body: m.vatMaybeBody(day(alert.asOf)) }
              : alert.level === 'forecast'
                ? { title: m.vatForecast(day(alert.forecastDate!)), body: m.vatForecastBody }
                : {
                    title: m.vatNear(alert.level),
                    body: m.vatNearBody(fmt(alert.countedCents), fmt(alert.thresholdCents)),
                  };
        return {
          id: `vat:${alert.year}:${alert.level}:${date ?? ''}`,
          pref: 'vatThreshold',
          ...words,
          time: date ? relativeDay(date, today, 'd MMM') : m.thisYear,
          tone: vatTone(alert.level) === 'negative' ? 'negative' : 'warning',
          to: '/cash-flow#vat',
        };
      }
    }
  });
  return { notices, loading: false, failed: false };
}

/**
 * What the other people in the business did this week, in words: who joined,
 * imported or changed transactions. Only in the bell (the dashboard keeps to
 * what needs attention), and not at all with Settings' team activity off.
 */
export function useActivityNotices(): Notice[] {
  const { business } = useCurrentMembership();
  const on = useUiStore((s) => s.notifications.teamActivity);
  const { data } = useActivity(business.id, on);
  const m = useMessages(common).topBar.activity;
  const roles = useMessages(memberMessages).people.roles;
  if (!on || !data) return [];
  const today = new Date();
  return data.activity.map((a): Notice => {
    const base = {
      id: `activity:${a.id}`,
      pref: 'teamActivity' as const,
      time: relativeDay(format(parseISO(a.at), 'yyyy-MM-dd'), today, 'd MMM'),
      tone: 'info' as const,
    };
    switch (a.kind) {
      case 'joined':
        return {
          ...base,
          title: m.joined(a.name),
          body: m.joinedBody(roles[a.role]),
          to: '/settings#people',
        };
      case 'imported':
        return {
          ...base,
          title: m.imported(a.name, a.count),
          body: m.importedBody(a.fileName),
          to: '/transactions',
        };
      case 'added':
        return { ...base, title: m.added(a.name, a.count), body: m.addedBody, to: '/transactions' };
      case 'edited':
        return {
          ...base,
          title: m.edited(a.name, a.count),
          body: m.editedBody,
          to: '/transactions',
        };
    }
  });
}
