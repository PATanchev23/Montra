import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSessionForTests } from '../../api/session';
import { useToastStore } from '../../stores/toasts';
import { authBody, jsonResponse, mockApi, profile } from '../../test/authApi';
import { polyfillRadix } from '../../test/renderTransactions';
import { renderApp } from '../../test/renderApp';
import { ReviewPage } from './ReviewPage';

/*
 * The To review page: filtering the list, and checking a receipt that reads
 * other figures than the transaction it was kept with.
 */

const firm = profile().memberships[0]!;
const shop = { ...firm, role: 'ACCOUNTANT' as const };
const corner = {
  role: 'ACCOUNTANT' as const,
  business: { ...firm.business, id: 'biz-2', slug: 'corner-cafe', name: 'Corner Café' },
};
const me = profile({
  user: {
    id: 'user-3',
    email: 'anna@books.example',
    name: 'Anna Ivanova',
    accountType: 'ACCOUNTANT',
    emailVerified: true,
    weeklySummary: false,
  },
  memberships: [shop, corner],
});
const now = new Date();
const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

const t = (
  id: string,
  description: string,
  amountCents: number,
  day: string,
  receiptId: string | null = null,
) => ({
  id,
  type: 'EXPENSE' as const,
  amountCents,
  description,
  category: 'Supplies',
  date: `${month}-${day}`,
  importSource: null,
  importBatchId: null,
  externalId: null,
  createdAt: `${month}-${day}T09:00:00.000Z`,
  updatedAt: `${month}-${day}T09:00:00.000Z`,
  createdBy: null,
  updatedBy: null,
  receiptId,
});

beforeEach(() => {
  polyfillRadix();
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:receipt'), revokeObjectURL: vi.fn() });
  resetSessionForTests();
  useToastStore.setState({ toasts: [] });
});
afterEach(() => resetSessionForTests());

describe('the To review page', () => {
  it('compares a receipt with its transaction and takes the receipt’s amount', async () => {
    const paper = t('t1', 'Office Depot, printer paper', 4_620, '12', 'r1');
    const laptop = t('t2', 'Laptop', 145_000, '20');
    const courier = t('t3', 'Speedy courier', 8_400, '10');
    const copy = t('t4', 'Speedy courier', 8_400, '11');
    let mismatch = true;
    const biz = `/api/v1/businesses/${shop.business.id}`;
    const api = mockApi({
      'POST /api/v1/auth/refresh': () => jsonResponse(authBody(me)),
      'GET /api/v1/auth/me': () => jsonResponse(me),
      [`GET /api/v1/clients/review?month=${month}`]: () =>
        jsonResponse({
          month,
          clients: [
            {
              business: shop.business,
              role: 'ACCOUNTANT',
              items: [
                ...(mismatch
                  ? [
                      {
                        kind: 'RECEIPT_MISMATCH',
                        id: 'RECEIPT_MISMATCH:t1',
                        transaction: paper,
                        receipt: { amountCents: 4_260, date: `${month}-12` },
                      },
                    ]
                  : []),
                { kind: 'NO_RECEIPT', id: 'NO_RECEIPT:t2', transaction: laptop },
              ],
            },
            {
              business: corner.business,
              role: 'ACCOUNTANT',
              items: [{ kind: 'DUPLICATE', id: 'DUPLICATE:t3', transactions: [courier, copy] }],
            },
          ],
        }),
      [`GET ${biz}/receipts/r1`]: () =>
        new Response(new Blob(['png'], { type: 'image/png' }), {
          headers: { 'content-type': 'image/png' },
        }),
      [`PATCH ${biz}/transactions/t1`]: () => {
        mismatch = false;
        return jsonResponse({ ...paper, amountCents: 4_260 });
      },
    });
    renderApp('/review', <ReviewPage />);
    const u = userEvent.setup();

    // Receipts together: the one that doesn't match and the one missing.
    const filters = await screen.findByRole('radiogroup', { name: 'Show' });
    expect(
      within(filters)
        .getAllByRole('radio')
        .map((r) => r.textContent),
    ).toEqual(['All 3', 'Receipts 2', 'Duplicates 1', 'Categories 0', 'Unusual 0']);
    await u.click(within(filters).getByRole('radio', { name: 'Receipts 2' }));
    expect(screen.queryByText('Speedy courier')).not.toBeInTheDocument();
    expect(screen.getByText('Laptop')).toBeInTheDocument();
    expect(
      screen.getByText('Receipt says €42.60, entered €46.20', { exact: false }),
    ).toBeInTheDocument();

    // The receipt's tile opens it beside what was entered.
    await u.click(
      screen.getByRole('button', { name: 'Compare the receipt for Office Depot, printer paper' }),
    );
    const sheet = await screen.findByRole('dialog', { name: 'Check the receipt' });
    expect(await within(sheet).findByRole('img', { name: 'The receipt' })).toBeInTheDocument();
    const amount = within(sheet).getByRole('row', { name: /Amount/ });
    expect(amount).toHaveTextContent('Differs');
    expect(amount).toHaveTextContent('€42.60');
    expect(amount).toHaveTextContent('€46.20');
    expect(within(sheet).getByRole('row', { name: /Date/ })).not.toHaveTextContent('Differs');

    // Only the figure that differs changes.
    await u.click(within(sheet).getByRole('button', { name: 'Use the receipt’s amount' }));
    expect(await screen.findByText('Transaction corrected')).toBeInTheDocument();
    expect(JSON.parse(api.calls(`PATCH ${biz}/transactions/t1`)[0]![1]!.body as string)).toEqual({
      amountCents: 4_260,
    });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Check the receipt' })).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(screen.queryByText('Office Depot, printer paper')).not.toBeInTheDocument(),
    );
  });

  it('narrows the list to one client', async () => {
    const courier = t('t3', 'Speedy courier', 8_400, '10');
    const copy = t('t4', 'Speedy courier', 8_400, '11');
    mockApi({
      'POST /api/v1/auth/refresh': () => jsonResponse(authBody(me)),
      'GET /api/v1/auth/me': () => jsonResponse(me),
      [`GET /api/v1/clients/review?month=${month}`]: () =>
        jsonResponse({
          month,
          clients: [
            {
              business: shop.business,
              role: 'ACCOUNTANT',
              items: [
                {
                  kind: 'NO_RECEIPT',
                  id: 'NO_RECEIPT:t2',
                  transaction: t('t2', 'Laptop', 145_000, '20'),
                },
              ],
            },
            {
              business: corner.business,
              role: 'ACCOUNTANT',
              items: [{ kind: 'DUPLICATE', id: 'DUPLICATE:t3', transactions: [courier, copy] }],
            },
          ],
        }),
    });
    renderApp('/review', <ReviewPage />);
    const u = userEvent.setup();

    await u.click(await screen.findByRole('combobox', { name: 'Client' }));
    await u.click(await screen.findByRole('option', { name: 'Corner Café' }));
    expect(await screen.findByRole('heading', { name: 'Corner Café' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'TechStore' })).not.toBeInTheDocument();
    expect(screen.queryByText('Laptop')).not.toBeInTheDocument();
  });
});
