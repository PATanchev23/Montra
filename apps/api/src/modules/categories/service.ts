import {
  CATEGORY_RULES_MAX,
  categoryKey,
  isDefaultCounted,
  ruleFor,
  type CategoryRule,
  type CategoryRuleListResponse,
  type CreateCategoryRuleResponse,
  type ImportEntry,
  type ImportSource,
  type MergeCategoriesRequest,
  type MergeCategoriesResponse,
  type TransactionType,
} from '@montra/shared';
import type { Db } from '../../db';
import type { Prisma } from '../../generated/prisma/client';
import { AppError } from '../../lib/app-error';

/*
 * Keeping free-text categories tidy: merging names that mean one category,
 * rules that file transactions by what their description mentions, and, for
 * bank statements (whose categories are only the bank's transaction types),
 * the category a shop has been filed under before.
 */

type Tx = Prisma.TransactionClient;

// ── Merge ───────────────────────────────────────────────────────────────

/**
 * Rewrites every place a category is named, in one database transaction: the
 * transactions, the budgets (whose limits add up, as the spending they capped
 * now falls in one category), the forecast methods (the kept category's own,
 * or else the first merged one's), the VAT choices (counted toward the
 * threshold if any merged name was, the safe side) and the rules.
 */
export async function mergeCategories(
  db: Db,
  businessId: string,
  { from, into }: MergeCategoriesRequest,
): Promise<MergeCategoriesResponse> {
  const target = into.trim();
  const intoKey = categoryKey(target);
  const keys = new Set([...from.map(categoryKey), intoKey]);
  const ordered = [...new Set(from.map(categoryKey))];
  const named = (name: string) => keys.has(categoryKey(name));

  return db.$transaction(async (tx) => {
    // Every spelling in use whose key is merged ("shipping", "Shipping").
    const spellings = (await tx.transaction.groupBy({ by: ['category'], where: { businessId } }))
      .map((g) => g.category)
      .filter(named);
    const { count: updated } =
      spellings.length === 0
        ? { count: 0 }
        : await tx.transaction.updateMany({
            where: { businessId, category: { in: spellings } },
            data: { category: target },
          });

    const budgets = await tx.budget.findMany({
      where: { businessId, categoryKey: { in: [...keys] } },
    });
    if (budgets.length > 0) {
      const limitCents = budgets.reduce((sum, b) => sum + b.limitCents, 0);
      await tx.budget.deleteMany({ where: { businessId, categoryKey: { in: [...keys] } } });
      await tx.budget.create({
        data: { businessId, categoryKey: intoKey, category: target, limitCents },
      });
    }

    const methods = await tx.categoryForecast.findMany({
      where: { businessId, categoryKey: { in: [...keys] } },
    });
    for (const type of ['INCOME', 'EXPENSE'] as const) {
      const ofType = methods.filter((m) => m.type === type);
      if (ofType.length === 0) continue;
      const kept =
        ofType.find((m) => m.categoryKey === intoKey) ??
        ordered.map((key) => ofType.find((m) => m.categoryKey === key)).find(Boolean)!;
      await tx.categoryForecast.deleteMany({
        where: { businessId, type, categoryKey: { in: [...keys] } },
      });
      await tx.categoryForecast.create({
        data: {
          businessId,
          type,
          categoryKey: intoKey,
          category: target,
          method: kept.method,
          value: kept.value,
        },
      });
    }

    // Each merged name counts as its saved choice says, or else as its name suggests.
    const vatChoices = await tx.vatCategory.findMany({
      where: { businessId, categoryKey: { in: [...keys] } },
    });
    const choiceOf = new Map(vatChoices.map((c) => [c.categoryKey, c.counted]));
    const vatCounted = [...from, target].some(
      (name) => choiceOf.get(categoryKey(name)) ?? isDefaultCounted(name),
    );
    await tx.vatCategory.deleteMany({ where: { businessId, categoryKey: { in: [...keys] } } });
    if (vatCounted !== isDefaultCounted(target)) {
      await tx.vatCategory.create({
        data: { businessId, categoryKey: intoKey, category: target, counted: vatCounted },
      });
    }

    const rules = (
      await tx.categoryRule.findMany({
        where: { businessId },
        select: { id: true, category: true },
      })
    ).filter((rule) => named(rule.category));
    if (rules.length > 0) {
      await tx.categoryRule.updateMany({
        where: { id: { in: rules.map((rule) => rule.id) } },
        data: { category: target },
      });
    }
    return { updated };
  });
}

