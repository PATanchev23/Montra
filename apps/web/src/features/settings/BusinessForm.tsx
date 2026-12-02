import { updateBusinessRequestSchema, type BusinessResponse, type Currency } from '@montra/shared';
import { useUpdateBusiness } from '../../api/business';
import { errorMessage } from '../../api/client';
import { Button } from '../../components/ui/Button';
import { fieldErrorId, fieldHintId } from '../../components/ui/fieldIds';
import { Field, Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { useMessages } from '../../i18n';
import { showToast } from '../../stores/toasts';
import { useSchemaForm } from '../auth/useSchemaForm';
import { currencyOptions } from '../onboarding/options';
import { TimeZonePicker } from '../onboarding/TimeZonePicker';
import { settingsMessages } from './messages';

/**
 * The business's name, type, currency and time zone. The owner changes them;
 * everyone else reads them. The currency is fixed once money is recorded,
 * since every amount is stored in it.
 */
export function BusinessForm({
  businessId,
  profile,
}: {
  businessId: string;
  profile: BusinessResponse;
}) {
  const m = useMessages(settingsMessages).business;
  const update = useUpdateBusiness(businessId);
  const { business, currencyLocked } = profile;
  const owner = profile.role === 'OWNER';
  const initial = {
    name: business.name,
    industry: business.industry ?? '',
    currency: business.currency,
    timezone: business.timezone,
  };
  const form = useSchemaForm(updateBusinessRequestSchema, initial);
  const changed = (Object.keys(initial) as (keyof typeof initial)[]).some(
    (key) => form.values[key].trim() !== initial[key],
  );

  const submit = form.handleSubmit((input) => {
    update
      .mutateAsync(input)
      .then((saved) => {
        showToast({ tone: 'positive', title: m.saved });
        form.reset({
          name: saved.business.name,
          industry: saved.business.industry ?? '',
          currency: saved.business.currency,
          timezone: saved.business.timezone,
        });
      })
      .catch(() => {
        // Shown under the form.
      });
  });

  const text = (name: 'name' | 'industry') => ({
    ...form.register(name),
    readOnly: !owner,
    'aria-invalid': form.errors[name] ? true : undefined,
    'aria-describedby': form.errors[name] ? fieldErrorId(`business-${name}`) : undefined,
  });
  const currencyHint = currencyLocked
    ? m.currencyLocked
    : form.values.currency === 'EUR'
      ? m.currencyHint
      : undefined;

  return (
    <form
      noValidate
      onSubmit={submit}
      aria-busy={update.isPending}
      aria-labelledby="business-title"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={m.name} htmlFor="business-name" error={form.errors.name}>
          <Input id="business-name" autoComplete="organization" {...text('name')} />
        </Field>
        <Field label={m.type} htmlFor="business-industry" error={form.errors.industry}>
          <Input id="business-industry" {...text('industry')} />
        </Field>
        <Field label={m.currency} htmlFor="business-currency" hint={currencyHint}>
          <Select<Currency>
            id="business-currency"
            label={m.currency}
            value={form.values.currency as Currency}
            onChange={(code) => form.setValue('currency', code)}
            options={currencyOptions()}
            disabled={!owner || currencyLocked}
            className="w-full"
          />
        </Field>
        <Field label={m.timeZone} htmlFor="business-timezone" error={form.errors.timezone}>
          {owner ? (
            <TimeZonePicker
              id="business-timezone"
              value={form.values.timezone}
              onChange={(zone) => form.setValue('timezone', zone)}
              describedBy={form.errors.timezone ? fieldErrorId('business-timezone') : undefined}
              invalid={Boolean(form.errors.timezone)}
            />
          ) : (
            <Input id="business-timezone" readOnly value={business.timezone} />
          )}
        </Field>
      </div>
      {update.error && (
        <p role="alert" className="mt-3 text-body-sm text-negative">
          {errorMessage(update.error)}
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p id={fieldHintId('business-owner')} className="text-[12px] text-muted">
          {owner ? '' : m.ownerOnly}
        </p>
        {owner && (
          <Button type="submit" variant="primary" size="sm" disabled={!changed || update.isPending}>
            {update.isPending ? m.saving : m.save}
          </Button>
        )}
      </div>
    </form>
  );
}
