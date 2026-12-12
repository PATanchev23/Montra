import { z } from 'zod';
import { transactionCategorySchema } from './transactions';

/*
 * Categories are free text, so the same one gets written several ways:
 * "Shipping", "shipping costs", "Shiping". These are found by comparing what
 * is left of each name once case, plurals, filler words ("costs",
 * "expenses") and Bulgarian endings are set aside, allowing one typo in a
 * longer name. Montra only suggests such groups; the owner merges them.
 */

/** Words that say nothing about what a category is. */
const FILLER = new Set(['cost', 'costs', 'expense', 'expenses', 'разход', 'разходи']);

/** A Latin word without a plural s ("ads" → "ad"); a Bulgarian one without its ending vowel. */
function wordStem(word: string): string {
  if (/^\p{Script=Cyrillic}+$/u.test(word)) {
    return word.length >= 5 ? word.replace(/[аеиоуъюя]$/u, '') : word;
  }
  return word.length >= 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
}

/** What a name comes down to, for comparing with others. */
export function categoryStem(name: string): string {
  const words = name
    .normalize('NFKC')
    .toLocaleLowerCase('en')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 0 && !FILLER.has(w));
  return words.map(wordStem).join(' ');
}

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j]! + 1,
        current[j - 1]! + 1,
        previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length]!;
}

/** A typo is only read as one in a name long enough not to be another word. */
const TYPO_MIN_LENGTH = 5;

const alike = (a: string, b: string) =>
  a === b || (Math.min(a.length, b.length) >= TYPO_MIN_LENGTH && editDistance(a, b) <= 1);

/**
 * Groups of names (each spelt once, as the category list gives them) that
 * look like one category, each in the order given, the groups by their first name.
 */
export function similarCategories(names: string[]): string[][] {
  const stems = names.map(categoryStem);
  const parent = names.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i]!)));
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      if (stems[i] !== '' && alike(stems[i]!, stems[j]!)) parent[root(j)] = root(i);
    }
  }
  const groups = new Map<number, string[]>();
  names.forEach((name, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), name]));
  return [...groups.values()]
    .filter((group) => group.length > 1)
    .sort((a, b) => a[0]!.localeCompare(b[0]!, 'en', { sensitivity: 'base' }));
}

/** Most categories one merge may fold together. */
export const MERGE_MAX_CATEGORIES = 50;

/**
 * POST /businesses/:businessId/categories/merge: every transaction, budget
 * and forecast method under any of `from` (in any case) is moved to `into`.
 */
export const mergeCategoriesRequestSchema = z.object({
  from: z.array(transactionCategorySchema).min(1).max(MERGE_MAX_CATEGORIES),
  into: transactionCategorySchema,
});
export type MergeCategoriesRequest = z.infer<typeof mergeCategoriesRequestSchema>;

export const mergeCategoriesResponseSchema = z.object({
  /** Transactions now filed under `into`. */
  updated: z.int().min(0),
});
export type MergeCategoriesResponse = z.infer<typeof mergeCategoriesResponseSchema>;
