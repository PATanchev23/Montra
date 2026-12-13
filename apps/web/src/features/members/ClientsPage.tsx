import { canEditBooks, type ClientOverview, type MembershipSummary } from '@montra/shared';
import { AlertTriangle, ArrowRight, Copy, ListChecks, MailOpen, Users } from 'lucide-react';
import { useId } from 'react';
import { Link, useNavigate } from 'react-router';
import { errorMessage } from '../../api/client';
import { useAcceptReceivedInvitation, useClients, useReceivedInvitations } from '../../api/members';
import { useReview } from '../../api/review';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { PageHeader } from '../../components/ui/PageHeader';
import { Panel, PanelHeader } from '../../components/ui/Panel';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/States';
import { useMessages, type Translation } from '../../i18n';
import { formatDate, money } from '../../lib/format';
import { showToast } from '../../stores/toasts';
import { useUiStore } from '../../stores/ui';
import { firstName } from '../auth/access';
import { useSignedInUser } from '../auth/currentUser';
import { memberMessages } from './messages';
import { monthLabel, thisMonth } from './month';

type M = Translation<(typeof memberMessages)['en']>;

/** Past (or maybe past) the VAT threshold and not registered: something to act on. */
const vatOver = (c: ClientOverview) =>
  c.alerts.vat?.level === 'crossed' || c.alerts.vat?.level === 'maybe-crossed';

/** How many things about a client need looking at. */
const attention = (c: ClientOverview) =>
  (c.alerts.lowBalance ? 1 : 0) + c.alerts.overBudget + (vatOver(c) ? 1 : 0);

/** A client's VAT standing as a badge, or nothing below 70% of the threshold. */
function vatBadge(vat: ClientOverview['alerts']['vat'], m: M['clients']) {
  if (!vat) return null;
  if (vat.registered) return { tone: 'neutral' as const, text: m.vatRegistered };
  switch (vat.level) {
    case 'crossed':
      return {
        tone: 'negative' as const,
        text: vat.deadlineDate
          ? m.vatRegisterBy(formatDate(vat.deadlineDate, 'd MMM'))
          : m.vatPassed,
      };
    case 'maybe-crossed':
      return { tone: 'negative' as const, text: m.vatMaybe };
    case 'forecast':
      return vat.forecastDate
        ? { tone: 'warning' as const, text: m.vatMayCross(formatDate(vat.forecastDate, 'd MMM')) }
        : { tone: 'warning' as const, text: m.vatShare(vat.percent ?? 0) };
    case '70':
    case '90':
      return { tone: 'warning' as const, text: m.vatShare(vat.percent ?? 0) };
    default:
      return null;
  }
}

/**
 * One client at a glance: its cash today, this month so far, the last
 * change to its books and by whom, and anything that needs looking at.
 * While the figures load, the firm is listed without them.
 */
