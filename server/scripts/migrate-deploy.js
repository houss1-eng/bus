/**
 * Applies pending database migrations (used by the Vercel build).
 * Uses the direct connection when one is provided (Neon: DATABASE_URL_UNPOOLED), because
 * migrations take an advisory lock that a transaction pooler cannot hold.
 */
import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set: cannot apply migrations.');
  process.exit(1);
}
const result = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], {
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: url },
});
process.exit(result.status ?? 1);
