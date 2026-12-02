import {
  AUTH_ERROR_CODES,
  emailSchema,
  PASSWORD_MIN_LENGTH,
  registerRequestSchema,
  type AccountType,
} from '@montra/shared';
import { Briefcase, Calculator, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { ApiError, errorMessage } from '../../api/client';
import { useRegister } from '../../api/auth';
import { Button } from '../../components/ui/Button';
import { useLanguage, useMessages } from '../../i18n';
import { cn } from '../../lib/cn';
import { showToast } from '../../stores/toasts';
import { firstName } from './access';
import { FormNotice, PasswordField, TextField } from './AuthFields';
import { AuthHeading, AuthSwitch } from './AuthLayout';
import { authMessages } from './messages';
import { useSchemaForm } from './useSchemaForm';

/** The fields typed in; the account type is chosen above them. */
const accountFields = registerRequestSchema.omit({ accountType: true, language: true });

export function RegisterPage() {
  const location = useLocation();
  const register = useRegister();
  const language = useLanguage();
  const t = useMessages(authMessages);
  const m = t.register;
  const form = useSchemaForm(accountFields, { name: '', email: '', password: '' });
  const [accountType, setAccountType] = useState<AccountType>('BUSINESS');

  // "Email taken" belongs to the email field, and only while it still holds that address.
  const emailTaken =
    register.error instanceof ApiError &&
    register.error.code === AUTH_ERROR_CODES.EMAIL_TAKEN &&
    register.variables?.email === emailSchema.safeParse(form.values.email).data;
  const formError = register.error && !emailTaken ? errorMessage(register.error) : null;

  const submit = form.handleSubmit((account) => {
    // GuestOnly moves on to business setup once the session and profile are loaded.
    register
      .mutateAsync({ ...account, accountType, language })
      .then((me) =>
        showToast({
          tone: 'positive',
          title: m.created,
          body: m.welcome(firstName(me.user.name)),
        }),
      )
      .catch(() => {
        // Shown from register.error below.
      });
  });

  const remaining = PASSWORD_MIN_LENGTH - form.values.password.length;

  return (
    <>
      <AuthHeading
        title={m.title}
        description={accountType === 'ACCOUNTANT' ? m.descriptionAccountant : m.description}
      />

      <form
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-5"
        aria-busy={register.isPending}
      >
        {formError && <FormNotice tone="negative">{formError}</FormNotice>}

        <fieldset className="grid gap-2.5 sm:grid-cols-2">
          <legend className="mb-2 text-body-sm font-medium text-ink-2">{m.accountType}</legend>
          {(['BUSINESS', 'ACCOUNTANT'] as const).map((type) => {
            const Icon = type === 'BUSINESS' ? Briefcase : Calculator;
            const chosen = accountType === type;
            return (
              <label
                key={type}
                className={cn(
                  'flex cursor-pointer gap-3 rounded-field border p-3.5 transition-colors duration-150 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent',
                  chosen ? 'border-ink bg-raised' : 'border-line hover:border-ink-2',
                )}
              >
                <input
                  type="radio"
                  name="accountType"
                  value={type}
                  checked={chosen}
                  onChange={() => setAccountType(type)}
                  className="sr-only"
                />
                <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-ink" strokeWidth={1.75} />
                <span className="min-w-0">
                  <span className="block text-body-sm font-medium text-ink">
                    {m.types[type].title}
                  </span>
                  <span className="mt-0.5 block text-caption text-muted">{m.types[type].body}</span>
                </span>
              </label>
            );
          })}
        </fieldset>

        <TextField
          label={m.fullName}
          autoComplete="name"
          placeholder={m.namePlaceholder}
          error={form.errors.name}
          {...form.register('name')}
        />
        <TextField
          label={t.email}
          type="email"
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={t.emailPlaceholder}
          error={form.errors.email ?? (emailTaken ? m.emailTaken : undefined)}
          {...form.register('email')}
        />
        <PasswordField
          label={t.password}
          autoComplete="new-password"
          hint={
            remaining > 0 && remaining < PASSWORD_MIN_LENGTH
              ? m.remaining(remaining)
              : m.passwordHint(PASSWORD_MIN_LENGTH)
          }
          error={form.errors.password}
          {...form.register('password')}
        />

        <Button
          type="submit"
          variant="primary"
          size="lg"
          disabled={register.isPending}
          className="mt-2 h-12 w-full"
        >
          {register.isPending && <Loader2 className="animate-spin" />}
          {register.isPending ? m.submitting : m.submit}
        </Button>
      </form>

      <AuthSwitch>
        {m.haveAccount}{' '}
        <Link
          to="/login"
          state={location.state}
          className="font-medium text-ink underline decoration-1 underline-offset-4 hover:decoration-2"
        >
          {m.signIn}
        </Link>
      </AuthSwitch>
    </>
  );
}
