// Export and restore (FR-26, FR-27).
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { latestSchemaVersion, migrate, schemaVersion, userTables } from '../db.js';
import { ApiError, nowIso } from '../http.js';
import { buildZip } from './zip.js';
import { createBackup } from './backup.js';

const SECRET_SETTINGS = ['import_salt', 'pin_hash'];

export function exportJson(ctx) {
  const { db } = ctx;
  const tables = {};
  for (const t of userTables(db)) tables[t] = db.prepare(`SELECT * FROM ${t}`).all();
  return { meta: { app: 'family-portfolio', version: ctx.version, schemaVersion: schemaVersion(db), exportedAt: nowIso() }, tables };
}

function csvCell(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export function exportCsvZip(ctx) {
  const { db } = ctx;
  const entries = userTables(db).map((t) => {
    const cols = db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
    let rows = db.prepare(`SELECT * FROM ${t}`).all();
    if (t === 'setting') rows = rows.filter((r) => !SECRET_SETTINGS.includes(r.key));
    const lines = [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))];
    return { name: `${t}.csv`, content: `${lines.join('\r\n')}\r\n` };
  });
  return buildZip(entries);
}

/** Runs `fill` with foreign keys off, in one transaction, and verifies integrity at the end. */
function replaceAll(db, fill) {
  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      for (const t of userTables(db)) db.prepare(`DELETE FROM ${t}`).run();
      fill();
      const broken = db.pragma('foreign_key_check');
      if (broken.length) throw new ApiError(400, 'BAD_FILE', 'The file has broken references and was not restored');
    })();
  } finally {
    db.pragma('foreign_keys = ON');
  }
}

function restoreJson(ctx, payload) {
  const { db } = ctx;
  if (payload?.meta?.app !== 'family-portfolio' || typeof payload.tables !== 'object') {
    throw new ApiError(400, 'BAD_FILE', 'This is not a Family Portfolio export');
  }
  if (payload.meta.schemaVersion !== schemaVersion(db)) {
    throw new ApiError(400, 'BAD_VERSION', `This export is from schema version ${payload.meta.schemaVersion}, but the app needs version ${schemaVersion(db)}. Restore a .db backup instead.`);
  }
  const known = new Set(userTables(db));
  for (const t of Object.keys(payload.tables)) if (!known.has(t)) throw new ApiError(400, 'BAD_FILE', `Unknown table in file: ${t}`);

  replaceAll(db, () => {
    for (const [t, rows] of Object.entries(payload.tables)) {
      const cols = new Set(db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name));
      for (const row of rows) {
        const keys = Object.keys(row);
        if (!keys.every((k) => cols.has(k))) throw new ApiError(400, 'BAD_FILE', `Unknown column in table ${t}`);
        db.prepare(`INSERT INTO ${t} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => row[k]));
      }
    }
  });
}

function restoreDbFile(ctx, buffer) {
  const { db, config } = ctx;
  const tmp = path.join(config.dataDir, `restore-${Date.now()}.db`);
  fs.writeFileSync(tmp, buffer, { mode: 0o600 });
  try {
    let source;
    try {
      source = new Database(tmp);
      if (source.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('integrity');
    } catch {
      source?.close();
      throw new ApiError(400, 'BAD_FILE', 'The database file is damaged or not a database');
    }
    const version = schemaVersion(source);
    if (version === 0 || version > latestSchemaVersion()) {
      source.close();
      throw new ApiError(400, 'BAD_VERSION', 'This backup does not match this version of the app');
    }
    migrate(source); // An older backup is brought up to date in its temporary copy.
    source.close();

    db.prepare('ATTACH DATABASE ? AS restore_src').run(tmp);
    try {
      replaceAll(db, () => {
        for (const t of userTables(db)) db.prepare(`INSERT INTO main.${t} SELECT * FROM restore_src.${t}`).run();
      });
    } finally {
      db.prepare('DETACH DATABASE restore_src').run();
    }
  } finally {
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(tmp + suffix, { force: true });
  }
}

/** Validates the upload, takes a backup, then replaces every table in one transaction. */
export async function restore(ctx, buffer) {
  const isSqlite = buffer.subarray(0, 15).toString() === 'SQLite format 3';
  let payload;
  if (!isSqlite) {
    try {
      payload = JSON.parse(buffer.toString('utf8'));
    } catch {
      throw new ApiError(400, 'BAD_FILE', 'The file is not a JSON export or a .db backup');
    }
  }
  await createBackup(ctx);
  if (isSqlite) restoreDbFile(ctx, buffer);
  else restoreJson(ctx, payload);
}
