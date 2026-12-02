import { getLocales } from 'expo-localization';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { catalogs, type Language, type Messages } from './messages';

export type { Language, Messages };

/*
 * The interface language: Bulgarian for a phone set to Bulgarian, English
 * otherwise, until the reader picks one in Settings (kept on the phone).
 * Dates, numbers and money follow it: 1 234,56 € and 17 ное in Bulgarian.
 */

const STORE_KEY = 'montra.language';
const detected: Language = getLocales()[0]?.languageCode === 'bg' ? 'bg' : 'en';
let current: Language = detected;
const listeners = new Set<() => void>();

/** Restores a saved choice once at start; a failure keeps the detected language. */
export async function restoreLanguage() {
  try {
    const saved = await SecureStore.getItemAsync(STORE_KEY);
    if (saved === 'en' || saved === 'bg') setLanguage(saved, false);
  } catch {
    // The detected language stays.
  }
}

export function setLanguage(language: Language, persist = true) {
  current = language;
  listeners.forEach((l) => l());
  if (persist) SecureStore.setItemAsync(STORE_KEY, language).catch(() => {});
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, () => current);
}

export function useT(): Messages {
  return catalogs[useLanguage()];
}

/** Outside React (formatters, the API client). */
export const currentLanguage = () => current;
export const localeOf = (language: Language) => (language === 'bg' ? 'bg-BG' : 'en-GB');
