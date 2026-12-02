import {
  apiErrorSchema,
  businessResponseSchema,
  createBusinessRequestSchema,
  createBusinessResponseSchema,
  updateBusinessRequestSchema,
  type BusinessResponse,
} from '@montra/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Env } from '../../config/env';
import { authOf } from '../../plugins/auth';
import { ownerOnly, requireMembership } from './access';
import { businessProfile, createAdditionalBusiness, updateBusiness } from './service';

const businessParamsSchema = z.object({ businessId: z.string().min(1).max(64) });

export interface BusinessRoutesOptions {
  env: Env;
}

export const businessRoutes: FastifyPluginAsyncZod<BusinessRoutesOptions> = async (
  app,
  { env },
) => {
  app.addHook('onRequest', app.authenticate);

  app.post(
    '/',
    {
      schema: {
        tags: ['businesses'],
        summary: 'Add another business to the account',
        description:
          'Creates a business from the same answers onboarding asks for, with the caller as its OWNER. For accounts that already own a business (the first comes from onboarding), up to their plan’s limit: Free 1, Pro 3, Business 5. Only owned businesses count, and a smaller plan never takes one away.',
        security: [{ bearerAuth: [] }],
        body: createBusinessRequestSchema,
        response: {
          201: createBusinessResponseSchema,
          400: apiErrorSchema,
          401: apiErrorSchema,
          403: apiErrorSchema,
          409: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await createAdditionalBusiness(app.db, authOf(request).userId, request.body);
      reply.status(201);
      return result;
    },
  );

  app.get(
    '/:businessId',
    {
      schema: {
        tags: ['businesses'],
        summary: 'A business the caller belongs to, with their role in it',
        security: [{ bearerAuth: [] }],
        params: businessParamsSchema,
        response: { 200: businessResponseSchema, 401: apiErrorSchema, 404: apiErrorSchema },
      },
    },
    async (request): Promise<BusinessResponse> => {
      const { businessId } = request.params;
      const role = await requireMembership(app.db, authOf(request).userId, businessId);
      return businessProfile(app.db, businessId, role);
    },
  );

  app.patch(
    '/:businessId',
    {
      // Before the body is read, like every write route: outsiders get a 404, others a 403.
      onRequest: ownerOnly(app.db),
      schema: {
        tags: ['businesses'],
        summary: 'Change the business’s name, type, currency or time zone (OWNER)',
        description:
          'The currency can change only while no money is recorded in the business (409 CURRENCY_LOCKED otherwise). Demo accounts cannot change anything.',
        security: [{ bearerAuth: [] }],
        params: businessParamsSchema,
        body: updateBusinessRequestSchema,
        response: {
          200: businessResponseSchema,
          400: apiErrorSchema,
          401: apiErrorSchema,
          403: apiErrorSchema,
          404: apiErrorSchema,
          409: apiErrorSchema,
        },
      },
    },
    async (request): Promise<BusinessResponse> =>
      updateBusiness(
        app.db,
        request.params.businessId,
        authOf(request).userId,
        request.body,
        env.PROTECTED_ACCOUNT_EMAILS,
      ),
  );
};
