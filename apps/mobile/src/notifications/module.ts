import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import type * as NotificationsModule from 'expo-notifications';
import { Platform } from 'react-native';

/*
 * expo-notifications, loaded once. Two ways to reach the reader:
 * - push: an installed build tied to the Expo project gets the server's
 *   morning alerts (apps/api src/modules/push), with Montra's icons;
 * - on the phone: Expo Go (which since SDK 53 cannot receive push) and builds
 *   without an Expo project schedule the same alerts on the phone itself
 *   (./local.ts). They arrive with the app closed too, shown under Expo Go's
 *   name and icon there.
 */

/** The Android channel both ways use (the server sends to it by name). */
export const CHANNEL = 'alerts';

export const onPhone = Platform.OS === 'ios' || Platform.OS === 'android';
export const inExpoGo = isRunningInExpoGo();
export const projectId: string | undefined =
  (Constants.expoConfig?.extra?.eas as { projectId?: string } | undefined)?.projectId ??
  Constants.easConfig?.projectId;
/** The server can push to this phone. */
export const remotePush = onPhone && !inExpoGo && Boolean(projectId);

if (inExpoGo) {
  // Expo Go warns on load that it cannot receive push; the app knows, and
  // schedules its alerts on the phone instead. Other warnings still show.
  const warn = console.warn;
  console.warn = (...args: unknown[]) => {
    const first = String(args[0] ?? '');
    if (first.includes('expo-notifications') && first.includes('Expo Go')) return;
    warn(...args);
  };
}

export const Notifications: typeof NotificationsModule | null = onPhone
  ? (require('expo-notifications') as typeof NotificationsModule)
  : null;

if (Notifications) {
  // An alert that arrives while Montra is open still shows, quietly.
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}
