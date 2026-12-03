import { formatDate } from '../../lib/format';

/** A month as the review inbox asks for it: "YYYY-MM", in the reader's time. */
export function thisMonth(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/** The month `by` months before (negative) or after `month`. */
export function shiftMonth(month: string, by: number) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return thisMonth(new Date(y, m - 1 + by, 1));
}

/** "November 2026", in the interface's language. */
export const monthLabel = (month: string) => formatDate(`${month}-01`, 'LLLL yyyy');
