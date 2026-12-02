import {
  AUTH_ERROR_CODES,
  newPasswordSchema,
  PASSWORD_MIN_LENGTH,
  passwordResetTokenSchema,
} from '@montra/shared';
import { Loader2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { useResetPassword } from '../../api/auth';
import { ApiError, errorMessage } from '../../api/client';
import { Button } from '../../components/ui/Button';
import { useMessages } from '../../i18n';
import { FormNotice, PasswordField } from './AuthFields';
import { AuthHeading, AuthSwitch } from './AuthLayout';
import { authMessages } from './messages';
import { useSchemaForm } from './useSchemaForm';

const schema = z.object({ password: newPasswordSchema });

/**
 * The page a reset link opens: a new password, then every session ends and
 * sign-in says the password has changed.
 */
export function ResetPasswordPage() {
  const { token = '' } = useParams();
  const t = useMessages(authMessages);
  const m = t.reset;
  const navigate = useNavigate();
  const reset = useResetPassword();
  const form = useSchemaForm(schema, { password: '' });
  const wellFormed = passwordResetTokenSchema.safeParse(token).success;
  const spent =
    !wellFormed ||
    (reset.error instanceof ApiError && reset.error.code === AUTH_ERROR_CODES.RESET_LINK_INVALID);

  const submit = form.handleSubmit(({ password }) => {
    reset
      .mutateAsync({ token, password })
      .then(() => navigate('/login', { replace: true }))
      .catch(() => {
        // Shown below, or as the "not valid any more" page.
      });
  });

  if (spent) {
    return (
      <>
        <AuthHeading title={m.invalid} description={m.invalidHint} />
        <Button asChild variant="primary" size="lg" className="h-12 w-full">
          <Link to="/forgot-password">{m.requestNew}</Link>
        </Button>
      </>
    );
  }

  return (
    <>
      <AuthHeading title={m.title} description={m.description} />
      <form
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-5"
        aria-busy={reset.isPending}
      >
        {reset.error && <FormNotice tone="negative">{errorMessage(reset.error)}</FormNotice>}
        <PasswordField
          label={m.newPassword}
          hint={t.register.passwordHint(PASSWORD_MIN_LENGTH)}
          autoComplete="new-password"
          autoFocus
          error={form.errors.password}
          {...form.register('password')}
        />
        <Button
          type="submit"
          variant="primary"
          size="lg"
          disabled={reset.isPending}
          className="mt-2 h-12 w-full"
        >
          {reset.isPending && <Loader2 className="animate-spin" />}
          {reset.isPending ? m.submitting : m.submit}
        </Button>
      </form>
      <AuthSwitch>
        <Link
          to="/login"
          className="font-medium text-ink underline decoration-1 underline-offset-4 hover:decoration-2"
        >
          {t.forgot.back}
        </Link>
      </AuthSwitch>
    </>
  );
}
