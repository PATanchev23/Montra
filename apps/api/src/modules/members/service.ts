import {
  currencySchema,
  INVITATION_DAYS,
  type CreateInvitationRequest,
  type Invitation,
  type InvitationPreview,
  type MembershipRole,
  type MembersResponse,
  type ReceivedInvitation,
} from '@montra/shared';
import type { Db } from '../../db';
import { AppError } from '../../lib/app-error';
import { createRefreshToken, hashRefreshToken } from '../../lib/tokens';

/*
 * Who has access to a business, and invitations to join it. The owner
 * invites an accountant or a viewer by email; the link carries a random
 * token (only its hash is stored), lasts a week, and only the account with
 * that email can accept it. The routes email the link when email is set
 * up; the owner can always pass it on too.
 */

const DAY_MS = 86_400_000;

type InvitationRow = {
  id: string;
  email: string;
  role: MembershipRole;
  createdAt: Date;
  expiresAt: Date;
  invitedBy: { name: string } | null;
};

const toInvitation = (row: InvitationRow, now: Date): Invitation => ({
  id: row.id,
  email: row.email,
  role: row.role === 'VIEWER' ? 'VIEWER' : 'ACCOUNTANT',
  invitedBy: row.invitedBy?.name ?? null,
  createdAt: row.createdAt.toISOString(),
  expiresAt: row.expiresAt.toISOString(),
  expired: row.expiresAt <= now,
});

const invitationSelect = {
  id: true,
  email: true,
  role: true,
  createdAt: true,
  expiresAt: true,
  invitedBy: { select: { name: true } },
} as const;

const notFound = () =>
  new AppError(404, 'INVITATION_NOT_FOUND', 'This invitation link is not valid any more.');

/** Everyone with access, owners first; the owner also sees pending invitations. */
export async function listMembers(
  db: Db,
  businessId: string,
  userId: string,
  role: MembershipRole,
  now = new Date(),
): Promise<MembersResponse> {
  const order: Record<MembershipRole, number> = { OWNER: 0, ACCOUNTANT: 1, VIEWER: 2 };
  const [members, invitations] = await Promise.all([
    db.membership.findMany({
      where: { businessId },
      orderBy: { createdAt: 'asc' },
      select: {
        role: true,
        createdAt: true,
        user: { select: { id: true, name: true, email: true } },
      },
    }),
    role === 'OWNER'
      ? db.invitation.findMany({
          where: { businessId },
          orderBy: { createdAt: 'asc' },
          select: invitationSelect,
        })
      : Promise.resolve([]),
  ]);
  return {
    members: members
      .map((m) => ({
        userId: m.user.id,
        name: m.user.name,
        email: m.user.email,
        role: m.role,
        you: m.user.id === userId,
        joinedAt: m.createdAt.toISOString(),
      }))
      .sort((a, b) => order[a.role] - order[b.role]),
    invitations: invitations.map((i) => toInvitation(i, now)),
  };
}

/**
 * A new invitation, or a fresh link for one already pending (the old link
 * stops working). Someone who already has access is not invited again.
 */
export async function createInvitation(
  db: Db,
  businessId: string,
  invitedById: string,
  input: CreateInvitationRequest,
  now = new Date(),
) {
  const member = await db.membership.findFirst({
    where: { businessId, user: { email: input.email } },
    select: { role: true },
  });
  if (member) {
    throw new AppError(409, 'ALREADY_MEMBER', 'This person already has access to the business.');
  }
  const { token, tokenHash } = createRefreshToken();
  const expiresAt = new Date(now.getTime() + INVITATION_DAYS * DAY_MS);
  const row = await db.invitation.upsert({
    where: { businessId_email: { businessId, email: input.email } },
    create: {
      businessId,
      email: input.email,
      role: input.role,
      tokenHash,
      invitedById,
      expiresAt,
      createdAt: now,
    },
    update: { role: input.role, tokenHash, invitedById, expiresAt, createdAt: now },
    select: invitationSelect,
  });
  return { invitation: toInvitation(row, now), token };
}

export async function revokeInvitation(db: Db, businessId: string, invitationId: string) {
  const { count } = await db.invitation.deleteMany({ where: { id: invitationId, businessId } });
  if (count === 0) throw new AppError(404, 'NOT_FOUND', 'Invitation not found.');
}

/**
 * Takes someone's access away. The owner removes accountants and viewers;
 * anyone but an owner can leave on their own. An owner cannot be removed
 * here: the business would be left without one.
 */
