import { passwordResetTokenSchema } from '@montra/shared';
import { Loader2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link, useParams } from 'react-router';
import { useVerifyEmail } from '../../api/auth';
import { useSession } from '../../api/session';
import { Button } from '../../components/ui/Button';
import { useMessages } from '../../i18n';
import { AuthHeading } from './AuthLayout';
import { authMessages } from './messages';

/**
 * The page a "confirm your email" link opens. It confirms straight away,
 * signed in or not, then offers the way on: into Montra, or to sign in.
 */
export function VerifyEmailPage() {
  const { token = '' } = useParams();
  const m = useMessages(authMessages).verify;
  const { status } = useSession();
  const verify = useVerifyEmail();
  const wellFormed = passwordResetTokenSchema.safeParse(token).success;
  const sent = useRef(false);

  useEffect(() => {
    // Once, even under StrictMode's double effects: the link works only once.
    if (!wellFormed || sent.current) return;
    sent.current = true;
    verify.mutate(token);
  }, [token, wellFormed, verify]);

  if (wellFormed && (verify.isIdle || verify.isPending)) {
    return (
      <div role="status" className="flex items-center gap-3 text-body-lg text-muted">
        <Loader2 aria-hidden className="size-5 animate-spin" />
        {m.checking}
      </div>
    );
  }

  const next =
    status === 'authenticated' ? { to: '/', label: m.open } : { to: '/login', label: m.signIn };
  const ok = wellFormed && verify.isSuccess;
  return (
    <>
      <AuthHeading title={ok ? m.done : m.invalid} description={ok ? m.doneBody : m.invalidBody} />
      <Button asChild variant="primary" size="lg" className="h-12 w-full">
        <Link to={next.to}>{next.label}</Link>
      </Button>
    </>
  );
}
