import { ACTIVITY_DAYS, todayIn, type Activity } from '@montra/shared';
import type { Db } from '../../db';

/*
 * What the other people in a business did lately, for the notification bell:
 * who joined, who imported a file, who added or edited transactions. It is
 * read from the books themselves (who recorded and who last edited each
 * transaction, and when each person joined), so there is nothing extra to
 * keep in step. The reader's own actions are left out: they know.
 */

const DAY_MS = 86_400_000;
/** Plenty for a week of one business's changes; the bell shows only the newest few anyway. */
const ROW_LIMIT = 2_000;
const MAX_ITEMS = 20;

type Person = { id: string; name: string };

export async function teamActivity(
  db: Db,
  businessId: string,
  userId: string,
  now = new Date(),
): Promise<Activity[]> {
  const since = new Date(now.getTime() - ACTIVITY_DAYS * DAY_MS);
  const others = { not: null, notIn: [userId] };
  const [business, joined, created, edited] = await Promise.all([
    db.business.findUniqueOrThrow({ where: { id: businessId }, select: { timezone: true } }),
    db.membership.findMany({
      where: {
        businessId,
        createdAt: { gte: since },
        userId: { not: userId },
        role: { not: 'OWNER' },
      },
      select: { createdAt: true, role: true, user: { select: { id: true, name: true } } },
    }),
    db.transaction.findMany({
      where: { businessId, createdAt: { gte: since }, createdById: others },
      orderBy: { createdAt: 'desc' },
      take: ROW_LIMIT,
      select: {
        createdAt: true,
        importBatchId: true,
        importBatch: { select: { fileName: true } },
        createdBy: { select: { id: true, name: true } },
      },
    }),
    db.transaction.findMany({
      where: { businessId, updatedAt: { gte: since }, updatedById: others },
      orderBy: { updatedAt: 'desc' },
      take: ROW_LIMIT,
      select: { updatedAt: true, updatedBy: { select: { id: true, name: true } } },
    }),
  ]);

  // One entry per import, and per person and (business-local) day for changes
  // by hand, so a busy afternoon is one line and the id stays the same as it grows.
  const groups = new Map<string, Activity & { count: number }>();
  const tally = (id: string, at: Date, make: () => Activity & { count: number }) => {
    const group = groups.get(id);
    if (!group) {
      groups.set(id, make());
      return;
    }
    group.count += 1;
    if (at.toISOString() > group.at) group.at = at.toISOString();
  };
  const day = (at: Date) => todayIn(business.timezone, at);

  for (const t of created) {
    const by = t.createdBy as Person;
    if (t.importBatchId) {
      tally(`imported:${t.importBatchId}:${by.id}`, t.createdAt, () => ({
        kind: 'imported',
        id: `imported:${t.importBatchId}:${by.id}`,
        at: t.createdAt.toISOString(),
        name: by.name,
        count: 1,
        fileName: t.importBatch?.fileName ?? null,
      }));
    } else {
      const id = `added:${by.id}:${day(t.createdAt)}`;
      tally(id, t.createdAt, () => ({
        kind: 'added',
        id,
        at: t.createdAt.toISOString(),
        name: by.name,
        count: 1,
      }));
    }
  }
  for (const t of edited) {
    const by = t.updatedBy as Person;
    const id = `edited:${by.id}:${day(t.updatedAt)}`;
    tally(id, t.updatedAt, () => ({
      kind: 'edited',
      id,
      at: t.updatedAt.toISOString(),
      name: by.name,
      count: 1,
    }));
  }

  const joins: Activity[] = joined.map((m) => ({
    kind: 'joined',
    id: `joined:${m.user.id}:${m.createdAt.toISOString()}`,
    at: m.createdAt.toISOString(),
    name: m.user.name,
    role: m.role === 'VIEWER' ? 'VIEWER' : 'ACCOUNTANT',
  }));

  return [...joins, ...groups.values()]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, MAX_ITEMS);
}
