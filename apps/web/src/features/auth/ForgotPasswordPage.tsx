import { emailSchema, PASSWORD_RESET_MINUTES } from '@montra/shared';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { z } from 'zod';
import { useForgotPassword } from '../../api/auth';
import { errorMessage } from '../../api/client';
import { Button } from '../../components/ui/Button';
import { useLanguage, useMessages } from '../../i18n';
import { FormNotice, TextField } from './AuthFields';
import { AuthHeading, AuthSwitch } from './AuthLayout';
import { authMessages } from './messages';
import { useSchemaForm } from './useSchemaForm';

const schema = z.object({ email: emailSchema });

/**
 * Asks for a link to choose a new password. The answer is the same whether
 * or not the email has an account, so the page never says which.
 */
export function ForgotPasswordPage() {
  const t = useMessages(authMessages);
  const m = t.forgot;
  const language = useLanguage();
  const request = useForgotPassword();
  const form = useSchemaForm(schema, { email: '' });
  const [sentTo, setSentTo] = useState<string | null>(null);

  const submit = form.handleSubmit(({ email }) => {
    request
      .mutateAsync({ email, language })
      .then(() => setSentTo(email))
      .catch(() => {
        // Shown from request.error below.
      });
  });

  const back = (
    <AuthSwitch>
      <Link
        to="/login"
        className="font-medium text-ink underline decoration-1 underline-offset-4 hover:decoration-2"
      >
        {m.back}
      </Link>
    </AuthSwitch>
  );

  if (sentTo) {
    return (
      <>
        <AuthHeading title={m.sentTitle} description={m.sent(sentTo, PASSWORD_RESET_MINUTES)} />
        <Button
          size="lg"
          className="h-12 w-full"
          onClick={() => {
            request.reset();
            setSentTo(null);
          }}
        >
          {m.again}
        </Button>
        {back}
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
        aria-busy={request.isPending}
      >
        {request.error && <FormNotice tone="negative">{errorMessage(request.error)}</FormNotice>}
        <TextField
          label={t.email}
          type="email"
          autoComplete="username"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={t.emailPlaceholder}
          error={form.errors.email}
          {...form.register('email')}
        />
        <Button
          type="submit"
          variant="primary"
          size="lg"
          disabled={request.isPending}
          className="mt-2 h-12 w-full"
        >
          {request.isPending && <Loader2 className="animate-spin" />}
          {request.isPending ? m.submitting : m.submit}
        </Button>
      </form>
      {back}
    </>
  );
}
