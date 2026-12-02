import {
  acceptInvitationResponseSchema,
  authResponseSchema,
  createInvitationResponseSchema,
  invitationPreviewSchema,
  membersResponseSchema,
  clientsResponseSchema,
  receivedInvitationsResponseSchema,
  todayIn,
  transactionSchema,
} from '@montra/shared';
import { afterAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app';
import { fixtures, useTestDb } from './db';
import { createTestApp } from './helpers';

/*
 * Accountants: the owner invites someone by email, they accept the link with
 * that account, and then keep the books (transactions, budgets, the bank
 * balance) without touching the business, its billing or its people.
 */

const PASSWORD = 'correct horse battery';

describe('members and invitations', () => {
  const db = useTestDb();
  let counter = 0;
  const opened: App[] = [];
  afterAll(async () => {
    await Promise.all(opened.map((app) => app.close()));
  });

  async function signUp(app: App, name: string, email = `member${++counter}@example.com`) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { name, email, password: PASSWORD },
    });
    const body = authResponseSchema.parse(res.json());
    return { userId: body.user.id, token: body.accessToken, email };
  }

  async function setUp(env: Record<string, string> = {}) {
    const app = await createTestApp({ AUTH_RATE_LIMIT_MAX: '1000', ...env });
    opened.push(app);
    const business = await db.business.create({ data: fixtures.business({ name: 'Corner Shop' }) });
    const owner = await signUp(app, 'Olga Owner');
    await db.membership.create({
      data: { userId: owner.userId, businessId: business.id, role: 'OWNER' },
    });
    const call = (
      token: string,
      method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
      url: string,
      payload?: object,
    ) =>
      app.inject({
        method,
        url: `/api/v1${url}`,
        headers: { authorization: `Bearer ${token}` },
        payload,
      });
    const biz = `/businesses/${business.id}`;
    /** Invites `email` as `role` and returns the link's token. */
    const invite = async (email: string, role: 'ACCOUNTANT' | 'VIEWER' = 'ACCOUNTANT') => {
      const res = await call(owner.token, 'POST', `${biz}/invitations`, { email, role });
      expect(res.statusCode, res.body).toBe(201);
      return createInvitationResponseSchema.parse(res.json()).token;
    };
    return { app, business, owner, call, biz, invite };
  }

  it('lets the invited account join as accountant, once, with that email only', async () => {
    const { app, business, owner, call, biz, invite } = await setUp();
    const accountant = await signUp(app, 'Anna Accountant', 'anna@books.example');
    const stranger = await signUp(app, 'Sam Stranger');

    // Email in any case: it is stored as accounts store it.
    const token = await invite('  Anna@Books.Example ');
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const listed = membersResponseSchema.parse(
      (await call(owner.token, 'GET', `${biz}/members`)).json(),
    );
    expect(listed.invitations).toMatchObject([
      { email: 'anna@books.example', role: 'ACCOUNTANT', invitedBy: 'Olga Owner', expired: false },
    ]);

    const preview = invitationPreviewSchema.parse(
      (await call(stranger.token, 'GET', `/invitations/${token}`)).json(),
    );
    expect(preview).toMatchObject({
      businessName: 'Corner Shop',
      role: 'ACCOUNTANT',
      forYou: false,
      alreadyMember: false,
    });
    const wrong = await call(stranger.token, 'POST', `/invitations/${token}/accept`);
    expect(wrong.statusCode).toBe(403);
    expect(wrong.json().error.code).toBe('INVITATION_FOR_SOMEONE_ELSE');

    const accepted = await call(accountant.token, 'POST', `/invitations/${token}/accept`);
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(acceptInvitationResponseSchema.parse(accepted.json()).membership).toMatchObject({
      role: 'ACCOUNTANT',
      business: { id: business.id, name: 'Corner Shop' },
    });

    // The link is spent, and the accountant now sees the business as theirs to work in.
    expect((await call(accountant.token, 'POST', `/invitations/${token}/accept`)).statusCode).toBe(
      404,
    );
    const me = await call(accountant.token, 'GET', '/auth/me');
    expect(me.json().memberships).toMatchObject([
      { role: 'ACCOUNTANT', business: { id: business.id } },
    ]);
    const after = membersResponseSchema.parse(
      (await call(owner.token, 'GET', `${biz}/members`)).json(),
    );
    expect(after.members.map((m) => [m.name, m.role])).toEqual([
      ['Olga Owner', 'OWNER'],
      ['Anna Accountant', 'ACCOUNTANT'],
    ]);
    expect(after.invitations).toEqual([]);
  });

  it('lets an accountant keep the books, but not run the business or its people', async () => {
    const { app, call, biz, invite } = await setUp();
    const accountant = await signUp(app, 'Anna Accountant');
    await call(accountant.token, 'POST', `/invitations/${await invite(accountant.email)}/accept`);

    const created = await call(accountant.token, 'POST', `${biz}/transactions`, {
      type: 'EXPENSE',
      amountCents: 4_500,
      description: 'Printer paper',
      category: 'Office',
      date: '2026-11-20',
    });
    expect(created.statusCode, created.body).toBe(201);
    expect(
      (
        await call(accountant.token, 'PUT', `${biz}/budgets`, {
          limits: [{ category: 'Office', limitCents: 10_000 }],
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await call(accountant.token, 'PUT', `${biz}/cash-settings`, {
          balanceCents: 500_000,
          lowBalanceThresholdCents: null,
        })
      ).statusCode,
    ).toBe(200);

    // People are the owner's: an accountant can see them, not invite or remove them.
    expect((await call(accountant.token, 'GET', `${biz}/members`)).statusCode).toBe(200);
    expect(
      (
        await call(accountant.token, 'POST', `${biz}/invitations`, {
          email: 'x@example.com',
          role: 'VIEWER',
        })
      ).statusCode,
    ).toBe(403);
    const listed = membersResponseSchema.parse(
      (await call(accountant.token, 'GET', `${biz}/members`)).json(),
    );
    expect(listed.invitations).toEqual([]);
    expect(listed.members.find((m) => m.you)).toMatchObject({ role: 'ACCOUNTANT' });
  });

  it('keeps viewers to reading, under a message that says so', async () => {
    const { app, call, biz, invite } = await setUp();
    const viewer = await signUp(app, 'Vic Viewer');
    await call(viewer.token, 'POST', `/invitations/${await invite(viewer.email, 'VIEWER')}/accept`);

    const res = await call(viewer.token, 'POST', `${biz}/transactions`, {
      type: 'EXPENSE',
      amountCents: 100,
      description: 'Pen',
      category: 'Office',
      date: '2026-11-20',
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.message).toBe('You can view this business but not change it.');
  });

  it('refuses to invite someone who already has access, and renews a pending link', async () => {
    const { app, owner, call, biz, invite } = await setUp();
    const again = await call(owner.token, 'POST', `${biz}/invitations`, {
      email: owner.email,
      role: 'VIEWER',
    });
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('ALREADY_MEMBER');

    const first = await invite('new@example.com');
    const second = await invite('new@example.com', 'VIEWER');
    expect(second).not.toBe(first);
    const person = await signUp(app, 'New Person', 'new@example.com');
    // The first link no longer works; the second carries the new role.
    expect((await call(person.token, 'GET', `/invitations/${first}`)).statusCode).toBe(404);
    const preview = invitationPreviewSchema.parse(
      (await call(person.token, 'GET', `/invitations/${second}`)).json(),
    );
    expect(preview).toMatchObject({ role: 'VIEWER', forYou: true });

    const { invitations } = membersResponseSchema.parse(
      (await call(owner.token, 'GET', `${biz}/members`)).json(),
    );
    expect(invitations).toHaveLength(1);
    expect(
      (await call(owner.token, 'DELETE', `${biz}/invitations/${invitations[0]!.id}`)).statusCode,
    ).toBe(204);
    expect((await call(person.token, 'GET', `/invitations/${second}`)).statusCode).toBe(404);
  });

  it('does not accept an expired link', async () => {
    const { app, call, invite } = await setUp();
    const person = await signUp(app, 'Late Person', 'late@example.com');
    const token = await invite('late@example.com');
    await db.invitation.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });

    const preview = invitationPreviewSchema.parse(
      (await call(person.token, 'GET', `/invitations/${token}`)).json(),
    );
    expect(preview.expired).toBe(true);
    const res = await call(person.token, 'POST', `/invitations/${token}/accept`);
    expect(res.statusCode).toBe(410);
    expect(res.json().error.code).toBe('INVITATION_EXPIRED');
  });

  it('lets the owner remove people and anyone else leave, but never the owner', async () => {
    const { app, owner, call, biz, invite } = await setUp();
    const anna = await signUp(app, 'Anna');
    const vic = await signUp(app, 'Vic');
    await call(anna.token, 'POST', `/invitations/${await invite(anna.email)}/accept`);
    await call(vic.token, 'POST', `/invitations/${await invite(vic.email, 'VIEWER')}/accept`);

    // Only the owner removes others.
    expect((await call(vic.token, 'DELETE', `${biz}/members/${anna.userId}`)).statusCode).toBe(403);
    expect((await call(owner.token, 'DELETE', `${biz}/members/${anna.userId}`)).statusCode).toBe(
      204,
    );
    // A viewer may leave.
    expect((await call(vic.token, 'DELETE', `${biz}/members/${vic.userId}`)).statusCode).toBe(204);
    // The owner stays.
    const self = await call(owner.token, 'DELETE', `${biz}/members/${owner.userId}`);
    expect(self.statusCode).toBe(409);
    expect(self.json().error.code).toBe('OWNER_CANNOT_LEAVE');

    const { members } = membersResponseSchema.parse(
      (await call(owner.token, 'GET', `${biz}/members`)).json(),
    );
    expect(members.map((m) => m.name)).toEqual(['Olga Owner']);
    expect((await call(anna.token, 'GET', `${biz}/members`)).statusCode).toBe(404);
  });

  it('keeps the shared demo viewer in the demo business', async () => {
    const { app, call, biz, invite } = await setUp({ DEMO_VIEWER_EMAIL: 'judge@demo.example' });
    const judge = await signUp(app, 'Judge', 'judge@demo.example');
    await call(judge.token, 'POST', `/invitations/${await invite(judge.email, 'VIEWER')}/accept`);

    const res = await call(judge.token, 'DELETE', `${biz}/members/${judge.userId}`);
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('PROTECTED_ACCOUNT');
  });

  it('does not count a client firm against the accountant’s own plan', async () => {
    const { app, call, invite } = await setUp();
    const anna = await signUp(app, 'Anna');
    // Anna's own firm uses up her Free plan's one business…
    const own = await db.business.create({
      data: fixtures.business({ name: 'Anna’s Bookkeeping' }),
    });
    await db.membership.create({
      data: { userId: anna.userId, businessId: own.id, role: 'OWNER' },
    });

    // …and a client's firm still joins: only businesses she owns count.
    const res = await call(anna.token, 'POST', `/invitations/${await invite(anna.email)}/accept`);
    expect(res.statusCode, res.body).toBe(200);
    const me = await call(anna.token, 'GET', '/auth/me');
    expect(me.json().memberships.map((m: { role: string }) => m.role)).toEqual([
      'OWNER',
      'ACCOUNTANT',
    ]);
  });

  it('signs an accountant up as one, and everyone else as running a business', async () => {
    const { app } = await setUp();
    const register = (email: string, accountType?: string) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { name: 'X', email, password: PASSWORD, ...(accountType && { accountType }) },
      });

    const accountant = authResponseSchema.parse(
      (await register('acc@example.com', 'ACCOUNTANT')).json(),
    );
    expect(accountant.user.accountType).toBe('ACCOUNTANT');
    expect(accountant.memberships).toEqual([]);
    const owner = authResponseSchema.parse((await register('own@example.com')).json());
    expect(owner.user.accountType).toBe('BUSINESS');
    expect((await register('bad@example.com', 'AUDITOR')).statusCode).toBe(400);
  });

  it('lists the invitations waiting for an account’s email, and accepts one without its link', async () => {
    const { app, business, call, invite } = await setUp();
    // Invited before signing up: the invitation waits for the email.
    await invite('anna@books.example');
    const anna = await signUp(app, 'Anna', 'anna@books.example');
    const sam = await signUp(app, 'Sam');

    const { invitations } = receivedInvitationsResponseSchema.parse(
      (await call(anna.token, 'GET', '/invitations')).json(),
    );
    expect(invitations).toMatchObject([
      { businessName: 'Corner Shop', role: 'ACCOUNTANT', invitedBy: 'Olga Owner' },
    ]);
    expect(
      receivedInvitationsResponseSchema.parse((await call(sam.token, 'GET', '/invitations')).json())
        .invitations,
    ).toEqual([]);

    // Someone else cannot take it by its id.
    const stolen = await call(
      sam.token,
      'POST',
      `/invitations/received/${invitations[0]!.id}/accept`,
    );
    expect(stolen.statusCode).toBe(404);

    const res = await call(
      anna.token,
      'POST',
      `/invitations/received/${invitations[0]!.id}/accept`,
    );
    expect(res.statusCode, res.body).toBe(200);
    expect(acceptInvitationResponseSchema.parse(res.json()).membership).toMatchObject({
      role: 'ACCOUNTANT',
      business: { id: business.id },
    });
    expect(
      receivedInvitationsResponseSchema.parse(
        (await call(anna.token, 'GET', '/invitations')).json(),
      ).invitations,
    ).toEqual([]);
  });

  it('leaves expired invitations off the list', async () => {
    const { app, call, invite } = await setUp();
    await invite('late@example.com');
    await db.invitation.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const late = await signUp(app, 'Late', 'late@example.com');
    expect(
      receivedInvitationsResponseSchema.parse(
        (await call(late.token, 'GET', '/invitations')).json(),
      ).invitations,
    ).toEqual([]);
  });

  it('records who added and who last edited each transaction', async () => {
    const { app, owner, call, biz, invite } = await setUp();
    const anna = await signUp(app, 'Anna Accountant');
    await call(anna.token, 'POST', `/invitations/${await invite(anna.email)}/accept`);

    const added = transactionSchema.parse(
      (
        await call(anna.token, 'POST', `${biz}/transactions`, {
          type: 'EXPENSE',
          amountCents: 4_500,
          description: 'Printer paper',
          category: 'Office',
          date: '2026-11-20',
        })
      ).json(),
    );
    expect(added).toMatchObject({
      createdBy: { id: anna.userId, name: 'Anna Accountant' },
      updatedBy: null,
    });

    const edited = transactionSchema.parse(
      (
        await call(owner.token, 'PATCH', `${biz}/transactions/${added.id}`, { amountCents: 5_000 })
      ).json(),
    );
    expect(edited).toMatchObject({
      createdBy: { name: 'Anna Accountant' },
      updatedBy: { id: owner.userId, name: 'Olga Owner' },
    });
  });

  it('shows each client firm at a glance: cash, this month, the last change and alerts', async () => {
    const { app, business, call, biz, invite } = await setUp();
    const anna = await signUp(app, 'Anna Accountant');
    await call(anna.token, 'POST', `/invitations/${await invite(anna.email)}/accept`);
    const today = todayIn('Europe/Sofia');
    const add = (type: 'INCOME' | 'EXPENSE', amountCents: number, category: string, date = today) =>
      call(anna.token, 'POST', `${biz}/transactions`, {
        type,
        amountCents,
        description: `${category} ${amountCents}`,
        category,
        date,
      });
    // Income and spending today, a budget it already passes, and a warning level above the balance.
    await add('INCOME', 100_000, 'Sales');
    await add('EXPENSE', 30_000, 'Office');
    await call(anna.token, 'PUT', `${biz}/budgets`, {
      limits: [{ category: 'Office', limitCents: 20_000 }],
    });
    await call(anna.token, 'PUT', `${biz}/cash-settings`, {
      balanceCents: null,
      lowBalanceThresholdCents: 1_000_000,
    });
    // An outsider's firm never shows.
    const other = await db.business.create({ data: fixtures.business({ name: 'Elsewhere' }) });

    const res = await call(anna.token, 'GET', '/clients');
    expect(res.statusCode, res.body).toBe(200);
    const { clients } = clientsResponseSchema.parse(res.json());
    expect(clients).toHaveLength(1);
    expect(clients[0]).toMatchObject({
      business: { id: business.id, name: 'Corner Shop' },
      role: 'ACCOUNTANT',
      balanceCents: 70_000,
      monthIncomeCents: 100_000,
      monthExpenseCents: 30_000,
      transactionCount: 2,
      lastActivity: { by: 'Anna Accountant', kind: 'ADDED' },
      alerts: { overBudget: 1 },
    });
    expect(clients[0]!.alerts.lowBalance).not.toBeNull();
    expect(clients.map((c) => c.business.id)).not.toContain(other.id);
  });
});
