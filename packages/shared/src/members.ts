import { z } from 'zod';
import { emailSchema } from './auth';
import { membershipRoleSchema, membershipSummarySchema } from './business';
import { vatLevelSchema } from './finance';

/*
 * The people with access to a business, and invitations to join it. The
 * owner invites by email; Montra gives a link to send, valid for a week, and
 * only the account with that email can accept it.
 */

/** How long an invitation link stays valid. */
export const INVITATION_DAYS = 7;

/** The roles an owner can invite someone to: never a second owner. */
export const invitableRoleSchema = z.enum(['ACCOUNTANT', 'VIEWER']);
export type InvitableRole = z.infer<typeof invitableRoleSchema>;

export const memberSchema = z.object({
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  role: membershipRoleSchema,
  /** The reader themselves. */
  you: z.boolean(),
  joinedAt: z.iso.datetime(),
});
export type Member = z.infer<typeof memberSchema>;

export const invitationSchema = z.object({
  id: z.string(),
  email: z.string(),
  role: invitableRoleSchema,
  invitedBy: z.string().nullable(),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  expired: z.boolean(),
});
export type Invitation = z.infer<typeof invitationSchema>;

export const membersResponseSchema = z.object({
  members: z.array(memberSchema),
  /** Pending invitations; only the owner sees them. */
  invitations: z.array(invitationSchema),
});
export type MembersResponse = z.infer<typeof membersResponseSchema>;

export const createInvitationRequestSchema = z.object({
  email: emailSchema,
  role: invitableRoleSchema,
  /** The language of the invitation email: the inviter's, as their reader will likely share it. */
  language: z.enum(['en', 'bg']).default('en'),
});
export type CreateInvitationRequest = z.infer<typeof createInvitationRequestSchema>;

export const createInvitationResponseSchema = z.object({
  invitation: invitationSchema,
  /** Shown once: the link is /invite/<token>. Montra keeps only its hash. */
  token: z.string(),
  /** Whether the link also went out by email; when not, the owner sends it on. */
  emailed: z.boolean(),
});
export type CreateInvitationResponse = z.infer<typeof createInvitationResponseSchema>;

/** An invitation as the person invited sees it before accepting. */
export const invitationPreviewSchema = z.object({
  businessId: z.string(),
  businessName: z.string(),
  role: invitableRoleSchema,
  invitedBy: z.string().nullable(),
  email: z.string(),
  expiresAt: z.iso.datetime(),
  expired: z.boolean(),
  /** Whether the signed-in account is the one invited. */
  forYou: z.boolean(),
  /** Already a member of this business. */
  alreadyMember: z.boolean(),
});
export type InvitationPreview = z.infer<typeof invitationPreviewSchema>;

export const acceptInvitationResponseSchema = z.object({ membership: membershipSummarySchema });

/** An invitation waiting for the signed-in account, as its Clients page lists it. */
export const receivedInvitationSchema = z.object({
  id: z.string(),
  businessName: z.string(),
  role: invitableRoleSchema,
  invitedBy: z.string().nullable(),
  expiresAt: z.iso.datetime(),
});
export type ReceivedInvitation = z.infer<typeof receivedInvitationSchema>;

export const receivedInvitationsResponseSchema = z.object({
  invitations: z.array(receivedInvitationSchema),
});

/** An invitation token as it appears in a link: 43 base64url characters. */
export const invitationTokenSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/, 'Not an invitation link.');

/**
 * One client firm at a glance, for an accountant's Clients page: its cash,
 * this month so far, the last change to its books, and what needs looking at.
 */
export const clientOverviewSchema = z.object({
  business: membershipSummarySchema.shape.business,
  role: membershipRoleSchema,
  /** The bank balance today, as the cash flow page shows it. */
  balanceCents: z.int(),
  /** This month so far. */
  monthIncomeCents: z.int(),
  monthExpenseCents: z.int(),
  transactionCount: z.int(),
  /** The latest transaction recorded or edited, and by whom (null when not known). */
  lastActivity: z
    .object({
      at: z.iso.datetime(),
      by: z.string().nullable(),
      kind: z.enum(['ADDED', 'EDITED']),
    })
    .nullable(),
  alerts: z.object({
    /** The lowest projected balance in the next 90 days, when it falls under the warning level (or below zero without one). */
    lowBalance: z.object({ cents: z.int(), date: z.iso.date() }).nullable(),
    /** Budgets already over their limit this month. */
    overBudget: z.int().min(0),
    /**
     * Where the client stands against the VAT registration threshold, or that
     * it is registered (the rest null). Null when the tracker does not apply:
     * not in euro, or no transactions yet.
     */
    vat: z
      .object({
        registered: z.boolean(),
        level: vatLevelSchema.nullable(),
        percent: z.int().nullable(),
        forecastDate: z.iso.date().nullable(),
        deadlineDate: z.iso.date().nullable(),
      })
      .nullable(),
  }),
});
export type ClientOverview = z.infer<typeof clientOverviewSchema>;

export const clientsResponseSchema = z.object({ clients: z.array(clientOverviewSchema) });

// ── Team activity ───────────────────────────────────────────────────────

/** How far back the activity in the notification bell goes. */
export const ACTIVITY_DAYS = 7;

/**
 * What someone else did in the business lately, for the notification bell:
 * joined it, imported a file, or added or edited transactions by hand (one
 * entry per person and day). The reader's own actions are left out.
 */
export const activitySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('joined'),
    /** Stable for this occurrence, so a desktop notification is shown once. */
    id: z.string(),
    at: z.iso.datetime(),
    name: z.string(),
    role: invitableRoleSchema,
  }),
  z.object({
    kind: z.literal('imported'),
    id: z.string(),
    at: z.iso.datetime(),
    name: z.string(),
    count: z.int().positive(),
    fileName: z.string().nullable(),
  }),
  z.object({
    kind: z.enum(['added', 'edited']),
    id: z.string(),
    at: z.iso.datetime(),
    name: z.string(),
    count: z.int().positive(),
  }),
]);
export type Activity = z.infer<typeof activitySchema>;

/** GET /businesses/:businessId/activity: newest first. */
export const activityResponseSchema = z.object({ activity: z.array(activitySchema) });
export type ActivityResponse = z.infer<typeof activityResponseSchema>;
