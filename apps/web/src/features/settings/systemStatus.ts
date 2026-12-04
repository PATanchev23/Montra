import { ApiError } from '../../api/client';
import type { HealthSnapshot } from '../../api/health';
import type { Status } from '../../components/ui/StatusDot';
import { messagesFor } from '../../i18n';
import { settingsMessages } from './messages';

export type Overall = 'checking' | 'operational' | 'degraded' | 'offline';

export interface SystemStatus {
  overall: Overall;
  headline: string;
  api: Status;
  database: Status;
}

/** Maps the latest health query result to what each tier of the stack is doing, for Settings. */
export function deriveStatus(data: HealthSnapshot | undefined, error: unknown): SystemStatus {
  const m = messagesFor(settingsMessages).system.headline;
  if (error) {
    const unreachable = !(error instanceof ApiError) || error.status === 0;
    return {
      overall: 'offline',
      headline: unreachable ? m.unreachable : m.erroring,
      api: 'down',
      database: 'unknown',
    };
  }
  if (!data) {
    return {
      overall: 'checking',
      headline: m.checking,
      api: 'unknown',
      database: 'unknown',
    };
  }
  if (data.checks.database.status === 'down') {
    return {
      overall: 'degraded',
      headline: m.databaseDown,
      api: 'up',
      database: 'down',
    };
  }
  return { overall: 'operational', headline: m.operational, api: 'up', database: 'up' };
}
