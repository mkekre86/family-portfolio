// Setup wizard, settings, lookups, export/restore, retirement helper.
import express from 'express';
import multer from 'multer';
import { HORIZONS, goalHorizon, retirementCorpus } from '../calc.js';
import { getSettings, schemaVersion } from '../db.js';
import { ApiError, audit, crudRouter, nowIso, todayIso, validateBody } from '../http.js';
import { createBackup, listBackups } from '../services/backup.js';
import { exportCsvZip, exportJson, restore } from '../services/transfer.js';

const SECRET_KEYS = ['pin_hash', 'import_salt'];
const EDITABLE_SETTINGS = {
  hybrid_equity_weight: (n) => n >= 0 && n <= 1,
  due_soon_days: (n) => Number.isInteger(n) && n >= 1 && n <= 365,
  emergency_months: (n) => n > 0 && n <= 60,
  default_inflation: (n) => n >= 0 && n <= 0.5,
  education_inflation: (n) => n >= 0 && n <= 0.5,
  backup_keep: (n) => Number.isInteger(n) && n >= 1 && n <= 500,
  cash_update_months: (n) => Number.isInteger(n) && n >= 1 && n <= 60,
};
const FIXED_ASSET_CLASSES = ['Equity', 'Hybrid', 'Cash'];
const RUPEE = 100;

export function setupRouter(ctx) {
  const router = express.Router();

  router.get('/status', (req, res) => {
    res.json({ needsSetup: !ctx.db.prepare('SELECT 1 FROM household').get(), demo: ctx.config.demo });
  });

  router.post('/', (req, res) => {
    const { db } = ctx;
    if (db.prepare('SELECT 1 FROM household').get()) throw new ApiError(409, 'ALREADY_SET_UP', 'This household is already set up');
    const { householdName, members, loadStarterGoals } = req.body ?? {};
    if (typeof householdName !== 'string' || !householdName.trim()) {
      throw new ApiError(400, 'VALIDATION', 'Household name is required', { householdName: 'Required' });
    }
    if (!Array.isArray(members) || !members.length) throw new ApiError(400, 'VALIDATION', 'Add at least one member', { members: 'Required' });
    const now = nowIso();
    db.transaction(() => {
      db.prepare('INSERT INTO household (id, name, currency, created_at) VALUES (1, ?, ?, ?)').run(householdName.trim(), 'INR', now);
      const insert = db.prepare('INSERT INTO member (name, kind, relation, is_minor, created_at, updated_at) VALUES (?,?,?,?,?,?)');
      for (const m of members) {
        const v = validateBody({
          name: { type: 'text', required: true, max: 80 },
          kind: { type: 'enum', values: ['person', 'joint', 'family'], required: true, default: 'person' },
          relation: { type: 'text', max: 40 },
          is_minor: { type: 'bool', default: 0 },
        }, m, db);
        insert.run(v.name, v.kind, v.relation, v.is_minor, now, now);
      }
      if (loadStarterGoals) insertStarterGoals(db, now);
    })();
    res.status(201).json({ ok: true });
  });
  return router;
}

