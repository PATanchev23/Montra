import {
  acceptInvitationResponseSchema,
  activityResponseSchema,
  apiErrorSchema,
  AUTH_ERROR_CODES,
  clientsResponseSchema,
  createInvitationRequestSchema,
  createInvitationResponseSchema,
  invitationPreviewSchema,
  invitationTokenSchema,
  membersResponseSchema,
  receivedInvitationsResponseSchema,
} from '@montra/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Env } from '../../config/env';
import { AppError } from '../../lib/app-error';
import type { Mailer } from '../../lib/email';
import { authOf } from '../../plugins/auth';
import { ownerOnly, requireMembership } from '../businesses/access';
import { teamActivity } from './activity';
import { clientOverviews } from './clients';
import { invitationEmail } from './invitationEmail';
import {
  acceptInvitation,
  acceptReceivedInvitation,
  createInvitation,
  listMembers,
  previewInvitation,
  receivedInvitations,
  removeMember,
  revokeInvitation,
} from './service';

const businessParams = z.object({ businessId: z.string().min(1).max(64) });
const errors = {
  400: apiErrorSchema,
  401: apiErrorSchema,
  403: apiErrorSchema,
  404: apiErrorSchema,
  409: apiErrorSchema,
};
const security = [{ bearerAuth: [] }];
const tags = ['members'];

export interface MemberRoutesOptions {
  env: Env;
  /** Emails invitation links; without one the owner passes the link on. */
  mailer: Mailer | null;
}

/**
 * /businesses/:businessId/members and …/invitations: who has access to a
 * business. Any member may see who else has; only the owner invites or
 * removes people, and anyone but the owner may leave.
 */
