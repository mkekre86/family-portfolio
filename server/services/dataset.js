// Loads everything calc.js needs for a date. All arithmetic stays in calc.js.
import { computeDashboard } from '../calc.js';
import { getSettings } from '../db.js';

function groupObservations(rows) {
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.id)) map.set(r.id, []);
    map.get(r.id).push({ as_of_date: r.as_of_date, value_paise: r.value_paise });
  }
  return map;
}

export function perYearMap(db) {
  const out = {};
  for (const r of db.prepare("SELECT value, meta FROM lookup WHERE category = 'frequency'").all()) {
    out[r.value] = r.meta ? JSON.parse(r.meta).per_year ?? 1 : 1;
  }
  return out;
}

export function loadDataset(db, D) {
  const bankObs = groupObservations(db.prepare(
    'SELECT bank_account_id AS id, as_of_date, balance_paise AS value_paise FROM bank_balance WHERE as_of_date <= ? ORDER BY bank_account_id, as_of_date',
  ).all(D));
  const holdingObs = groupObservations(db.prepare(
    'SELECT holding_id AS id, as_of_date, value_paise FROM holding_valuation WHERE as_of_date <= ? ORDER BY holding_id, as_of_date',
  ).all(D));
  const liabilityObs = groupObservations(db.prepare(
    'SELECT liability_id AS id, as_of_date, outstanding_paise AS value_paise FROM liability_balance WHERE as_of_date <= ? ORDER BY liability_id, as_of_date',
  ).all(D));
  const cashObs = groupObservations(db.prepare(
    'SELECT cash_place_id AS id, as_of_date, balance_paise AS value_paise FROM cash_balance WHERE as_of_date <= ? ORDER BY cash_place_id, as_of_date',
  ).all(D));
  const withObs = (rows, map) => rows.map((r) => ({ ...r, observations: map.get(r.id) ?? [] }));

  return {
    settings: getSettings(db),
    banks: withObs(db.prepare(`SELECT b.*, m.name AS owner_name FROM bank_account b
      JOIN member m ON m.id = b.owner_member_id WHERE b.is_active = 1`).all(), bankObs),
    // Closed and linked holdings stay in: their zero observation handles dates after closure,
    // and past dates still need their value.
    holdings: withObs(db.prepare(`SELECT h.*, m.name AS owner_name FROM holding h
      JOIN member m ON m.id = h.owner_member_id`).all(), holdingObs),
    cashPlaces: withObs(db.prepare(`SELECT c.*, m.name AS owner_name FROM cash_place c
      JOIN member m ON m.id = c.owner_member_id WHERE c.is_active = 1`).all(), cashObs),
    // Every bank account, closed ones included, so a bill's "Paid from" label (FR-19d) never goes blank.
    allBanks: db.prepare('SELECT b.*, m.name AS owner_name FROM bank_account b JOIN member m ON m.id = b.owner_member_id').all(),
    investmentAccounts: db.prepare('SELECT id, nominee_registered FROM investment_account WHERE is_active = 1').all(),
    liabilities: withObs(db.prepare('SELECT * FROM liability WHERE is_active = 1').all(), liabilityObs),
    goals: db.prepare('SELECT * FROM goal ORDER BY sort_order, id').all(),
    allocations: db.prepare('SELECT * FROM allocation').all(),
    sips: db.prepare('SELECT * FROM sip').all(),
    policies: db.prepare('SELECT * FROM insurance_policy').all(),
    commitments: db.prepare('SELECT * FROM commitment').all(),
    perYear: perYearMap(db),
    lastValueDate: ['bank_balance', 'holding_valuation', 'liability_balance', 'cash_balance']
      .map((t) => db.prepare(`SELECT MAX(as_of_date) AS d FROM ${t} WHERE as_of_date <= ?`).get(D).d).filter(Boolean).sort().at(-1) ?? null,
    lastCasImportDate: db.prepare("SELECT MAX(substr(committed_at, 1, 10)) AS d FROM import_batch WHERE status = 'committed'").get().d,
  };
}

export const dashboardFor = (db, D) => computeDashboard(loadDataset(db, D), D);
