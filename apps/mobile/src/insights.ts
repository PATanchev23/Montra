import type { BudgetLine, BudgetMonthResponse, CashFlowResponse } from '@montra/shared';

/*
 * The figures turned into words: how a budget is holding and where cash is
 * heading, so each screen can lead with a sentence and keep figures second.
 */

export type LineStatus = 'over' | 'near' | 'ahead' | 'onTrack' | 'fixed';

/** Over the limit, close to it, spending faster than the month allows, or fine. */
export function lineStatus(line: BudgetLine, isCurrent: boolean): LineStatus {
  if (line.spentCents > line.limitCents) return 'over';
  if (line.fixed) return 'fixed';
  if (line.spentCents >= line.limitCents * 0.9) return isCurrent ? 'near' : 'onTrack';
  if (isCurrent && line.spentCents > line.paceCents * 1.1 && line.spentCents > 0) return 'ahead';
  return 'onTrack';
}

/** How urgent a line is, for sorting: the ones that need a look first. */
export const urgency: Record<LineStatus, number> = {
  over: 0,
  near: 1,
  ahead: 2,
  onTrack: 3,
  fixed: 4,
};

export function sortLines(lines: BudgetLine[], isCurrent: boolean) {
  return [...lines].sort(
    (a, b) =>
      urgency[lineStatus(a, isCurrent)] - urgency[lineStatus(b, isCurrent)] ||
      b.spentCents / b.limitCents - a.spentCents / a.limitCents,
  );
}

export type MonthStatus =
  | { kind: 'over'; first: string; more: number }
  | { kind: 'ahead' }
  | { kind: 'onTrack' }
  | { kind: 'doneWithin' }
  | { kind: 'doneOver' };

/** The whole month in one phrase. */
export function monthStatus(b: BudgetMonthResponse): MonthStatus {
  const over = sortLines(b.lines, b.isCurrent).filter((l) => l.spentCents > l.limitCents);
  if (!b.isCurrent) return over[0] ? { kind: 'doneOver' } : { kind: 'doneWithin' };
  if (over[0]) return { kind: 'over', first: over[0].category, more: over.length - 1 };
  const pace = b.lines.reduce((sum, l) => sum + l.paceCents, 0);
  return b.totalSpentCents > pace * 1.1 ? { kind: 'ahead' } : { kind: 'onTrack' };
}

/**
 * Where the 90 days lead: runs out, gets tight (below the warning level), or holds.
 * The date is when the line is first crossed, which can be weeks before the lowest day.
 */
export function outlookStatus(d: CashFlowResponse) {
  const threshold = d.settings.lowBalanceThresholdCents;
  const crossing = (level: number) =>
    d.balance.find((p) => p.projected && p.balanceCents < level)?.date ?? d.stats.lowestDate;
  if (d.stats.lowestCents < 0) return { kind: 'runsOut' as const, date: crossing(0) };
  if (threshold !== null && threshold !== undefined && d.stats.lowestCents < threshold)
    return { kind: 'tight' as const, date: crossing(threshold) };
  return {
    kind: threshold ? ('holdsAbove' as const) : ('holds' as const),
    date: d.stats.lowestDate,
  };
}

/** A few weeks back to 90 days ahead, and where the lowest point ahead falls. */
export function outlookOf(d: CashFlowResponse, pastWeeks: number) {
  const first = d.balance.findIndex((p) => p.projected);
  if (first < 1) return null;
  const points = d.balance
    .slice(Math.max(0, first - pastWeeks))
    .map((p) => ({ date: p.date, cents: p.balanceCents, projected: p.projected }));
  let lowIndex = points.length - 1;
  let best = Infinity;
  points.forEach((p, i) => {
    const gap = Math.abs(Date.parse(p.date) - Date.parse(d.stats.lowestDate));
    if (p.projected && gap < best) {
      best = gap;
      lowIndex = i;
    }
  });
  return { points, lowIndex };
}

export type Usage = 'little' | 'half' | 'most' | 'nearly' | 'paid' | 'partly' | 'unpaid';

/** How much of a limit is used, for saying it in words; a fixed cost is simply paid or not. */
export function usage(line: BudgetLine, fixed: boolean): Usage {
  const share = line.limitCents > 0 ? line.spentCents / line.limitCents : 0;
  if (fixed) return share >= 0.9 ? 'paid' : share > 0 ? 'partly' : 'unpaid';
  return share < 0.35 ? 'little' : share < 0.65 ? 'half' : share < 0.9 ? 'most' : 'nearly';
}

/** Red past the limit, white close to it or ahead of pace, quiet otherwise. */
export function statusTone(status: LineStatus) {
  return status === 'over'
    ? ('negative' as const)
    : status === 'near' || status === 'ahead'
      ? ('ink' as const)
      : ('muted' as const);
}
