import {
  BUSINESS_ERROR_CODES,
  BUSINESS_LIMITS,
  currencySchema,
  type CreateBusinessRequest,
  type CreateBusinessResponse,
  type BusinessResponse,
  type MembershipRole,
  type MembershipSummary,
  type PlanId,
  type UpdateBusinessRequest,
} from '@montra/shared';
import type { Db } from '../../db';
import { Prisma, type Plan } from '../../generated/prisma/client';
import { AppError } from '../../lib/app-error';
import { slugify, suffixedSlug } from '../../lib/slug';

/** Attempts at finding a free slug when concurrent requests pick the same one. */
export const SLUG_ATTEMPTS = 4;

/** A transaction client, as passed to db.$transaction's callback. */
type Tx = Prisma.TransactionClient;

const PLAN_IDS: Record<Plan, PlanId> = { FREE: 'free', PRO: 'pro', BUSINESS: 'business' };

/**
 * Creates a business from onboarding's answers and makes the user its OWNER,
 * inside the caller's transaction. Shared by onboarding (the first business)
 * and POST /businesses (every one after it), so both build a business the
 * same way. A slug collision surfaces as a unique violation for the caller
 * to retry with `preferPlainSlug` off.
 */
export async function createOwnedBusiness(
  tx: Tx,
  userId: string,
  { businessDetails: details, financialPreferences: preferences = {} }: CreateBusinessRequest,
  preferPlainSlug: boolean,
): Promise<MembershipSummary> {
  // The starting balance, before the first transaction: stored without a date,
  // so every transaction (including history imported later) is added on top.
  const balance = preferences.bankBalanceCents ?? null;

  const base = slugify(details.name);
  const plainTaken = await tx.business.findUnique({ where: { slug: base }, select: { id: true } });
  const slug = preferPlainSlug && !plainTaken ? base : suffixedSlug(base);

  const business = await tx.business.create({
    data: {
      slug,
      name: details.name,
      currency: details.currency,
      timezone: details.timezone,
      industry: details.industry || null,
      fiscalYearStartMonth: preferences.fiscalYearStartMonth,
      lowBalanceThresholdCents: preferences.lowBalanceThresholdCents ?? null,
      cashBalanceCents: balance,
      cashBalanceDate: null,
    },
    select: { id: true, slug: true, name: true, currency: true, timezone: true },
  });
  await tx.membership.create({ data: { userId, businessId: business.id, role: 'OWNER' } });
  return {
    role: 'OWNER',
    business: { ...business, currency: currencySchema.parse(business.currency) },
  };
}

/**
 * Another business for an account that already owns one, within its plan's
 * limit. The limit counts only businesses the account owns. The check and the
 * insert share a transaction that first locks the user's row, so two requests
 * at once cannot both pass the check and end up over the limit.
 */
export async function createAdditionalBusiness(
  db: Db,
  userId: string,
  request: CreateBusinessRequest,
): Promise<CreateBusinessResponse> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(async (tx) => {
        // Taking the row lock: concurrent creates for this account queue here.
        const user = await tx.user.update({
          where: { id: userId },
          data: { updatedAt: new Date() },
          select: { plan: true },
        });
        const owned = await tx.membership.count({ where: { userId, role: 'OWNER' } });
        if (owned === 0) {
          throw new AppError(
            409,
            BUSINESS_ERROR_CODES.ONBOARD_FIRST,
            'Set up your first business before adding another.',
          );
        }
        const plan = PLAN_IDS[user.plan];
        const limit = BUSINESS_LIMITS[plan];
        if (owned >= limit) {
          throw new AppError(
            403,
            BUSINESS_ERROR_CODES.LIMIT_REACHED,
            limit === 1
              ? 'Your plan includes one business. Upgrade to Pro or Business to add another.'
              : `Your plan includes up to ${limit} businesses, and you have reached that.`,
          );
        }
        return { membership: await createOwnedBusiness(tx, userId, request, attempt === 0) };
      });
    } catch (err) {
      // The slug is the only unique value chosen here: on a collision, pick again.
      if (isUniqueViolation(err) && attempt + 1 < SLUG_ATTEMPTS) continue;
      throw err;
    }
  }
}

export function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

// ── Details ──────────────────────────────────────────────────────────────

const profileSelect = {
  id: true,
  slug: true,
  name: true,
  currency: true,
  timezone: true,
  industry: true,
  fiscalYearStartMonth: true,
  lowBalanceThresholdCents: true,
  cashBalanceCents: true,
} as const;

/**
 * Whether any money is recorded in the business's currency: transactions,
 * budgets, a bank balance or a warning level. Then the currency stays.
 */
async function hasMoney(
  db: Db,
  business: {
    id: string;
    cashBalanceCents: number | null;
    lowBalanceThresholdCents: number | null;
  },
): Promise<boolean> {
  if (business.cashBalanceCents !== null || business.lowBalanceThresholdCents !== null) return true;
  const [transactions, budgets] = await Promise.all([
    db.transaction.count({ where: { businessId: business.id }, take: 1 }),
    db.budget.count({ where: { businessId: business.id }, take: 1 }),
  ]);
  return transactions > 0 || budgets > 0;
}

/** The business as GET /businesses/:businessId shows it, with the caller's role. */
export async function businessProfile(
  db: Db,
  businessId: string,
  role: MembershipRole,
): Promise<BusinessResponse> {
  const { cashBalanceCents: _cash, ...business } = await db.business.findUniqueOrThrow({
    where: { id: businessId },
    select: profileSelect,
  });
  return {
    role,
    business: { ...business, currency: currencySchema.parse(business.currency) },
    currencyLocked: await hasMoney(db, { ...business, cashBalanceCents: _cash }),
  };
}

/**
 * Saves the name, business type, currency and time zone. The currency changes
 * only while no money is recorded; the shared demo accounts change nothing.
 */
export async function updateBusiness(
  db: Db,
  businessId: string,
  userId: string,
  { name, industry, currency, timezone }: UpdateBusinessRequest,
  protectedEmails: readonly string[],
): Promise<BusinessResponse> {
  const [user, business] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } }),
    db.business.findUniqueOrThrow({ where: { id: businessId }, select: profileSelect }),
  ]);
  if (protectedEmails.includes(user.email)) {
    throw new AppError(403, 'ACCOUNT_PROTECTED', 'Demo accounts cannot be changed.');
  }
  if (currency !== business.currency && (await hasMoney(db, business))) {
    throw new AppError(
      409,
      BUSINESS_ERROR_CODES.CURRENCY_LOCKED,
      'The currency cannot change once money is recorded in the business.',
    );
  }
  await db.business.update({
    where: { id: businessId },
    data: { name, industry: industry || null, currency, timezone },
  });
  return businessProfile(db, businessId, 'OWNER');
}
