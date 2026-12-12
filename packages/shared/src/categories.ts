import { z } from 'zod';
import { transactionCategorySchema, transactionTypeSchema } from './transactions';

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

// ── Rules ───────────────────────────────────────────────────────────────

export const CATEGORY_RULE_TEXT_MAX = 100;
export const CATEGORY_RULES_MAX = 200;

/** "Anything that mentions `contains` goes under `category`". */
export const categoryRuleSchema = z.object({
  id: z.string(),
  /** Null for income and expenses alike. */
  type: transactionTypeSchema.nullable(),
  contains: z.string(),
  category: z.string(),
  createdAt: z.iso.datetime(),
  /** Transactions it matches that are filed under another category. */
  matches: z.int().min(0),
});
export type CategoryRule = z.infer<typeof categoryRuleSchema>;

/** POST /businesses/:businessId/categories/rules */
export const createCategoryRuleRequestSchema = z.object({
  type: transactionTypeSchema.nullable().default(null),
  contains: z
    .string({ error: 'Enter the text to look for.' })
    .trim()
    .min(2, 'Enter at least two characters to look for.')
    .max(CATEGORY_RULE_TEXT_MAX, `Use at most ${CATEGORY_RULE_TEXT_MAX} characters.`),
  category: transactionCategorySchema,
  /** File the transactions it already matches under it too. */
  applyToExisting: z.boolean().default(false),
});
export type CreateCategoryRuleRequest = z.input<typeof createCategoryRuleRequestSchema>;

export const createCategoryRuleResponseSchema = z.object({
  rule: categoryRuleSchema,
  /** Existing transactions refiled under it. */
  updated: z.int().min(0),
});
export type CreateCategoryRuleResponse = z.infer<typeof createCategoryRuleResponseSchema>;

export const categoryRuleListResponseSchema = z.object({ items: z.array(categoryRuleSchema) });
export type CategoryRuleListResponse = z.infer<typeof categoryRuleListResponseSchema>;

/** The text a rule matches, as rules compare it: lower case, spaces collapsed. */
export const ruleText = (text: string) => text.toLocaleLowerCase('en').replace(/\s+/g, ' ').trim();

/**
 * The rule that files a transaction: of those whose text its description
 * contains (and whose type, if any, is its own), the longest text; the
 * earliest made among equals. `rules` come oldest first.
 */
export function ruleFor<R extends { type: 'INCOME' | 'EXPENSE' | null; contains: string }>(
  rules: R[],
  entry: { type: 'INCOME' | 'EXPENSE'; description: string },
): R | null {
  const description = ruleText(entry.description);
  let best: R | null = null;
  for (const rule of rules) {
    if (rule.type !== null && rule.type !== entry.type) continue;
    const text = ruleText(rule.contains);
    if (!description.includes(text)) continue;
    if (!best || text.length > ruleText(best.contains).length) best = rule;
  }
  return best;
}
