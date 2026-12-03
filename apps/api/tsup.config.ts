import { defineConfig } from 'tsup';

export default defineConfig({
  // server.ts listens on a port (npm start); vercel.ts is the same app as a Vercel Function;
  // weekly-summary.ts is Monday's scheduled email job; push-alerts.ts is each morning's
  // push notifications to the phone app.
  entry: ['src/server.ts', 'src/vercel.ts', 'src/weekly-summary.ts', 'src/push-alerts.ts'],
  format: 'esm',
  target: 'node22',
  platform: 'node',
  clean: true,
  sourcemap: true,
  // Workspace packages ship TypeScript source, so bundle them into the output.
  noExternal: ['@montra/shared'],
});
