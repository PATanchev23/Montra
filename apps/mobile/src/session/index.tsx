import {
  authResponseSchema,
  canEditBooks,
  currentUserResponseSchema,
  type CurrentUserResponse,
  type MembershipSummary,
} from '@montra/shared';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { z } from 'zod';
import {
  api,
  ApiError,
  onSessionEnd,
  publicApi,
  refreshSession,
  setAccessToken,
} from '../api/client';
import { turnOffPush } from '../notifications';

/*
 * Who is signed in and which business is open. Restored at launch from the
 * refresh cookie; the open business is remembered on the phone.
 */

type State =
  | { status: 'loading' }
  | { status: 'signedOut'; reason?: 'expired' }
  | { status: 'signedIn'; me: CurrentUserResponse; businessId: string | null };

const BUSINESS_KEY = 'montra.business';
let state: State = { status: 'loading' };
const listeners = new Set<() => void>();
const set = (next: State) => {
  state = next;
  listeners.forEach((l) => l());
};

async function choose(me: CurrentUserResponse): Promise<string | null> {
  const saved = await SecureStore.getItemAsync(BUSINESS_KEY).catch(() => null);
  const ids = me.memberships.map((m) => m.business.id);
  return saved && ids.includes(saved) ? saved : (ids[0] ?? null);
}

async function adopt(me: CurrentUserResponse) {
  set({ status: 'signedIn', me, businessId: await choose(me) });
}

onSessionEnd(() => {
  setAccessToken(null);
  set({ status: 'signedOut', reason: 'expired' });
});

/** At launch: a working refresh cookie signs straight back in. */
export async function restoreSession() {
  try {
    await adopt(await refreshSession());
  } catch {
    set({ status: 'signedOut' });
  }
}

export async function signIn(email: string, password: string) {
  const session = await publicApi('/auth/login', authResponseSchema, {
    method: 'POST',
    body: { email, password },
  });
  setAccessToken(session.accessToken);
  await adopt(session);
}

/** A new account (as on the web); the business is set up on the web afterwards. */
export async function register(input: {
  name: string;
  email: string;
  password: string;
  accountType: 'BUSINESS' | 'ACCOUNTANT';
  language: 'en' | 'bg';
}) {
  const session = await publicApi('/auth/register', authResponseSchema, {
    method: 'POST',
    body: input,
  });
  setAccessToken(session.accessToken);
  await adopt(session);
}

export async function signOut() {
  // While still signed in: the server forgets this phone, so alerts stop with the account.
  await turnOffPush({ signingOut: true });
  try {
    await publicApi('/auth/logout', z.unknown(), { method: 'POST' });
  } catch {
    // Signed out on the phone either way.
  }
  setAccessToken(null);
  set({ status: 'signedOut' });
}

/** Reads the profile again (a business added on the web, a role changed). */
export async function reloadProfile() {
  if (state.status !== 'signedIn') return;
  const me = await api('/auth/me', currentUserResponseSchema);
  // Read the state again after the wait: the reader may have signed out or switched meanwhile.
  if (state.status !== 'signedIn') return;
  const open = state.businessId;
  const businessId =
    open && me.memberships.some((m) => m.business.id === open) ? open : await choose(me);
  set({ status: 'signedIn', me, businessId });
}

export function openBusiness(businessId: string) {
  if (state.status !== 'signedIn') return;
  set({ ...state, businessId });
  SecureStore.setItemAsync(BUSINESS_KEY, businessId).catch(() => {});
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export function useSession(): State {
  return useSyncExternalStore(subscribe, () => state);
}

/** The signed-in reader and the open business; only used below the sign-in gate. */
export function useCurrent(): {
  me: CurrentUserResponse;
  membership: MembershipSummary;
  canEdit: boolean;
} {
  const s = useSession();
  if (s.status !== 'signedIn' || !s.businessId) throw new Error('No business is open.');
  const membership = s.me.memberships.find((m) => m.business.id === s.businessId)!;
  return { me: s.me, membership, canEdit: canEditBooks(membership.role) };
}

export { ApiError };
