// Each morning's alerts as push notifications to the phone app: a private Vercel
// Function that only the scheduler runs (vercel.json → schedules.push-alerts).
// Bundled by `npm run build -w @montra/api`.
export { POST } from '../apps/api/dist/push-alerts.js';
