import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetSessionForTests } from '../../api/session';
import { useToastStore } from '../../stores/toasts';
import { useUiStore } from '../../stores/ui';
import { apiError, authBody, jsonResponse, mockApi, noBusiness, profile } from '../../test/authApi';
import { renderApp } from '../../test/renderApp';
import { SettingsPage } from '../settings/SettingsPage';

/*
 * A forgotten password (a link by email, then a new password and sign-in
 * again) and the profile in Settings: name, email and password.
 */

const REFRESH = 'POST /api/v1/auth/refresh';
const ME = 'GET /api/v1/auth/me';
const PATCH_ME = 'PATCH /api/v1/auth/me';
const PASSWORD = 'PUT /api/v1/auth/password';
const FORGOT = 'POST /api/v1/auth/forgot-password';
const RESET = 'POST /api/v1/auth/reset-password';
const HEALTH = 'GET /api/v1/health';
const TOKEN = 'R'.repeat(43);

const noSession = () =>
  apiError(401, 'INVALID_REFRESH_TOKEN', 'Your session has ended. Sign in again.');
const bodyOf = (init: RequestInit) => JSON.parse(String(init.body)) as Record<string, unknown>;

beforeEach(() => {
  resetSessionForTests();
  useToastStore.setState({ toasts: [] });
});
afterEach(() => {
  resetSessionForTests();
  useUiStore.setState({ language: 'en' });
});

