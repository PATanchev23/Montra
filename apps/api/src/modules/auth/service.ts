import {
  AUTH_ERROR_CODES,
  currencySchema,
  EMAIL_VERIFICATION_HOURS,
  PASSWORD_RESET_MINUTES,
  type ChangePasswordRequest,
  type CurrentUserResponse,
  type DeleteAccountRequest,
  type LoginRequest,
  type RegisterRequest,
  type ResetPasswordRequest,
  type UpdateProfileRequest,
} from '@montra/shared';
import type { Db } from '../../db';
import { Prisma } from '../../generated/prisma/client';
import { AppError } from '../../lib/app-error';
import { hashPassword, verifyPassword } from '../../lib/credentials';
import { createRefreshToken, hashRefreshToken } from '../../lib/tokens';
import type { AuthContext } from '../../plugins/auth';
import { onboardingSummary } from '../onboarding/status';

const DAY_MS = 86_400_000;
const USER_AGENT_MAX_LENGTH = 512;

export interface SessionOptions {
  refreshTokenTtlDays: number;
  userAgent: string | undefined;
}

export interface IssuedSession {
  auth: AuthContext;
  /** The raw token: goes into the cookie only, never into the database or a log. */
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

export type RotationResult =
  | { outcome: 'rotated'; session: IssuedSession }
  | { outcome: 'invalid' }
  /** An already-revoked token came back: it was stolen or replayed. */
  | { outcome: 'reused'; userId: string; sessionId: string };

/** Creates the account and its resumable onboarding. The business comes later, from onboarding. */
export async function registerUser(db: Db, input: RegisterRequest): Promise<string> {
  const passwordHash = await hashPassword(input.password);
  try {
    const user = await db.user.create({
      data: {
        email: input.email,
        name: input.name,
        accountType: input.accountType,
        passwordHash,
        onboarding: { create: {} },
      },
      select: { id: true },
    });
    return user.id;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new AppError(
        409,
        AUTH_ERROR_CODES.EMAIL_TAKEN,
        'An account with this email already exists.',
      );
    }
    throw err;
  }
}

/**
 * Returns the user id for valid credentials. Unknown emails are checked
 * against `dummyHash` so both failures take the same time and look identical.
 */
export async function verifyCredentials(
  db: Db,
  { email, password }: LoginRequest,
  dummyHash: string,
): Promise<string> {
  const user = await db.user.findUnique({
    where: { email },
    select: { id: true, passwordHash: true },
  });
  const valid = await verifyPassword(user?.passwordHash ?? dummyHash, password);
  if (!user || !valid) {
    throw new AppError(401, AUTH_ERROR_CODES.INVALID_CREDENTIALS, 'Incorrect email or password.');
  }
  return user.id;
}

/** Starts a session for a freshly authenticated user, pruning their expired ones. */
export async function startSession(
  db: Db,
  userId: string,
  options: SessionOptions,
): Promise<IssuedSession> {
  await db.session.deleteMany({ where: { userId, expiresAt: { lte: new Date() } } });
  return createSession(db, userId, options);
}

/**
 * Exchanges a refresh token for a new one. Each token works once: rotation
 * revokes the old row, and presenting a revoked token signals theft, so every
 * session the user has is revoked.
 */
export async function rotateSession(
  db: Db,
  refreshToken: string,
  options: SessionOptions,
): Promise<RotationResult> {
  const now = new Date();
  const session = await db.session.findUnique({
    where: { tokenHash: hashRefreshToken(refreshToken) },
    select: { id: true, userId: true, revokedAt: true, expiresAt: true },
  });
  if (!session) return { outcome: 'invalid' };

  const reused = { outcome: 'reused', userId: session.userId, sessionId: session.id } as const;
  if (session.revokedAt) {
    await revokeAllSessions(db, session.userId);
    return reused;
  }
  if (session.expiresAt <= now) return { outcome: 'invalid' };

  const rotated = await db.$transaction(async (tx) => {
    // Conditional on revokedAt still being null, so of two concurrent
    // refreshes with the same token exactly one wins.
    const { count } = await tx.session.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { revokedAt: now },
    });
    return count === 1 ? createSession(tx, session.userId, options) : null;
  });
  if (!rotated) {
    await revokeAllSessions(db, session.userId);
    return reused;
  }
  return { outcome: 'rotated', session: rotated };
}

