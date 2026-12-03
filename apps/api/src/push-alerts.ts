import { handleSchedule } from '@vercel/schedules';
import { loadEnv } from './config/env';
import { createDb } from './db';
import { expoPushSender } from './lib/push';
import { sendPushAlerts } from './modules/push/alerts';

/*
 * Each morning's alerts as push notifications to the phone app, as a private
 * Vercel Function on a schedule (vercel.json → schedules.push-alerts). Like the
 * weekly summary it has no public URL: only Vercel's scheduler can run it.
 * api/push-alerts.js re-exports this bundle.
 */
const env = loadEnv({
  ...process.env,
  NODE_ENV: 'production',
  DATABASE_URL: process.env.DATABASE_URL_POOLED || process.env.DATABASE_URL,
});
const db = createDb(env.DATABASE_URL);
const log = (msg: string, details: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ msg, ...details }));

export const POST = handleSchedule(async ({ executionId, scheduledAt }) => {
  const result = await sendPushAlerts(db, expoPushSender(env.EXPO_ACCESS_TOKEN), {
    scheduledAt,
    log,
  });
  log('push alerts run', { executionId, scheduledAt: scheduledAt.toISOString(), ...result });
});