// ── Rules ───────────────────────────────────────────────────────────────

const ruleSelect = {
  id: true,
  type: true,
  contains: true,
  category: true,
  createdAt: true,
} as const;

type RuleRow = { id: string; type: TransactionType | null; contains: string; category: string };

// `contains` becomes ILIKE, where % and _ are wildcards: escaped, the text is taken literally.
const literally = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * The transactions some rule would file elsewhere than they are, each with
 * the rule that would: the one an import would apply (`ruleFor`, the longest
 * matching text), so a short rule never claims what a longer one wins.
 * Transfers are neither income nor expense, so never.
 */
async function misfiled(db: Db | Tx, businessId: string, rules: RuleRow[]) {
  if (rules.length === 0) return [];
  const rows = await db.transaction.findMany({
    where: {
      businessId,
      isTransfer: false,
      OR: rules.map((rule) => ({
        description: { contains: literally(rule.contains), mode: 'insensitive' as const },
      })),
    },
    select: { id: true, type: true, description: true, category: true },
  });
  return rows.flatMap((row) => {
    const rule = ruleFor(rules, row);
    return rule && categoryKey(rule.category) !== categoryKey(row.category)
      ? [{ id: row.id, ruleId: rule.id }]
      : [];
  });
}

const allRules = (db: Db | Tx, businessId: string) =>
  db.categoryRule.findMany({
    where: { businessId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: ruleSelect,
  });

export async function listCategoryRules(
  db: Db,
  businessId: string,
): Promise<CategoryRuleListResponse> {
  const rules = await allRules(db, businessId);
  const counts = new Map<string, number>();
  for (const { ruleId } of await misfiled(db, businessId, rules)) {
    counts.set(ruleId, (counts.get(ruleId) ?? 0) + 1);
  }
  const items: CategoryRule[] = rules.map((rule) => ({
    ...rule,
    createdAt: rule.createdAt.toISOString(),
    matches: counts.get(rule.id) ?? 0,
  }));
  return { items };
}

export async function createCategoryRule(
  db: Db,
  businessId: string,
  input: {
    type: TransactionType | null;
    contains: string;
    category: string;
    applyToExisting: boolean;
  },
): Promise<CreateCategoryRuleResponse> {
  const data = {
    type: input.type,
    contains: input.contains.replace(/\s+/g, ' ').trim(),
    category: input.category.trim(),
  };
  return db.$transaction(async (tx) => {
    if ((await tx.categoryRule.count({ where: { businessId } })) >= CATEGORY_RULES_MAX) {
      throw new AppError(
        409,
        'TOO_MANY_RULES',
        `A business can have at most ${CATEGORY_RULES_MAX} rules. Delete one first.`,
      );
    }
    const rule = await tx.categoryRule.create({
      data: { businessId, ...data },
      select: ruleSelect,
    });
    const won = (await misfiled(tx, businessId, await allRules(tx, businessId)))
      .filter((m) => m.ruleId === rule.id)
      .map((m) => m.id);
    const updated =
      input.applyToExisting && won.length > 0
        ? (
            await tx.transaction.updateMany({
              where: { businessId, id: { in: won } },
              data: { category: data.category, categorySource: 'RULE' },
            })
          ).count
        : 0;
    const matches = input.applyToExisting ? won.length - updated : won.length;
    return { rule: { ...rule, createdAt: rule.createdAt.toISOString(), matches }, updated };
  });
}

export async function deleteCategoryRule(db: Db, businessId: string, ruleId: string) {
  const { count } = await db.categoryRule.deleteMany({ where: { id: ruleId, businessId } });
  if (count === 0) throw new AppError(404, 'NOT_FOUND', 'Rule not found.');
}

// ── On import ───────────────────────────────────────────────────────────

/** A shop's history decides only with this many transactions, this share in one category. */
export const HISTORY_MIN_TRANSACTIONS = 3;
export const HISTORY_MIN_SHARE = 0.8;
const HISTORY_DAYS = 365;

// The words a bank puts before whoever was paid ("Payment from Ivan Petrov",
// "To Acme Hosting", "Card payment to Lidl"): they say nothing of who it was.
const LEAD_WORDS = new Set([
  'payment',
  'payments',
  'card',
  'transfer',
  'money',
  'sent',
  'received',
  'from',
  'to',
  'плащане',
  'превод',
  'от',
  'към',
  'до',
  'за',
]);

/**
 * Who a statement row was paid to or by: up to three words of its
 * description (letters only) after the bank's lead-in. "Payment from Ivan
 * Petrov" and "Payment from Maria Ivanova" are two people, and "To John
 * Smith" and "To John Doe" too. Null when nothing is left.
 */
export function counterpartyOf(description: string): string | null {
  const words = description
    .normalize('NFKC')
    .toLocaleLowerCase('en')
    .split(/[^\p{L}]+/u)
    .filter((w) => w.length > 0);
  let start = 0;
  while (start < words.length && LEAD_WORDS.has(words[start]!)) start++;
  const rest = words.slice(start, start + 3);
  return rest.length > 0 ? rest.join(' ') : null;
}

/** The category each counterparty (by type) has nearly always had, over the last year. */
async function usualCategories(db: Db | Tx, businessId: string) {
  const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000);
  const rows = await db.transaction.findMany({
    where: { businessId, isTransfer: false, date: { gte: since } },
    select: { type: true, description: true, category: true },
  });
  const byShop = new Map<string, Map<string, { name: string; count: number }>>();
  for (const row of rows) {
    const party = counterpartyOf(row.description);
    if (!party) continue;
    const id = `${row.type}|${party}`;
    const counts = byShop.get(id) ?? new Map<string, { name: string; count: number }>();
    const key = categoryKey(row.category);
    const entry = counts.get(key) ?? { name: row.category, count: 0 };
    entry.count += 1;
    counts.set(key, entry);
    byShop.set(id, counts);
  }
  const usual = new Map<string, string>();
  for (const [id, counts] of byShop) {
    const all = [...counts.values()];
    const total = all.reduce((sum, c) => sum + c.count, 0);
    const top = all.sort((a, b) => b.count - a.count)[0]!;
    if (total >= HISTORY_MIN_TRANSACTIONS && top.count / total >= HISTORY_MIN_SHARE) {
      usual.set(id, top.name);
    }
  }
  return usual;
}

/**
 * Files an import's records: by the business's rules first (the longest
 * matching text wins), then, for bank statements only, under the category
 * the same shop has nearly always had. A file's own categories are the
 * owner's choice and are otherwise kept.
 */
export async function categorize(
  db: Db | Tx,
  businessId: string,
  source: ImportSource,
  entries: ImportEntry[],
): Promise<ImportEntry[]> {
  const rules = await db.categoryRule.findMany({
    where: { businessId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { type: true, contains: true, category: true },
  });
  const usual = source === 'REVOLUT_STATEMENT' ? await usualCategories(db, businessId) : null;
  return entries.map((entry) => {
    const t = entry.transaction;
    if (!t) return entry;
    const rule = ruleFor(rules, t);
    if (rule)
      return { ...entry, transaction: { ...t, category: rule.category, categorySource: 'RULE' } };
    const party = counterpartyOf(t.description);
    const known = party && usual?.get(`${t.type}|${party}`);
    if (known && categoryKey(known) !== categoryKey(t.category)) {
      return { ...entry, transaction: { ...t, category: known, categorySource: 'HISTORY' } };
    }
    return entry;
  });
}
