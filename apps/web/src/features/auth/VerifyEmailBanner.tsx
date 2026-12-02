import { MailWarning } from 'lucide-react';
import { useResendVerification } from '../../api/auth';
import { errorMessage } from '../../api/client';
import { Button } from '../../components/ui/Button';
import { useLanguage, useMessages } from '../../i18n';
import { cn } from '../../lib/cn';
import { useSignedInUser } from './currentUser';
import { authMessages } from './messages';

/**
 * A slim reminder until the account confirms its email, with a button to
 * send the link again. Nothing shows once the email is confirmed.
 */
export function VerifyEmailBanner({ className }: { className?: string }) {
  const { user } = useSignedInUser();
  const m = useMessages(authMessages).verify;
  const language = useLanguage();
  const resend = useResendVerification();
  if (user.emailVerified) return null;

  return (
    <div
      role="status"
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-2 rounded-field border border-warning/30 bg-warning-soft px-4 py-3 text-body-sm text-ink-2',
        className,
      )}
    >
      <MailWarning aria-hidden className="size-4 shrink-0 text-warning" strokeWidth={1.75} />
      <p className="min-w-0 flex-1">{m.banner(user.email)}</p>
      {resend.isSuccess ? (
        <p className="text-caption text-muted">{m.resent}</p>
      ) : (
        <Button size="sm" disabled={resend.isPending} onClick={() => resend.mutate({ language })}>
          {resend.isPending ? m.resending : m.resend}
        </Button>
      )}
      {resend.error && (
        <p role="alert" className="w-full text-caption text-negative">
          {errorMessage(resend.error)}
        </p>
      )}
    </div>
  );
}
