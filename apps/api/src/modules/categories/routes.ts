import {
  apiErrorSchema,
  mergeCategoriesRequestSchema,
  mergeCategoriesResponseSchema,
} from '@montra/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { editorOnly } from '../businesses/access';
import { mergeCategories } from './service';

const businessParamsSchema = z.object({ businessId: z.string().min(1).max(64) });
const writeErrors = {
  400: apiErrorSchema,
  401: apiErrorSchema,
  403: apiErrorSchema,
  404: apiErrorSchema,
};

/** /businesses/:businessId/categories: tidying the business's categories (OWNER or ACCOUNTANT). */
export const categoryRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  const owner = editorOnly(app.db);

  app.post(
    '/merge',
    {
      onRequest: owner,
      schema: {
        tags: ['categories'],
        summary:
          'Fold several categories into one, everywhere they are named (OWNER or ACCOUNTANT)',
        description:
          'Moves every transaction, budget and forecast method filed under any of `from` (in any case) to `into`. Merged budgets add up.',
        security: [{ bearerAuth: [] }],
        params: businessParamsSchema,
        body: mergeCategoriesRequestSchema,
        response: { 200: mergeCategoriesResponseSchema, ...writeErrors },
      },
    },
    async (request) => mergeCategories(app.db, request.params.businessId, request.body),
  );
};
