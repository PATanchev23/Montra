import { waitUntil } from '@vercel/functions';
import fp from 'fastify-plugin';
import type { PushSender } from '../../lib/push';
import { notifyBusiness } from './alerts';

/** Writes that can take a budget over its limit or put a payment within three days. */
const WATCHED = /^\/api\/v1\/businesses\/:businessId\/(transactions|imports|budgets)(\/|$)/;

/**
 * Notifications as things happen: after a successful change to a business's
 * transactions, imports or budgets (from the website or anywhere else), its
 * people's phones hear about a budget passed or a payment now due soon. The
 * work runs after the answer has gone (waitUntil keeps the Vercel Function
 * alive for it), so saving never waits on the push service.
 */
export const liveAlertsPlugin = fp<{ send: PushSender }>(async (app, { send }) => {
  app.addHook('onResponse', async (request, reply) => {
    if (request.method === 'GET' || request.method === 'HEAD' || reply.statusCode >= 400) return;
    if (!WATCHED.test(request.routeOptions.url ?? '')) return;
    const { businessId } = (request.params ?? {}) as { businessId?: unknown };
    if (typeof businessId !== 'string') return;
    waitUntil(
      notifyBusiness(app.db, send, businessId, {
        log: (message, details) => request.log.warn(details, message),
      })
        .then((run) => {
          if (run.sent + run.failed > 0)
            request.log.info({ businessId, ...run }, 'live push alerts');
        })
        .catch((error: unknown) => request.log.warn({ err: error }, 'live push alerts failed')),
    );
  });
});
