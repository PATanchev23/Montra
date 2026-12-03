import { apiErrorSchema } from '@montra/shared';
import type { z } from 'zod';
import { messagesFor } from '../i18n';
import { common } from '../i18n/common';
import { localizeMessage } from '../i18n/serverMessages';

const BASE_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

/** The full URL of an API path, for links the browser follows itself (such as downloads). */
export const apiUrl = (path: string) => `${BASE_URL}${path}`;

/** A failed API call. `status` is 0 when the server could not be reached at all. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface RequestOptions<S extends z.ZodType> {
  schema: S;
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  /** Sent as JSON, except a Blob (such as a File), which is sent as the raw body. */
  body?: unknown;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

/**
 * Typed fetch for the Montra API. Every response is validated against the
 * shared Zod contract, so a server/client mismatch fails loudly instead of
 * rendering wrong numbers.
 */
export async function apiRequest<S extends z.ZodType>(
  path: string,
  { schema, method = 'GET', body, signal, headers }: RequestOptions<S>,
): Promise<z.output<S>> {
  const raw = typeof Blob !== 'undefined' && body instanceof Blob;
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      signal,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(body !== undefined && {
          'Content-Type': raw ? body.type || 'application/octet-stream' : 'application/json',
        }),
        ...headers,
      },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the Montra API.');
  }

  const payload: unknown = await response.json().catch(() => undefined);

  if (!response.ok) throw failure(response.status, payload);

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new ApiError(
      response.status,
      'INVALID_RESPONSE',
      'The API returned an unexpected response.',
    );
  }
  return parsed.data;
}

/** The ApiError for a failed response, from the API's error body when it sent one. */
function failure(status: number, payload: unknown): ApiError {
  const parsed = apiErrorSchema.safeParse(payload);
  if (parsed.success) {
    const { code, message, requestId, details } = parsed.data.error;
    return new ApiError(status, code, message, requestId, details);
  }
  return new ApiError(status, 'HTTP_ERROR', `Request failed with status ${status}.`);
}

export type StreamOptions = Omit<RequestOptions<z.ZodType>, 'schema'>;

/**
 * A request whose answer arrives in pieces (Ask Montra): the response body
 * to read as it comes. A refusal before the answer starts is an ApiError, as
 * from apiRequest.
 */
export async function apiStream(
  path: string,
  { method = 'POST', body, signal, headers }: StreamOptions,
): Promise<ReadableStream<Uint8Array>> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      signal,
      credentials: 'include',
      headers: {
        Accept: 'application/x-ndjson',
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the Montra API.');
  }
  if (!response.ok || !response.body) {
    throw failure(response.status, await response.json().catch(() => undefined));
  }
  return response.body;
}

/** A file from the API (such as a receipt's picture), as the type it was sent as. */
export async function apiBlob(
  path: string,
  { signal, headers }: { signal?: AbortSignal; headers?: Record<string, string> } = {},
): Promise<Blob> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, { signal, credentials: 'include', headers });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the Montra API.');
  }
  if (!response.ok) throw failure(response.status, await response.json().catch(() => undefined));
  return response.blob();
}

/**
 * A message for the user, in the interface language. The API's messages are
 * written for them; anything else is not.
 */
export function errorMessage(err: unknown, fallback?: string): string {
  return err instanceof ApiError
    ? localizeMessage(err.message, err.code)
    : (fallback ?? messagesFor(common).genericError);
}
