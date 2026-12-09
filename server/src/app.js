import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import apiRoutes from './routes/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(__dirname, '../../client/dist');

/** CSP source for the configured map tile server ({s} subdomains become a wildcard). */
function tileSource(url) {
  const host = /^https?:\/\/[^/?#]+/i.exec(url)?.[0];
  return host ? host.replace(/\{s\}/g, '*') : null;
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  if (env.forceHttps) {
    app.use((req, res, next) => {
      if (req.secure) return next();
      res.redirect(301, `https://${req.headers.host}${req.originalUrl}`);
    });
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'img-src': ["'self'", 'data:', 'blob:', ...[tileSource(env.map.tileUrl)].filter(Boolean)],
          'connect-src': ["'self'", 'ws:', 'wss:', 'https://*.googleapis.com', 'https://*.firebaseio.com'],
          'script-src': ["'self'", 'https://www.gstatic.com'],
          'style-src': ["'self'", "'unsafe-inline'"],
          'worker-src': ["'self'"],
          'upgrade-insecure-requests': env.isProd ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
      hsts: env.isProd ? undefined : false,
    }),
  );
  app.use(cors({ origin: env.clientUrls, credentials: true }));
  app.use(express.json({ limit: '2mb' }));
  if (!env.isProd) app.use(morgan('dev', { skip: (req) => req.url.includes('/location') }));

  app.use('/api', apiRoutes);
  app.use('/api', notFoundHandler);

  // Serve the built React app (single-server deployment)
  if (fs.existsSync(path.join(clientDist, 'index.html'))) {
    app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/socket.io')) return next();
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
