import {
  API_PREFIX,
  apiErrorSchema,
  AUTH_ERROR_CODES,
  authResponseSchema,
  changePasswordRequestSchema,
  currentUserResponseSchema,
  deleteAccountRequestSchema,
  forgotPasswordRequestSchema,
  loginRequestSchema,
  pushDeviceRequestSchema,
  registerRequestSchema,
  removePushDeviceRequestSchema,
  resendVerificationRequestSchema,
  resetPasswordRequestSchema,
  updateProfileRequestSchema,
  verifyEmailRequestSchema,
  weeklySummaryRequestSchema,
  type AuthResponse,
  type CurrentUserResponse,
} from '@montra/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Env } from '../../config/env';
import { AppError } from '../../lib/app-error';
import { hashPassword } from '../../lib/credentials';
import type { Mailer } from '../../lib/email';
import { authOf } from '../../plugins/auth';
import { passwordResetEmail } from './resetEmail';
import { verificationEmail } from './verifyEmail';
import {
  changePassword,
  createEmailVerification,
  deleteAccount,
  loadCurrentUser,
  registerUser,
  requestPasswordReset,
  resetPassword,
  revokeSession,
  rotateSession,
  startSession,
  updateProfile,
  verifyCredentials,
  verifyEmail,
  type IssuedSession,
} from './service';

/** Sent only to /api/v1/auth/*, so ordinary API calls never carry the refresh token. */
export const REFRESH_COOKIE = 'montra_refresh';
const REFRESH_COOKIE_PATH = `${API_PREFIX}/auth`;
/** The most phones one account gets push notifications on; older ones are dropped. */
const MAX_PUSH_DEVICES = 10;

export interface AuthRoutesOptions {
  env: Env;
  /** Sends "forgot password" links; without one, nobody can reset by email. */
  mailer: Mailer | null;
}

