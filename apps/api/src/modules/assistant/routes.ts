import {
  apiErrorSchema,
  ASSISTANT_ERROR_CODES,
  ASSISTANT_HISTORY_MAX,
  assistantChatRequestSchema,
  assistantStatusSchema,
  canEditBooks,
  type AssistantEvent,
} from '@montra/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { Readable } from 'node:stream';
import { z } from 'zod';
import { AppError } from '../../lib/app-error';
import { authOf } from '../../plugins/auth';
import { requireMembership } from '../businesses/access';
import { businessSnapshot, instructions } from './context';
import { isAbort, toFailure, type AssistantModel } from './model';
import { runAssistant } from './run';
import { PROPOSE_TOOLS, READ_TOOLS, runTool } from './tools';

export interface AssistantRoutesOptions {
  /** Null when no OPENAI_API_KEY is set: the web app then answers from its own replies. */
  model: AssistantModel | null;
  modelName: string;
  /** Questions per IP per minute. */
  rateLimitMax: number;
}

const businessParamsSchema = z.object({ businessId: z.string().min(1).max(64) });
const errors = { 400: apiErrorSchema, 401: apiErrorSchema, 404: apiErrorSchema };

/**
 * Ask Montra, under /businesses/:businessId/assistant. Any member may ask;
 * only an OWNER is offered changes, and even then the API makes none: it
 * proposes them, and the web app applies the ones the reader accepts
 * through the usual endpoints (which check the role again).
 */
export const assistantRoutes: FastifyPluginAsyncZod<AssistantRoutesOptions> = async (
  app,
  { model, modelName, rateLimitMax },
) => {
  app.addHook('onRequest', app.authenticate);

  app.get(
    '/',
    {
      schema: {
        tags: ['assistant'],
        summary:
          'Whether Ask Montra answers with a language model, and may offer this reader changes',
        security: [{ bearerAuth: [] }],
        params: businessParamsSchema,
        response: { 200: assistantStatusSchema, ...errors },
      },
    },
    async (request) => {
      const role = await requireMembership(
        app.db,
        authOf(request).userId,
        request.params.businessId,
      );
      return { enabled: model !== null, canAct: canEditBooks(role) };
    },
  );

  app.post(
    '/chat',
    {
      config: { rateLimit: { max: rateLimitMax, timeWindow: '1 minute' } },
      schema: {
        tags: ['assistant'],
        summary: 'Answer a question about the business (streamed)',
        description:
          'Streams newline-delimited JSON events (application/x-ndjson): `step`, `text` deltas, `action` proposals, then `done` or `error`. Proposed changes are never made here.',
        security: [{ bearerAuth: [] }],
        params: businessParamsSchema,
        body: assistantChatRequestSchema,
        response: {
          // A stream, which Fastify sends as it is (no serializer runs on it).
          200: z.unknown().describe('application/x-ndjson: one AssistantEvent per line'),
          ...errors,
          429: apiErrorSchema,
          503: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { businessId } = request.params;
      const role = await requireMembership(app.db, authOf(request).userId, businessId);
      if (!model) {
        throw new AppError(
          503,
          ASSISTANT_ERROR_CODES.DISABLED,
          'Ask Montra is not switched on for this server.',
        );
      }
      const { messages, language, page, client } = request.body;
      const onPhone = client === 'phone';
      const canAct = canEditBooks(role);
      // The phone has no Simulations page, so it is never offered a scenario to save.
      const proposals = onPhone
        ? PROPOSE_TOOLS.filter((tool) => tool.name !== 'propose_scenario')
        : PROPOSE_TOOLS;
      const now = new Date();
      const snapshot = await businessSnapshot(app.db, businessId, role, now);

      // The reader stopping the answer closes the connection: stop paying for the rest.
      const controller = new AbortController();
      reply.raw.on('close', () => {
        if (!reply.raw.writableFinished) controller.abort();
      });

      const events = runAssistant({
        model,
        instructions: instructions({ snapshot, language, page, canAct, onPhone }),
        history: messages.slice(-(ASSISTANT_HISTORY_MAX + 1)),
        tools: canAct ? [...READ_TOOLS, ...proposals] : READ_TOOLS,
        runTool: (name, args) =>
          onPhone && name === 'propose_scenario'
            ? Promise.resolve({ output: { error: 'Scenarios are saved in Montra on the web.' } })
            : runTool({ db: app.db, businessId, now }, name, args, canAct),
        signal: controller.signal,
        // Token counts only: never the conversation or the figures.
        onUsage: (usage) =>
          request.log.info(
            {
              model: modelName,
              inputTokens: usage?.input_tokens,
              cachedTokens: usage?.input_tokens_details?.cached_tokens,
              outputTokens: usage?.output_tokens,
            },
            'Ask Montra model call',
          ),
      });

      const line = (event: AssistantEvent) => `${JSON.stringify(event)}\n`;
      async function* lines() {
        try {
          for await (const event of events) yield line(event);
        } catch (err) {
          if (controller.signal.aborted || isAbort(err)) return;
          const failure = toFailure(err);
          request.log.error({ err, code: failure.code }, 'Ask Montra failed');
          yield line({ type: 'error', code: failure.code, message: failure.message });
        }
      }

      return (
        reply
          .header('content-type', 'application/x-ndjson; charset=utf-8')
          .header('cache-control', 'no-store')
          // Proxies that buffer would hold the answer back until it is finished.
          .header('x-accel-buffering', 'no')
          .send(Readable.from(lines()))
      );
    },
  );
};
