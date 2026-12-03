import { router } from 'expo-router';
import { useEffect } from 'react';
import { openBusiness, useSession } from '../session';
import { Notifications } from './module';

/** Notifications already acted on, so a re-render never opens a screen twice. */
const handled = new Set<string>();
const useLastTap = Notifications ? Notifications.useLastNotificationResponse : () => null;

/**
 * Tapping a notification opens its business and the screen that explains it:
 * Budgets for a budget passed, Cash flow for a payment or low cash. Used
 * inside the tabs, so navigation is ready when it runs.
 */
export function usePushTaps() {
  const session = useSession();
  const tap = useLastTap();
  useEffect(() => {
    if (!tap || session.status !== 'signedIn') return;
    if (tap.actionIdentifier !== Notifications?.DEFAULT_ACTION_IDENTIFIER) return;
    const id = tap.notification.request.identifier;
    if (handled.has(id)) return;
    handled.add(id);
    const data = tap.notification.request.content.data ?? {};
    const businessId = typeof data.businessId === 'string' ? data.businessId : null;
    if (businessId && session.me.memberships.some((m) => m.business.id === businessId)) {
      openBusiness(businessId);
    }
    router.navigate(data.screen === 'budgets' ? '/budgets' : '/cashflow');
  }, [tap, session]);
}
