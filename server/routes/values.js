// Update Values grid and bulk save (FR-7, FR-8), allocations (FR-11, FR-12), dashboard.
import express from 'express';
import { addDays, allocationsInForce, cashUpdateDue } from '../calc.js';
import { getSettings } from '../db.js';
import { ApiError, asOfParam, audit, nowIso, requireDate, requireInt, todayIso } from '../http.js';
import { bankLabel } from '../labels.js';
import { dashboardFor } from '../services/dataset.js';
import { saveBankBalance, saveCashBalance, saveLiabilityBalance, saveValuation } from '../services/observations.js';

const PCT_EPSILON = 1e-9;

export function observationsRouter(ctx) {
  const router = express.Router();

  router.get('/grid', (req, res) => {
    const D = asOfParam(req);
    const { db } = ctx;
    const bank = db.prepare(`SELECT b.id, m.name AS owner, b.bank_name, b.account_type, b.purpose, b.account_last4,
        o.balance_paise AS last_paise, o.as_of_date AS last_date
      FROM bank_account b JOIN member m ON m.id = b.owner_member_id
      LEFT JOIN bank_balance o ON o.id = (SELECT id FROM bank_balance WHERE bank_account_id = b.id AND as_of_date <= ? ORDER BY as_of_date DESC LIMIT 1)
      WHERE b.is_active = 1 ORDER BY m.id, b.bank_name COLLATE NOCASE, b.id`).all(D)
      .map(({ bank_name, account_type, purpose, account_last4, ...b }) => ({ ...b, name: bankLabel({ bank_name, account_type, purpose, account_last4 }, { withOwner: false }) }));
    const holdings = db.prepare(`SELECT h.id, m.name AS owner, h.name, h.valuation_mode, o.units AS last_units, o.price AS last_price,
        o.value_paise AS last_paise, o.as_of_date AS last_date
      FROM holding h JOIN member m ON m.id = h.owner_member_id
      LEFT JOIN holding_valuation o ON o.id = (SELECT id FROM holding_valuation WHERE holding_id = h.id AND as_of_date <= ? ORDER BY as_of_date DESC LIMIT 1)
      WHERE h.status = 'active' ORDER BY m.id, h.id`).all(D);
    const cash = db.prepare(`SELECT c.id, m.name AS owner, c.location AS name, o.balance_paise AS last_paise, o.as_of_date AS last_date
      FROM cash_place c JOIN member m ON m.id = c.owner_member_id
      LEFT JOIN cash_balance o ON o.id = (SELECT id FROM cash_balance WHERE cash_place_id = c.id AND as_of_date <= ? ORDER BY as_of_date DESC LIMIT 1)
      WHERE c.is_active = 1 ORDER BY m.id, c.location COLLATE NOCASE, c.id`).all(D);
    const cashMonths = Number(getSettings(db).cash_update_months) || 6;
    for (const c of cash) c.due = cashUpdateDue(c.last_date, D, cashMonths); // FR-40a
    const liabilities = db.prepare(`SELECT l.id, m.name AS owner, l.liability_type || COALESCE(' - ' || l.lender, '') AS name,
        o.outstanding_paise AS last_paise, o.as_of_date AS last_date
      FROM liability l JOIN member m ON m.id = l.owner_member_id
      LEFT JOIN liability_balance o ON o.id = (SELECT id FROM liability_balance WHERE liability_id = l.id AND as_of_date <= ? ORDER BY as_of_date DESC LIMIT 1)
      WHERE l.is_active = 1 ORDER BY m.id, l.id`).all(D);
    res.json({ asOf: D, bank, cash, holdings, liabilities });
  });

  // FR-8: every changed row in one transaction, so a bad row saves nothing.
  router.post('/bulk', (req, res) => {
    const { db } = ctx;
    const { asOfDate, bank = [], cash = [], holdings = [], liabilities = [] } = req.body ?? {};
    requireDate(asOfDate, 'asOfDate');
    const money = (v, name) => {
      if (!Number.isInteger(v) || v < 0) throw new ApiError(400, 'VALIDATION', `${name}: amount must be zero or more`);
      return v;
    };
    const need = (table, id) => {
      const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
      if (!row) throw new ApiError(404, 'NOT_FOUND', `Record ${id} not found`);
      return row;
    };
    db.transaction(() => {
      for (const r of bank) { need('bank_account', r.id); saveBankBalance(db, r.id, asOfDate, money(r.balance, 'Bank balance')); }
      for (const r of cash) { need('cash_place', r.id); saveCashBalance(db, r.id, asOfDate, money(r.balance, 'Cash in hand')); }
      for (const r of holdings) saveValuation(db, need('holding', r.id), asOfDate, r);
      for (const r of liabilities) { need('liability', r.id); saveLiabilityBalance(db, r.id, asOfDate, money(r.outstanding, 'Outstanding')); }
    })();
    res.json({ saved: { bank: bank.length, cash: cash.length, holdings: holdings.length, liabilities: liabilities.length } });
  });

  return router;
}