describe('a forgotten password', () => {
  it('sends a link from the sign-in page, in the reader’s language, without saying if the account exists', async () => {
    useUiStore.setState({ language: 'bg' });
    const sent: unknown[] = [];
    mockApi({
      [REFRESH]: noSession,
      [FORGOT]: (init) => {
        sent.push(bodyOf(init));
        return new Response(null, { status: 204 });
      },
    });
    const router = renderApp('/login');
    const u = userEvent.setup();

    await u.click(await screen.findByRole('link', { name: 'Забравена парола?' }));
    expect(router.state.location.pathname).toBe('/forgot-password');

    await u.click(screen.getByRole('button', { name: 'Изпрати връзка' }));
    expect(sent).toEqual([]);

    await u.type(screen.getByLabelText('Имейл'), ' Ana@Example.com ');
    await u.click(screen.getByRole('button', { name: 'Изпрати връзка' }));

    expect(await screen.findByRole('heading', { name: 'Проверете имейла си' })).toBeVisible();
    expect(screen.getByText(/Ако ana@example\.com има профил в Montra/)).toBeVisible();
    expect(sent).toEqual([{ email: 'ana@example.com', language: 'bg' }]);
  });

  it('sets the new password from the link, then asks to sign in with it', async () => {
    const sent: unknown[] = [];
    mockApi({
      [REFRESH]: noSession,
      [RESET]: (init) => {
        sent.push(bodyOf(init));
        return new Response(null, { status: 204 });
      },
    });
    const router = renderApp(`/reset-password/${TOKEN}`);
    const u = userEvent.setup();

    const field = await screen.findByLabelText('New password');
    await u.type(field, 'too short');
    await u.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(field).toHaveAccessibleDescription('Use at least 10 characters.');
    expect(sent).toEqual([]);

    await u.clear(field);
    await u.type(field, 'a brand new passphrase');
    await u.click(screen.getByRole('button', { name: 'Save new password' }));

    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeVisible();
    expect(router.state.location.pathname).toBe('/login');
    expect(
      screen.getByText('Your password has been changed. Sign in with the new one.'),
    ).toBeVisible();
    expect(sent).toEqual([{ token: TOKEN, password: 'a brand new passphrase' }]);
  });

  it('says when a link is spent, with a way to ask for a new one', async () => {
    mockApi({
      [REFRESH]: noSession,
      [RESET]: () =>
        apiError(
          400,
          'RESET_LINK_INVALID',
          'This reset link is not valid any more. Ask for a new one.',
        ),
    });
    renderApp(`/reset-password/${TOKEN}`);
    const u = userEvent.setup();

    await u.type(await screen.findByLabelText('New password'), 'a brand new passphrase');
    await u.click(screen.getByRole('button', { name: 'Save new password' }));

    expect(
      await screen.findByRole('heading', { name: 'This link is not valid any more' }),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ask for a new link' })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
  });

  it('turns away a malformed link without asking the server', async () => {
    const api = mockApi({ [REFRESH]: noSession });
    renderApp('/reset-password/not-a-token');
    expect(
      await screen.findByRole('heading', { name: 'This link is not valid any more' }),
    ).toBeVisible();
    expect(api.calls(RESET)).toHaveLength(0);
  });
});

describe('the profile in Settings', () => {
  function setUp(routes: Record<string, (init: RequestInit) => Response> = {}) {
    let me = profile();
    const sent: { key: string; body: Record<string, unknown> }[] = [];
    const api = mockApi({
      [REFRESH]: () => jsonResponse(authBody()),
      [ME]: () => jsonResponse(me),
      [HEALTH]: () => apiError(503, 'SERVICE_UNAVAILABLE', 'Unavailable.'),
      [PATCH_ME]: (init) => {
        const body = bodyOf(init);
        sent.push({ key: PATCH_ME, body });
        me = { ...me, user: { ...me.user, name: String(body.name), email: String(body.email) } };
        return jsonResponse(me);
      },
      [PASSWORD]: (init) => {
        sent.push({ key: PASSWORD, body: bodyOf(init) });
        return new Response(null, { status: 204 });
      },
      ...routes,
    });
    renderApp('/settings', <SettingsPage />);
    return { api, sent };
  }

  it('saves a new name, and asks for the password only to change the email', async () => {
    const { sent } = setUp();
    const u = userEvent.setup();
    const profileSection = await screen.findByRole('form', { name: 'Profile' });
    const save = within(profileSection).getByRole('button', { name: 'Save changes' });
    expect(save).toBeDisabled();

    const name = within(profileSection).getByLabelText('Full name');
    await u.clear(name);
    await u.type(name, 'Ana Ivanova');
    expect(within(profileSection).queryByLabelText('Current password')).not.toBeInTheDocument();
    await u.click(save);
    expect(await screen.findByText('Profile saved')).toBeInTheDocument();
    expect(sent).toEqual([
      { key: PATCH_ME, body: { name: 'Ana Ivanova', email: 'ana@example.com', language: 'en' } },
    ]);

    const email = within(profileSection).getByLabelText('Email');
    await u.clear(email);
    await u.type(email, 'Ana.New@Example.com');
    const current = within(profileSection).getByLabelText('Current password');
    await u.click(within(profileSection).getByRole('button', { name: 'Save changes' }));
    expect(current).toHaveAccessibleDescription(
      'Enter your current password to change your email.',
    );
    expect(sent).toHaveLength(1);

    await u.type(current, 'correct horse battery');
    await u.click(within(profileSection).getByRole('button', { name: 'Save changes' }));
    await screen.findAllByText('Profile saved');
    expect(sent.at(-1)).toEqual({
      key: PATCH_ME,
      body: {
        name: 'Ana Ivanova',
        email: 'ana.new@example.com',
        currentPassword: 'correct horse battery',
        language: 'en',
      },
    });
    expect(within(profileSection).getByLabelText('Email')).toHaveValue('ana.new@example.com');
  });

  it('changes the password, and shows a wrong current one', async () => {
    let wrong = true;
    const { sent } = setUp({
      [PASSWORD]: (init) => {
        sent.push({ key: PASSWORD, body: bodyOf(init) });
        return wrong
          ? apiError(403, 'INVALID_PASSWORD', 'Incorrect password.')
          : new Response(null, { status: 204 });
      },
    });
    const u = userEvent.setup();
    const form = await screen.findByRole('form', { name: 'Password' });

    await u.type(within(form).getByLabelText('Current password'), 'not my password');
    await u.type(within(form).getByLabelText('New password'), 'a brand new passphrase');
    await u.click(within(form).getByRole('button', { name: 'Change password' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('Incorrect password.');

    wrong = false;
    await u.clear(within(form).getByLabelText('Current password'));
    await u.type(within(form).getByLabelText('Current password'), 'correct horse battery');
    await u.click(within(form).getByRole('button', { name: 'Change password' }));
    expect(
      await screen.findByText('Password changed. Your other devices are signed out.'),
    ).toBeInTheDocument();
    expect(within(form).getByLabelText('New password')).toHaveValue('');
    expect(sent.at(-1)).toEqual({
      key: PASSWORD,
      body: { currentPassword: 'correct horse battery', newPassword: 'a brand new passphrase' },
    });
  });
});

describe('confirming the email', () => {
  const VERIFY = 'POST /api/v1/auth/verify-email';
  const RESEND = 'POST /api/v1/auth/verify-email/resend';

  it('confirms from the link, then offers to sign in', async () => {
    const sent: unknown[] = [];
    mockApi({
      [REFRESH]: noSession,
      [VERIFY]: (init) => {
        sent.push(bodyOf(init));
        return new Response(null, { status: 204 });
      },
    });
    renderApp(`/verify-email/${TOKEN}`);

    expect(await screen.findByRole('heading', { name: 'Email confirmed' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    expect(sent).toEqual([{ token: TOKEN }]);
  });

  it('says when a confirmation link is spent', async () => {
    mockApi({
      [REFRESH]: noSession,
      [VERIFY]: () =>
        apiError(400, 'VERIFY_LINK_INVALID', 'This confirmation link is not valid any more.'),
    });
    renderApp(`/verify-email/${TOKEN}`);
    expect(
      await screen.findByRole('heading', { name: 'This link is not valid any more' }),
    ).toBeVisible();
  });

  it('reminds an unconfirmed account, and sends the link again on request', async () => {
    const sent: unknown[] = [];
    const me = profile({
      ...noBusiness(),
      user: {
        id: 'user-3',
        email: 'anna@books.example',
        name: 'Anna Ivanova',
        accountType: 'ACCOUNTANT',
        emailVerified: false,
        weeklySummary: false,
      },
    });
    mockApi({
      [REFRESH]: () => jsonResponse(authBody(me)),
      [ME]: () => jsonResponse(me),
      'GET /api/v1/invitations': () => jsonResponse({ invitations: [] }),
      'GET /api/v1/clients': () => jsonResponse({ clients: [] }),
      [RESEND]: (init) => {
        sent.push(bodyOf(init));
        return new Response(null, { status: 204 });
      },
    });
    renderApp('/clients');
    const u = userEvent.setup();

    expect(
      await screen.findByText(/Confirm your email: we sent a link to anna@books\.example/),
    ).toBeVisible();
    await u.click(screen.getByRole('button', { name: 'Send again' }));
    expect(await screen.findByText('Sent. Check your inbox (and spam).')).toBeVisible();
    expect(sent).toEqual([{ language: 'en' }]);
  });
});
