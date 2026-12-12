import type { TransactionType } from '@montra/shared';

/*
 * Money moved between the business's own accounts shows up twice once both
 * accounts' statements are imported: out of one, into the other. Such a pair
 * is marked as a transfer only when nothing else could be meant:
 *
 *   - opposite directions, the same amount, at most two days apart;
 *   - from two different sources (two imports, or an import and a
 *     transaction entered by hand): one statement holding both is a refund;
 *   - each is the other's only match;
 *   - both descriptions are worded like a transfer. Not the category: banks
 *     file every bank transfer as "Transfers in/out", a customer's payment
 *     and a supplier's bill alike.
 *
 * Anything less certain stays as it is; the owner can mark it by hand.
 */

export interface PairCandidate {
  id: string;
  type: TransactionType;
  amountCents: number;
  date: string;
  description: string;
  category: string;
  /** The import it came from; null when entered by hand. */
  batchId: string | null;
}

/** How far apart the two sides may be dated, in days. */
export const TRANSFER_PAIR_DAYS = 2;

// \b only knows Latin letters, so the Bulgarian stems are matched as they are.
const TRANSFER_WORDS =
  /\btransfer|\bsavings?\b|own account|between accounts|\bexchang|превод|спестов|собствен|обмяна|обмен/i;

const looksLikeTransfer = (c: PairCandidate) => TRANSFER_WORDS.test(c.description);

const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;

const sameSource = (a: PairCandidate, b: PairCandidate) =>
  a.batchId !== null && a.batchId === b.batchId;

const matches = (a: PairCandidate, b: PairCandidate) =>
  a.id !== b.id &&
  a.type !== b.type &&
  a.amountCents === b.amountCents &&
  Math.abs(dayNumber(a.date) - dayNumber(b.date)) <= TRANSFER_PAIR_DAYS &&
  !sameSource(a, b);

/**
 * The pairs to mark as transfers, `[a, b]` each: with at least one side among `imported`,
 * matched against each other and the business's other transactions (`others`,
 * none of them already a transfer).
 */
export function pairTransfers(
  imported: PairCandidate[],
  others: PairCandidate[],
): [string, string][] {
  const all = [...imported, ...others];
  const matchesOf = (a: PairCandidate) => all.filter((b) => matches(a, b));
  const ids = new Set<string>();
  const pairs: [string, string][] = [];
  for (const a of imported) {
    if (ids.has(a.id) || !looksLikeTransfer(a)) continue;
    const found = matchesOf(a);
    if (found.length !== 1) continue;
    const b = found[0]!;
    if (ids.has(b.id) || !looksLikeTransfer(b) || matchesOf(b).length !== 1) continue;
    ids.add(a.id);
    ids.add(b.id);
    pairs.push([a.id, b.id]);
  }
  return pairs;
}
