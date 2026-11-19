// Shared API plumbing: errors, input validation, audit logging and the generic CRUD router.
import express from 'express';

export class ApiError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    Object.assign(this, { status, code, fields });
  }
}

export const nowIso = () => new Date().toISOString();
export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function requireDate(value, field = 'asOf') {
  if (!isValidDate(value)) throw new ApiError(400, 'VALIDATION', 'A valid date is required', { [field]: 'Use YYYY-MM-DD' });
  return value;
}

export const asOfParam = (req) => (req.query.asOf ? requireDate(req.query.asOf) : todayIso());

export function requireInt(value, field = 'id') {
  const n = Number(value);
  if (!Number.isInteger(n)) throw new ApiError(400, 'VALIDATION', `${field} must be a whole number`, { [field]: 'Must be a whole number' });
  return n;
}

export function audit(db, entity, entityId, action, changes = null) {
  db.prepare('INSERT INTO audit_log (at, entity, entity_id, action, changes) VALUES (?, ?, ?, ?, ?)')
    .run(nowIso(), entity, entityId, action, changes ? JSON.stringify(changes) : null);
}

const empty = (v) => v === undefined || v === null || v === '';

/** Validates one field. Returns the cleaned value, or throws a message string. */
function checkField(def, raw, db) {
  if (empty(raw)) return null;
  switch (def.type) {
    case 'text':
      if (typeof raw !== 'string') throw 'Must be text';
      if (raw.length > (def.max ?? 2000)) throw `At most ${def.max ?? 2000} characters`;
      return raw.trim();
    case 'last4': {
      const s = String(raw).trim();
      if (s.length > 4) throw 'Last 4 characters only. Never enter the full number';
      return s;
    }
    case 'money': {
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 0) throw 'Must be zero or more';
      return n;
    }
    case 'int': {
      const n = Number(raw);
      if (!Number.isInteger(n)) throw 'Must be a whole number';
      if (def.min != null && n < def.min) throw `Must be ${def.min} or more`;
      if (def.max != null && n > def.max) throw `Must be ${def.max} or less`;
      return n;
    }
    case 'rate': {
      const n = Number(raw);
      if (!(n >= 0 && n <= 0.5)) throw 'Must be between 0% and 50%';
      return n;
    }
    case 'pct': {
      const n = Number(raw);
      if (!(n >= 0 && n <= 1)) throw 'Must be between 0% and 100%';
      return n;
    }
    case 'date':
      if (!isValidDate(raw)) throw 'Enter a valid date';
      return raw;
    case 'bool':
      if (![0, 1, true, false].includes(raw)) throw 'Must be yes or no';
      return raw === true || raw === 1 ? 1 : 0;
    case 'enum':
      if (!def.values.includes(raw)) throw `Must be one of: ${def.values.join(', ')}`;
      return raw;
    case 'lookup': {
      const hit = db.prepare('SELECT 1 FROM lookup WHERE category = ? AND value = ?').get(def.category, raw);
      if (!hit) throw 'Choose a value from the list';
      return raw;
    }
    case 'fk': {
      const id = Number(raw);
      // def.table comes from route definitions in this codebase, never from a request.
      if (!Number.isInteger(id) || !db.prepare(`SELECT 1 FROM ${def.table} WHERE id = ?`).get(id)) throw 'Not found';
      return id;
    }
    default:
      throw new Error(`Unknown field type ${def.type}`);
  }
}

/** Validates a body against field defs. On partial updates only supplied fields are checked. */
export function validateBody(fields, body, db, { partial = false } = {}) {
  const out = {};
  const errors = {};
  for (const [name, def] of Object.entries(fields)) {
    if (partial && !(name in body)) continue;
    let value = body[name];
    if (empty(value) && !partial && def.default !== undefined) value = def.default;
    if (empty(value) && def.required) {
      errors[name] = 'Required';
      continue;
    }
    try {
      const cleaned = checkField(def, value, db);
      if (cleaned !== undefined) out[name] = cleaned;
    } catch (msg) {
      if (typeof msg !== 'string') throw msg;
      errors[name] = msg;
    }
  }
  if (Object.keys(errors).length) throw new ApiError(400, 'VALIDATION', 'Please correct the highlighted fields', errors);
  return out;
}