/** Rows for the Allocations screen: every active asset with its value and goal chips. */
function allocationList(db, D) {
  const dash = dashboardFor(db, D);
  const goals = new Map(db.prepare('SELECT id, name FROM goal').all().map((g) => [g.id, g.name]));
  const banks = db.prepare(`SELECT b.*, m.name AS owner FROM bank_account b JOIN member m ON m.id = b.owner_member_id
    WHERE b.is_active = 1 ORDER BY m.id, b.bank_name COLLATE NOCASE, b.id`).all()
    .map((b) => ({ id: b.id, owner: b.owner, name: bankLabel(b, { withOwner: false }) }));
  const holdings = db.prepare(`SELECT h.id, m.name AS owner, h.name FROM holding h JOIN member m ON m.id = h.owner_member_id WHERE h.status = 'active'`).all();
  const cash = db.prepare(`SELECT c.id, m.name AS owner, 'Cash - ' || c.location AS name FROM cash_place c JOIN member m ON m.id = c.owner_member_id
    WHERE c.is_active = 1 ORDER BY m.id, c.location COLLATE NOCASE, c.id`).all();
  const byKey = new Map(dash.assets.map((a) => [`${a.kind}:${a.id}`, a]));
  const build = (kind, row) => {
    const a = byKey.get(`${kind}:${row.id}`);
    const splits = a.splits.map((s) => ({ ...s, goal_name: goals.get(s.goal_id) }));
    return { asset_kind: kind, asset_id: row.id, owner: row.owner, name: row.name, value_paise: a.value, splits,
      unallocated_pct: Math.max(0, 1 - splits.reduce((sum, s) => sum + s.pct, 0)) };
  };
  return [...banks.map((b) => build('bank_account', b)), ...cash.map((c) => build('cash_place', c)), ...holdings.map((h) => build('holding', h))];
}

/** Ends the rows in force and inserts the new split. Past rows are never edited (§5.5). */
export function replaceSplits(db, kind, assetId, effectiveFrom, splits) {
  const rows = db.prepare('SELECT * FROM allocation WHERE asset_kind = ? AND asset_id = ?').all(kind, assetId);
  const before = addDays(effectiveFrom, -1);
  for (const r of rows) {
    if (r.effective_from >= effectiveFrom) {
      // Never took effect by this date, so there is no history to keep.
      db.prepare('DELETE FROM allocation WHERE id = ?').run(r.id);
    } else if (r.effective_to == null || r.effective_to >= effectiveFrom) {
      db.prepare('UPDATE allocation SET effective_to = ? WHERE id = ?').run(before, r.id);
    }
  }
  const insert = db.prepare('INSERT INTO allocation (asset_kind, asset_id, goal_id, pct, effective_from, effective_to, created_at) VALUES (?,?,?,?,?,NULL,?)');
  for (const s of splits) insert.run(kind, assetId, s.goalId, s.pct, effectiveFrom, nowIso());
}

/** Bank purposes that name a goal type: such an account almost always belongs wholly to that goal. */
export const PURPOSE_GOAL_MODE = { Emergency: 'emergency_months', 'Annual Commitments': 'annual_commitments' };

/**
 * FR-11a: when a bank account is saved with a purpose from PURPOSE_GOAL_MODE (new, or its purpose just changed to it)
 * and nothing is allocated from it today, allocate 100% to the first active goal of that type. It starts on the
 * account's earliest balance date if it never had an allocation, otherwise today. Anything already allocated is left alone. Returns a notice, or nothing.
 */
export function autoAllocateByPurpose(db, account, existing, today = todayIso()) {
  const mode = PURPOSE_GOAL_MODE[account.purpose];
  if (!mode || !account.is_active || (existing && existing.purpose === account.purpose)) return undefined;
  const rows = db.prepare("SELECT * FROM allocation WHERE asset_kind = 'bank_account' AND asset_id = ?").all(account.id);
  if (allocationsInForce(rows, today).length) return undefined;
  const goal = db.prepare("SELECT id, name FROM goal WHERE cost_mode = ? AND status = 'active' ORDER BY sort_order, id LIMIT 1").get(mode);
  if (!goal) return undefined;
  const first = db.prepare('SELECT MIN(as_of_date) AS d FROM bank_balance WHERE bank_account_id = ?').get(account.id).d;
  // Back-dating is safe only for an account that never had an allocation: past splits are never rewritten.
  const from = !rows.length && first && first < today ? first : today;
  saveSplits(db, 'bank_account', account.id, from, [{ goalId: goal.id, pct: 1 }]);
  return { notice: `Saved. Allocated 100% to ${goal.name}`, auto_allocated_goal_id: goal.id };
}

