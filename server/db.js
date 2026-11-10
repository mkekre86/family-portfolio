// Database connection, pragmas and the numbered-file migration runner (NFR-14).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import { fileURLToPath } from 'node:url';

const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

function listMigrations() {
  return fs.readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d{3}_.*\.sql$/.test(f))
    .sort()
    .map((f) => ({ version: Number(f.slice(0, 3)), file: f }));
}

export function schemaVersion(db) {
  const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_version'").get();
  if (!exists) return 0;
  return db.prepare('SELECT COALESCE(MAX(version),0) AS v FROM schema_version').get().v;
}

export const latestSchemaVersion = () => Math.max(...listMigrations().map((m) => m.version));

/** Applies pending migrations in order, each in its own transaction. */
export function migrate(db, { backupDir } = {}) {
  const current = schemaVersion(db);
  const pending = listMigrations().filter((m) => m.version > current);
  if (!pending.length) return;

  // NFR-14: an existing database is copied before its schema changes.
  if (current > 0 && backupDir) {
    fs.mkdirSync(backupDir, { recursive: true });
    db.prepare('VACUUM INTO ?').run(path.join(backupDir, `pre-migration-v${current}-${Date.now()}.db`));
  }

  for (const { version, file } of pending) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    db.pragma('foreign_keys = OFF'); // Table rebuilds require this; it cannot change inside a transaction.
    try {
      db.transaction(() => {
        db.exec(sql);
        const broken = db.pragma('foreign_key_check');
        if (broken.length) throw new Error(`Migration ${file} broke ${broken.length} foreign keys`);
        db.prepare('INSERT INTO schema_version (version, applied_at) VALUES (?, ?)')
          .run(version, new Date().toISOString());
      })();
    } finally {
      db.pragma('foreign_keys = ON');
    }
  }
}

/** §12.4: per-installation salt used for every account and holding hash. */
function ensureImportSalt(db) {
  db.prepare("INSERT OR IGNORE INTO setting (key, value) VALUES ('import_salt', ?)")
    .run(crypto.randomBytes(32).toString('hex'));
}

export function openDb(file, { backupDir } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db, { backupDir });
  ensureImportSalt(db);
  return db;
}

export function closeDb(db) {
  db.pragma('wal_checkpoint(TRUNCATE)');
  db.close();
}

export function getSettings(db) {
  return Object.fromEntries(db.prepare('SELECT key, value FROM setting').all().map((r) => [r.key, r.value]));
}

export function userTables(db) {
  return db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name != 'schema_version' ORDER BY name")
    .all().map((r) => r.name);
}
