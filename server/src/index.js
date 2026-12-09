import http from 'node:http';
import { createApp } from './app.js';
import { connectDatabase, prisma, runMigrations } from './config/db.js';
import { env } from './config/env.js';
import { seedDatabase } from './seed/seed.js';
import { startBackgroundJobs } from './services/scheduler.service.js';
import { initSocket } from './socket/index.js';
import { logger } from './utils/logger.js';

async function main() {
  await connectDatabase();
  if (env.runMigrations) runMigrations();

  if (env.seedOnEmpty && (await prisma.user.count()) === 0) {
    logger.info('Empty database detected – loading demo data…');
    await seedDatabase();
  }

  const app = createApp();
  const server = http.createServer(app);
  initSocket(server);
  await startBackgroundJobs();

  server.listen(env.port, () => {
    logger.info(`🚌 SchoolBus Connect API listening on http://localhost:${env.port}`);
    logger.info(`Mode: ${env.isProd ? 'production' : 'development'} · Demo GPS simulation: ${env.demoMode ? 'ENABLED' : 'disabled'}`);
  });

  const shutdown = async (signal) => {
    logger.info(`${signal} received, shutting down…`);
    server.close();
    await prisma.$disconnect().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.error('Fatal startup error:', err);
  process.exit(1);
});