export const authRoutes: FastifyPluginAsyncZod<AuthRoutesOptions> = async (
  app,
  { env, mailer },
) => {
  const webAppUrl = env.WEB_APP_URL.replace(/\/+$/, '');
  const cookieBase = {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
  } as const;
  const authLimit = { rateLimit: { max: env.AUTH_RATE_LIMIT_MAX, timeWindow: '1 minute' } };
  const refreshLimit = { rateLimit: { max: env.REFRESH_RATE_LIMIT_MAX, timeWindow: '1 minute' } };
  const errorResponses = {
    400: apiErrorSchema,
    401: apiErrorSchema,
    403: apiErrorSchema,
    429: apiErrorSchema,
  };

  // Hashed once at startup: login checks unknown emails against it, so they
  // cost as much as a wrong password and response times reveal nothing.
  const dummyHash = await hashPassword(randomBytes(32).toString('hex'));

  // These routes all read or set the session cookie. SameSite=Strict already
  // keeps it off cross-site requests; refusing foreign origins is a second line.
  app.addHook('preHandler', async (request) => {
    if (!isTrustedOrigin(request, env.CORS_ORIGINS)) {
      throw new AppError(403, 'FORBIDDEN', 'Requests from this origin are not allowed.');
    }
  });

  const sessionOptions = (request: FastifyRequest) => ({
    refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    userAgent: request.headers['user-agent'],
  });

  async function respondWithSession(
    reply: FastifyReply,
    session: IssuedSession,
  ): Promise<AuthResponse> {
    reply.setCookie(REFRESH_COOKIE, session.refreshToken, {
      ...cookieBase,
      expires: session.refreshTokenExpiresAt,
    });
    reply.header('cache-control', 'no-store');
    const me = await loadCurrentUser(app.db, session.auth.userId);
    return { ...me, ...app.issueAccessToken(session.auth) };
  }

  function clearRefreshCookie(reply: FastifyReply) {
    reply.clearCookie(REFRESH_COOKIE, cookieBase);
  }

  /**
   * Emails a "confirm your email" link. A failure never fails the request:
   * the reader can ask for another from the reminder in the app.
   */
  async function sendVerification(
    request: FastifyRequest,
    user: { id: string; email: string; name: string },
    language: 'en' | 'bg',
  ) {
    if (!mailer) {
      request.log.warn('Email confirmation skipped: email is not set up (RESEND_API_KEY)');
      return;
    }
    try {
      const token = await createEmailVerification(app.db, user.id, user.email);
      await mailer(
        verificationEmail({
          to: user.email,
          name: user.name,
          link: `${webAppUrl}/verify-email/${token}`,
          language,
        }),
      );
    } catch (error) {
      request.log.warn({ err: error }, 'confirmation email not sent');
    }
  }

  app.post(
    '/register',
    {
      config: authLimit,
      schema: {
        tags: ['auth'],
        summary: 'Create an account and start a session',
        description:
          'Creates the user and their resumable onboarding. The business is created when onboarding completes.',
        body: registerRequestSchema,
        response: { 201: authResponseSchema, 409: apiErrorSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const userId = await registerUser(app.db, request.body);
      const { email, name, language } = request.body;
      await sendVerification(request, { id: userId, email, name }, language);
      const session = await startSession(app.db, userId, sessionOptions(request));
      reply.status(201);
      return respondWithSession(reply, session);
    },
  );

  app.post(
    '/login',
    {
      config: authLimit,
      schema: {
        tags: ['auth'],
        summary: 'Sign in with email and password',
        body: loginRequestSchema,
        response: { 200: authResponseSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const userId = await verifyCredentials(app.db, request.body, dummyHash);
      const session = await startSession(app.db, userId, sessionOptions(request));
      return respondWithSession(reply, session);
    },
  );

  app.post(
    '/refresh',
    {
      config: refreshLimit,
      schema: {
        tags: ['auth'],
        summary: 'Exchange the refresh cookie for a new access token',
        description:
          'Rotates the refresh token. Reusing an already-rotated token revokes all of the user’s sessions.',
        response: { 200: authResponseSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const token = request.cookies[REFRESH_COOKIE];
      const result = token
        ? await rotateSession(app.db, token, sessionOptions(request))
        : ({ outcome: 'invalid' } as const);

      if (result.outcome === 'rotated') return respondWithSession(reply, result.session);

      if (result.outcome === 'reused') {
        request.log.warn(
          { userId: result.userId, sessionId: result.sessionId },
          'Refresh token reuse detected; revoked all sessions for the user',
        );
      }
      clearRefreshCookie(reply);
      throw new AppError(
        401,
        AUTH_ERROR_CODES.INVALID_REFRESH_TOKEN,
        'Your session has ended. Sign in again.',
      );
    },
  );

  app.post(
    '/logout',
    {
      schema: {
        tags: ['auth'],
        summary: 'End the current session',
        description:
          'Always succeeds and clears the refresh cookie, even if the session had ended.',
        response: { 204: z.null(), 403: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const token = request.cookies[REFRESH_COOKIE];
      if (token) await revokeSession(app.db, token);
      clearRefreshCookie(reply);
      return reply.status(204).send(null);
    },
  );

  app.get(
    '/me',
    {
      preHandler: app.authenticate,
      schema: {
        tags: ['auth'],
        summary: 'The signed-in user, their businesses, and onboarding status',
        security: [{ bearerAuth: [] }],
        response: { 200: currentUserResponseSchema, 401: apiErrorSchema },
      },
    },
    async (request): Promise<CurrentUserResponse> =>
      loadCurrentUser(app.db, authOf(request).userId),
  );

  app.delete(
    '/me',
    {
      // Rate limited like login: the password in the body can be guessed.
      config: authLimit,
      preHandler: app.authenticate,
      schema: {
        tags: ['auth'],
        summary: 'Delete the signed-in user’s account',
        description:
          'Requires the current password. Deletes the user, every session they have, and each business they own alone with all of its data. Businesses with another owner are kept. Demo accounts cannot be deleted.',
        security: [{ bearerAuth: [] }],
        body: deleteAccountRequestSchema,
        response: { 204: z.null(), ...errorResponses },
      },
    },
    async (request, reply) => {
      const { userId } = authOf(request);
      const { deletedBusinessIds } = await deleteAccount(
        app.db,
        userId,
        request.body,
        env.PROTECTED_ACCOUNT_EMAILS,
      );
      request.log.info({ userId, deletedBusinessIds }, 'Account deleted');
      clearRefreshCookie(reply);
      return reply.status(204).send(null);
    },
  );

  app.patch(
    '/me',
    {
      // Rate limited like login: a new email needs the password, which can be guessed.
      config: authLimit,
      preHandler: app.authenticate,
      schema: {
        tags: ['auth'],
        summary: 'Change the signed-in user’s name or email',
        description:
          'A new email needs the current password and must not belong to another account. Demo accounts cannot be changed.',
        security: [{ bearerAuth: [] }],
        body: updateProfileRequestSchema,
        response: { 200: currentUserResponseSchema, 409: apiErrorSchema, ...errorResponses },
      },
    },
    async (request): Promise<CurrentUserResponse> => {
      const { userId } = authOf(request);
      const emailChanged = await updateProfile(
        app.db,
        userId,
        request.body,
        env.PROTECTED_ACCOUNT_EMAILS,
      );
      const me = await loadCurrentUser(app.db, userId);
      if (emailChanged) await sendVerification(request, me.user, request.body.language);
      return me;
    },
  );

  app.put(
    '/password',
    {
      config: authLimit,
      preHandler: app.authenticate,
      schema: {
        tags: ['auth'],
        summary: 'Change the password',
        description:
          'Requires the current password. Every other session ends; this one carries on. Demo accounts cannot be changed.',
        security: [{ bearerAuth: [] }],
        body: changePasswordRequestSchema,
        response: { 204: z.null(), ...errorResponses },
      },
    },
    async (request, reply) => {
      await changePassword(app.db, authOf(request), request.body, env.PROTECTED_ACCOUNT_EMAILS);
      request.log.info({ userId: authOf(request).userId }, 'Password changed');
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/forgot-password',
    {
      config: authLimit,
      schema: {
        tags: ['auth'],
        summary: 'Email a link to choose a new password',
        description:
          'Always answers 204, whether or not the email has an account, so it cannot be used to find out who has one. The link works once, for an hour.',
        body: forgotPasswordRequestSchema,
        response: { 204: z.null(), ...errorResponses },
      },
    },
    async (request, reply) => {
      const reset = await requestPasswordReset(
        app.db,
        request.body.email,
        env.PROTECTED_ACCOUNT_EMAILS,
      );
      if (reset && !mailer) {
        request.log.warn('Password reset requested, but email is not set up (RESEND_API_KEY)');
      } else if (reset && mailer) {
        try {
          await mailer(
            passwordResetEmail({
              to: reset.user.email,
              name: reset.user.name,
              link: `${webAppUrl}/reset-password/${reset.token}`,
              language: request.body.language,
            }),
          );
        } catch (error) {
          // The same answer as ever: the reader can ask again.
          request.log.warn({ err: error }, 'password reset email not sent');
        }
      }
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/reset-password',
    {
      config: authLimit,
      schema: {
        tags: ['auth'],
        summary: 'Choose a new password with a reset link',
        description:
          'The link works once and for an hour. Every session of the account ends; the reader signs in with the new password.',
        body: resetPasswordRequestSchema,
        response: { 204: z.null(), ...errorResponses },
      },
    },
    async (request, reply) => {
      await resetPassword(app.db, request.body);
      clearRefreshCookie(reply);
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/verify-email',
    {
      config: authLimit,
      schema: {
        tags: ['auth'],
        summary: 'Confirm the account’s email with the link Montra sent',
        description:
          'Works signed in or not. The link works once, for 48 hours, and only while the account still has the email it was sent to.',
        body: verifyEmailRequestSchema,
        response: { 204: z.null(), ...errorResponses },
      },
    },
    async (request, reply) => {
      await verifyEmail(app.db, request.body.token);
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/verify-email/resend',
    {
      config: authLimit,
      preHandler: app.authenticate,
      schema: {
        tags: ['auth'],
        summary: 'Send a new confirmation link to the signed-in account’s email',
        description: 'Nothing is sent once the email is confirmed. An earlier link stops working.',
        security: [{ bearerAuth: [] }],
        body: resendVerificationRequestSchema,
        response: { 204: z.null(), ...errorResponses },
      },
    },
    async (request, reply) => {
      const user = await app.db.user.findUniqueOrThrow({
        where: { id: authOf(request).userId },
        select: { id: true, email: true, name: true, emailVerifiedAt: true },
      });
      if (!user.emailVerifiedAt) await sendVerification(request, user, request.body.language);
      return reply.status(204).send(null);
    },
  );

  app.put(
    '/me/weekly-summary',
    {
      preHandler: app.authenticate,
      schema: {
        tags: ['auth'],
        summary: 'Turn Monday’s summary email on or off',
        description:
          'Sent on Monday mornings to a confirmed email, in the language given here, for every business the account can open.',
        security: [{ bearerAuth: [] }],
        body: weeklySummaryRequestSchema,
        response: { 204: z.null(), ...errorResponses },
      },
    },
    async (request, reply) => {
      const { enabled, language } = request.body;
      await app.db.user.update({
        where: { id: authOf(request).userId },
        data: { weeklySummary: enabled, emailLanguage: language },
      });
      return reply.status(204).send(null);
    },
  );

  app.put(
    '/me/push-device',
    {
      preHandler: app.authenticate,
      schema: {
        tags: ['auth'],
        summary: 'Send this phone the alerts as push notifications',
        description:
          'Called by the phone app when its notifications are switched on, and again at each start. A token already known moves to the account signing in; only the most recent phones are kept.',
        security: [{ bearerAuth: [] }],
        body: pushDeviceRequestSchema,
        response: { 204: z.null(), ...errorResponses },
      },
    },
    async (request, reply) => {
      const { userId } = authOf(request);
      const { token, platform, language } = request.body;
      await app.db.pushDevice.upsert({
        where: { token },
        create: { token, platform, language, userId },
        update: { userId, platform, language },
      });
      const older = await app.db.pushDevice.findMany({
        where: { userId },
        orderBy: { updatedAt: 'desc' },
        skip: MAX_PUSH_DEVICES,
        select: { id: true },
      });
      if (older.length > 0) {
        await app.db.pushDevice.deleteMany({ where: { id: { in: older.map((d) => d.id) } } });
      }
      return reply.status(204).send(null);
    },
  );

  app.delete(
    '/me/push-device',
    {
      preHandler: app.authenticate,
      schema: {
        tags: ['auth'],
        summary: 'Stop push notifications on this phone',
        description: 'Called when they are switched off, and before signing out.',
        security: [{ bearerAuth: [] }],
        body: removePushDeviceRequestSchema,
        response: { 204: z.null(), ...errorResponses },
      },
    },
    async (request, reply) => {
      await app.db.pushDevice.deleteMany({
        where: { token: request.body.token, userId: authOf(request).userId },
      });
      return reply.status(204).send(null);
    },
  );
};

/** No Origin header (curl, server-to-server) is fine; a browser origin must be ours. */
function isTrustedOrigin(request: FastifyRequest, allowed: string[]): boolean {
  const origin = request.headers.origin;
  if (origin === undefined) return true;
  if (allowed.includes(origin)) return true;
  try {
    return new URL(origin).host === request.host;
  } catch {
    return false;
  }
}
