import type { BusinessResponse } from '@montra/shared';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resetSessionForTests } from '../../api/session';
import { useToastStore } from '../../stores/toasts';
import { apiError, authBody, jsonResponse, mockApi, profile } from '../../test/authApi';
import { renderApp } from '../../test/renderApp';
import { polyfillRadix } from '../../test/renderTransactions';
import { SettingsPage } from './SettingsPage';

/*
 * Settings → Business: the owner edits the name, type, currency and time zone;
 * the currency stays once money is recorded; everyone else only reads.
 */

const REFRESH = 'POST /api/v1/auth/refresh';
const ME = 'GET /api/v1/auth/me';
const HEALTH = 'GET /api/v1/health';
const BUSINESS = 'GET /api/v1/businesses/biz-1';
const SAVE = 'PATCH /api/v1/businesses/biz-1';

const business = (overrides: Partial<BusinessResponse> = {}): BusinessResponse => ({
  role: 'OWNER',
  currencyLocked: false,
  ...overrides,
  business: {
    id: 'biz-1',
    slug: 'techstore',
    name: 'TechStore',
    currency: 'EUR',
    timezone: 'Europe/Sofia',
    industry: 'Consumer electronics',
    fiscalYearStartMonth: 1,
    lowBalanceThresholdCents: null,
    ...overrides.business,
  },
});

function setUp(start: BusinessResponse) {
  let current = start;
  const saved: unknown[] = [];
  const me = profile({
    memberships: [{ ...profile().memberships[0]!, role: start.role }],
  });
  mockApi({
    [REFRESH]: () => jsonResponse(authBody(me)),
    [ME]: () => jsonResponse(me),
    [HEALTH]: () => apiError(503, 'SERVICE_UNAVAILABLE', 'Unavailable.'),
    [BUSINESS]: () => jsonResponse(current),
    [SAVE]: (init) => {
      const body = JSON.parse(String(init.body)) as BusinessResponse['business'];
      saved.push(body);
      current = business({ ...current, business: { ...current.business, ...body } });
      return jsonResponse(current);
    },
  });
  renderApp('/settings', <SettingsPage />);
  return { saved };
}

beforeAll(polyfillRadix);
beforeEach(() => {
  resetSessionForTests();
  useToastStore.setState({ toasts: [] });
});
afterEach(resetSessionForTests);

describe('business details in Settings', () => {
  it('lets the owner rename the business and change its currency while nothing is recorded', async () => {
    const { saved } = setUp(business());
    const u = userEvent.setup();
    const form = await screen.findByRole('form', { name: 'Business' });
    const save = within(form).getByRole('button', { name: 'Save changes' });
    expect(save).toBeDisabled();

    const name = await within(form).findByDisplayValue('TechStore');
    await u.clear(name);
    await u.type(name, 'TechStore Ltd');
    await u.click(within(form).getByRole('combobox', { name: 'Currency' }));
    await u.click(await screen.findByRole('option', { name: /USD/ }));
    await u.click(save);

    expect(await screen.findByText('Business details saved')).toBeInTheDocument();
    expect(saved).toEqual([
      {
        name: 'TechStore Ltd',
        industry: 'Consumer electronics',
        currency: 'USD',
        timezone: 'Europe/Sofia',
      },
    ]);
  });

  it('keeps the currency once money is recorded, and says why', async () => {
    setUp(business({ currencyLocked: true }));
    const form = await screen.findByRole('form', { name: 'Business' });
    await within(form).findByDisplayValue('TechStore');

    expect(within(form).getByRole('combobox', { name: 'Currency' })).toBeDisabled();
    expect(within(form).getByText(/Fixed once money is recorded/)).toBeInTheDocument();
    // The rest stays editable.
    expect(within(form).getByLabelText('Business name')).not.toHaveAttribute('readonly');
  });

  it('shows the details read-only to everyone but the owner', async () => {
    setUp(business({ role: 'ACCOUNTANT' }));
    const form = await screen.findByRole('form', { name: 'Business' });
    await within(form).findByDisplayValue('TechStore');

    expect(within(form).getByLabelText('Business name')).toHaveAttribute('readonly');
    expect(within(form).getByRole('combobox', { name: 'Currency' })).toBeDisabled();
    expect(within(form).queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    expect(within(form).getByText('Only the owner can change these.')).toBeInTheDocument();
  });
});
