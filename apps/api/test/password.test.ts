import { authResponseSchema, currentUserResponseSchema } from '@montra/shared';
import { afterAll, describe, expect, it } from 'vitest';
import type { App, AppDependencies } from '../src/app';
import type { EmailMessage } from '../src/lib/email';
import { useTestDb } from './db';
import { createTestApp } from './helpers';

/*
 * Forgotten passwords (a link by email that works once, for an hour) and the
 * profile: changing the name, the email (with the password) and the password
 * (which signs out every other device).
 */

const AUTH = '/api/v1/auth';
const COOKIE = 'montra_refresh';
const PASSWORD = 'correct horse battery';
const NEW_PASSWORD = 'a brand new passphrase';
const DEMO = 'demo-owner@montra.test';

describe('passwords and profile', () => {
  const db = useTestDb();
  const opened: App[] = [];
  afterAll(async () => {
    await Promise.all(opened.map((app) => app.close()));
  });

  async function setUp(dependencies: AppDependencies = {}) {
    const sent: EmailMessage[] = [];
    const app = await createTestApp(
      {
        AUTH_RATE_LIMIT_MAX: '1000',
        WEB_APP_URL: 'https://app.montra.test',
        DEMO_OWNER_EMAIL: DEMO,
      },
      { mailer: async (message) => void sent.push(message), ...dependencies },
    );
    opened.push(app);

    const register = async (email: string, name = 'Ana Petrova') => {
      const res = await app.inject({
        method: 'POST',
        url: `${AUTH}/register`,
        payload: { name, email, password: PASSWORD },
      });
      expect(res.statusCode, res.body).toBe(201);
      // Signing up emails a confirmation link; these tests are about the others.
      sent.length = 0;
      return authResponseSchema.parse(res.json());
    };
    const login = (email: string, password: string) =>
      app.inject({ method: 'POST', url: `${AUTH}/login`, payload: { email, password } });
    /** Signs in and returns this session's access token and refresh cookie. */
    const session = async (email: string, password = PASSWORD) => {
      const res = await login(email, password);
      expect(res.statusCode, res.body).toBe(200);
      return {
        token: authResponseSchema.parse(res.json()).accessToken,
        refresh: res.cookies.find((c) => c.name === COOKIE)!.value,
      };
    };
    const refresh = (cookie: string) =>
      app.inject({ method: 'POST', url: `${AUTH}/refresh`, cookies: { [COOKIE]: cookie } });
    const authed = (token: string, method: 'PATCH' | 'PUT', url: string, payload: object) =>
      app.inject({
        method,
        url: `${AUTH}${url}`,
        headers: { authorization: `Bearer ${token}` },
        payload,
      });
    const forgot = (email: string, language?: 'en' | 'bg') =>
      app.inject({
        method: 'POST',
        url: `${AUTH}/forgot-password`,
        payload: { email, ...(language && { language }) },
      });
    const reset = (token: string, password: string) =>
      app.inject({ method: 'POST', url: `${AUTH}/reset-password`, payload: { token, password } });
    /** The token in the last email's link. */
    const linkToken = () => {
      const match = /\/reset-password\/([A-Za-z0-9_-]{43})/.exec(sent.at(-1)!.text);
      return match![1]!;
    };
    return { app, sent, register, login, session, refresh, authed, forgot, reset, linkToken };
  }

  describe('forgotten password', () => {
    it('emails a link to choose a new password, and answers the same for unknown emails', async () => {
      const { sent, register, forgot } = await setUp();
      await register('ana@example.com');

      const unknown = await forgot('nobody@example.com');
      expect(unknown.statusCode).toBe(204);
      expect(sent).toHaveLength(0);

      const known = await forgot('  Ana@Example.com ', 'bg');
      expect(known.statusCode).toBe(204);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ to: 'ana@example.com', subject: 'Нова парола за Montra' });
      expect(sent[0]!.text).toMatch(
        /Избери нова парола: https:\/\/app\.montra\.test\/reset-password\/[A-Za-z0-9_-]{43}/,
      );
      expect(sent[0]!.text).toContain('Ana Petrova');
      expect(sent[0]!.html).toContain('href="https://app.montra.test/reset-password/');
      // Only the hash is kept.
      const [row] = await db.passwordReset.findMany();
      expect(sent[0]!.text).not.toContain(row!.tokenHash);
    });

    it('sets the new password once, signs out everywhere, and the link is spent', async () => {
      const { register, login, session, refresh, forgot, reset, linkToken } = await setUp();
      await register('ana@example.com');
      const other = await session('ana@example.com');
      await forgot('ana@example.com');
      const token = linkToken();

      expect((await reset(token, 'short')).statusCode).toBe(400);
      const done = await reset(token, NEW_PASSWORD);
      expect(done.statusCode, done.body).toBe(204);

      expect((await login('ana@example.com', PASSWORD)).statusCode).toBe(401);
      expect((await login('ana@example.com', NEW_PASSWORD)).statusCode).toBe(200);
      // Whoever was signed in with the old password is out.
      expect((await refresh(other.refresh)).statusCode).toBe(401);

      const again = await reset(token, 'yet another passphrase');
      expect(again.statusCode).toBe(400);
      expect(again.json().error.code).toBe('RESET_LINK_INVALID');
    });

    it('turns down an expired link, and an older one once a newer is sent', async () => {
      const { register, forgot, reset, linkToken } = await setUp();
      await register('ana@example.com');
      await forgot('ana@example.com');
      const first = linkToken();
      await forgot('ana@example.com');
      const second = linkToken();
      expect(second).not.toBe(first);
      expect((await reset(first, NEW_PASSWORD)).json().error.code).toBe('RESET_LINK_INVALID');

      await db.passwordReset.updateMany({ data: { expiresAt: new Date(Date.now() - 1_000) } });
      expect((await reset(second, NEW_PASSWORD)).json().error.code).toBe('RESET_LINK_INVALID');
    });

    it('sends nothing for a demo account, and still answers when email fails', async () => {
      const demo = await setUp();
      await demo.register(DEMO, 'Demo Owner');
      expect((await demo.forgot(DEMO)).statusCode).toBe(204);
      expect(demo.sent).toHaveLength(0);

      const failing = await setUp({
        mailer: async () => {
          throw new Error('Email not sent: validation_error: domain is not verified');
        },
      });
      await failing.register('ana@example.com');
      expect((await failing.forgot('ana@example.com')).statusCode).toBe(204);
    });
  });

  describe('profile', () => {
    it('saves a new name freely, and a new email only with the password', async () => {
      const { register, session, authed, login } = await setUp();
      await register('ana@example.com');
      await register('boris@example.com', 'Boris Banev');
      const { token } = await session('ana@example.com');

      const renamed = await authed(token, 'PATCH', '/me', {
        name: '  Ana Ivanova ',
        email: 'ana@example.com',
      });
      expect(renamed.statusCode, renamed.body).toBe(200);
      expect(currentUserResponseSchema.parse(renamed.json()).user.name).toBe('Ana Ivanova');

      const without = await authed(token, 'PATCH', '/me', {
        name: 'Ana Ivanova',
        email: 'ana.new@example.com',
      });
      expect(without.statusCode).toBe(403);
      expect(without.json().error.code).toBe('INVALID_PASSWORD');

      const taken = await authed(token, 'PATCH', '/me', {
        name: 'Ana Ivanova',
        email: 'Boris@Example.com',
        currentPassword: PASSWORD,
      });
      expect(taken.statusCode).toBe(409);
      expect(taken.json().error.code).toBe('EMAIL_TAKEN');

      const moved = await authed(token, 'PATCH', '/me', {
        name: 'Ana Ivanova',
        email: 'Ana.New@Example.com',
        currentPassword: PASSWORD,
      });
      expect(moved.statusCode, moved.body).toBe(200);
      expect(currentUserResponseSchema.parse(moved.json()).user.email).toBe('ana.new@example.com');
      expect((await login('ana.new@example.com', PASSWORD)).statusCode).toBe(200);
      expect((await login('ana@example.com', PASSWORD)).statusCode).toBe(401);
    });

    it('changes the password, keeping this session and ending the others', async () => {
      const { register, session, refresh, authed, login } = await setUp();
      await register('ana@example.com');
      const here = await session('ana@example.com');
      const elsewhere = await session('ana@example.com');

      const wrong = await authed(here.token, 'PUT', '/password', {
        currentPassword: 'not my password',
        newPassword: NEW_PASSWORD,
      });
      expect(wrong.statusCode).toBe(403);
      expect(wrong.json().error.code).toBe('INVALID_PASSWORD');

      const changed = await authed(here.token, 'PUT', '/password', {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      });
      expect(changed.statusCode, changed.body).toBe(204);
      expect((await refresh(elsewhere.refresh)).statusCode).toBe(401);
      expect((await refresh(here.refresh)).statusCode).toBe(200);
      expect((await login('ana@example.com', NEW_PASSWORD)).statusCode).toBe(200);
    });

    it('leaves the shared demo account as it is', async () => {
      const { register, session, authed } = await setUp();
      await register(DEMO, 'Demo Owner');
      const { token } = await session(DEMO);

      const rename = await authed(token, 'PATCH', '/me', { name: 'Mallory', email: DEMO });
      expect(rename.statusCode).toBe(403);
      expect(rename.json().error.code).toBe('ACCOUNT_PROTECTED');
      const password = await authed(token, 'PUT', '/password', {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      });
      expect(password.json().error.code).toBe('ACCOUNT_PROTECTED');
    });
  });
});
