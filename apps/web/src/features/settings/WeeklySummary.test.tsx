import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetSessionForTests } from '../../api/session';
import { useUiStore } from '../../stores/ui';
import { apiError, authBody, jsonResponse, mockApi, profile } from '../../test/authApi';
import { renderApp } from '../../test/renderApp';
import { SettingsPage } from './SettingsPage';

/*
 * Settings → Notifications → Weekly summary: kept on the server, since the
 * email goes out from there, in the reader's language.
 */

const SAVE = 'PUT /api/v1/auth/me/weekly-summary';

beforeEach(resetSessionForTests);
afterEach(() => {
  resetSessionForTests();
  useUiStore.setState({ language: 'en' });
});

function setUp(emailVerified = true) {
  const me = profile();
  me.user = { ...me.user, emailVerified };
  const sent: unknown[] = [];
  mockApi({
    'POST /api/v1/auth/refresh': () => jsonResponse(authBody(me)),
    'GET /api/v1/auth/me': () => jsonResponse(me),
    'GET /api/v1/health': () => apiError(503, 'SERVICE_UNAVAILABLE', 'Unavailable.'),
    [SAVE]: (init) => {
      sent.push(JSON.parse(String(init.body)));
      return new Response(null, { status: 204 });
    },
  });
  renderApp('/settings', <SettingsPage />);
  return { sent };
}

describe('the weekly summary switch', () => {
  it('turns Monday’s email on, on the server, in the reader’s language', async () => {
    useUiStore.setState({ language: 'bg' });
    const { sent } = setUp();
    const u = userEvent.setup();

    const toggle = await screen.findByRole('switch', { name: /Седмично обобщение/ });
    expect(toggle).not.toBeChecked();
    await u.click(toggle);

    expect(await screen.findByRole('switch', { name: /Седмично обобщение/ })).toBeChecked();
    expect(sent).toEqual([{ enabled: true, language: 'bg' }]);
  });

  it('says the email needs confirming first', async () => {
    setUp(false);
    expect(
      await screen.findByText(
        'Confirm your email first: the summary goes only to a confirmed address.',
      ),
    ).toBeInTheDocument();
  });
});
