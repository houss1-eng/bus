/**
 * Vercel Function: the whole API and the Socket.IO real-time channel (/api/*).
 * The web app itself is served as static files from client/dist (see vercel.json).
 *
 * Unlike server/src/index.js there is no listen(), no migration at startup (the build applies
 * them) and no demo data: instances are short-lived and several may run at once.
 */
import http from 'node:http';
import { createApp } from '../server/src/app.js';
import { startBackgroundJobs } from '../server/src/services/scheduler.service.js';
import { initSocket } from '../server/src/socket/index.js';
import { logger } from '../server/src/utils/logger.js';

const server = http.createServer(createApp());
initSocket(server);
// Daily trip scheduling and offline detection, for as long as this instance lives.
startBackgroundJobs().catch((err) => logger.warn(`Background jobs failed to start: ${err.message}`));

export default server;
