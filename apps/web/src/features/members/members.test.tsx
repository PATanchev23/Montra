import type { Invitation, InvitationPreview, Member, MembershipRole } from '@montra/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resetSessionForTests } from '../../api/session';
import { useUiStore } from '../../stores/ui';
import { apiError, jsonResponse } from '../../test/authApi';
import { ledgerServer, transaction } from '../../test/ledgerApi';
import { polyfillRadix, renderTransactions } from '../../test/renderTransactions';
import { useCurrentMembership } from '../auth/currentUser';
import { PeopleSection } from './PeopleSection';

/*
 * Accountant access from both sides: the owner inviting someone and managing
 * who has access, and the person invited accepting the link.
 */

const TOKEN = 'A'.repeat(43);

/** The section as Settings shows it, for whoever is signed in. */
function People() {
  const { business, role } = useCurrentMembership();
  return <PeopleSection businessId={business.id} businessName={business.name} role={role} />;
}

const member = (overrides: Partial<Member>): Member => ({
  userId: 'user-1',
  name: 'Ana Petrova',
  email: 'ana@example.com',
  role: 'OWNER',
  you: true,
  joinedAt: '2026-10-01T08:00:00.000Z',
  ...overrides,
});

/** The members API, faked over the ledger server. */
function membersApi(role: MembershipRole = 'OWNER') {
  const api = ledgerServer({ role });
  const store = {
    members: [
      member({ role, you: true }),
      member({
        userId: 'user-2',
        name: 'Boris Banev',
        email: 'boris@books.example',
        role: 'ACCOUNTANT',
        you: false,
      }),
    ],
    invitations: [] as Invitation[],
    invited: [] as unknown[],
    removed: [] as string[],
    /** Whether the API emails the link (email set up and sent). */
    emailed: false,
  };
  api.state.override = (method, url, init) => {
    const path = url.pathname.replace('/api/v1/businesses/biz-1', '');
    if (method === 'GET' && path === '/members') {
      return jsonResponse({
        members: store.members,
        invitations: role === 'OWNER' ? store.invitations : [],
      });
    }
    if (method === 'POST' && path === '/invitations') {
      const body = JSON.parse(String(init.body)) as {
        email: string;
        role: 'ACCOUNTANT' | 'VIEWER';
      };
      store.invited.push(body);
      const invitation: Invitation = {
        id: `inv-${store.invited.length}`,
        email: body.email,
        role: body.role,
        invitedBy: 'Ana Petrova',
        createdAt: '2026-11-09T08:00:00.000Z',
        expiresAt: '2026-11-16T08:00:00.000Z',
        expired: false,
      };
      store.invitations = [...store.invitations.filter((i) => i.email !== body.email), invitation];
      return jsonResponse({ invitation, token: TOKEN, emailed: store.emailed }, 201);
    }
    const removeMatch = /^\/members\/(.+)$/.exec(path);
    if (method === 'DELETE' && removeMatch) {
      store.removed.push(removeMatch[1]!);
      store.members = store.members.filter((m) => m.userId !== removeMatch[1]);
      return new Response(null, { status: 204 });
    }
    const withdrawMatch = /^\/invitations\/(.+)$/.exec(path);
    if (method === 'DELETE' && withdrawMatch) {
      store.invitations = store.invitations.filter((i) => i.id !== withdrawMatch[1]);
      return new Response(null, { status: 204 });
    }
    return undefined;
  };
  return { api, store };
}

beforeAll(polyfillRadix);
beforeEach(() => {
  resetSessionForTests();
  useUiStore.setState({ businessId: null });
});
afterEach(resetSessionForTests);