/** FR-1 starter goals. Costs are placeholders for the family to edit on the Goals screen. */
export function insertStarterGoals(db, now = nowIso()) {
  const year = Number(todayIso().slice(0, 4));
  const child = db.prepare("SELECT id FROM member WHERE name = 'Child 1'").get()?.id ?? null;
  const settings = getSettings(db);
  const insert = db.prepare(`INSERT INTO goal (name, tier, priority, for_member_id, cost_mode, cost_today_paise, monthly_essential_expense_paise,
    target_year, inflation_rate, expected_return, target_equity_pct, sort_order, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const general = Number(settings.default_inflation);
  insert.run('Emergency Fund', HORIZONS.safety.label, 'Must-have', null, 'emergency_months', null, 0, null, general, 0.06, 0, 1, now, now);
  insert.run('Annual Commitments', HORIZONS.yearly.label, 'Must-have', null, 'annual_commitments', null, null, null, general, 0.06, 0, 2, now, now);
  insert.run('Child 1 Higher Education', goalHorizon({ target_year: year + 12 }, year).label, 'Must-have', child, 'manual', 2500000 * RUPEE, null, year + 12, Number(settings.education_inflation), 0.1, 0.6, 3, now, now);
  insert.run('Retirement', goalHorizon({ target_year: year + 20 }, year).label, 'Must-have', null, 'manual', 30000000 * RUPEE, null, year + 20, general, 0.1, 0.6, 4, now, now);
}

export function settingsRouter(ctx) {
  const router = express.Router();
  const publicSettings = () => {
    const s = getSettings(ctx.db);
    for (const k of SECRET_KEYS) delete s[k];
    return s;
  };
  router.get('/', (req, res) => res.json(publicSettings()));
  router.put('/', (req, res) => {
    const { db } = ctx;
    const body = req.body ?? {};
    const errors = {};
    const updates = [];
    for (const [key, raw] of Object.entries(body)) {
      const check = EDITABLE_SETTINGS[key];
      if (!check) { errors[key] = 'This setting cannot be changed here'; continue; }
      const n = Number(raw);
      if (raw === '' || !check(n)) { errors[key] = 'Value is out of range'; continue; }
      updates.push([key, String(n)]);
    }
    if (Object.keys(errors).length) throw new ApiError(400, 'VALIDATION', 'Please correct the highlighted fields', errors);
    const before = getSettings(db);
    db.transaction(() => {
      for (const [k, v] of updates) {
        db.prepare('UPDATE setting SET value = ? WHERE key = ?').run(v, k);
        if (before[k] !== v) audit(db, 'setting', null, 'update', { [k]: [before[k], v] });
      }
    })();
    res.json(publicSettings());
  });
  return router;
}

export function householdRouter(ctx) {
  const router = express.Router();
  router.get('/', (req, res) => res.json(ctx.db.prepare('SELECT * FROM household').get() ?? null));
  router.put('/', (req, res) => {
    const v = validateBody({ name: { type: 'text', required: true, max: 120 } }, req.body ?? {}, ctx.db);
    ctx.db.prepare('UPDATE household SET name = ? WHERE id = 1').run(v.name);
    audit(ctx.db, 'household', 1, 'update');
    res.json(ctx.db.prepare('SELECT * FROM household').get());
  });
  return router;
}

export function lookupsRouter(ctx) {
  const router = crudRouter(ctx, {
    table: 'lookup',
    order: 'category, sort_order, id',
    fields: {
      category: { type: 'text', required: true, max: 40 },
      value: { type: 'text', required: true, max: 80 },
      sort_order: { type: 'int', default: 0 },
      meta: { type: 'text' },
      is_active: { type: 'bool', default: 1 },
    },
    validate: (values, existing) => {
      // Calculations depend on these three asset classes by name.
      if (existing?.category === 'asset_class' && FIXED_ASSET_CLASSES.includes(existing.value)
          && (('value' in values && values.value !== existing.value) || values.is_active === 0)) {
        throw new ApiError(409, 'FIXED_VALUE', `${existing.value} is used by calculations and cannot be changed`);
      }
    },
  });
  return express.Router().use((req, res, next) => {
    if (req.method !== 'DELETE') return next();
    const row = ctx.db.prepare('SELECT * FROM lookup WHERE id = ?').get(Number(req.path.slice(1)));
    if (row?.category === 'asset_class' && FIXED_ASSET_CLASSES.includes(row.value)) {
      throw new ApiError(409, 'FIXED_VALUE', `${row.value} is used by calculations and cannot be deleted`);
    }
    return next();
  }, router);
}

export function dataRouter(ctx) {
  const router = express.Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 500 * 1024 * 1024 } });
  const download = (res, name, type) => res.set({ 'Content-Type': type, 'Content-Disposition': `attachment; filename="${name}"` });
  const stamp = () => todayIso().replaceAll('-', '');

  router.get('/export/json', (req, res) => {
    download(res, `family-portfolio-${stamp()}.json`, 'application/json').send(JSON.stringify(exportJson(ctx)));
  });
  router.get('/export/csv', (req, res) => {
    download(res, `family-portfolio-${stamp()}.zip`, 'application/zip').send(exportCsvZip(ctx));
  });
  router.get('/export/db', (req, res) => {
    download(res, `family-portfolio-${stamp()}.db`, 'application/octet-stream').send(ctx.db.serialize());
  });
  router.post('/backup', async (req, res) => res.status(201).json({ file: await createBackup(ctx) }));
  router.get('/backups', (req, res) => res.json(listBackups(ctx.config)));
  router.post('/restore', upload.single('file'), async (req, res) => {
    if (req.body?.confirm !== 'RESTORE') throw new ApiError(400, 'CONFIRM_REQUIRED', 'Type RESTORE to confirm');
    if (!req.file) throw new ApiError(400, 'VALIDATION', 'Choose a file to restore');
    await restore(ctx, req.file.buffer);
    res.json({ ok: true, schemaVersion: schemaVersion(ctx.db) });
  });
  return router;
}

export function toolsRouter() {
  const router = express.Router();
  router.post('/retirement', (req, res) => {
    const b = req.body ?? {};
    const input = {
      monthlyExpensePaise: Number(b.monthlyExpensePaise),
      yearsToRetirement: Number(b.yearsToRetirement),
      yearsInRetirement: Number(b.yearsInRetirement),
      inflation: Number(b.inflation),
      postReturn: Number(b.postReturn),
    };
    if (Object.values(input).some((v) => !Number.isFinite(v) || v < 0) || input.yearsInRetirement === 0) {
      throw new ApiError(400, 'VALIDATION', 'Enter valid numbers in every field');
    }
    res.json(retirementCorpus(input));
  });
  return router;
}
