import {
  emailSchema,
  INVITATION_DAYS,
  type InvitableRole,
  type Invitation,
  type Member,
  type MembershipRole,
} from '@montra/shared';
import { Check, Copy, LogOut, UserPlus } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { errorMessage } from '../../api/client';
import {
  invitationLink,
  useInvite,
  useMembers,
  useRemoveMember,
  useRevokeInvitation,
} from '../../api/members';
import { Badge, type Tone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Field, Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { ErrorState, Skeleton } from '../../components/ui/States';
import { fieldErrorId, fieldHintId } from '../../components/ui/fieldIds';
import { useLanguage, useMessages } from '../../i18n';
import { formatDate } from '../../lib/format';
import { showToast } from '../../stores/toasts';
import { memberMessages } from './messages';

const roleTone: Record<MembershipRole, Tone> = {
  OWNER: 'accent',
  ACCOUNTANT: 'positive',
  VIEWER: 'neutral',
};

type Confirming =
  | { kind: 'remove'; member: Member }
  | { kind: 'leave'; member: Member }
  | { kind: 'withdraw'; invitation: Invitation }
  | null;

/** A link in a read-only field, with a button to copy it; also when it went out by email. */
function LinkBox({ link, email, emailed }: { link: string; email: string; emailed: boolean }) {
  const m = useMessages(memberMessages).invite;
  const id = useId();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      showToast({ tone: 'positive', title: m.copied });
    } catch {
      // Without clipboard access the link is still there to select by hand.
      document.getElementById(id)?.focus();
    }
  };
  return (
    <div className="rounded-field border border-line bg-sunken/50 p-3.5">
      <Field
        htmlFor={id}
        label={m.linkLabel}
        hint={(emailed ? m.linkHintEmailed : m.linkHint)(email, INVITATION_DAYS)}
      >
        <div className="flex gap-2">
          <Input
            id={id}
            readOnly
            value={link}
            onFocus={(e) => e.currentTarget.select()}
            className="font-mono text-caption"
            aria-describedby={fieldHintId(id)}
          />
          <Button onClick={() => void copy()} className="shrink-0">
            {copied ? <Check /> : <Copy />}
            {m.copy}
          </Button>
        </div>
      </Field>
    </div>
  );
}

/**
 * Who can open the business, and what each may do. The owner invites an
 * accountant or a viewer (Montra emails the link, and shows it to send on), renews or withdraws
 * pending invitations and removes people; anyone else can leave.
 */
