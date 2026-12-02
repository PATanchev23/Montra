import {
  changePasswordRequestSchema,
  emailSchema,
  normalizeEmail,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  userNameSchema,
  type AuthUser,
} from '@montra/shared';
import { useMemo } from 'react';
import { z } from 'zod';
import { useChangePassword, useUpdateProfile } from '../../api/auth';
import { errorMessage } from '../../api/client';
import { Button } from '../../components/ui/Button';
import { fieldErrorId } from '../../components/ui/fieldIds';
import { Field, Input } from '../../components/ui/Input';
import { useLanguage, useMessages } from '../../i18n';
import { showToast } from '../../stores/toasts';
import { PasswordField } from '../auth/AuthFields';
import { useSchemaForm } from '../auth/useSchemaForm';
import { settingsMessages } from './messages';

/**
 * Name and email. A different email also asks for the current password (the
 * API checks it too), so an unattended signed-in tab cannot take the account.
 */
export function ProfileForm({ user }: { user: AuthUser }) {
  const m = useMessages(settingsMessages).profile;
  const update = useUpdateProfile();
  const language = useLanguage();
  const schema = useMemo(
    () =>
      z
        .object({
          name: userNameSchema,
          email: emailSchema,
          currentPassword: z.string().max(PASSWORD_MAX_LENGTH),
        })
        .superRefine((v, ctx) => {
          if (v.email !== user.email && !v.currentPassword) {
            ctx.addIssue({ code: 'custom', path: ['currentPassword'], message: m.passwordNeeded });
          }
        }),
    [user.email, m.passwordNeeded],
  );
  const form = useSchemaForm(schema, { name: user.name, email: user.email, currentPassword: '' });
  const emailChanged = normalizeEmail(form.values.email) !== user.email;
  const changed = form.values.name.trim() !== user.name || emailChanged;

  const submit = form.handleSubmit(({ name, email, currentPassword }) => {
    update
      .mutateAsync({ name, email, language, ...(email !== user.email && { currentPassword }) })
      .then((me) => {
        showToast({ tone: 'positive', title: m.saved });
        form.reset({ name: me.user.name, email: me.user.email, currentPassword: '' });
      })
      .catch(() => {
        // Shown under the form.
      });
  });

  const field = (name: 'name' | 'email') => ({
    ...form.register(name),
    'aria-invalid': form.errors[name] ? true : undefined,
    'aria-describedby': form.errors[name] ? fieldErrorId(`profile-${name}`) : undefined,
  });

  return (
    <form
      noValidate
      onSubmit={submit}
      aria-busy={update.isPending}
      aria-labelledby="profile-title"
      className="mt-6"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={m.fullName} htmlFor="profile-name" error={form.errors.name}>
          <Input id="profile-name" autoComplete="name" {...field('name')} />
        </Field>
        <Field label={m.email} htmlFor="profile-email" error={form.errors.email}>
          <Input
            id="profile-email"
            type="email"
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            {...field('email')}
          />
        </Field>
        {emailChanged && (
          <div className="sm:col-span-2 sm:max-w-[calc(50%-0.5rem)]">
            <PasswordField
              label={m.currentPassword}
              hint={m.currentPasswordHint}
              autoComplete="current-password"
              error={form.errors.currentPassword}
              className="h-9 text-body-sm"
              {...form.register('currentPassword')}
            />
          </div>
        )}
      </div>
      {update.error && (
        <p role="alert" className="mt-3 text-body-sm text-negative">
          {errorMessage(update.error)}
        </p>
      )}
      <div className="mt-4 flex justify-end">
        <Button type="submit" variant="primary" size="sm" disabled={!changed || update.isPending}>
          {update.isPending ? m.saving : m.save}
        </Button>
      </div>
    </form>
  );
}

/** A new password with the current one; the API signs out the other devices. */
export function PasswordForm() {
  const m = useMessages(settingsMessages).profile.password;
  const change = useChangePassword();
  const form = useSchemaForm(changePasswordRequestSchema, { currentPassword: '', newPassword: '' });

  const submit = form.handleSubmit((input) => {
    change
      .mutateAsync(input)
      .then(() => {
        showToast({ tone: 'positive', title: m.changed });
        form.reset({ currentPassword: '', newPassword: '' });
      })
      .catch(() => {
        // Shown under the form.
      });
  });

  return (
    <form
      noValidate
      onSubmit={submit}
      aria-busy={change.isPending}
      aria-labelledby="password-title"
      className="mt-6 border-t border-line pt-5"
    >
      <h3 id="password-title" className="text-body font-semibold text-ink">
        {m.title}
      </h3>
      <p className="mt-1 text-body-sm text-muted">{m.description}</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <PasswordField
          label={m.current}
          autoComplete="current-password"
          error={form.errors.currentPassword}
          className="h-9 text-body-sm"
          {...form.register('currentPassword')}
        />
        <PasswordField
          label={m.new}
          hint={m.newHint(PASSWORD_MIN_LENGTH)}
          autoComplete="new-password"
          error={form.errors.newPassword}
          className="h-9 text-body-sm"
          {...form.register('newPassword')}
        />
      </div>
      {change.error && (
        <p role="alert" className="mt-3 text-body-sm text-negative">
          {errorMessage(change.error)}
        </p>
      )}
      <div className="mt-4 flex justify-end">
        <Button type="submit" size="sm" disabled={change.isPending}>
          {m.submit}
        </Button>
      </div>
    </form>
  );
}