const ASSET_KINDS = ['bank_account', 'holding', 'cash_place']; // Each is also its table's name.

function needAsset(db, assetKind, rawId) {
  const assetId = requireInt(rawId);
  if (!ASSET_KINDS.includes(assetKind)) throw new ApiError(400, 'VALIDATION', 'Unknown asset kind');
  if (!db.prepare(`SELECT 1 FROM ${assetKind} WHERE id = ?`).get(assetId)) throw new ApiError(404, 'NOT_FOUND', 'Asset not found');
  return assetId;
}

/** FR-11: each goal once, each share above 0% and the total at most 100%. */
function checkSplits(db, splits) {
  if (!Array.isArray(splits)) throw new ApiError(400, 'VALIDATION', 'splits must be a list');
  const seen = new Set();
  for (const s of splits) {
    if (!(s.pct > 0 && s.pct <= 1)) throw new ApiError(400, 'VALIDATION', 'Each percentage must be above 0% and at most 100%', { pct: 'Out of range' });
    if (seen.has(s.goalId)) throw new ApiError(400, 'VALIDATION', 'A goal can appear only once');
    seen.add(s.goalId);
    if (!db.prepare('SELECT 1 FROM goal WHERE id = ?').get(s.goalId)) throw new ApiError(404, 'NOT_FOUND', 'Goal not found');
  }
  const total = splits.reduce((sum, s) => sum + s.pct, 0);
  if (total > 1 + PCT_EPSILON) throw new ApiError(409, 'OVER_ALLOCATED', `Allocations add up to ${(total * 100).toFixed(1)}%. The maximum is 100%.`);
  return splits;
}

function saveSplits(db, assetKind, assetId, effectiveFrom, splits) {
  replaceSplits(db, assetKind, assetId, effectiveFrom, splits);
  audit(db, 'allocation', assetId, 'update', { kind: [null, assetKind], effectiveFrom: [null, effectiveFrom], splits: [null, splits] });
}

export function allocationsRouter(ctx) {
  const router = express.Router();
  router.get('/', (req, res) => res.json({ asOf: asOfParam(req), assets: allocationList(ctx.db, asOfParam(req)) }));

  // One split applied to several assets, all or nothing. Each asset's old split ends the day before.
  router.put('/bulk', (req, res) => {
    const { db } = ctx;
    const effectiveFrom = requireDate(req.body?.effectiveFrom, 'effectiveFrom');
    const assets = req.body?.assets;
    if (!Array.isArray(assets) || !assets.length) throw new ApiError(400, 'VALIDATION', 'Select at least one asset');
    const targets = assets.map((a) => ({ kind: a?.kind, id: needAsset(db, a?.kind, a?.id) }));
    if (new Set(targets.map((t) => `${t.kind}:${t.id}`)).size !== targets.length) throw new ApiError(400, 'VALIDATION', 'An asset can appear only once');
    const splits = checkSplits(db, req.body?.splits);
    db.transaction(() => {
      for (const t of targets) saveSplits(db, t.kind, t.id, effectiveFrom, splits);
    })();
    res.json({ updated: targets.length });
  });

  router.put('/:assetKind/:assetId', (req, res) => {
    const { db } = ctx;
    const { assetKind } = req.params;
    const assetId = needAsset(db, assetKind, req.params.assetId);
    const effectiveFrom = requireDate(req.body?.effectiveFrom, 'effectiveFrom');
    const splits = checkSplits(db, req.body?.splits);
    db.transaction(() => saveSplits(db, assetKind, assetId, effectiveFrom, splits))();
    const inForce = allocationsInForce(db.prepare('SELECT * FROM allocation WHERE asset_kind = ? AND asset_id = ?').all(assetKind, assetId), effectiveFrom);
    res.json({ splits: inForce });
  });
  return router;
}

export function dashboardRouter(ctx) {
  const router = express.Router();
  router.get('/', (req, res) => res.json(dashboardFor(ctx.db, asOfParam(req))));
  return router;
}
