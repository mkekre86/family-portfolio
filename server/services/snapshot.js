// Monthly Journey snapshots (FR-14 to FR-17). One per calendar month: the current month is open and
// refreshes itself as values change; earlier months are frozen and change only when the user confirms.
import { savingsRate } from '../calc.js';
import { ApiError, audit, nowIso, todayIso } from '../http.js';
import { dashboardFor } from './dataset.js';
import { createBackup } from './backup.js';

export const monthOf = (iso) => iso.slice(0, 7);
export function monthEnd(month) {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}
export function nextMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}
/** Tests set `ctx.today` so month boundaries are predictable. */
export const todayFor = (ctx) => ctx.today?.() ?? todayIso();

const OBSERVATION_TABLES = ['bank_balance', 'cash_balance', 'holding_valuation', 'liability_balance'];

/** FR-31: income and expenses for the month containing D, when logged. */
export function monthCashFlow(db, D) {
  const month = db.prepare('SELECT * FROM cash_flow_month WHERE month = ?').get(monthOf(D));
  if (!month) return { income: null, expense: null, rate: null };
  const income = db.prepare('SELECT COALESCE(SUM(income_paise),0) AS s FROM cash_flow_income WHERE month_id = ?').get(month.id).s;
  const expense = month.essential_expense_paise + month.other_expense_paise;
  return { income, expense, rate: savingsRate(income, expense) };
}

