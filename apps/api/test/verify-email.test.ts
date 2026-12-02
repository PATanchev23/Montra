import { authResponseSchema, currentUserResponseSchema } from '@montra/shared';
import { afterAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app';
import type { EmailMessage } from '../src/lib/email';
import { useTestDb } from './db';
import { createTestApp } from './helpers';

/*
 * Confirming the email: signing up emails a link that proves the inbox is the
 * account's; a new email in Settings needs confirming again.
 */

const AUTH = '/api/v1/auth';
const PASSWORD = 'correct horse battery';

describe('confirming the email', () => {
  const db = useTestDb();
  const opened: App[] = [];
  afterAll(async () => {
    await Promise.all(opened.map((app) => app.close()));
  });

  async function setUp() {
    const sent: EmailMessage[] = [];
    const app = await createTestApp(
      { AUTH_RATE_LIMIT_MAX: '1000', WEB_APP_URL: 'https://app.montra.test' },
      { mailer: async (message) => void sent.push(message) },
    );
    opened.push(app);
    const register = async (email: string, language?: 'en' | 'bg') => {
      const res = await app.inject({
        method: 'POST',
        url: `${AUTH}/register`,
        payload: { name: 'Ana Petrova', email, password: PASSWORD, ...(language && { language }) },
      });
      expect(res.statusCode, res.body).toBe(201);
      return authResponseSchema.parse(res.json());
    };
    const me = async (token: string) =>
      currentUserResponseSchema.parse(
        (
          await app.inject({
            method: 'GET',
            url: `${AUTH}/me`,
            headers: { authorization: `Bearer ${token}` },
          })
        ).json(),
      ).user;
    const verify = (token: string) =>
      app.inject({ method: 'POST', url: `${AUTH}/verify-email`, payload: { token } });
    const authed = (token: string, method: 'POST' | 'PATCH', url: string, payload: object) =>
      app.inject({
        method,
        url: `${AUTH}${url}`,
        headers: { authorization: `Bearer ${token}` },
        payload,
      });
    /** The token in the last email's link. */
    const linkToken = () => /\/verify-email\/([A-Za-z0-9_-]{43})/.exec(sent.at(-1)!.text)![1]!;
    return { sent, register, me, verify, authed, linkToken };
  }

  it('emails a link at sign-up that confirms the email once', async () => {
    const { sent, register, me, verify, linkToken } = await setUp();
    const { accessToken, user } = await register('ana@example.com', 'bg');
    expect(user.emailVerified).toBe(false);

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: 'ana@example.com',
      subject: 'Потвърдете имейла си за Montra',
    });
    expect(sent[0]!.html).toContain('href="https://app.montra.test/verify-email/');
    const token = linkToken();

    expect((await verify(token)).statusCode).toBe(204);
    expect((await me(accessToken)).emailVerified).toBe(true);

    const again = await verify(token);
    expect(again.statusCode).toBe(400);
    expect(again.json().error.code).toBe('VERIFY_LINK_INVALID');
  });

  it('sends a new link on request, retiring the old one, and nothing once confirmed', async () => {
    const { sent, register, verify, authed, linkToken } = await setUp();
    const { accessToken } = await register('ana@example.com');
    const first = linkToken();

    expect((await authed(accessToken, 'POST', '/verify-email/resend', {})).statusCode).toBe(204);
    expect(sent).toHaveLength(2);
    const second = linkToken();
    expect((await verify(first)).statusCode).toBe(400);
    expect((await verify(second)).statusCode).toBe(204);

    await authed(accessToken, 'POST', '/verify-email/resend', {});
    expect(sent).toHaveLength(2);
  });

  it('turns down an expired link', async () => {
    const { register, verify, linkToken } = await setUp();
    await register('ana@example.com');
    await db.emailVerification.updateMany({ data: { expiresAt: new Date(Date.now() - 1_000) } });
    expect((await verify(linkToken())).json().error.code).toBe('VERIFY_LINK_INVALID');
  });

  it('asks to confirm a new email, and an old link no longer confirms anything', async () => {
    const { sent, register, me, verify, authed, linkToken } = await setUp();
    const { accessToken } = await register('ana@example.com');
    const oldLink = linkToken();
    await verify(oldLink);
    expect((await me(accessToken)).emailVerified).toBe(true);

    await register('spare@example.com');
    const spareLink = linkToken();

    const moved = await authed(accessToken, 'PATCH', '/me', {
      name: 'Ana Petrova',
      email: 'ana.new@example.com',
      currentPassword: PASSWORD,
    });
    expect(moved.statusCode, moved.body).toBe(200);
    expect(currentUserResponseSchema.parse(moved.json()).user.emailVerified).toBe(false);
    expect(sent.at(-1)!.to).toBe('ana.new@example.com');
    const newLink = linkToken();

    // Another account's link confirms that account only.
    expect((await verify(spareLink)).statusCode).toBe(204);
    expect((await me(accessToken)).emailVerified).toBe(false);

    expect((await verify(newLink)).statusCode).toBe(204);
    expect((await me(accessToken)).emailVerified).toBe(true);
  });

  it('does not confirm an email the account has since changed', async () => {
    const { register, me, verify, linkToken } = await setUp();
    const { accessToken, user } = await register('ana@example.com');
    const link = linkToken();
    await db.user.update({ where: { id: user.id }, data: { email: 'other@example.com' } });
    expect((await verify(link)).json().error.code).toBe('VERIFY_LINK_INVALID');
    expect((await me(accessToken)).emailVerified).toBe(false);
  });
});