/** Ends the session behind a refresh token. Unknown or already-ended tokens are ignored. */
export async function revokeSession(db: Db, refreshToken: string): Promise<void> {
  await db.session.updateMany({
    where: { tokenHash: hashRefreshToken(refreshToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/**
 * Deletes the signed-in user once their password checks out.
 *
 * Businesses they own alone go with them, transactions and imports included.
 * A business with another owner stays; only this user's membership ends.
 * Sessions, onboarding and memberships cascade, and imports this user uploaded
 * to a surviving business keep their record without an uploader.
 */
export async function deleteAccount(
  db: Db,
  userId: string,
  { password }: DeleteAccountRequest,
  protectedEmails: readonly string[],
): Promise<{ deletedBusinessIds: string[] }> {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { email: true, passwordHash: true },
  });
  if (!(await verifyPassword(user.passwordHash, password))) {
    throw new AppError(403, AUTH_ERROR_CODES.INVALID_PASSWORD, 'Incorrect password.');
  }
  if (protectedEmails.includes(user.email)) {
    throw new AppError(403, AUTH_ERROR_CODES.ACCOUNT_PROTECTED, 'Demo accounts cannot be deleted.');
  }

  return db.$transaction(async (tx) => {
    const soleOwned = await tx.business.findMany({
      where: {
        memberships: { some: { userId, role: 'OWNER' } },
        NOT: { memberships: { some: { userId: { not: userId }, role: 'OWNER' } } },
      },
      select: { id: true },
    });
    const deletedBusinessIds = soleOwned.map((business) => business.id);
    await tx.business.deleteMany({ where: { id: { in: deletedBusinessIds } } });
    await tx.user.delete({ where: { id: userId } });
    return { deletedBusinessIds };
  });
}

export async function loadCurrentUser(db: Db, userId: string): Promise<CurrentUserResponse> {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      accountType: true,
      emailVerifiedAt: true,
      weeklySummary: true,
      onboarding: { select: { currentStep: true, draft: true, completedAt: true } },
      memberships: {
        orderBy: { createdAt: 'asc' },
        select: {
          role: true,
          business: {
            select: { id: true, slug: true, name: true, currency: true, timezone: true },
          },
        },
      },
    },
  });
  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      accountType: user.accountType,
      emailVerified: user.emailVerifiedAt !== null,
      weeklySummary: user.weeklySummary,
    },
    memberships: user.memberships.map(({ role, business }) => ({
      role,
      business: { ...business, currency: currencySchema.parse(business.currency) },
    })),
    onboarding: onboardingSummary(user.onboarding),
  };
}

async function createSession(
  db: Pick<Db, 'session'>,
  userId: string,
  { refreshTokenTtlDays, userAgent }: SessionOptions,
): Promise<IssuedSession> {
  const { token, tokenHash } = createRefreshToken();
  const expiresAt = new Date(Date.now() + refreshTokenTtlDays * DAY_MS);
  const session = await db.session.create({
    data: {
      userId,
      tokenHash,
      expiresAt,
      userAgent: userAgent?.slice(0, USER_AGENT_MAX_LENGTH) ?? null,
    },
    select: { id: true },
  });
  return {
    auth: { userId, sessionId: session.id },
    refreshToken: token,
    refreshTokenExpiresAt: expiresAt,
  };
}

async function revokeAllSessions(db: Db, userId: string): Promise<void> {
  await db.session.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

// ── Profile and password ─────────────────────────────────────────────────

const protectedAccount = () =>
  new AppError(403, AUTH_ERROR_CODES.ACCOUNT_PROTECTED, 'Demo accounts cannot be changed.');
const wrongPassword = () =>
  new AppError(403, AUTH_ERROR_CODES.INVALID_PASSWORD, 'Incorrect password.');

/**
 * Saves the name and email. A different email needs the current password and
 * must not belong to another account, and is unconfirmed until its link is
 * used. The demo accounts stay as they are. True when the email changed.
 */
export async function updateProfile(
  db: Db,
  userId: string,
  { name, email, currentPassword }: UpdateProfileRequest,
  protectedEmails: readonly string[],
): Promise<boolean> {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { email: true, name: true, passwordHash: true },
  });
  if (name === user.name && email === user.email) return false;
  if (protectedEmails.includes(user.email)) throw protectedAccount();
  if (email !== user.email) {
    if (!currentPassword || !(await verifyPassword(user.passwordHash, currentPassword))) {
      throw wrongPassword();
    }
  }
  try {
    const emailChanged = email !== user.email;
    await db.user.update({
      where: { id: userId },
      data: { name, email, ...(emailChanged && { emailVerifiedAt: null }) },
    });
    return emailChanged;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new AppError(
        409,
        AUTH_ERROR_CODES.EMAIL_TAKEN,
        'An account with this email already exists.',
      );
    }
    throw err;
  }
}

/**
 * Sets a new password once the current one checks out. Every other session
 * ends (a stolen one included); this one carries on. Pending reset links stop working.
 */
