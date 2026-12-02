import type { MembershipSummary } from '@montra/shared';
import { ArrowRight, Copy, LogOut, MailOpen, Users } from 'lucide-react';
import { useId } from 'react';
import { useNavigate } from 'react-router';
import { useLogout } from '../../api/auth';
import { errorMessage } from '../../api/client';
import { useAcceptReceivedInvitation, useReceivedInvitations } from '../../api/members';
import { Logo } from '../../components/Logo';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Panel, PanelHeader } from '../../components/ui/Panel';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/States';
import { useMessages } from '../../i18n';
import { formatDate } from '../../lib/format';
import { showToast } from '../../stores/toasts';
import { useUiStore } from '../../stores/ui';
import { firstName } from '../auth/access';
import { useSignedInUser } from '../auth/currentUser';
import { memberMessages } from './messages';

/**
 * An accountant's home: the firms they keep the books for, and the
 * invitations waiting for their email, accepted here without the link.
 * With no clients yet, it says what to ask clients to do.
 */
export function ClientsPage() {
  const t = useMessages(memberMessages);
  const m = t.clients;
  const navigate = useNavigate();
  const { user, memberships } = useSignedInUser();
  const setBusinessId = useUiStore((s) => s.setBusinessId);
  const received = useReceivedInvitations();
  const accept = useAcceptReceivedInvitation();
  const logout = useLogout();
  const id = useId();

  const open = (membership: MembershipSummary) => {
    setBusinessId(membership.business.id);
    navigate('/');
  };
  const join = async (invitationId: string, businessName: string) => {
    try {
      const { membership } = await accept.mutateAsync(invitationId);
      showToast({ tone: 'positive', title: m.joined(businessName) });
      open(membership);
    } catch {
      // Shown under the list.
    }
  };
  const copyEmail = async () => {
    try {
      await navigator.clipboard.writeText(user.email);
      showToast({ tone: 'positive', title: m.copied });
    } catch {
      // The email is on the page to copy by hand.
    }
  };

  const invitations = received.data?.invitations ?? [];

  return (
    <div className="min-h-dvh bg-canvas">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-6 pt-8">
        <Logo />
        <Button
          variant="ghost"
          size="sm"
          onClick={() => logout.mutate()}
          disabled={logout.isPending}
        >
          <LogOut />
          {m.signOut}
        </Button>
      </header>

      <main className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-10">
        <div>
          <h1 className="text-figure text-ink sm:text-display">
            {m.greeting(firstName(user.name))}
          </h1>
          <p className="mt-2 text-body-lg text-muted">{m.description}</p>
        </div>

        {received.isError && !received.data ? (
          <Panel>
            <ErrorState title={m.loadError} onRetry={() => void received.refetch()} />
          </Panel>
        ) : received.isPending ? (
          <Skeleton className="h-24" />
        ) : (
          invitations.length > 0 && (
            <Panel className="p-5" aria-labelledby={`${id}-invitations`}>
              <PanelHeader id={`${id}-invitations`} title={m.invitations} />
              <ul className="mt-3 divide-y divide-line-soft">
                {invitations.map((invitation) => {
                  const role = t.people.roles[invitation.role];
                  return (
                    <li
                      key={invitation.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <MailOpen
                          aria-hidden
                          className="size-4 shrink-0 text-muted"
                          strokeWidth={1.75}
                        />
                        <div className="min-w-0">
                          <p className="truncate text-body font-medium text-ink">
                            {invitation.businessName}
                          </p>
                          <p className="text-caption text-muted">
                            {invitation.invitedBy
                              ? m.invitationLine(invitation.invitedBy, role)
                              : m.invitationLineAnonymous(role)}
                            {' · '}
                            {m.validUntil(formatDate(invitation.expiresAt.slice(0, 10)))}
                          </p>
                        </div>
                      </div>
                      <Button
                        variant="primary"
                        size="sm"
                        aria-label={m.acceptFirm(invitation.businessName)}
                        disabled={accept.isPending}
                        onClick={() => void join(invitation.id, invitation.businessName)}
                      >
                        {m.accept}
                      </Button>
                    </li>
                  );
                })}
              </ul>
              {accept.error && (
                <p role="alert" className="mt-2 text-body-sm text-negative">
                  {errorMessage(accept.error)}
                </p>
              )}
            </Panel>
          )
        )}

        <Panel className="p-5" aria-labelledby={`${id}-clients`}>
          <PanelHeader id={`${id}-clients`} title={m.title} />
          {memberships.length === 0 ? (
            <EmptyState
              icon={Users}
              title={m.noneTitle}
              body={m.noneBody(user.email)}
              action={
                <Button onClick={() => void copyEmail()}>
                  <Copy />
                  {m.copyEmail}
                </Button>
              }
              className="py-10"
            />
          ) : (
            <ul className="mt-3 divide-y divide-line-soft">
              {memberships.map((membership) => (
                <li
                  key={membership.business.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-body font-medium text-ink">
                      {membership.business.name}
                    </p>
                    <p className="text-caption text-muted">
                      {m.as(t.people.roles[membership.role])} · {membership.business.currency}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge>{t.people.roles[membership.role]}</Badge>
                    <Button
                      size="sm"
                      aria-label={m.openFirm(membership.business.name)}
                      onClick={() => open(membership)}
                    >
                      {m.open}
                      <ArrowRight />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </main>
    </div>
  );
}
