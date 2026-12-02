import { useWeeklySummary } from '../../api/auth';
import { errorMessage } from '../../api/client';
import { Switch } from '../../components/ui/Switch';
import { useLanguage, useMessages } from '../../i18n';
import { cn } from '../../lib/cn';
import { useSignedInUser } from '../auth/currentUser';
import { settingsMessages } from './messages';

/**
 * Monday's summary email. Unlike the alerts above, it is kept on the server
 * (the email goes out from there), with the language it should be written in.
 */
export function WeeklySummarySwitch() {
  const m = useMessages(settingsMessages).notifications.weeklySummary;
  const { user } = useSignedInUser();
  const language = useLanguage();
  const save = useWeeklySummary();
  const needsConfirming = !user.emailVerified;

  return (
    <li className="flex flex-col gap-1 py-3.5">
      <div className="flex items-center justify-between gap-6">
        <label htmlFor="notify-weeklySummary" className="min-w-0 cursor-pointer">
          <span className="block text-[14px] text-ink">{m.title}</span>
          <span
            className={cn('block text-[13px]', needsConfirming ? 'text-warning' : 'text-muted')}
          >
            {needsConfirming ? m.confirmFirst : m.body}
          </span>
        </label>
        <Switch
          id="notify-weeklySummary"
          checked={user.weeklySummary}
          disabled={save.isPending}
          onCheckedChange={(enabled) => save.mutate({ enabled, language })}
        />
      </div>
      {save.error && (
        <p role="alert" className="text-caption text-negative">
          {errorMessage(save.error)}
        </p>
      )}
    </li>
  );
}