function ClientRow({
  membership,
  overview,
  m,
  roles,
  onOpen,
}: {
  membership: MembershipSummary;
  overview: ClientOverview | undefined;
  m: M['clients'];
  roles: M['people']['roles'];
  onOpen: () => void;
}) {
  const fmt = (cents: number) =>
    money(cents, { decimals: 0, currency: membership.business.currency });
  const last = overview?.lastActivity;
  const low = overview?.alerts.lowBalance;
  const over = overview?.alerts.overBudget ?? 0;
  const vat = overview ? vatBadge(overview.alerts.vat, m) : null;
  return (
    <li className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="truncate text-body font-medium text-ink">
            {membership.business.name}
          </span>
          <Badge>{roles[membership.role]}</Badge>
        </p>
        {overview ? (
          <>
            <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-body-sm">
              <div className="flex gap-1.5">
                <dt className="text-muted">{m.balance}</dt>
                <dd className="tabular font-medium text-ink">{fmt(overview.balanceCents)}</dd>
              </div>
              <div className="flex gap-1.5">
                <dt className="text-muted">{m.thisMonth}</dt>
                <dd className="tabular text-ink">
                  <span className="sr-only">{m.moneyIn} </span>+{fmt(overview.monthIncomeCents)}
                  <span className="text-muted"> / </span>
                  <span className="sr-only">{m.moneyOut} </span>−{fmt(overview.monthExpenseCents)}
                </dd>
              </div>
            </dl>
            <p className="mt-1 text-caption text-muted">
              {last
                ? m.lastChange(
                    formatDate(last.at.slice(0, 10), 'd MMM'),
                    last.by,
                    last.kind === 'EDITED',
                  )
                : m.noTransactions}
            </p>
            {low || over > 0 || vat ? (
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {low && (
                  <li>
                    <Badge tone="negative">
                      <AlertTriangle aria-hidden className="size-3" />
                      {m.lowBalance(fmt(low.cents), formatDate(low.date, 'd MMM'))}
                    </Badge>
                  </li>
                )}
                {over > 0 && (
                  <li>
                    <Badge tone="warning">{m.overBudget(over)}</Badge>
                  </li>
                )}
                {vat && (
                  <li>
                    <Badge tone={vat.tone}>{vat.text}</Badge>
                  </li>
                )}
              </ul>
            ) : (
              <p className="mt-2 text-caption text-muted">{m.allClear}</p>
            )}
          </>
        ) : (
          <Skeleton className="mt-2 h-10 max-w-sm" />
        )}
      </div>
      <Button size="sm" aria-label={m.openFirm(membership.business.name)} onClick={onOpen}>
        {m.open}
        <ArrowRight />
      </Button>
    </li>
  );
}

/** This month's review list in a line, with the way to it. */
function ReviewSummary({ m }: { m: M['clients'] }) {
  const r = useMessages(memberMessages).review;
  const review = useReview(thisMonth());
  const total = (review.data?.clients ?? []).reduce((sum, c) => sum + c.items.length, 0);
  return (
    <Panel className="flex flex-wrap items-center justify-between gap-4 p-5">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-hover text-ink-2">
          <ListChecks aria-hidden className="size-4" strokeWidth={1.75} />
        </span>
        <div className="min-w-0">
          <p className="text-body font-medium text-ink">{r.title}</p>
          <p className="text-body-sm text-muted">
            {review.data ? r.summary(total, monthLabel(review.data.month)) : r.description}
          </p>
        </div>
      </div>
      <Button asChild size="sm">
        <Link to="/review">
          {m.openReview}
          <ArrowRight />
        </Link>
      </Button>
    </Panel>
  );
}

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
  const clients = useClients();
  const accept = useAcceptReceivedInvitation();
  const id = useId();

  const open = (membership: MembershipSummary) => {
    setBusinessId(membership.business.id);
    navigate('/dashboard');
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
  const byId = new Map(clients.data?.clients.map((c) => [c.business.id, c]));
  // The clients that need looking at first; otherwise in the order they were joined.
  const ordered = [...memberships].sort((a, b) => {
    const x = byId.get(a.business.id);
    const y = byId.get(b.business.id);
    return (y ? attention(y) : 0) - (x ? attention(x) : 0);
  });
  const needing = [...byId.values()].filter((c) => attention(c) > 0).length;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader title={m.greeting(firstName(user.name))} description={m.description} />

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

      {memberships.some((membership) => canEditBooks(membership.role)) && <ReviewSummary m={m} />}

      <Panel className="p-5" aria-labelledby={`${id}-clients`}>
        <PanelHeader
          id={`${id}-clients`}
          title={m.title}
          description={needing > 0 ? m.needsAttention(needing) : undefined}
        />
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
          <>
            {clients.isError && !clients.data && (
              <p role="alert" className="mt-2 text-body-sm text-negative">
                {m.clientsError}
              </p>
            )}
            <ul className="mt-1 divide-y divide-line-soft">
              {ordered.map((membership) => (
                <ClientRow
                  key={membership.business.id}
                  membership={membership}
                  overview={byId.get(membership.business.id)}
                  m={m}
                  roles={t.people.roles}
                  onOpen={() => open(membership)}
                />
              ))}
            </ul>
          </>
        )}
      </Panel>
    </div>
  );
}
