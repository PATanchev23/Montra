// Monday's summary emails: a private Vercel Function that only the scheduler
// runs (vercel.json → schedules.weekly-summary). Bundled by `npm run build -w @montra/api`.
export { POST } from '../apps/api/dist/weekly-summary.js';
