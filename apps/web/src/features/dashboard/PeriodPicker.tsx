import { resolvePeriod, todayIn, type DashboardPeriod } from '@montra/shared';
import { CalendarDays, ChevronDown } from 'lucide-react';
import {
  Menu,
  MenuContent,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from '../../components/ui/Menu';
import { useUiStore } from '../../stores/ui';
import { useCurrentMembership } from '../auth/currentUser';
import { periodOptions, previewRange, rangeLabel } from './period';

import { useMessages } from '../../i18n';
import { dashboardMessages } from './messages';

/**
 * The dashboard's reporting period: one pill in the header that names the
 * period in view and opens every choice, each with the dates it covers
 * today. The exact dates already sit under the greeting, so the pill only
 * names the period. A custom range opens its date fields beside it.
 */
export function PeriodPicker() {
  const params = useUiStore((s) => s.period);
  const setPeriod = useUiStore((s) => s.setPeriod);
  const { business } = useCurrentMembership();
  const today = todayIn(business.timezone);
  const current = previewRange(params, today);
  const m = useMessages(dashboardMessages);
  const options = periodOptions();
  const currentLabel = options.find((o) => o.value === params.period)!.label;

  return (
    <Menu>
      <MenuTrigger
        aria-label={m.picker.trigger(currentLabel)}
        className="flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-full bg-hover pr-3 pl-3.5 text-body-sm font-medium text-ink transition-colors duration-150 hover:bg-pressed data-[state=open]:bg-pressed"
      >
        <CalendarDays aria-hidden className="size-4 text-ink-2" strokeWidth={1.75} />
        <span className="whitespace-nowrap">{currentLabel}</span>
        <ChevronDown aria-hidden className="size-4 text-muted" strokeWidth={1.75} />
      </MenuTrigger>
      <MenuContent className="w-64">
        <MenuLabel>{m.picker.title}</MenuLabel>
        <MenuRadioGroup
          value={params.period}
          onValueChange={(value) => {
            const period = value as DashboardPeriod;
            if (period !== 'custom') return setPeriod({ period });
            // A custom range starts from the dates in view; adjust them beside the pill.
            setPeriod({ period, from: current?.from, to: current?.to });
          }}
        >
          {options.map((option) => {
            const range =
              option.value === 'custom'
                ? params.period === 'custom' && current
                  ? current
                  : null
                : resolvePeriod({ period: option.value }, today);
            return (
              <MenuRadioItem
                key={option.value}
                value={option.value}
                className="h-auto py-2"
                hint={range ? rangeLabel(range.from, range.to) : m.picker.chooseDates}
              >
                {option.label}
              </MenuRadioItem>
            );
          })}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}
