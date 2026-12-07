// Builds the Express app. Kept apart from index.js so tests can run it against a temporary database.
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { APP_ROOT } from './config.js';
import { schemaVersion } from './db.js';
import { ApiError } from './http.js';
import * as entities from './routes/entities.js';
import { allocationsRouter, dashboardRouter, observationsRouter } from './routes/values.js';
import { compareRouter, journeyRouter, snapshotsRouter } from './routes/history.js';
import { cashFlowRouter, checklistTemplatesRouter, decisionsRouter, reviewsRouter } from './routes/process.js';
import { dataRouter, householdRouter, lookupsRouter, settingsRouter, setupRouter, toolsRouter } from './routes/system.js';
import { authRouter, originGuard, requireSession } from './routes/auth.js';
import { importRouter, isinMapRouter, ownerMapRouter } from './routes/casImport.js';
import { xlsxImportRouter } from './routes/xlsxImport.js';

const CONTENT_SECURITY = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

export function createApp(ctx) {
  ctx.sessions ??= new Set();
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({ 'Content-Security-Policy': CONTENT_SECURITY, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' });
    next();
  });
  app.use(originGuard(ctx));
  app.use(express.json({ limit: '10mb' }));

  const api = express.Router();
  api.get('/health', (req, res) => res.json({ status: 'ok', app: 'family-portfolio', version: ctx.version, schemaVersion: schemaVersion(ctx.db) }));
  api.use(requireSession(ctx));
  api.use('/auth', authRouter(ctx));
  api.use('/setup', setupRouter(ctx));
  api.use('/household', householdRouter(ctx));
  api.use('/members', entities.membersRouter(ctx));
  api.use('/bank-accounts', entities.bankAccountsRouter(ctx));
  api.use('/cash-places', entities.cashPlacesRouter(ctx));
  api.use('/investment-accounts', entities.investmentAccountsRouter(ctx));
  api.use('/holdings', entities.holdingsRouter(ctx));
  api.use('/liabilities', entities.liabilitiesRouter(ctx));
  api.use('/goals', entities.goalsRouter(ctx));
  api.use('/sips', entities.sipsRouter(ctx));
  api.use('/insurance', entities.insuranceRouter(ctx));
  api.use('/commitments', entities.commitmentsRouter(ctx));
  api.use('/observations', observationsRouter(ctx));
  api.use('/allocations', allocationsRouter(ctx));
  api.use('/dashboard', dashboardRouter(ctx));
  api.use('/snapshots', snapshotsRouter(ctx));
  api.use('/journey', journeyRouter(ctx));
  api.use('/compare', compareRouter(ctx));
  api.use('/reviews', reviewsRouter(ctx));
  api.use('/checklist-templates', checklistTemplatesRouter(ctx));
  api.use('/decisions', decisionsRouter(ctx));
  api.use('/cash-flow', cashFlowRouter(ctx));
  api.use('/settings', settingsRouter(ctx));
  api.use('/lookups', lookupsRouter(ctx));
  api.use('/tools', toolsRouter());
  api.use('/import/xlsx', xlsxImportRouter(ctx));
  api.use('/import', importRouter(ctx));
  api.use('/owner-map', ownerMapRouter(ctx));
  api.use('/isin-map', isinMapRouter(ctx));
  api.use(dataRouter(ctx));
  api.use((req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'No such endpoint' } }));
  app.use('/api', api);

  app.use(express.static(path.join(APP_ROOT, 'public')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
      const tooBig = err.code === 'LIMIT_FILE_SIZE';
      return res.status(400).json({ error: { code: tooBig ? 'FILE_TOO_LARGE' : 'BAD_UPLOAD', message: tooBig ? 'The file is too large' : 'The upload could not be read' } });
    }
    if (err instanceof ApiError) {
      return res.status(err.status).json({ error: { code: err.code, message: err.message, fields: err.fields ?? {} } });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: { code: 'BAD_JSON', message: 'Request body is not valid JSON' } });
    }
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: { code: 'DUPLICATE', message: 'A record with this name already exists' } });
    }
    console.error('Unexpected error:', err.message); // Message only: request bodies stay out of logs.
    return res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong' } });
  });

  return app;
}