export const memberRoutes: FastifyPluginAsyncZod<MemberRoutesOptions> = async (
  app,
  { env, mailer },
) => {
  app.addHook('onRequest', app.authenticate);
  const owner = ownerOnly(app.db);
  const webAppUrl = env.WEB_APP_URL.replace(/\/+$/, '');

  app.get(
    '/members',
    {
      schema: {
        tags,
        summary: 'The people with access to the business (and, for the owner, pending invitations)',
        security,
        params: businessParams,
        response: { 200: membersResponseSchema, ...errors },
      },
    },
    async (request) => {
      const { userId } = authOf(request);
      const role = await requireMembership(app.db, userId, request.params.businessId);
      return listMembers(app.db, request.params.businessId, userId, role);
    },
  );

  app.delete(
    '/members/:userId',
    {
      // Before the body is read, like every write route: outsiders get a 404 and a
      // non-owner removing someone else a 403, whatever they send.
      onRequest: async (request) => {
        const { businessId, userId: target } = request.params as {
          businessId: string;
          userId: string;
        };
        const { userId } = authOf(request);
        const role = await requireMembership(app.db, userId, businessId);
        if (target !== userId && role !== 'OWNER') {
          throw new AppError(403, 'FORBIDDEN', 'Only the business owner can remove people.');
        }
      },
      schema: {
        tags,
        summary: 'Remove someone’s access (OWNER), or leave the business yourself',
        security,
        params: businessParams.extend({ userId: z.string().min(1).max(64) }),
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      const { userId } = authOf(request);
      const { businessId } = request.params;
      const role = await requireMembership(app.db, userId, businessId);
      const { email } = await app.db.user.findUniqueOrThrow({
        where: { id: userId },
        select: { email: true },
      });
      await removeMember(
        app.db,
        businessId,
        { userId, role, email },
        request.params.userId,
        env.PROTECTED_ACCOUNT_EMAILS,
      );
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/invitations',
    {
      onRequest: owner,
      schema: {
        tags,
        summary: 'Invite an accountant or a viewer by email (OWNER); returns the link token once',
        description:
          'The link (/invite/<token>) is emailed to the address when email is set up (`emailed`); otherwise, or if sending fails, the owner passes it on. Inviting an email again gives a new link and retires the old one. Links last 7 days.',
        security,
        params: businessParams,
        body: createInvitationRequestSchema,
        response: { 201: createInvitationResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const { businessId } = request.params;
      const { userId } = authOf(request);
      const created = await createInvitation(app.db, businessId, userId, request.body);
      let emailed = false;
      if (mailer) {
        try {
          const [inviter, business] = await Promise.all([
            app.db.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } }),
            app.db.business.findUniqueOrThrow({
              where: { id: businessId },
              select: { name: true },
            }),
          ]);
          await mailer({
            ...invitationEmail({
              to: created.invitation.email,
              inviter: inviter.name,
              businessName: business.name,
              role: created.invitation.role,
              link: `${webAppUrl}/invite/${created.token}`,
              language: request.body.language,
            }),
            // A double click or a retried request sends one email for one link.
            idempotencyKey: `invitation/${created.invitation.id}/${created.invitation.createdAt}`,
          });
          emailed = true;
        } catch (error) {
          // The invitation stands: the owner still gets the link to send on.
          request.log.warn({ err: error }, 'invitation email not sent');
        }
      }
      return reply.status(201).send({ ...created, emailed });
    },
  );

  app.get(
    '/activity',
    {
      schema: {
        tags,
        summary:
          'What the other people in the business did this week: joined, imported, added or edited transactions',
        security,
        params: businessParams,
        response: { 200: activityResponseSchema, ...errors },
      },
    },
    async (request) => {
      const { userId } = authOf(request);
      await requireMembership(app.db, userId, request.params.businessId);
      return { activity: await teamActivity(app.db, request.params.businessId, userId) };
    },
  );

  app.delete(
    '/invitations/:invitationId',
    {
      onRequest: owner,
      schema: {
        tags,
        summary: 'Withdraw a pending invitation (OWNER)',
        security,
        params: businessParams.extend({ invitationId: z.string().min(1).max(64) }),
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      await revokeInvitation(app.db, request.params.businessId, request.params.invitationId);
      return reply.status(204).send(null);
    },
  );
};

/** /invitations/:token: an invitation as the person holding its link sees it, and accepting it. */
export const invitationRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  const params = z.object({ token: invitationTokenSchema });
  const signedIn = (userId: string) =>
    app.db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, email: true, emailVerifiedAt: true },
    });
  /**
   * Invitations found by email (not by their link) need a confirmed email:
   * otherwise anyone could sign up with an accountant's address and take theirs.
   */
  const confirmed = async (userId: string) => {
    const user = await signedIn(userId);
    if (!user.emailVerifiedAt) {
      throw new AppError(
        403,
        AUTH_ERROR_CODES.EMAIL_NOT_VERIFIED,
        'Confirm your email to see the invitations sent to it.',
      );
    }
    return user;
  };

  app.get(
    '/',
    {
      schema: {
        tags,
        summary: 'Invitations waiting for the signed-in account’s email',
        security,
        response: { 200: receivedInvitationsResponseSchema, ...errors },
      },
    },
    async (request) => {
      const user = await signedIn(authOf(request).userId);
      // Unconfirmed: nothing to show yet (the app asks to confirm the email).
      return { invitations: user.emailVerifiedAt ? await receivedInvitations(app.db, user) : [] };
    },
  );

  app.post(
    '/received/:invitationId/accept',
    {
      schema: {
        tags,
        summary: 'Accept an invitation sent to the signed-in account’s email, without its link',
        security,
        params: z.object({ invitationId: z.string().min(1).max(64) }),
        response: { 200: acceptInvitationResponseSchema, 410: apiErrorSchema, ...errors },
      },
    },
    async (request) =>
      acceptReceivedInvitation(
        app.db,
        request.params.invitationId,
        await confirmed(authOf(request).userId),
      ),
  );

  app.get(
    '/:token',
    {
      schema: {
        tags,
        summary: 'What an invitation offers, before accepting it',
        security,
        params,
        response: { 200: invitationPreviewSchema, ...errors },
      },
    },
    async (request) =>
      previewInvitation(app.db, request.params.token, await signedIn(authOf(request).userId)),
  );

  app.post(
    '/:token/accept',
    {
      schema: {
        tags,
        summary: 'Join the business with the invitation’s role (the invited account only)',
        security,
        params,
        response: { 200: acceptInvitationResponseSchema, 410: apiErrorSchema, ...errors },
      },
    },
    async (request) =>
      acceptInvitation(app.db, request.params.token, await signedIn(authOf(request).userId)),
  );
};

/** /clients: every business the signed-in account can open, at a glance (an accountant's home). */
export const clientRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.get(
    '/',
    {
      schema: {
        tags,
        summary: 'Each business you can open: its cash, this month, the last change and its alerts',
        security,
        response: { 200: clientsResponseSchema, ...errors },
      },
    },
    async (request) => ({ clients: await clientOverviews(app.db, authOf(request).userId) }),
  );
};
