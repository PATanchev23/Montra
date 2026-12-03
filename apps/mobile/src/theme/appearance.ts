import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { Appearance, Platform } from 'react-native';

/*
 * The reader's appearance, as the website offers it: light, dark, or the same
 * as the phone (the default). Kept on the phone. The override also reaches the
 * parts the system draws: tab bar, search field, alerts and the status bar.
 */

export type AppearanceChoice = 'light' | 'dark' | 'system';

const STORE_KEY = 'montra.appearance';
let current: AppearanceChoice = 'system';
const listeners = new Set<() => void>();

/** Restores a saved choice once at start; a failure keeps following the phone. */
export async function restoreAppearance() {
  try {
    const saved = await SecureStore.getItemAsync(STORE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') setAppearance(saved, false);
  } catch {
    // The phone's appearance stays.
  }
}

export function setAppearance(choice: AppearanceChoice, persist = true) {
  current = choice;
  if (Platform.OS !== 'web') Appearance.setColorScheme(choice === 'system' ? 'auto' : choice);
  listeners.forEach((l) => l());
  if (persist) SecureStore.setItemAsync(STORE_KEY, choice).catch(() => {});
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useAppearance(): AppearanceChoice {
  return useSyncExternalStore(subscribe, () => current);
}
