import type { VatLevel } from '@montra/shared';
import type { Tone } from '../../components/ui/Badge';

/** How a VAT threshold level reads: quiet below 70%, a warning ahead of it, negative once over it. */
export function vatTone(level: VatLevel): Tone {
  if (level === 'crossed' || level === 'maybe-crossed') return 'negative';
  if (level === 'none') return 'neutral';
  return 'warning';
}
