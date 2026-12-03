import {
  apiErrorSchema,
  reviewCheckRequestSchema,
  reviewQuerySchema,
  reviewResponseSchema,
} from '@montra/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError } from '../../lib/app-error';
import { authOf } from '../../plugins/auth';
import { editorOnly } from '../businesses/access';
import { reviewClients } from './service';

const errors = {
  400: apiErrorSchema,
  401: apiErrorSchema,
  403: apiErrorSchema,
  404: apiErrorSchema,
};
const security = [{ bearerAuth: [] }];
const tags = ['review'];
const id = z.string().min(1).max(64);

/** /clients/review: the review inbox across every client whose books the account keeps. */
export const reviewRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.get(
    '/',
    {
      schema: {
        tags,
        summary:
          'What to check in each client’s books for a month: likely duplicates, categories, unusual expenses, missing receipts',
        security,
        querystring: reviewQuerySchema,
        response: { 200: reviewResponseSchema, ...errors },
      },
    },
    async (request) => {
      const month = request.query.month ?? new Date().toISOString().slice(0, 7);
      return { month, clients: await reviewClients(app.db, authOf(request).userId, month) };
    },
  );
};

/** /businesses/:businessId/review: marking a flag "Looks right" (or asking about it again). */
export const reviewCheckRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  app.put(
    '/checks',
    {
      onRequest: editorOnly(app.db),
      schema: {
        tags,
        summary: 'Mark a review flag as checked, or not (OWNER or ACCOUNTANT)',
        security,
        params: z.object({ businessId: id }),
        body: reviewCheckRequestSchema,
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      const { businessId } = request.params;
      const { kind, transactionIds, checked } = request.body;
      const ids = [...new Set(transactionIds)];
      const found = await app.db.transaction.count({ where: { businessId, id: { in: ids } } });
      if (found !== ids.length) throw new AppError(404, 'NOT_FOUND', 'Transaction not found.');
      if (checked) {
        await app.db.reviewCheck.createMany({
          data: ids.map((transactionId) => ({
            businessId,
            transactionId,
            kind,
            checkedById: authOf(request).userId,
          })),
          skipDuplicates: true,
        });
      } else {
        await app.db.reviewCheck.deleteMany({
          where: { businessId, kind, transactionId: { in: ids } },
        });
      }
      return reply.status(204).send(null);
    },
  );
};