describe('people with access, for the owner', () => {
  it('says when the link went out by email, in the reader’s language', async () => {
    const { store } = membersApi();
    store.emailed = true;
    useUiStore.setState({ language: 'bg' });
    try {
      renderTransactions('/settings', <People />);
      const u = userEvent.setup();

      await u.type(await screen.findByLabelText('Имейл'), 'mila@books.example');
      await u.click(screen.getByRole('button', { name: 'Изпрати покана' }));

      expect(await screen.findByText('Поканата е изпратена на mila@books.example')).toBeVisible();
      // The link is still there, to send another way too.
      expect(await screen.findByLabelText('Линк за покана')).toHaveAccessibleDescription(
        'Изпратихме този линк на mila@books.example; можете да го изпратите и сами. Важи 7 дни и само за този имейл.',
      );
      expect(store.invited).toEqual([
        { email: 'mila@books.example', role: 'ACCOUNTANT', language: 'bg' },
      ]);
    } finally {
      useUiStore.setState({ language: 'en' });
    }
  });

  it('invites an accountant and gives a link to send', async () => {
    const { store } = membersApi();
    renderTransactions('/settings', <People />);
    const u = userEvent.setup();

    const list = await screen.findByRole('list', { name: 'People' });
    expect(within(list).getByText('boris@books.example')).toBeInTheDocument();
    expect(within(list).getByText('Accountant')).toBeInTheDocument();

    await u.type(screen.getByLabelText('Their email'), 'not an email');
    await u.click(screen.getByRole('button', { name: 'Send invitation' }));
    expect(screen.getByLabelText('Their email')).toHaveAccessibleDescription(
      'Enter a valid email address.',
    );

    await u.clear(screen.getByLabelText('Their email'));
    await u.type(screen.getByLabelText('Their email'), 'Mila@Books.Example');
    await u.click(screen.getByRole('button', { name: 'Send invitation' }));

    const link = await screen.findByLabelText('Invitation link');
    expect(link).toHaveValue(`${window.location.origin}/invite/${TOKEN}`);
    expect(link).toHaveAccessibleDescription(
      'Send this link to mila@books.example. It works for 7 days, and only for that email.',
    );
    expect(store.invited).toEqual([
      { email: 'mila@books.example', role: 'ACCOUNTANT', language: 'en' },
    ]);
    const pending = await screen.findByRole('region', { name: 'Waiting to accept' });
    expect(within(pending).getByText('mila@books.example')).toBeInTheDocument();
    expect(
      within(pending).getByText(/Accountant · Link valid until 16 Nov 2026/),
    ).toBeInTheDocument();
  });

  it('removes someone after asking', async () => {
    const { store } = membersApi();
    renderTransactions('/settings', <People />);
    const u = userEvent.setup();

    await screen.findByRole('list', { name: 'People' });
    await u.click(await screen.findByRole('button', { name: 'Remove Boris Banev' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove Boris Banev?' });
    await u.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(store.removed).toEqual(['user-2']));
    await waitFor(() => expect(screen.queryByText('boris@books.example')).not.toBeInTheDocument());
  });
});

describe('people with access, for the accountant', () => {
  it('shows who has access, no invitations, and a way to leave', async () => {
    const { store } = membersApi('ACCOUNTANT');
    store.members = [
      member({
        userId: 'user-9',
        name: 'Olga Owner',
        email: 'olga@shop.example',
        role: 'OWNER',
        you: false,
      }),
      member({ role: 'ACCOUNTANT', you: true }),
    ];
    renderTransactions('/settings', <People />);
    const u = userEvent.setup();

    expect(await screen.findByText('Olga Owner')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Create invitation link' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument();

    await u.click(screen.getByRole('button', { name: 'Leave this business' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Leave TechStore?' });
    await u.click(within(dialog).getByRole('button', { name: 'Leave this business' }));
    await waitFor(() => expect(store.removed).toEqual(['user-1']));
  });

  it('shows who recorded each transaction, and who last edited it', async () => {
    ledgerServer({
      role: 'ACCOUNTANT',
      transactions: [
        transaction({
          id: 'tx-1',
          description: 'Printer paper',
          category: 'Office',
          date: '2026-11-03',
          createdAt: '2026-11-03T09:15:00.000Z',
          updatedAt: '2026-11-04T16:40:00.000Z',
          createdBy: { id: 'user-9', name: 'Anna Ivanova' },
          updatedBy: { id: 'user-1', name: 'Ana Petrova' },
        }),
      ],
    });
    renderTransactions('/transactions?range=all');
    const u = userEvent.setup();

    // In the list, the first name of who recorded it, next to how.
    const row = await screen.findByRole('row', { name: /Printer paper/ });
    expect(row).toHaveTextContent('Manual · Anna');

    await u.click(row);
    const sheet = await screen.findByRole('dialog', { name: 'Transaction details' });
    expect(within(sheet).getByText('· by Anna Ivanova')).toBeInTheDocument();
    expect(within(sheet).getByText('· by Ana Petrova')).toBeInTheDocument();
  });

  it('can add transactions, as the owner can', async () => {
    ledgerServer({ role: 'ACCOUNTANT' });
    renderTransactions('/transactions');
    expect(
      (await screen.findAllByRole('button', { name: 'New transaction' })).length,
    ).toBeGreaterThan(0);
  });
});

describe('accepting an invitation', () => {
  const preview = (overrides: Partial<InvitationPreview> = {}): InvitationPreview => ({
    businessId: 'biz-2',
    businessName: 'Corner Café',
    role: 'ACCOUNTANT',
    invitedBy: 'Olga Owner',
    email: 'ana@example.com',
    expiresAt: '2026-11-16T08:00:00.000Z',
    expired: false,
    forYou: true,
    alreadyMember: false,
    ...overrides,
  });

  function inviteApi(answer: InvitationPreview | Response) {
    const api = ledgerServer();
    const accepted: string[] = [];
    api.state.override = (method, url) => {
      if (method === 'GET' && url.pathname === `/api/v1/invitations/${TOKEN}`) {
        return answer instanceof Response ? answer : jsonResponse(answer);
      }
      if (method === 'POST' && url.pathname === `/api/v1/invitations/${TOKEN}/accept`) {
        accepted.push(TOKEN);
        return jsonResponse({
          membership: {
            role: 'ACCOUNTANT',
            business: {
              id: 'biz-2',
              slug: 'corner-cafe',
              name: 'Corner Café',
              currency: 'EUR',
              timezone: 'Europe/Sofia',
            },
          },
        });
      }
      return undefined;
    };
    return accepted;
  }

  it('says who invited whom, and joins on the reader’s word', async () => {
    const accepted = inviteApi(preview());
    const router = renderTransactions(`/invite/${TOKEN}`);
    const u = userEvent.setup();

    expect(
      await screen.findByText('Olga Owner invited you to Corner Café as accountant.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Keeps the books: transactions, imports, budgets and the bank balance.'),
    ).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Accept and open' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(accepted).toEqual([TOKEN]);
    expect(useUiStore.getState().businessId).toBe('biz-2');
  });

  it('explains a link meant for another account, and an expired one', async () => {
    inviteApi(preview({ forYou: false, email: 'someone@else.example' }));
    renderTransactions(`/invite/${TOKEN}`);
    expect(
      await screen.findByText(
        'This invitation is for someone@else.example, and you are signed in as ana@example.com. Sign in with that account to accept it.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept and open' })).not.toBeInTheDocument();
  });

  it('says so when the link is no longer valid', async () => {
    inviteApi(apiError(404, 'INVITATION_NOT_FOUND', 'This invitation link is not valid any more.'));
    renderTransactions(`/invite/${TOKEN}`);
    expect(
      await screen.findByText('This invitation link is not valid any more.'),
    ).toBeInTheDocument();
  });

  it('turns down an expired link', async () => {
    inviteApi(preview({ expired: true }));
    renderTransactions(`/invite/${TOKEN}`);
    expect(
      await screen.findByText('This invitation has expired. Ask the owner for a new link.'),
    ).toBeInTheDocument();
  });
});
