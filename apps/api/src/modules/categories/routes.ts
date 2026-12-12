import {
  apiErrorSchema,
  categoryRuleListResponseSchema,
  createCategoryRuleRequestSchema,
  createCategoryRuleResponseSchema,
  mergeCategoriesRequestSchema,
  mergeCategoriesResponseSchema,
} from '@montra/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf } from '../../plugins/auth';
import { editorOnly, requireMembership } from '../businesses/access';
import {
  createCategoryRule,
  deleteCategoryRule,
  listCategoryRules,
  mergeCategories,
} from './service';

const businessParamsSchema = z.object({ businessId: z.string().min(1).max(64) });
const ruleParamsSchema = businessParamsSchema.extend({ ruleId: z.string().min(1).max(64) });
const readErrors = { 400: apiErrorSchema, 401: apiErrorSchema, 404: apiErrorSchema };
const writeErrors = { ...readErrors, 403: apiErrorSchema, 409: apiErrorSchema };
const tags = ['categories'];
const security = [{ bearerAuth: [] }];

/**
 * /businesses/:businessId/categories: tidying the business's categories.
 * Any member may read the rules; only the OWNER or the ACCOUNTANT may change them or merge.
 */
export const categoryRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  const owner = editorOnly(app.db);

  app.post(
    '/merge',
    {
      onRequest: owner,
      schema: {
        tags,
        summary:
          'Fold several categories into one, everywhere they are named (OWNER or ACCOUNTANT)',
        description:
          'Moves every transaction, budget, forecast method and rule filed under any of `from` (in any case) to `into`. Merged budgets add up.',
        security,
        params: businessParamsSchema,
        body: mergeCategoriesRequestSchema,
        response: { 200: mergeCategoriesResponseSchema, ...writeErrors },
      },
    },
    async (request) => mergeCategories(app.db, request.params.businessId, request.body),
  );

  app.get(
    '/rules',
    {
      schema: {
        tags,
        summary: 'Rules that file transactions by what their description mentions, oldest first',
        security,
        params: businessParamsSchema,
        response: { 200: categoryRuleListResponseSchema, ...readErrors },
      },
    },
    async (request) => {
      await requireMembership(app.db, authOf(request).userId, request.params.businessId);
      return listCategoryRules(app.db, request.params.businessId);
    },
  );

  app.post(
    '/rules',
    {
      onRequest: owner,
      schema: {
        tags,
        summary: 'Add a rule, applied to every import from now on (OWNER or ACCOUNTANT)',
        description:
          'With `applyToExisting`, the transactions it matches today are refiled under it too.',
        security,
        params: businessParamsSchema,
        body: createCategoryRuleRequestSchema,
        response: { 201: createCategoryRuleResponseSchema, ...writeErrors },
      },
    },
    async (request, reply) => {
      const created = await createCategoryRule(app.db, request.params.businessId, request.body);
      reply.status(201);
      return created;
    },
  );

  app.delete(
    '/rules/:ruleId',
    {
      onRequest: owner,
      schema: {
        tags,
        summary: 'Delete a rule; what it filed stays where it is (OWNER or ACCOUNTANT)',
        security,
        params: ruleParamsSchema,
        response: { 204: z.null(), ...writeErrors },
      },
    },
    async (request, reply) => {
      await deleteCategoryRule(app.db, request.params.businessId, request.params.ruleId);
      reply.status(204);
      return null;
    },
  );
};
