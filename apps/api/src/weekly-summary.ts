import { handleSchedule } from '@vercel/schedules';
import { loadEnv } from './config/env';
import { createDb } from './db';
import { resendMailer } from './lib/email';
import { sendWeeklySummaries } from './modules/summary/weekly';

/*
 * Monday's summary emails, as a private Vercel Function on a schedule
 * (vercel.json → schedules.weekly-summary). It has no public URL: only
 * Vercel's scheduler can run it, so there is no secret to check.
 * api/weekly-summary.js re-exports this bundle.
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
  if (!env.RESEND_API_KEY) {
    log('weekly summary skipped: email is not set up (RESEND_API_KEY)', { executionId });
    return;
  }
  const result = await sendWeeklySummaries(db, resendMailer(env.RESEND_API_KEY, env.EMAIL_FROM), {
    webAppUrl: env.WEB_APP_URL.replace(/\/+$/, ''),
    scheduledAt,
    log,
  });
  log('weekly summary run', { executionId, scheduledAt: scheduledAt.toISOString(), ...result });
});