export async function changePassword(
  db: Db,
  { userId, sessionId }: AuthContext,
  { currentPassword, newPassword }: ChangePasswordRequest,
  protectedEmails: readonly string[],
): Promise<void> {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { email: true, passwordHash: true },
  });
  if (!(await verifyPassword(user.passwordHash, currentPassword))) throw wrongPassword();
  if (protectedEmails.includes(user.email)) throw protectedAccount();
  const passwordHash = await hashPassword(newPassword);
  await db.$transaction([
    db.user.update({ where: { id: userId }, data: { passwordHash } }),
    // Deleted, not revoked: a revoked token coming back reads as theft and would
    // end this session too, while a deleted one is simply no longer valid.
    db.session.deleteMany({ where: { userId, id: { not: sessionId } } }),
    db.passwordReset.deleteMany({ where: { userId } }),
  ]);
}

// ── Forgotten password ───────────────────────────────────────────────────

const MINUTE_MS = 60_000;

/**
 * A new reset link for the account with this email, or null when there is no
 * such account (or it is a demo account): the caller answers the same either
 * way. An earlier link for the account stops working.
 */
export async function requestPasswordReset(
  db: Db,
  email: string,
  protectedEmails: readonly string[],
  now = new Date(),
): Promise<{ token: string; user: { name: string; email: string } } | null> {
  const user = await db.user.findUnique({
    where: { email },
    select: { id: true, name: true, email: true },
  });
  if (!user || protectedEmails.includes(user.email)) return null;
  const { token, tokenHash } = createRefreshToken();
  await db.$transaction([
    db.passwordReset.deleteMany({ where: { userId: user.id, usedAt: null } }),
    db.passwordReset.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt: new Date(now.getTime() + PASSWORD_RESET_MINUTES * MINUTE_MS),
        createdAt: now,
      },
    }),
  ]);
  return { token, user: { name: user.name, email: user.email } };
}

/**
 * Sets the password from a reset link. The link works once and until it
 * expires; afterwards every session ends, so whoever knew the old password
 * is signed out too.
 */
export async function resetPassword(
  db: Db,
  { token, password }: ResetPasswordRequest,
  now = new Date(),
): Promise<void> {
  const invalid = () =>
    new AppError(
      400,
      AUTH_ERROR_CODES.RESET_LINK_INVALID,
      'This reset link is not valid any more. Ask for a new one.',
    );
  const reset = await db.passwordReset.findUnique({
    where: { tokenHash: hashRefreshToken(token) },
    select: { id: true, userId: true, usedAt: true, expiresAt: true },
  });
  if (!reset || reset.usedAt || reset.expiresAt <= now) throw invalid();
  const passwordHash = await hashPassword(password);
  await db.$transaction(async (tx) => {
    // Conditional, so of two submissions with the same link exactly one wins.
    const { count } = await tx.passwordReset.updateMany({
      where: { id: reset.id, usedAt: null },
      data: { usedAt: now },
    });
    if (count !== 1) throw invalid();
    await tx.user.update({ where: { id: reset.userId }, data: { passwordHash } });
    await tx.passwordReset.deleteMany({ where: { userId: reset.userId, id: { not: reset.id } } });
    // Deleted rather than revoked, so the old devices are simply signed out
    // instead of setting off the stolen-token alarm.
    await tx.session.deleteMany({ where: { userId: reset.userId } });
  });
}

// ── Confirming the email ─────────────────────────────────────────────────

const HOUR_MS = 3_600_000;

/** A new "confirm your email" link for this address; an earlier one stops working. */
export async function createEmailVerification(
  db: Db,
  userId: string,
  email: string,
  now = new Date(),
): Promise<string> {
  const { token, tokenHash } = createRefreshToken();
  await db.$transaction([
    db.emailVerification.deleteMany({ where: { userId, usedAt: null } }),
    db.emailVerification.create({
      data: {
        userId,
        email,
        tokenHash,
        expiresAt: new Date(now.getTime() + EMAIL_VERIFICATION_HOURS * HOUR_MS),
        createdAt: now,
      },
    }),
  ]);
  return token;
}

/**
 * Confirms the account's email from a link: once, before it expires, and only
 * while the account still has the email the link was sent to.
 */
export async function verifyEmail(db: Db, token: string, now = new Date()): Promise<void> {
  const invalid = () =>
    new AppError(
      400,
      AUTH_ERROR_CODES.VERIFY_LINK_INVALID,
      'This confirmation link is not valid any more.',
    );
  const row = await db.emailVerification.findUnique({
    where: { tokenHash: hashRefreshToken(token) },
    select: { id: true, userId: true, email: true, usedAt: true, expiresAt: true },
  });
  if (!row || row.usedAt || row.expiresAt <= now) throw invalid();
  await db.$transaction(async (tx) => {
    const { count } = await tx.emailVerification.updateMany({
      where: { id: row.id, usedAt: null },
      data: { usedAt: now },
    });
    // The email changed since the link went out: it proves nothing about the new one.
    const { count: confirmed } = await tx.user.updateMany({
      where: { id: row.userId, email: row.email },
      data: { emailVerifiedAt: now },
    });
    if (count !== 1 || confirmed !== 1) throw invalid();
  });
}
