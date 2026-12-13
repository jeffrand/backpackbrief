import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createAuthRouter } from './routes/auth.mjs';
import { createHouseholdRouter } from './routes/household.mjs';
import { createIngestRouter } from './routes/ingest.mjs';
import { createReviewRouter } from './routes/review.mjs';
import { createEventsRouter } from './routes/events.mjs';
import { createDispatchesRouter } from './routes/dispatches.mjs';
import { createBriefRouter } from './routes/brief.mjs';
import { createFeedsRouter } from './routes/feeds.mjs';
import { createBillingRouter } from './routes/billing.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIST_DIR = path.resolve(__dirname, '../dist/client');

const SUBPATH_PREFIXES = ['/preview/backpackbrief'];

export function createApp({ db, distDir = DEFAULT_DIST_DIR } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(
    express.json({
      limit: '6mb',
      verify: (req, _res, buf) => {
        if (req.url && req.url.includes('/api/billing/webhook')) {
          req.rawBody = buf.toString('utf8');
        }
      },
    })
  );

  // Support both stripped-prefix and unstripped-prefix reverse proxy deployments
  const configuredPrefix = process.env.APP_BASE_PATH
    ? process.env.APP_BASE_PATH.replace(/\/+$/, '')
    : null;
  const prefixes = configuredPrefix
    ? Array.from(new Set([configuredPrefix, ...SUBPATH_PREFIXES]))
    : SUBPATH_PREFIXES;

  app.use((req, _res, next) => {
    for (const prefix of prefixes) {
      if (prefix && (req.url === prefix || req.url.startsWith(`${prefix}/`) || req.url.startsWith(`${prefix}?`))) {
        req.url = req.url.slice(prefix.length) || '/';
        break;
      }
    }
    next();
  });

  // Health & API routes
  app.get('/api/health', (_req, res) => {
    const row = db.prepare('SELECT COUNT(*) AS households FROM households').get();
    res.json({
      ok: true,
      service: 'backpackbrief',
      stage: 4,
      households: row.households,
    });
  });

  app.use('/api/auth', createAuthRouter(db));
  app.use('/api/household', createHouseholdRouter(db));
  app.use('/api/ingest', createIngestRouter(db));
  app.use('/api/review', createReviewRouter(db));
  app.use('/api/events', createEventsRouter(db));
  app.use('/api/dispatches', createDispatchesRouter(db));
  app.use('/api/brief', createBriefRouter(db));
  app.use('/api/feeds', createFeedsRouter(db));
  app.use('/api/billing', createBillingRouter(db));

  // Unmatched API endpoints return JSON 404 (never HTML fallback)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Static assets (including deep-route relative ./assets/... resolution)
  const assetsDir = path.join(distDir, 'assets');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir, { index: false }));
  }

  app.get(/\/assets\/([^/?#]+)$/, (req, res, next) => {
    const fileName = path.basename(req.params[0]);
    const filePath = path.join(assetsDir, fileName);
    if (fs.existsSync(filePath)) {
      return res.sendFile(fileName, { root: assetsDir });
    }
    return next();
  });

  app.get(/\/favicon\.svg$/, (_req, res, next) => {
    const filePath = path.join(distDir, 'favicon.svg');
    if (fs.existsSync(filePath)) {
      return res.sendFile('favicon.svg', { root: distDir });
    }
    return next();
  });

  // SPA fallback for client-side routes (/, /onboarding, /household, /login, /signup, /join/:slug, etc.)
  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    const indexPath = path.join(distDir, 'index.html');
    if (fs.existsSync(indexPath)) {
      return res.sendFile('index.html', { root: distDir });
    }
    return res
      .status(503)
      .type('text/plain')
      .send('BackpackBrief frontend bundle not built yet. Run `npm run build`.');
  });

  // Error handler
  app.use((err, _req, res, _next) => {
    console.error('[backpackbrief] server error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}
