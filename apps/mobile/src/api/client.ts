import { apiErrorSchema, authResponseSchema, type AuthResponse } from '@montra/shared';
import Constants from 'expo-constants';
import type { z } from 'zod';
import { catalogs } from '../i18n/messages';
import { currentLanguage } from '../i18n';

/*
 * The Montra API on the phone. Every answer is checked against the shared
 * contract (packages/shared), as on the web. The access token lives in memory
 * only; the refresh token is the API's HttpOnly cookie, which the phone's own
 * cookie store keeps, so a fresh start signs back in with one refresh call.
 */

const origin =
  process.env.EXPO_PUBLIC_API_URL ??
  (Constants.expoConfig?.extra?.apiUrl as string | undefined) ??
  'https://www.montra-finance.com';
export const WEB_URL = origin.replace(/\/+$/, '');
const API = `${WEB_URL}/api/v1`;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** The few API messages a reader meets on the phone, in Bulgarian; others stay as the API wrote them. */
const BULGARIAN: Record<string, string> = {
  INVALID_CREDENTIALS: 'Грешен имейл или парола.',
  EMAIL_TAKEN: 'Вече има профил с този имейл.',
  INVALID_REFRESH_TOKEN: 'Сесията ви изтече. Влезте отново.',
  FORBIDDEN: 'Нямате права за това действие.',
  NOT_FOUND: 'Не е намерено.',
  TOO_MANY_REQUESTS: 'Твърде много опити. Опитайте отново малко по-късно.',
  VALIDATION_ERROR: 'Някои данни не са верни. Проверете ги и опитайте отново.',
};

/** What to show a reader for any failure, in their language. */
export function errorText(error: unknown): string {
  const bg = currentLanguage() === 'bg';
  if (error instanceof ApiError) {
    if (error.code === 'NETWORK') return catalogs[currentLanguage()].common.network;
    return (bg && BULGARIAN[error.code]) || error.message;
  }
  return catalogs[currentLanguage()].common.errorBody;
}

let accessToken: string | null = null;
let refreshing: Promise<AuthResponse> | null = null;
let onSessionEnded: () => void = () => {};

export function setAccessToken(token: string | null) {
  accessToken = token;
}
/** Called when the refresh cookie no longer works: the app goes back to sign-in. */
export function onSessionEnd(handler: () => void) {
  onSessionEnded = handler;
}

async function send(
  path: string,
  {
    method = 'GET',
    body,
    auth = true,
    accept = 'application/json',
    signal,
  }: {
    method?: string;
    body?: unknown;
    auth?: boolean;
    accept?: string;
    signal?: AbortSignal;
  },
): Promise<Response> {
  try {
    return await fetch(`${API}${path}`, {
      method,
      credentials: 'include',
      signal,
      headers: {
        Accept: accept,
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(auth && accessToken && { Authorization: `Bearer ${accessToken}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(0, 'NETWORK', 'Network request failed');
  }
}

async function failure(response: Response): Promise<ApiError> {
  const payload: unknown = await response.json().catch(() => undefined);
  const parsed = apiErrorSchema.safeParse(payload);
  return parsed.success
    ? new ApiError(response.status, parsed.data.error.code, parsed.data.error.message)
    : new ApiError(response.status, 'HTTP_ERROR', `Request failed (${response.status}).`);
}

async function parse<S extends z.ZodType>(response: Response, schema: S): Promise<z.output<S>> {
  const payload: unknown =
    response.status === 204 ? undefined : await response.json().catch(() => undefined);
  const parsed = schema.safeParse(payload);
  if (!parsed.success)
    throw new ApiError(response.status, 'INVALID_RESPONSE', 'Unexpected answer from Montra.');
  return parsed.data;
}

/** Exchanges the refresh cookie for a new access token; one call at a time. */
export function refreshSession(): Promise<AuthResponse> {
  refreshing ??= (async () => {
    try {
      const response = await send('/auth/refresh', { method: 'POST', auth: false });
      if (!response.ok) throw await failure(response);
      const session = await parse(response, authResponseSchema);
      accessToken = session.accessToken;
      return session;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

/** A request as the signed-in user: refreshes once when the access token has expired. */
async function authorized(path: string, options: Parameters<typeof send>[1]): Promise<Response> {
  let response = await send(path, options);
  if (response.status === 401) {
    try {
      await refreshSession();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onSessionEnded();
      throw error;
    }
    response = await send(path, options);
  }
  if (!response.ok) throw await failure(response);
  return response;
}

/** A call that needs the signed-in user. */
export async function api<S extends z.ZodType>(
  path: string,
  schema: S,
  options: { method?: string; body?: unknown } = {},
): Promise<z.output<S>> {
  return parse(await authorized(path, options), schema);
}

/** A file from the API (a receipt's picture), as a data URI the phone can show. */
export async function apiFile(path: string): Promise<{ mimeType: string; uri: string }> {
  const response = await authorized(path, { accept: '*/*' });
  const mimeType = response.headers.get('content-type')?.split(';')[0]?.trim() || 'image/jpeg';
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return { mimeType, uri: `data:${mimeType};base64,${btoa(binary)}` };
}

/**
 * A POST whose answer arrives in pieces (Ask Montra): the response itself, to
 * read as it comes. On the phone, fetch is Expo's, which streams the body.
 */
export async function apiStream(
  path: string,
  body: unknown,
  signal: AbortSignal,
): Promise<Response> {
  return authorized(path, { method: 'POST', body, accept: 'application/x-ndjson', signal });
}

/** Calls made before signing in (sign-in itself). */
export async function publicApi<S extends z.ZodType>(
  path: string,
  schema: S,
  options: { method?: string; body?: unknown } = {},
): Promise<z.output<S>> {
  const response = await send(path, { ...options, auth: false });
  if (!response.ok) throw await failure(response);
  return parse(response, schema);
}
