// Migrations that change existing data, checked against a database built up to the version before them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../server/migrations');
const files = fs.readdirSync(dir).filter((f) => /^\d{3}_.*\.sql$/.test(f)).sort();
const run = (db, file) => db.exec(fs.readFileSync(path.join(dir, file), 'utf8'));

function databaseAt(version) {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = OFF');
  for (const f of files.filter((f) => Number(f.slice(0, 3)) <= version)) run(db, f);
  const now = '2026-01-01T00:00:00Z';
  db.prepare("INSERT INTO member (id, name, kind, created_at, updated_at) VALUES (1, 'Self', 'person', ?, ?)").run(now, now);
  db.addBank = (purpose) => db.prepare(`INSERT INTO bank_account (owner_member_id, bank_name, account_type, purpose, created_at, updated_at)
    VALUES (1, 'Sample Bank', 'Savings', ?, ?, ?)`).run(purpose, now, now);
  return db;
}
const purposes = (db) => db.prepare("SELECT value, is_active FROM lookup WHERE category = 'bank_purpose' AND value IN ('Sinking Fund', 'Annual Commitments')").all();
const MIGRATION = files.find((f) => f.startsWith('009_'));

test('009 renames the Sinking Fund purpose to Annual Commitments, accounts included', () => {
  const db = databaseAt(8);
  db.addBank('Sinking Fund');
  db.addBank('Household');
  run(db, MIGRATION);
  assert.deepEqual(purposes(db), [{ value: 'Annual Commitments', is_active: 1 }]);
  assert.deepEqual(db.prepare('SELECT purpose FROM bank_account ORDER BY id').all().map((r) => r.purpose), ['Annual Commitments', 'Household']);
  assert.ok(db.prepare("SELECT 1 FROM checklist_template WHERE label = 'Monthly transfer for annual commitments done'").get());
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM checklist_template WHERE label LIKE 'Sinking%'").get().n, 0);
});

test('009 keeps a user-added Annual Commitments purpose and an edited checklist item', () => {
  const db = databaseAt(8);
  db.prepare("INSERT INTO lookup (category, value, sort_order, is_active) VALUES ('bank_purpose', 'Annual Commitments', 9, 0)").run();
  db.prepare("UPDATE checklist_template SET label = 'Moved ₹20k to the bills account' WHERE label = 'Sinking-fund transfer done'").run();
  db.addBank('Sinking Fund');
  run(db, MIGRATION);
  assert.deepEqual(purposes(db), [{ value: 'Annual Commitments', is_active: 1 }]);
  assert.equal(db.prepare('SELECT purpose FROM bank_account').get().purpose, 'Annual Commitments');
  assert.ok(db.prepare("SELECT 1 FROM checklist_template WHERE label = 'Moved ₹20k to the bills account'").get());
});

test('010 stops offering goal tiers but keeps the rows for old snapshots', () => {
  const db = databaseAt(9);
  const before = db.prepare("SELECT COUNT(*) AS n FROM lookup WHERE category = 'goal_tier'").get().n;
  run(db, files.find((f) => f.startsWith('010_')));
  const rows = db.prepare("SELECT is_active FROM lookup WHERE category = 'goal_tier'").all();
  assert.equal(rows.length, before);
  assert.ok(rows.every((r) => r.is_active === 0));
});

test('011 keeps every review item and accepts the backfill_close type', () => {
  const db = databaseAt(10);
  db.prepare(`INSERT INTO import_batch (id, file_name, file_sha256, format, statement_date, status, created_at)
    VALUES (1, 's.pdf', 'x', 'CDSL_CAS', '2026-10-31', 'staged', '2026-11-01')`).run();
  const add = (type) => db.prepare("INSERT INTO import_review_item (batch_id, item_type, proposal, reason, decision) VALUES (1, ?, '{}', 'r', 'approved')").run(type);
  add('close');
  assert.throws(() => add('backfill_close'), /CHECK/);
  run(db, files.find((f) => f.startsWith('011_')));
  assert.deepEqual(db.prepare('SELECT item_type, decision FROM import_review_item').all(), [{ item_type: 'close', decision: 'approved' }]);
  add('backfill_close');
  assert.throws(() => add('something_else'), /CHECK/);
});

test('012 keeps every allocation and lets cash places be allocated', () => {
  const db = databaseAt(11);
  db.addBank('Household');
  db.prepare("INSERT INTO goal (id, name, tier, priority, created_at, updated_at) VALUES (1, 'G', 'Short term', 'Must-have', 'x', 'x')").run();
  const add = (kind) => db.prepare("INSERT INTO allocation (asset_kind, asset_id, goal_id, pct, effective_from, created_at) VALUES (?, 1, 1, 1, '2026-01-01', 'x')").run(kind);
  add('bank_account');
  assert.throws(() => add('cash_place'), /CHECK/);
  run(db, files.find((f) => f.startsWith('012_')));
  assert.deepEqual(db.prepare('SELECT asset_kind, pct FROM allocation').all(), [{ asset_kind: 'bank_account', pct: 1 }]);
  add('cash_place');
  assert.throws(() => add('loan'), /CHECK/);
  assert.equal(db.prepare("SELECT value FROM setting WHERE key = 'cash_update_months'").get()?.value, '6');
});

test('013 keeps every bill and policy and adds an empty Paid from account', () => {
  const db = databaseAt(12);
  db.prepare("INSERT INTO commitment (item, category, amount_per_payment_paise, frequency, created_at, updated_at) VALUES ('Fees', 'School Fees', 100, 'Annual', 'x', 'x')").run();
  db.prepare("INSERT INTO insurance_policy (policy_type, annual_premium_paise, created_at, updated_at) VALUES ('Term Life', 200, 'x', 'x')").run();
  run(db, files.find((f) => f.startsWith('013_')));
  assert.deepEqual(db.prepare('SELECT item, paid_from_bank_account_id FROM commitment').all(), [{ item: 'Fees', paid_from_bank_account_id: null }]);
  assert.deepEqual(db.prepare('SELECT policy_type, paid_from_bank_account_id FROM insurance_policy').all(), [{ policy_type: 'Term Life', paid_from_bank_account_id: null }]);
});

test('014 keeps every holding, with its equity share left empty', () => {
  const db = databaseAt(13);
  db.prepare("INSERT INTO member (id, name, kind, created_at, updated_at) VALUES (901, 'Holder', 'person', 'x', 'x')").run();
  db.prepare("INSERT INTO investment_account (id, owner_member_id, account_type, provider, created_at, updated_at) VALUES (1, 901, 'NPS', 'P', 'x', 'x')").run();
  db.prepare("INSERT INTO holding (investment_account_id, owner_member_id, instrument, name, asset_class, valuation_mode, created_at, updated_at) VALUES (1, 901, 'NPS', 'NPS', 'Hybrid', 'manual', 'x', 'x')").run();
  run(db, files.find((f) => f.startsWith('014_')));
  assert.deepEqual(db.prepare('SELECT name, asset_class, equity_pct FROM holding').all(), [{ name: 'NPS', asset_class: 'Hybrid', equity_pct: null }]);
  assert.throws(() => db.prepare('UPDATE holding SET equity_pct = 1.5').run(), /CHECK/);
});
