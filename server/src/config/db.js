import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// env.js must load before @prisma/client: Prisma reads server/.env on its own when it
// loads, and would otherwise win over a file chosen with DOTENV_CONFIG_PATH.
import { env } from './env.js';
import { PrismaClient } from '@prisma/client';
import { logger } from '../utils/logger.js';

const require = createRequire(import.meta.url);
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const prisma = new PrismaClient({
  datasourceUrl: env.databaseUrl,
  log: env.isProd ? ['error'] : ['warn', 'error'],
  // Secrets are never loaded unless a query explicitly opts in with `omit: { password: false }`.
  omit: {
    user: { password: true, fcmTokens: true, resetPasswordToken: true, resetPasswordExpires: true },
  },
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const redact = (url) => url.replace(/\/\/([^:/]+):([^@]+)@/, '//$1:****@');

/**
 * Connects to PostgreSQL, retrying while the database starts up
 * (the embedded dev database may still be downloading/initialising on first run).
 */
export async function connectDatabase() {
  const maxAttempts = 90;
  for (let attempt = 1; ; attempt++) {
    try {
      const [{ server_encoding: encoding }] = await prisma.$queryRawUnsafe('SHOW server_encoding');
      if (String(encoding).toUpperCase() !== 'UTF8') {
        // Names, messages and emoji need Unicode; fail fast with a clear message.
        const error = new Error(
          `The database uses the ${encoding} encoding, but SchoolBus Connect requires UTF8. ` +
            'Create the database with: CREATE DATABASE schoolbus ENCODING \'UTF8\' TEMPLATE template0;',
        );
        error.fatal = true;
        throw error;
      }
      logger.info(`PostgreSQL connected (${redact(env.databaseUrl)})`);
      return;
    } catch (err) {
      if (err.fatal) throw err;
      if (attempt >= maxAttempts) throw err;
      if (attempt === 1 || attempt % 5 === 0) {
        logger.warn(`Waiting for PostgreSQL at ${redact(env.databaseUrl)}… (${String(err.message).split('\n').filter(Boolean).pop()})`);
      }
      await sleep(2000);
    }
  }
}

/** Applies pending Prisma migrations (`prisma migrate deploy`). */
export function runMigrations() {
  const cli = require.resolve('prisma/build/index.js');
  const result = spawnSync(process.execPath, [cli, 'migrate', 'deploy'], {
    cwd: serverRoot,
    // Migrations need a direct connection (a transaction pooler cannot hold their advisory lock).
    env: { ...process.env, DATABASE_URL: env.directDatabaseUrl || env.databaseUrl },
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(`Database migration failed:\n${result.stdout ?? ''}\n${result.stderr ?? ''}`);
  }
  const applied = (result.stdout ?? '').match(/Applying migration/g)?.length ?? 0;
  logger.info(applied ? `Applied ${applied} database migration(s)` : 'Database schema is up to date');
}

/**
 * Takes a transaction-scoped advisory lock (one server instance at a time) without hanging.
 * On a serverless host an instance can be frozen in the middle of a transaction: its lock would
 * then stay taken, and every other instance would wait, until the database drops the connection.
 * So the transaction is ended by the database after 15 s of silence, and waiting for the lock
 * gives up after `waitMs`. Returns false when another instance still holds the lock.
 */
export async function advisoryLock(tx, key, waitMs = 10000) {
  await tx.$executeRawUnsafe(`SET LOCAL idle_in_transaction_session_timeout = '15s'`);
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '${Math.max(100, Math.round(waitMs))}ms'`);
  try {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
    return true;
  } catch (err) {
    if (/55P03|lock timeout/i.test(`${JSON.stringify(err?.meta ?? {})} ${err?.message ?? ''}`)) return false;
    throw err;
  }
}
