import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resetSessionForTests } from '../../api/session';
import { TopBar } from '../../app/TopBar';
import { apiError } from '../../test/authApi';
import { ledgerServer, transaction } from '../../test/ledgerApi';
import { polyfillRadix, renderTransactions } from '../../test/renderTransactions';
import { useAssistantStore } from './store';

/*
 * The panel's own behaviour, whatever writes the answers: what it does when
 * the figures cannot be loaded, stopping, and keeping the conversation.
 * Opened on the account page stand-in, so nothing else on the page reads
 * the cash flow or the budgets.
 */

const topBar = <TopBar onOpenNavigation={() => {}} />;
const FAILED = 'I couldn’t reach your figures just now.';

/** Rent every month and a sale every week, so there is a month to read and payments due. */
const shop = () => [
  ...['2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01'].map((date, i) =>
    transaction({
      id: `rent-${i}`,
      type: 'EXPENSE',
      amountCents: 120_000,
      description: 'Shop rent',
      category: 'Rent',
      date,
    }),
  ),
  ...Array.from({ length: 12 }, (_, i) =>
    transaction({
      id: `sale-${i}`,
      type: 'INCOME',
      amountCents: 80_000,
      description: `Order ${i}`,
      category: 'Sales',
      date: new Date(Date.UTC(2026, 10, 9 - 7 * i)).toISOString().slice(0, 10),
    }),
  ),
];

// Reduced motion: the thinking steps pass quickly and answers render whole.
const matchMedia = window.matchMedia;
beforeAll(() => {
  polyfillRadix();
  // jsdom does not scroll elements; the panel follows the conversation with scrollTo.
  Element.prototype.scrollTo ??= () => {};
  window.matchMedia = (query: string) => ({
    ...matchMedia(query),
    matches: query.includes('prefers-reduced-motion'),
  });
});
afterAll(() => {
  window.matchMedia = matchMedia;
});
beforeEach(() => {
  resetSessionForTests();
  useAssistantStore.setState({ open: false, businessId: null, messages: [] });
});
afterEach(resetSessionForTests);

async function openPanel() {
  const u = userEvent.setup();
  await u.click(await screen.findByRole('button', { name: 'Ask Montra' }));
  return { u, panel: await screen.findByRole('dialog', { name: 'Ask Montra' }) };
}

describe('Ask Montra', () => {
  it('offers to try again when the budgets cannot be loaded, instead of thinking forever', async () => {
    const api = ledgerServer({
      transactions: shop(),
      budgets: [{ category: 'Rent', limitCents: 150_000 }],
    });
    api.state.override = (method, url) =>
      method === 'GET' && url.pathname.endsWith('/budgets')
        ? apiError(404, 'NOT_FOUND', 'Budgets not found.')
        : undefined;
    renderTransactions('/settings', topBar);
    const { u, panel } = await openPanel();

    await u.click(within(panel).getByRole('button', { name: 'Am I on budget this month?' }));
    expect(await within(panel).findByText(FAILED, {}, { timeout: 3000 })).toBeInTheDocument();
    // No longer busy: the composer can send again.
    expect(within(panel).getByRole('button', { name: 'Send' })).toBeInTheDocument();

    api.state.override = null;
    await u.click(within(panel).getByRole('button', { name: 'Try again' }));
    expect(
      await within(panel).findByRole('link', { name: 'Open Budgets' }, { timeout: 3000 }),
    ).toBeInTheDocument();
    // The earlier answer stays as it was; only the new one succeeded.
    expect(within(panel).getAllByText(FAILED)).toHaveLength(1);
  });

  it('says it cannot reach the figures when the cash flow fails', async () => {
    const api = ledgerServer({ transactions: shop() });
    api.state.override = (method, url) =>
      method === 'GET' && url.pathname.endsWith('/cash-flow')
        ? apiError(404, 'NOT_FOUND', 'Cash flow not found.')
        : undefined;
    renderTransactions('/settings', topBar);
    const { u, panel } = await openPanel();

    expect(await within(panel).findByText('Can’t reach your figures')).toBeInTheDocument();
    await u.click(within(panel).getByRole('button', { name: 'When will cash be tightest?' }));
    expect(await within(panel).findByText(FAILED, {}, { timeout: 3000 })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('stops a question while it is still reading the figures', async () => {
    const api = ledgerServer({ transactions: shop() });
    // The cash flow never arrives, so the question waits until it is stopped.
    api.state.override = (method, url) =>
      method === 'GET' && url.pathname.endsWith('/cash-flow')
        ? (new Promise<Response>(() => {}) as unknown as Response)
        : undefined;
    renderTransactions('/settings', topBar);
    const { u, panel } = await openPanel();

    await u.click(within(panel).getByRole('button', { name: 'When will cash be tightest?' }));
    await u.click(await within(panel).findByRole('button', { name: 'Stop answering' }));

    expect(await within(panel).findByText('Stopped.')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Send' })).toBeDisabled();
    expect(within(panel).getByRole('button', { name: 'New conversation' })).toBeEnabled();
  });

  it('keeps the conversation when the panel closes, and starts over on New conversation', async () => {
    ledgerServer({ transactions: shop() });
    renderTransactions('/settings', topBar);
    const { u, panel } = await openPanel();
    const question = /What’s due in the next 30 days\?/;

    await u.click(within(panel).getByRole('button', { name: question }));
    const newConversation = within(panel).getByRole('button', { name: 'New conversation' });
    await waitFor(() => expect(newConversation).toBeEnabled(), { timeout: 3000 });

    await u.click(within(panel).getByRole('button', { name: 'Close Ask Montra' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const reopened = (await openPanel()).panel;
    expect(within(within(reopened).getByRole('log')).getByText(question)).toBeInTheDocument();

    await u.click(within(reopened).getByRole('button', { name: 'New conversation' }));
    expect(within(reopened).queryByRole('log')).not.toBeInTheDocument();
    expect(within(reopened).getByText('Try asking')).toBeInTheDocument();
  });
});
