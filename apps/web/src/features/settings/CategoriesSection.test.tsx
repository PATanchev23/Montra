import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resetSessionForTests } from '../../api/session';
import { BUSINESS_ID, ledgerServer, transaction } from '../../test/ledgerApi';
import { renderApp } from '../../test/renderApp';
import { polyfillRadix } from '../../test/renderTransactions';
import { CategoriesSection } from './CategoriesSection';
import { SettingsPage } from './SettingsPage';

/*
 * Settings → Categories: names that look like one category, merged in one
 * click, and rules that file transactions by what they mention.
 */

const books = () => [
  ...['Shipping', 'Shipping', 'shipping costs', 'Sales'].map((category, i) =>
    transaction({
      id: `t${i}`,
      type: category === 'Sales' ? 'INCOME' : 'EXPENSE',
      category,
      description: `Order ${i}`,
    }),
  ),
  transaction({ id: 'meta', description: 'Meta ads invoice', category: 'Card payments' }),
];

beforeAll(polyfillRadix);
beforeEach(resetSessionForTests);
afterEach(resetSessionForTests);

const show = (canEdit = true) =>
  renderApp('/settings', <CategoriesSection businessId={BUSINESS_ID} canEdit={canEdit} />);

describe('categories in settings', () => {
  it('asks before merging names that look like one category, under the most used', async () => {
    const api = ledgerServer({ transactions: books() });
    show();
    const u = userEvent.setup();
    const group = await screen.findByRole('group', { name: 'Shipping, shipping costs' });
    await u.click(within(group).getByRole('button', { name: 'Merge into “Shipping”' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Merge categories' });
    expect(within(dialog).getByText(/cannot be undone/)).toBeInTheDocument();
    expect(api.bodies('POST', /\/categories\/merge$/)).toEqual([]);
    await u.click(within(dialog).getByRole('button', { name: 'Merge' }));
    await waitFor(() =>
      expect(api.bodies('POST', /\/categories\/merge$/)).toEqual([
        { from: ['Shipping', 'shipping costs'], into: 'Shipping' },
      ]),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('group', { name: 'Shipping, shipping costs' }),
      ).not.toBeInTheDocument(),
    );
  });

  it('lets the owner leave a name out and choose the one to keep', async () => {
    const api = ledgerServer({
      transactions: [
        ...books(),
        transaction({ id: 'typo', category: 'Shiping', description: 'Courier' }),
      ],
    });
    show();
    const u = userEvent.setup();
    const group = await screen.findByRole('group', { name: 'Shiping, Shipping, shipping costs' });
    await u.click(within(group).getByRole('button', { name: /^Merge into/ }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Merge categories' });
    await u.click(within(dialog).getByRole('checkbox', { name: /^shipping costs/ }));
    await u.selectOptions(within(dialog).getByLabelText('Keep the name'), 'Shiping');
    await u.click(within(dialog).getByRole('button', { name: 'Merge' }));
    await waitFor(() =>
      expect(api.bodies('POST', /\/categories\/merge$/)).toEqual([
        { from: ['Shiping', 'Shipping'], into: 'Shiping' },
      ]),
    );
  });

  it('adds a rule, refiling what it matches when asked, and deletes it', async () => {
    const api = ledgerServer({ transactions: books() });
    show();
    const u = userEvent.setup();
    await u.type(await screen.findByLabelText('When the description mentions'), 'meta ads');
    await u.selectOptions(screen.getByLabelText('For'), 'EXPENSE');
    await u.type(screen.getByLabelText('File it under'), 'Advertising');
    await u.click(
      screen.getByRole('checkbox', { name: 'Also refile the transactions it matches now' }),
    );
    await u.click(screen.getByRole('button', { name: 'Add rule' }));

    await waitFor(() =>
      expect(api.bodies('POST', /\/categories\/rules$/)).toEqual([
        { type: 'EXPENSE', contains: 'meta ads', category: 'Advertising', applyToExisting: true },
      ]),
    );
    const rule = await screen.findByRole('listitem', { name: /“meta ads” → Advertising/ });
    expect(within(rule).getByText('Expenses')).toBeInTheDocument();
    await u.click(within(rule).getByRole('button', { name: 'Delete rule “meta ads”' }));
    await waitFor(() =>
      expect(screen.queryByRole('listitem', { name: /“meta ads”/ })).not.toBeInTheDocument(),
    );
  });

  it('is a section of the settings page', async () => {
    ledgerServer({ transactions: books() });
    renderApp('/settings', <SettingsPage />);
    const section = await screen.findByRole('region', { name: 'Categories' });
    expect(await within(section).findByRole('button', { name: 'Add rule' })).toBeInTheDocument();
  });

  it('shows a viewer the rules without ways to change them', async () => {
    ledgerServer({ transactions: books(), role: 'VIEWER' });
    show(false);
    expect(await screen.findByText(/Only the owner or the accountant/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add rule' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Merge into/ })).not.toBeInTheDocument();
  });
});
