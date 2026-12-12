import {
  categoryKey,
  type MergeCategoriesRequest,
  type MergeCategoriesResponse,
} from '@montra/shared';
import type { Db } from '../../db';

/*
 * Keeping free-text categories tidy. A merge rewrites every place a category
 * is named, in one database transaction: the transactions, the budgets (whose
 * limits add up, as the spending they capped now falls in one category) and
 * the forecast methods (the kept category's own, or else the first merged one's).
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

  return db.$transaction(async (tx) => {
    // Every spelling in use whose key is merged ("shipping", "Shipping").
    const spellings = (await tx.transaction.groupBy({ by: ['category'], where: { businessId } }))
      .map((g) => g.category)
      .filter((name) => keys.has(categoryKey(name)));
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
    return { updated };
  });
}
