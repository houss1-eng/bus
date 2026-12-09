/**
 * Development-only embedded PostgreSQL.
 *
 * Starts a real PostgreSQL 17 server (binaries shipped by the `embedded-postgres`
 * package) on port 5433 with a persistent data directory, so `npm run dev` works
 * with zero setup. The data directory lives in your home folder, outside
 * OneDrive/Dropbox-synced project folders (which can lock database files).
 *
 * In production use your own PostgreSQL and set DATABASE_URL.
 * EMBEDDED_PG_PORT / EMBEDDED_PG_DIR (in server/.env or the shell) override the defaults.
 */
import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

const port = Number(process.env.EMBEDDED_PG_PORT || 5433);
const databaseDir = process.env.EMBEDDED_PG_DIR || path.join(os.homedir(), '.schoolbus-connect', 'pg-data');
const alreadyInitialised = fs.existsSync(path.join(databaseDir, 'PG_VERSION'));

const pg = new EmbeddedPostgres({
  databaseDir,
  user: 'postgres',
  password: 'postgres',
  port,
  persistent: true,
  onLog: () => {},
  onError: (msg) => {
    const text = String(msg ?? '').trim();
    if (text && !/^(LOG|DEBUG)/.test(text)) console.error(`[db] ${text}`);
  },
});

try {
  if (!alreadyInitialised) {
    fs.mkdirSync(path.dirname(databaseDir), { recursive: true });
    console.log(`[db] Initialising a new PostgreSQL cluster in ${databaseDir}…`);
    await pg.initialise();
  }
  await pg.start();
  const client = pg.getPgClient();
  await client.connect();
  try {
    const { rows } = await client.query("SELECT 1 FROM pg_database WHERE datname = 'schoolbus'");
    if (!rows.length) {
      // The application database is always UTF-8, whatever the cluster default is
      // (on Windows the default is often WIN1252, which cannot store emoji or many names).
      // UTF-8 works with any locale on Windows; elsewhere fall back to the C locale if needed.
      try {
        await client.query("CREATE DATABASE schoolbus ENCODING 'UTF8' TEMPLATE template0");
      } catch {
        await client.query("CREATE DATABASE schoolbus ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0");
      }
      console.log('[db] Created database "schoolbus" (UTF-8)');
    }
  } finally {
    await client.end();
  }
} catch (err) {
  console.error(`[db] Could not start embedded PostgreSQL: ${err?.message ?? err}`);
  console.error('[db] If PostgreSQL already runs on this port, use `npm run dev:app` and set DATABASE_URL.');
  process.exit(1);
}

console.log(`[db] Embedded PostgreSQL ready on postgresql://postgres:postgres@127.0.0.1:${port}/schoolbus (data: ${databaseDir})`);

let stopping = false;
const shutdown = async () => {
  if (stopping) return;
  stopping = true;
  console.log('[db] Stopping embedded PostgreSQL…');
  await pg.stop().catch(() => {});
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGHUP', shutdown);
// Keep the process alive
setInterval(() => {}, 1 << 30);