function insertRows(db, { id, month, asOfDate, frozen, label }) {
  const d = dashboardFor(db, asOfDate);
  const s = d.summary;
  const cash = monthCashFlow(db, asOfDate);
  const snapshotId = Number(db.prepare('INSERT INTO snapshot (id, month, as_of_date, label, is_frozen, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id ?? null, month, asOfDate, label ?? null, frozen ? 1 : 0, nowIso()).lastInsertRowid);

  db.prepare(`INSERT INTO snapshot_summary (snapshot_id, bank_total_paise, investments_total_paise, liabilities_total_paise,
      gross_assets_paise, net_worth_paise, earmarked_paise, unallocated_paise, monthly_sip_paise, annual_commitments_paise,
      emergency_target_paise, emergency_earmarked_paise, term_cover_paise, health_cover_paise, equity_pct, stale_value_paise,
      monthly_income_paise, monthly_expense_paise, savings_rate, cash_in_hand_paise)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(snapshotId, s.bank_total_paise, s.investments_total_paise, s.liabilities_total_paise,
    s.gross_assets_paise, s.net_worth_paise, s.earmarked_paise, s.unallocated_paise, s.monthly_sip_paise, s.annual_commitments_paise,
    s.emergency_target_paise, s.emergency_earmarked_paise, s.term_cover_paise, s.health_cover_paise, s.equity_pct, s.stale_value_paise,
    cash.income, cash.expense, cash.rate, s.cash_in_hand_paise);

  const insertGoal = db.prepare(`INSERT INTO snapshot_goal (snapshot_id, goal_id, goal_name, tier, cost_today_paise, target_year,
      inflation_rate, expected_return, target_equity_pct, years_left, inflated_target_paise, earmarked_paise, funded_pct,
      projected_paise, gap_paise, sip_needed_paise, current_sip_paise, actual_equity_pct, status)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  for (const g of d.goals) {
    if (g.lifecycle === 'abandoned') continue;
    insertGoal.run(snapshotId, g.goal_id, g.goal_name, g.tier, g.cost_today_paise, g.target_year, g.inflation_rate, g.expected_return,
      g.target_equity_pct, g.years_left, g.inflated_target_paise, g.earmarked_paise, g.funded_pct, g.projected_paise, g.gap_paise,
      g.sip_needed_paise, g.current_sip_paise, g.actual_equity_pct, g.status);
  }

  const insertBreak = db.prepare('INSERT INTO snapshot_breakdown (snapshot_id, dimension, key, value_paise) VALUES (?,?,?,?)');
  for (const dim of ['owner', 'asset_class']) {
    for (const b of d.breakdowns[dim]) insertBreak.run(snapshotId, dim, b.key, b.value_paise);
  }
  return snapshotId;
}

/** Rewrites a month's rows under the same id, so links from reviews keep pointing at it. */
function rebuild(db, existing, { asOfDate, frozen }) {
  const linked = db.prepare('SELECT id FROM review_session WHERE snapshot_id = ?').all(existing.id).map((r) => r.id);
  db.prepare('UPDATE review_session SET snapshot_id = NULL WHERE snapshot_id = ?').run(existing.id);
  db.prepare('DELETE FROM snapshot WHERE id = ?').run(existing.id);
  insertRows(db, { id: existing.id, month: existing.month, asOfDate, frozen, label: existing.label });
  for (const reviewId of linked) db.prepare('UPDATE review_session SET snapshot_id = ? WHERE id = ?').run(existing.id, reviewId);
}

const hasAnyValues = (db) => OBSERVATION_TABLES.some((t) => db.prepare(`SELECT 1 FROM ${t} LIMIT 1`).get());

export function firstDataMonth(db) {
  const dates = OBSERVATION_TABLES.map((t) => db.prepare(`SELECT MIN(as_of_date) AS d FROM ${t}`).get().d).filter(Boolean).sort();
  return dates.length ? monthOf(dates[0]) : null;
}

/** Months that hold at least one value dated in them. A month without one carries earlier values forward. */
export function monthsWithValues(db) {
  const months = new Set();
  for (const t of OBSERVATION_TABLES) {
    for (const r of db.prepare(`SELECT DISTINCT substr(as_of_date, 1, 7) AS m FROM ${t}`).all()) months.add(r.m);
  }
  return months;
}

/**
 * Brings the Journey up to date: freezes months that have ended (at their last day), adds the months
 * since the latest snapshot, and refreshes the open month. It never touches a frozen month.
 */
export function syncMonths(ctx) {
  const { db } = ctx;
  const today = todayFor(ctx);
  const current = monthOf(today);
  db.transaction(() => {
    const snaps = db.prepare('SELECT * FROM snapshot ORDER BY month').all();
    if (!snaps.length) {
      if (hasAnyValues(db)) insertRows(db, { month: current, asOfDate: today, frozen: false });
      return;
    }
    for (const s of snaps) {
      if (!s.is_frozen && s.month < current) rebuild(db, s, { asOfDate: monthEnd(s.month), frozen: true });
    }
    const latest = snaps.at(-1).month;
    for (let m = nextMonth(latest); m < current; m = nextMonth(m)) insertRows(db, { month: m, asOfDate: monthEnd(m), frozen: true });
    const open = db.prepare('SELECT * FROM snapshot WHERE month = ?').get(current);
    if (!open && latest < current) insertRows(db, { month: current, asOfDate: today, frozen: false });
    else if (open && !open.is_frozen) rebuild(db, open, { asOfDate: today, frozen: false });
  })();
}

/** Frozen months whose values or goal splits were written after the month was frozen. */
export function outOfDateIds(db) {
  const written = new Map();
  const note = (rows) => {
    for (const r of rows) if (!written.has(r.m) || r.w > written.get(r.m)) written.set(r.m, r.w);
  };
  for (const t of OBSERVATION_TABLES) note(db.prepare(`SELECT substr(as_of_date, 1, 7) AS m, MAX(created_at) AS w FROM ${t} GROUP BY 1`).all());
  note(db.prepare('SELECT substr(effective_from, 1, 7) AS m, MAX(created_at) AS w FROM allocation GROUP BY 1').all());
  // A write dated in a month also changes every later month that carries it forward.
  const months = [...written.keys()].sort();
  const out = new Set();
  for (const s of db.prepare('SELECT id, month, created_at FROM snapshot WHERE is_frozen = 1').all()) {
    if (months.some((m) => m <= s.month && written.get(m) > s.created_at)) out.add(s.id);
  }
  return out;
}

/** Months between the first value and today that have no snapshot, for example after a backfill. */
export function missingMonths(ctx) {
  const { db } = ctx;
  const first = firstDataMonth(db);
  if (!first) return [];
  const current = monthOf(todayFor(ctx));
  const have = new Set(db.prepare('SELECT month FROM snapshot').all().map((r) => r.month));
  const out = [];
  for (let m = first; m <= current; m = nextMonth(m)) if (!have.has(m)) out.push(m);
  return out;
}

export async function fillMissingMonths(ctx) {
  const months = missingMonths(ctx);
  if (!months.length) return 0;
  if (!ctx.skipBackup) await createBackup(ctx);
  const current = monthOf(todayFor(ctx));
  ctx.db.transaction(() => {
    for (const m of months) {
      if (m === current) continue; // syncMonths creates the open month.
      const id = insertRows(ctx.db, { month: m, asOfDate: monthEnd(m), frozen: true });
      audit(ctx.db, 'snapshot', id, 'create');
    }
  })();
  syncMonths(ctx);
  return months.length;
}

/** Rebuilds a frozen month from today's data. It replaces frozen figures, so the caller must confirm. */
export async function refreshMonth(ctx, id) {
  const { db } = ctx;
  const existing = db.prepare('SELECT * FROM snapshot WHERE id = ?').get(id);
  if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Snapshot not found');
  if (!existing.is_frozen) {
    syncMonths(ctx);
    return;
  }
  await createBackup(ctx);
  db.transaction(() => {
    rebuild(db, existing, { asOfDate: monthEnd(existing.month), frozen: true });
    audit(db, 'snapshot', id, 'update');
  })();
}

export function readSnapshot(db, id) {
  const snapshot = db.prepare('SELECT * FROM snapshot WHERE id = ?').get(id);
  if (!snapshot) return null;
  const breakdowns = db.prepare('SELECT dimension, key, value_paise FROM snapshot_breakdown WHERE snapshot_id = ? ORDER BY value_paise DESC').all(id);
  return {
    snapshot,
    summary: db.prepare('SELECT * FROM snapshot_summary WHERE snapshot_id = ?').get(id),
    goals: db.prepare('SELECT * FROM snapshot_goal WHERE snapshot_id = ? ORDER BY goal_id').all(id),
    breakdowns: {
      owner: breakdowns.filter((b) => b.dimension === 'owner'),
      asset_class: breakdowns.filter((b) => b.dimension === 'asset_class'),
    },
  };
}