/**
 * Standard create/read/update/delete for a table.
 * cfg: { table, fields, order, list(db,req), get(db,id), validate(values,existing,db), afterSave(db,row,existing), references, deactivate }
 * `afterSave` runs inside the save's transaction; an object it returns is added to the response (for example a `notice`).
 * `references` is [{ table, column, active }] where `active` is an optional SQL filter for records
 * that block deletion (FR-6). `deactivate` is the column update used for a soft delete.
 */
export function crudRouter(ctx, cfg) {
  const router = express.Router();
  const { table, fields, order = 'id' } = cfg;
  const deactivate = cfg.deactivate ?? { is_active: 0 };
  const db = () => ctx.db;
  const find = (id) => db().prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  const present = (id) => (cfg.get ? cfg.get(db(), id) : find(id));
  const mustFind = (req) => {
    const row = find(requireInt(req.params.id));
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'Record not found');
    return row;
  };
  const columns = db().prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  const hasCreated = columns.includes('created_at');
  const hasUpdated = columns.includes('updated_at');

  router.get('/', (req, res) => {
    res.json(cfg.list ? cfg.list(db(), req) : db().prepare(`SELECT * FROM ${table} ORDER BY ${order}`).all());
  });

  router.get('/:id', (req, res) => {
    mustFind(req);
    res.json(present(Number(req.params.id)));
  });

  router.post('/', (req, res) => {
    const values = validateBody(fields, req.body ?? {}, db());
    cfg.validate?.(values, null, db());
    const now = nowIso();
    if (hasCreated) values.created_at = now;
    if (hasUpdated) values.updated_at = now;
    const keys = Object.keys(values);
    const [id, extra] = db().transaction(() => {
      const info = db().prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
        .run(...keys.map((k) => values[k]));
      const newId = Number(info.lastInsertRowid);
      audit(db(), table, newId, 'create');
      return [newId, cfg.afterSave?.(db(), find(newId), null)];
    })();
    res.status(201).json({ ...present(id), ...extra });
  });

  router.put('/:id', (req, res) => {
    const existing = mustFind(req);
    const values = validateBody(fields, req.body ?? {}, db(), { partial: true });
    cfg.validate?.(values, existing, db());
    const changes = {};
    for (const [k, v] of Object.entries(values)) if (existing[k] !== v) changes[k] = [existing[k], v];
    let extra;
    if (Object.keys(changes).length) {
      const keys = Object.keys(values);
      const sets = keys.map((k) => `${k} = ?`);
      if (hasUpdated) sets.push('updated_at = ?');
      const args = keys.map((k) => values[k]);
      if (hasUpdated) args.push(nowIso());
      db().transaction(() => {
        db().prepare(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`).run(...args, existing.id);
        audit(db(), table, existing.id, 'update', changes);
        extra = cfg.afterSave?.(db(), find(existing.id), existing);
      })();
    }
    res.json({ ...present(existing.id), ...extra });
  });

  router.delete('/:id', (req, res) => {
    const row = mustFind(req);
    const refs = cfg.references ?? [];
    const countOf = (r, onlyActive) => db().prepare(
      `SELECT COUNT(*) AS n FROM ${r.table} WHERE ${r.column} = ?${onlyActive && r.active ? ` AND ${r.active}` : ''}`,
    ).get(row.id).n;

    const blocking = refs.filter((r) => countOf(r, true) > 0).map((r) => r.label ?? r.table);
    if (blocking.length) {
      throw new ApiError(409, 'IN_USE', `Still used by: ${[...new Set(blocking)].join(', ')}. You can deactivate it instead.`);
    }
    const anyRef = refs.some((r) => countOf(r, false) > 0);
    db().transaction(() => {
      if (anyRef) {
        // Inactive records still point here, so history is preserved with a soft delete.
        const keys = Object.keys(deactivate);
        db().prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
          .run(...keys.map((k) => deactivate[k]), row.id);
        audit(db(), table, row.id, 'update', Object.fromEntries(keys.map((k) => [k, [row[k], deactivate[k]]])));
      } else {
        db().prepare(`DELETE FROM ${table} WHERE id = ?`).run(row.id);
        audit(db(), table, row.id, 'delete');
      }
    })();
    res.status(204).end();
  });

  return router;
}

/** One-line definition of a date-stamped balance history route (`GET` list). */
export function latestFirst(db, table, column, id) {
  return db.prepare(`SELECT * FROM ${table} WHERE ${column} = ? ORDER BY as_of_date DESC`).all(id);
}
