import type { BusinessSummary } from '@montra/shared';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { z } from 'zod';
import { api } from '../api/client';
import { currentLanguage } from '../i18n';
import { catalogs } from '../i18n/messages';
import { cancelLocalAlerts, scheduleLocalAlerts } from './local';
import { logoAttachments } from './logo';
import { CHANNEL, Notifications, onPhone, projectId, remotePush } from './module';

export { inExpoGo, remotePush } from './module';

/*
 * Notifications: a budget close to or over its limit and a payment due within three
 * days, for phones that switched them on in Settings. Pushed by the server to
 * an installed build the moment a change on the website brings one about;
 * worked out on the phone in Expo Go (see ./local.ts and ./module.ts). Off until the reader turns them on; the
 * choice and the push token are kept on the phone and go at sign-out.
 */

export type PushState = 'off' | 'on';
export type TurnOnResult = 'on' | 'denied' | 'failed';

const ON_KEY = 'montra.push';
const TOKEN_KEY = 'montra.pushToken';

/** Settings shows the switch: on phones where the notifications module loaded. */
export const pushAvailable = onPhone && Notifications !== null;

let state: PushState = 'off';
const listeners = new Set<() => void>();
function set(next: PushState, persist = true) {
  state = next;
  listeners.forEach((l) => l());
  if (persist) SecureStore.setItemAsync(ON_KEY, next).catch(() => {});
}

/** Restores the reader's choice once at start. */
export async function restorePush() {
  const saved = await SecureStore.getItemAsync(ON_KEY).catch(() => null);
  if (saved === 'on' && pushAvailable) set('on', false);
}

/** Android groups notifications in channels the reader can tune; Montra's is "Alerts". */
async function ensureChannel() {
  if (Platform.OS !== 'android' || !Notifications) return;
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: catalogs[currentLanguage()].settings.channel,
    importance: Notifications.AndroidImportance.HIGH,
  });
}

/** Push: tells the server this phone's token, in the app's language. */
async function register() {
  if (!projectId || !Notifications) throw new Error('Push is not available');
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  await api('/auth/me/push-device', z.unknown(), {
    method: 'PUT',
    body: { token, platform: Platform.OS, language: currentLanguage() },
  });
  await SecureStore.setItemAsync(TOKEN_KEY, token).catch(() => {});
}

/** The server pushes, or the phone schedules: whichever this app can do. */
async function deliver(businesses: BusinessSummary[]) {
  if (remotePush) await register();
  else await scheduleLocalAlerts(businesses);
}

/** Asks the phone's permission (once) and switches them on. */
export async function turnOnPush(businesses: BusinessSummary[]): Promise<TurnOnResult> {
  if (!Notifications) return 'failed';
  try {
    // On Android 13 and later the permission prompt appears once a channel exists.
    await ensureChannel();
    let { granted, canAskAgain } = await Notifications.getPermissionsAsync();
    if (!granted && canAskAgain) ({ granted } = await Notifications.requestPermissionsAsync());
    if (!granted) return 'denied';
    await deliver(businesses);
  } catch {
    return 'failed';
  }
  set('on');
  return 'on';
}

/** Switches them off on this phone: nothing scheduled, and the server forgets it. */
export async function turnOffPush({ signingOut = false } = {}) {
  set('off');
  await cancelLocalAlerts({ forget: signingOut });
  const token = await SecureStore.getItemAsync(TOKEN_KEY).catch(() => null);
  if (!token) return;
  await api('/auth/me/push-device', z.unknown(), { method: 'DELETE', body: { token } }).catch(
    () => {},
  );
  await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
}

/**
 * At each start, return to the app and language change: a fresh token, or the
 * phone's schedule worked out again from the books. Refused in the phone's
 * settings since? Then off.
 */
export async function syncPush(businesses: BusinessSummary[]) {
  if (state !== 'on' || !Notifications) return;
  try {
    const { granted } = await Notifications.getPermissionsAsync();
    if (!granted) {
      await turnOffPush();
      return;
    }
    await ensureChannel();
    await deliver(businesses);
  } catch {
    // Tried again next time.
  }
}

/** A notification in a few seconds, to see how one looks (Settings, while developing). */
export async function sendTestNotification() {
  if (!Notifications) return;
  await ensureChannel();
  const t = catalogs[currentLanguage()].notify;
  await Notifications.scheduleNotificationAsync({
    content: {
      title: t.testTitle,
      body: t.testBody,
      data: { screen: 'cashflow' },
      attachments: await logoAttachments(),
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: 5,
      channelId: CHANNEL,
    },
  });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export function usePush(): PushState {
  return useSyncExternalStore(subscribe, () => state);
}
