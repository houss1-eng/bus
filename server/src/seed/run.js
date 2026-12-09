/**
 * Resets the database and loads the demo data:  npm run seed
 * Refuses to run in production unless ALLOW_PRODUCTION_SEED=true.
 */
import { connectDatabase, prisma, runMigrations } from '../config/db.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { seedDatabase } from './seed.js';

if (env.isProd && process.env.ALLOW_PRODUCTION_SEED !== 'true') {
  logger.error('Refusing to wipe and seed a production database. Set ALLOW_PRODUCTION_SEED=true if you really mean it.');
  process.exit(1);
}

try {
  await connectDatabase();
  runMigrations();
  await seedDatabase({ reset: true });
  logger.info('Seed complete. Restart the API server if it is running.');
} catch (err) {
  logger.error('Seed failed:', err);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
