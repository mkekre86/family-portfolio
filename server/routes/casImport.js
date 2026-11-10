// CAS import API (§12.11) and the owner and ISIN mapping screens (FR-38).
import express from 'express';
import multer from 'multer';
import { ApiError, audit, crudRouter, nowIso, requireInt, validateBody } from '../http.js';
import { MAX_PDF_BYTES, approveSafe, batchDetail, decideItem, discardBatch, importPdf } from '../import/pipeline.js';
import { commitBatch } from '../import/commit.js';
import { revertBatch } from '../import/revert.js';
import { normaliseName } from '../import/common.js';

export function importRouter(ctx) {
  const router = express.Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_PDF_BYTES } });

  router.post('/cas', upload.single('file'), async (req, res) => {
    if (!req.file) throw new ApiError(400, 'VALIDATION', 'Choose a PDF statement', { file: 'Required' });
    res.status(201).json(await importPdf(ctx, { buffer: req.file.buffer, password: req.body?.password, fileName: req.file.originalname }));
  });

  router.get('/batches', (req, res) => {
    const rows = ctx.db.prepare(`SELECT id, file_name, format, statement_date, investor_summary, status, counts, created_at, committed_at, reverted_at
      FROM import_batch ORDER BY id DESC`).all();
    res.json(rows.map((r) => ({ ...r, counts: JSON.parse(r.counts ?? '{}') })));
  });
  router.get('/batches/:id', (req, res) => res.json(batchDetail(ctx.db, requireInt(req.params.id))));
  router.put('/batches/:id/items/:itemId', (req, res) => {
    res.json(decideItem(ctx, requireInt(req.params.id), requireInt(req.params.itemId), req.body ?? {}));
  });
  router.post('/batches/:id/approve-safe', (req, res) => res.json(approveSafe(ctx.db, requireInt(req.params.id))));
  router.post('/batches/:id/commit', async (req, res) => {
    res.json(await commitBatch(ctx, requireInt(req.params.id), { overrideIncomplete: Boolean(req.body?.overrideIncomplete) }));
  });
  router.delete('/batches/:id', (req, res) => {
    discardBatch(ctx.db, requireInt(req.params.id));
    res.status(204).end();
  });
  router.post('/batches/:id/revert', (req, res) => {
    revertBatch(ctx, requireInt(req.params.id));
    res.json({ ok: true });
  });
  return router;
}

export function ownerMapRouter(ctx) {
  const router = express.Router();
  const list = () => ctx.db.prepare(`SELECT o.id, o.match_type, o.match_value, o.member_id, o.note, o.created_at, m.name AS member_name, a.provider, a.account_last4
    FROM owner_map o JOIN member m ON m.id = o.member_id
    LEFT JOIN investment_account a ON o.match_type = 'account' AND a.account_hash = o.match_value ORDER BY o.id`).all()
    // FR-38: an account rule is shown by provider and last 4, never by its hash.
    .map((r) => (r.match_type === 'account' ? { ...r, match_value: null } : r));
  const fields = { member_id: { type: 'fk', table: 'member', required: true }, note: { type: 'text', max: 200 } };

  router.get('/', (req, res) => res.json(list()));
  router.post('/', (req, res) => {
    const { db } = ctx;
    const v = validateBody({ ...fields, match_type: { type: 'enum', values: ['pan', 'name'], required: true }, match_value: { type: 'text', required: true, max: 200 } }, req.body ?? {}, db);
    const value = v.match_type === 'name' ? normaliseName(v.match_value) : v.match_value;
    const info = db.prepare('INSERT INTO owner_map (match_type, match_value, member_id, note, created_at) VALUES (?,?,?,?,?)').run(v.match_type, value, v.member_id, v.note, nowIso());
    audit(db, 'owner_map', Number(info.lastInsertRowid), 'create');
    res.status(201).json(list());
  });
  router.put('/:id', (req, res) => {
    const v = validateBody(fields, req.body ?? {}, ctx.db);
    ctx.db.prepare('UPDATE owner_map SET member_id = ?, note = ? WHERE id = ?').run(v.member_id, v.note, requireInt(req.params.id));
    audit(ctx.db, 'owner_map', Number(req.params.id), 'update');
    res.json(list());
  });
  router.delete('/:id', (req, res) => {
    ctx.db.prepare('DELETE FROM owner_map WHERE id = ?').run(requireInt(req.params.id));
    audit(ctx.db, 'owner_map', Number(req.params.id), 'delete');
    res.status(204).end();
  });
  return router;
}

export const isinMapRouter = (ctx) => crudRouter(ctx, {
  table: 'isin_map',
  fields: {
    old_isin: { type: 'text', required: true, max: 12 },
    new_isin: { type: 'text', required: true, max: 12 },
    effective_date: { type: 'date', required: true },
    units_ratio: { type: 'text', max: 20 },
    reason: { type: 'text', max: 200 },
    source: { type: 'enum', values: ['user', 'import_confirmed'], default: 'user' },
  },
  validate: (values) => {
    if (values.units_ratio != null) {
      const n = Number(values.units_ratio);
      if (!(n > 0)) throw new ApiError(400, 'VALIDATION', 'Ratio must be above zero', { units_ratio: 'Must be above zero' });
      values.units_ratio = n;
    }
  },
});