export async function removeMember(
  db: Db,
  businessId: string,
  actor: { userId: string; role: MembershipRole; email: string },
  targetUserId: string,
  protectedEmails: readonly string[],
) {
  const leaving = actor.userId === targetUserId;
  if (!leaving && actor.role !== 'OWNER') {
    throw new AppError(403, 'FORBIDDEN', 'Only the business owner can remove people.');
  }
  // The shared demo accounts stay in the demo business, for everyone who signs in with them.
  if (leaving && protectedEmails.includes(actor.email)) {
    throw new AppError(403, 'PROTECTED_ACCOUNT', 'Demo accounts cannot leave a business.');
  }
  const target = await db.membership.findUnique({
    where: { userId_businessId: { userId: targetUserId, businessId } },
    select: { role: true },
  });
  if (!target) throw new AppError(404, 'NOT_FOUND', 'Member not found.');
  if (target.role === 'OWNER') {
    throw new AppError(409, 'OWNER_CANNOT_LEAVE', 'The owner cannot be removed from the business.');
  }
  await db.membership.delete({
    where: { userId_businessId: { userId: targetUserId, businessId } },
  });
}

async function findByToken(db: Db, token: string) {
  const row = await db.invitation.findUnique({
    where: { tokenHash: hashRefreshToken(token) },
    select: { ...invitationSelect, businessId: true, business: { select: { name: true } } },
  });
  if (!row) throw notFound();
  return row;
}

/** What an invitation offers, for the person holding the link. */
export async function previewInvitation(
  db: Db,
  token: string,
  user: { id: string; email: string },
  now = new Date(),
): Promise<InvitationPreview> {
  const row = await findByToken(db, token);
  const member = await db.membership.findUnique({
    where: { userId_businessId: { userId: user.id, businessId: row.businessId } },
    select: { role: true },
  });
  const invitation = toInvitation(row, now);
  return {
    businessId: row.businessId,
    businessName: row.business.name,
    role: invitation.role,
    invitedBy: invitation.invitedBy,
    email: row.email,
    expiresAt: invitation.expiresAt,
    expired: invitation.expired,
    forYou: row.email === user.email,
    alreadyMember: member !== null,
  };
}

/**
 * Joins the business with the invitation's role, then retires the link. Only
 * the invited account may, and only before the link expires.
 */
export async function acceptInvitation(
  db: Db,
  token: string,
  user: { id: string; email: string },
  now = new Date(),
) {
  return join(db, await findByToken(db, token), user, now);
}

/**
 * The same, from the invitation's id, as the invited account's Clients page
 * offers it: the email on the account is what proves it is theirs.
 */
export async function acceptReceivedInvitation(
  db: Db,
  invitationId: string,
  user: { id: string; email: string },
  now = new Date(),
) {
  const row = await db.invitation.findUnique({
    where: { id: invitationId },
    select: { ...invitationSelect, businessId: true, business: { select: { name: true } } },
  });
  // Someone else's invitation is as good as none: its id says nothing about it.
  if (!row || row.email !== user.email) throw notFound();
  return join(db, row, user, now);
}

/** Invitations waiting for this account's email, newest first, while they last. */
export async function receivedInvitations(
  db: Db,
  user: { email: string },
  now = new Date(),
): Promise<ReceivedInvitation[]> {
  const rows = await db.invitation.findMany({
    where: { email: user.email, expiresAt: { gt: now } },
    orderBy: { createdAt: 'desc' },
    select: { ...invitationSelect, business: { select: { name: true } } },
  });
  return rows.map((row) => {
    const invitation = toInvitation(row, now);
    return {
      id: row.id,
      businessName: row.business.name,
      role: invitation.role,
      invitedBy: invitation.invitedBy,
      expiresAt: invitation.expiresAt,
    };
  });
}

type InvitationWithBusiness = Awaited<ReturnType<typeof findByToken>>;

async function join(
  db: Db,
  row: InvitationWithBusiness,
  user: { id: string; email: string },
  now: Date,
) {
  if (row.email !== user.email) {
    throw new AppError(
      403,
      'INVITATION_FOR_SOMEONE_ELSE',
      'This invitation is for another email address. Sign in with that account to accept it.',
    );
  }
  if (row.expiresAt <= now) {
    throw new AppError(
      410,
      'INVITATION_EXPIRED',
      'This invitation has expired. Ask the owner for a new link.',
    );
  }
  const membership = await db.$transaction(async (tx) => {
    await tx.invitation.delete({ where: { id: row.id } });
    const existing = await tx.membership.findUnique({
      where: { userId_businessId: { userId: user.id, businessId: row.businessId } },
      select: { role: true },
    });
    // Someone who joined another way keeps the role they have.
    const joined =
      existing ??
      (await tx.membership.create({
        data: { userId: user.id, businessId: row.businessId, role: row.role },
        select: { role: true },
      }));
    const business = await tx.business.findUniqueOrThrow({
      where: { id: row.businessId },
      select: { id: true, slug: true, name: true, currency: true, timezone: true },
    });
    return {
      role: joined.role,
      business: { ...business, currency: currencySchema.parse(business.currency) },
    };
  });
  return { membership };
}
