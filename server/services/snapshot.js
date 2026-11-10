// Builds frozen snapshot rows from calc.js output (FR-14). Snapshot rows are never updated.
import { savingsRate } from '../calc.js';
import { ApiError, nowIso } from '../http.js';
import { dashboardFor } from './dataset.js';
import { createBackup } from './backup.js';

/** FR-31: income and expenses for the month containing D, when logged. */
export function monthCashFlow(db, D) {
  const month = db.prepare('SELECT * FROM cash_flow_month WHERE month = ?').get(D.slice(0, 7));
  if (!month) return { income: null, expense: null, rate: null };
  const income = db.prepare('SELECT COALESCE(SUM(income_paise),0) AS s FROM cash_flow_income WHERE month_id = ?').get(month.id).s;
  const expense = month.essential_expense_paise + month.other_expense_paise;
  return { income, expense, rate: savingsRate(income, expense) };
}

function writeSnapshot(db, asOfDate, label) {
  const d = dashboardFor(db, asOfDate);
  const s = d.summary;
  const cash = monthCashFlow(db, asOfDate);
  const id = Number(db.prepare('INSERT INTO snapshot (as_of_date, label, created_at) VALUES (?, ?, ?)')
    .run(asOfDate, label ?? null, nowIso()).lastInsertRowid);

  db.prepare(`INSERT INTO snapshot_summary (snapshot_id, bank_total_paise, investments_total_paise, liabilities_total_paise,
      gross_assets_paise, net_worth_paise, earmarked_paise, unallocated_paise, monthly_sip_paise, annual_commitments_paise,
      emergency_target_paise, emergency_earmarked_paise, term_cover_paise, health_cover_paise, equity_pct, stale_value_paise,
      monthly_income_paise, monthly_expense_paise, savings_rate)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, s.bank_total_paise, s.investments_total_paise, s.liabilities_total_paise,
    s.gross_assets_paise, s.net_worth_paise, s.earmarked_paise, s.unallocated_paise, s.monthly_sip_paise, s.annual_commitments_paise,
    s.emergency_target_paise, s.emergency_earmarked_paise, s.term_cover_paise, s.health_cover_paise, s.equity_pct, s.stale_value_paise,
    cash.income, cash.expense, cash.rate);

  const insertGoal = db.prepare(`INSERT INTO snapshot_goal (snapshot_id, goal_id, goal_name, tier, cost_today_paise, target_year,
      inflation_rate, expected_return, target_equity_pct, years_left, inflated_target_paise, earmarked_paise, funded_pct,
      projected_paise, gap_paise, sip_needed_paise, current_sip_paise, actual_equity_pct, status)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  for (const g of d.goals) {
    if (g.lifecycle === 'abandoned') continue;
    insertGoal.run(id, g.goal_id, g.goal_name, g.tier, g.cost_today_paise, g.target_year, g.inflation_rate, g.expected_return,
      g.target_equity_pct, g.years_left, g.inflated_target_paise, g.earmarked_paise, g.funded_pct, g.projected_paise, g.gap_paise,
      g.sip_needed_paise, g.current_sip_paise, g.actual_equity_pct, g.status);
  }

  const insertBreak = db.prepare('INSERT INTO snapshot_breakdown (snapshot_id, dimension, key, value_paise) VALUES (?,?,?,?)');
  for (const dim of ['owner', 'asset_class']) {
    for (const b of d.breakdowns[dim]) insertBreak.run(id, dim, b.key, b.value_paise);
  }
  return id;
}

/** Creates a snapshot. Replacing one needs `replace`, and reviews linked to it stay linked. */
export async function createSnapshot(ctx, { asOfDate, label, replace }) {
  const { db } = ctx;
  const existing = db.prepare('SELECT * FROM snapshot WHERE as_of_date = ?').get(asOfDate);
  if (existing && !replace) throw new ApiError(409, 'SNAPSHOT_EXISTS', 'A snapshot already exists for this date');
  if (!ctx.skipBackup) await createBackup(ctx);
  return db.transaction(() => {
    let linked = [];
    if (existing) {
      linked = db.prepare('SELECT id FROM review_session WHERE snapshot_id = ?').all(existing.id).map((r) => r.id);
      db.prepare('UPDATE review_session SET snapshot_id = NULL WHERE snapshot_id = ?').run(existing.id);
      db.prepare('DELETE FROM snapshot WHERE id = ?').run(existing.id);
    }
    const id = writeSnapshot(db, asOfDate, label ?? existing?.label);
    for (const reviewId of linked) db.prepare('UPDATE review_session SET snapshot_id = ? WHERE id = ?').run(id, reviewId);
    return id;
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
