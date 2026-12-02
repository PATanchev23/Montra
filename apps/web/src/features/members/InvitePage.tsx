import { invitationTokenSchema } from '@montra/shared';
import { Loader2, MailOpen } from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import { useLogout } from '../../api/auth';
import { errorMessage } from '../../api/client';
import { useAcceptInvitation, useInvitation } from '../../api/members';
import { Logo } from '../../components/Logo';
import { Button } from '../../components/ui/Button';
import { useMessages } from '../../i18n';
import { useUiStore } from '../../stores/ui';
import { useSignedInUser } from '../auth/currentUser';
import { memberMessages } from './messages';

/**
 * Where an invitation link lands, once the person is signed in (signing in
 * or up brings them back here). It says who invited them, to which business
 * and as what, and joins on their word. Only the invited account can accept.
 */
export function InvitePage() {
  const { token = '' } = useParams();
  const valid = invitationTokenSchema.safeParse(token).success;
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-canvas px-6 py-12">
      <Logo />
      <div className="mt-8 w-full max-w-md rounded-panel border border-panel-line bg-surface p-6 shadow-pop sm:p-8">
        {valid ? <Invitation token={token} /> : <Invalid />}
      </div>
    </div>
  );
}

function Invalid() {
  const m = useMessages(memberMessages).accept;
  const navigate = useNavigate();
  return (
    <div role="alert" className="text-center">
      <p className="text-title text-ink">{m.invalid}</p>
      <p className="mt-2 text-body-sm text-muted">{m.invalidHint}</p>
      <Button className="mt-6" onClick={() => navigate('/', { replace: true })}>
        {m.decline}
      </Button>
    </div>
  );
}

function Invitation({ token }: { token: string }) {
  const t = useMessages(memberMessages);
  const m = t.accept;
  const navigate = useNavigate();
  const { user, memberships } = useSignedInUser();
  const setBusinessId = useUiStore((s) => s.setBusinessId);
  const preview = useInvitation(token);
  const accept = useAcceptInvitation(token);
  const logout = useLogout();

  if (preview.isPending) {
    return (
      <p
        className="flex items-center justify-center gap-2 text-body-sm text-muted"
        aria-live="polite"
      >
        <Loader2 aria-hidden className="size-4 animate-spin" />
        {m.loading}
      </p>
    );
  }
  if (!preview.data) return <Invalid />;

  const invitation = preview.data;
  const role = t.people.roles[invitation.role];
  const open = (businessId: string) => {
    setBusinessId(businessId);
    navigate('/', { replace: true });
  };
  const join = async () => {
    try {
      const { membership } = await accept.mutateAsync();
      open(membership.business.id);
    } catch {
      // Shown below.
    }
  };
  // Where "Not now" goes: the app for someone with a business, onboarding otherwise.
  const later = () => navigate(memberships.length > 0 ? '/' : '/onboarding', { replace: true });

  return (
    <div className="flex flex-col gap-5">
      <span className="flex size-11 items-center justify-center rounded-full bg-hover text-ink">
        <MailOpen aria-hidden className="size-5" strokeWidth={1.75} />
      </span>
      <div>
        <h1 className="text-title text-ink">{m.title}</h1>
        <p className="mt-2 text-body text-ink-2">
          {invitation.invitedBy
            ? m.invited(invitation.invitedBy, invitation.businessName, role)
            : m.invitedAnonymous(invitation.businessName, role)}
        </p>
        <p className="mt-1 text-body-sm text-muted">{t.people.roleHints[invitation.role]}</p>
      </div>

      {invitation.alreadyMember ? (
        <>
          <p className="text-body-sm text-ink">{m.already}</p>
          <Button variant="primary" onClick={() => open(invitation.businessId)}>
            {m.open}
          </Button>
        </>
      ) : invitation.expired ? (
        <p role="alert" className="text-body-sm text-negative">
          {m.expired}
        </p>
      ) : !invitation.forYou ? (
        <>
          <p role="alert" className="text-body-sm text-ink">
            {m.otherAccount(invitation.email, user.email)}
          </p>
          <Button onClick={() => logout.mutate()} disabled={logout.isPending}>
            {m.signOut}
          </Button>
        </>
      ) : (
        <div className="flex flex-col gap-3">
          {accept.error && (
            <p role="alert" className="text-body-sm text-negative">
              {errorMessage(accept.error)}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => void join()} disabled={accept.isPending}>
              {accept.isPending && <Loader2 aria-hidden className="animate-spin" />}
              {m.accept}
            </Button>
            <Button variant="ghost" onClick={later}>
              {m.decline}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