export function PeopleSection({
  businessId,
  businessName,
  role,
}: {
  businessId: string;
  businessName: string;
  role: MembershipRole;
}) {
  const t = useMessages(memberMessages);
  const m = t.people;
  const i = t.invite;
  const navigate = useNavigate();
  const language = useLanguage();
  const members = useMembers(businessId);
  const invite = useInvite(businessId);
  const remove = useRemoveMember(businessId);
  const revoke = useRevokeInvitation(businessId);
  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<InvitableRole>('ACCOUNTANT');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [created, setCreated] = useState<{
    link: string;
    email: string;
    emailed: boolean;
  } | null>(null);
  const [confirming, setConfirming] = useState<Confirming>(null);
  const id = useId();
  const owner = role === 'OWNER';

  const send = async (address: string, as: InvitableRole) => {
    const result = await invite.mutateAsync({ email: address, role: as, language });
    const to = result.invitation.email;
    setCreated({ link: invitationLink(result.token), email: to, emailed: result.emailed });
    showToast({ tone: 'positive', title: result.emailed ? i.emailed(to) : i.created });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      setEmailError(i.invalidEmail);
      return;
    }
    setEmailError(null);
    try {
      await send(parsed.data, inviteRole);
      setEmail('');
    } catch {
      // Shown under the form.
    }
  };

  const confirm = async () => {
    if (!confirming) return;
    try {
      if (confirming.kind === 'withdraw') {
        await revoke.mutateAsync(confirming.invitation.id);
        showToast({ tone: 'positive', title: i.withdrawn });
      } else {
        await remove.mutateAsync(confirming.member.userId);
        if (confirming.kind === 'leave') {
          showToast({ tone: 'positive', title: m.left(businessName) });
          navigate('/', { replace: true });
        } else {
          showToast({ tone: 'positive', title: m.removed(confirming.member.name) });
        }
      }
      setConfirming(null);
    } catch {
      // The dialog shows the error.
    }
  };

  if (members.isError && !members.data) {
    return (
      <ErrorState title={m.loadError} onRetry={() => void members.refetch()} className="py-6" />
    );
  }
  if (!members.data) return <Skeleton className="h-28" />;

  const { members: people, invitations } = members.data;
  const dialogError = (confirming?.kind === 'withdraw' ? revoke.error : remove.error) ?? null;

  return (
    <div className="flex flex-col gap-6">
      <ul className="divide-y divide-line-soft" aria-label={m.title}>
        {people.map((member) => (
          <li
            key={member.userId}
            className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                aria-hidden
                className="flex size-9 shrink-0 items-center justify-center rounded-full bg-hover text-body-sm font-medium text-ink"
              >
                {member.name.trim().charAt(0).toLocaleUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-body-sm font-medium text-ink">
                  <span className="truncate">{member.name}</span>
                  {member.you && (
                    <span className="text-caption font-normal text-muted">({m.you})</span>
                  )}
                </p>
                <p className="truncate text-caption text-muted">{member.email}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Badge tone={roleTone[member.role]}>{m.roles[member.role]}</Badge>
              {owner && member.role !== 'OWNER' && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`${m.remove} ${member.name}`}
                  onClick={() => setConfirming({ kind: 'remove', member })}
                >
                  {m.remove}
                </Button>
              )}
              {!owner && member.you && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setConfirming({ kind: 'leave', member })}
                >
                  <LogOut />
                  {m.leave}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>

      {owner && invitations.length > 0 && (
        <section aria-labelledby={`${id}-pending`}>
          <h3 id={`${id}-pending`} className="mb-2 text-caption font-medium text-muted">
            {i.pending}
          </h3>
          <ul className="divide-y divide-line-soft">
            {invitations.map((invitation) => (
              <li
                key={invitation.id}
                className="flex flex-wrap items-center justify-between gap-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-body-sm text-ink">{invitation.email}</p>
                  <p className="text-caption text-muted">
                    {m.roles[invitation.role]} ·{' '}
                    {invitation.expired
                      ? i.expired
                      : i.expires(formatDate(invitation.expiresAt.slice(0, 10)))}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={invite.isPending}
                    aria-label={`${i.renew} ${invitation.email}`}
                    onClick={() => void send(invitation.email, invitation.role).catch(() => {})}
                  >
                    {i.renew}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`${i.withdraw} ${invitation.email}`}
                    onClick={() => setConfirming({ kind: 'withdraw', invitation })}
                  >
                    {i.withdraw}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {owner && (
        <section
          aria-labelledby={`${id}-invite`}
          className="flex flex-col gap-4 border-t border-line pt-5"
        >
          <h3 id={`${id}-invite`} className="text-body font-semibold text-ink">
            {i.title}
          </h3>
          <form
            onSubmit={submit}
            noValidate
            className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_200px]"
          >
            <Field
              htmlFor={`${id}-email`}
              label={i.email}
              hint={i.emailHint}
              error={emailError ?? undefined}
            >
              <Input
                id={`${id}-email`}
                type="email"
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={emailError ? true : undefined}
                aria-describedby={
                  emailError ? fieldErrorId(`${id}-email`) : fieldHintId(`${id}-email`)
                }
              />
            </Field>
            <Field htmlFor={`${id}-role`} label={i.role} hint={m.roleHints[inviteRole]}>
              <Select
                id={`${id}-role`}
                label={i.role}
                value={inviteRole}
                onChange={setInviteRole}
                options={(['ACCOUNTANT', 'VIEWER'] as const).map((r) => ({
                  value: r,
                  label: m.roles[r],
                }))}
                className="w-full"
              />
            </Field>
            <div className="sm:col-span-2">
              <Button type="submit" variant="primary" disabled={invite.isPending}>
                <UserPlus />
                {i.create}
              </Button>
            </div>
          </form>
          {invite.error && (
            <p role="alert" className="text-body-sm text-negative">
              {errorMessage(invite.error)}
            </p>
          )}
          {created && <LinkBox {...created} />}
        </section>
      )}

      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (open) return;
          setConfirming(null);
          remove.reset();
          revoke.reset();
        }}
        title={
          confirming?.kind === 'remove'
            ? m.removeTitle(confirming.member.name)
            : confirming?.kind === 'leave'
              ? m.leaveTitle(businessName)
              : i.withdraw
        }
        description={
          confirming?.kind === 'remove'
            ? m.removeBody(businessName)
            : confirming?.kind === 'leave'
              ? m.leaveBody
              : (confirming?.invitation.email ?? '')
        }
        confirmLabel={
          confirming?.kind === 'leave'
            ? m.leave
            : confirming?.kind === 'withdraw'
              ? i.withdraw
              : m.remove
        }
        busy={remove.isPending || revoke.isPending}
        error={dialogError ? errorMessage(dialogError) : null}
        onConfirm={() => void confirm()}
      />
    </div>
  );
}
