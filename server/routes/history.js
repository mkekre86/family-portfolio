// Snapshots, Journey and Compare (FR-14 to FR-17).
import express from 'express';
import { ApiError, audit, requireDate, requireInt } from '../http.js';
import { createSnapshot, readSnapshot } from '../services/snapshot.js';
import { createBackup } from '../services/backup.js';

const ON_TRACK = ['On track', 'On track with SIP'];

export function snapshotsRouter(ctx) {
  const router = express.Router();

  router.get('/', (req, res) => {
    res.json(ctx.db.prepare(`SELECT s.*, x.net_worth_paise,
        (SELECT COUNT(*) FROM snapshot_goal g WHERE g.snapshot_id = s.id AND g.status IN ('${ON_TRACK.join("','")}')) AS goals_on_track,
        (SELECT COUNT(*) FROM snapshot_goal g WHERE g.snapshot_id = s.id) AS goals_total
      FROM snapshot s JOIN snapshot_summary x ON x.snapshot_id = s.id ORDER BY s.as_of_date DESC`).all());
  });

  router.post('/', async (req, res) => {
    const { asOfDate, label, replace } = req.body ?? {};
    requireDate(asOfDate, 'asOfDate');
    const id = await createSnapshot(ctx, { asOfDate, label, replace: Boolean(replace) });
    audit(ctx.db, 'snapshot', id, 'create');
    res.status(201).json(readSnapshot(ctx.db, id));
  });

  router.get('/:id', (req, res) => {
    const snap = readSnapshot(ctx.db, requireInt(req.params.id));
    if (!snap) throw new ApiError(404, 'NOT_FOUND', 'Snapshot not found');
    res.json(snap);
  });

  // Deleting is destructive, so it takes a backup and needs an explicit `?confirm=1`.
  router.delete('/:id', async (req, res) => {
    const { db } = ctx;
    const id = requireInt(req.params.id);
    if (!db.prepare('SELECT 1 FROM snapshot WHERE id = ?').get(id)) throw new ApiError(404, 'NOT_FOUND', 'Snapshot not found');
    if (req.query.confirm !== '1') throw new ApiError(400, 'CONFIRM_REQUIRED', 'Deleting a snapshot must be confirmed');
    await createBackup(ctx);
    db.transaction(() => {
      db.prepare('UPDATE review_session SET snapshot_id = NULL WHERE snapshot_id = ?').run(id);
      db.prepare('DELETE FROM snapshot WHERE id = ?').run(id);
      audit(db, 'snapshot', id, 'delete');
    })();
    res.status(204).end();
  });
  return router;
}

export function journeyRouter(ctx) {
  const router = express.Router();
  router.get('/', (req, res) => {
    const { db } = ctx;
    const points = db.prepare(`SELECT s.id, s.as_of_date, s.label, x.* FROM snapshot s
      JOIN snapshot_summary x ON x.snapshot_id = s.id ORDER BY s.as_of_date`).all();
    const goalRows = db.prepare(`SELECT g.goal_id, g.goal_name, g.funded_pct, g.status, s.as_of_date FROM snapshot_goal g
      JOIN snapshot s ON s.id = g.snapshot_id ORDER BY s.as_of_date`).all();
    const goals = new Map();
    const onTrack = new Map();
    for (const r of goalRows) {
      if (!goals.has(r.goal_id)) goals.set(r.goal_id, { goal_id: r.goal_id, name: r.goal_name, series: {} });
      const g = goals.get(r.goal_id);
      g.name = r.goal_name; // Latest name wins for display; each row keeps its frozen copy.
      g.series[r.as_of_date] = r.funded_pct;
      if (ON_TRACK.includes(r.status)) onTrack.set(r.as_of_date, (onTrack.get(r.as_of_date) ?? 0) + 1);
    }
    const breakdownRows = db.prepare(`SELECT b.dimension, b.key, b.value_paise, s.as_of_date FROM snapshot_breakdown b
      JOIN snapshot s ON s.id = b.snapshot_id ORDER BY s.as_of_date`).all();
    const breakdowns = { owner: {}, asset_class: {} };
    for (const b of breakdownRows) (breakdowns[b.dimension][b.key] ??= {})[b.as_of_date] = b.value_paise;

    let previous = null;
    const table = points.map((p) => {
      const change = previous == null ? null : p.net_worth_paise - previous;
      const row = { id: p.id, as_of_date: p.as_of_date, label: p.label, net_worth_paise: p.net_worth_paise,
        change_paise: change, change_pct: previous ? change / previous : null, goals_on_track: onTrack.get(p.as_of_date) ?? 0 };
      previous = p.net_worth_paise;
      return row;
    });
    res.json({
      points,
      goals: [...goals.values()],
      breakdowns,
      table: table.reverse(),
      decisions: db.prepare('SELECT id, decision_date, title FROM decision ORDER BY decision_date').all(),
    });
  });
  return router;
}

const SUMMARY_METRICS = ['bank_total_paise', 'investments_total_paise', 'liabilities_total_paise', 'gross_assets_paise',
  'net_worth_paise', 'earmarked_paise', 'unallocated_paise', 'monthly_sip_paise', 'annual_commitments_paise',
  'emergency_target_paise', 'emergency_earmarked_paise', 'term_cover_paise', 'health_cover_paise', 'equity_pct', 'stale_value_paise'];
const GOAL_METRICS = ['inflated_target_paise', 'earmarked_paise', 'funded_pct', 'projected_paise', 'gap_paise', 'sip_needed_paise', 'current_sip_paise', 'actual_equity_pct'];

export function compareRouter(ctx) {
  const router = express.Router();
  router.get('/', (req, res) => {
    const a = readSnapshot(ctx.db, requireInt(req.query.a, 'a'));
    const b = readSnapshot(ctx.db, requireInt(req.query.b, 'b'));
    if (!a || !b) throw new ApiError(404, 'NOT_FOUND', 'Snapshot not found');
    const diff = (x, y, key) => (y?.[key] ?? 0) - (x?.[key] ?? 0);
    const ids = [...new Set([...a.goals, ...b.goals].map((g) => g.goal_id))];
    res.json({
      a: a.snapshot,
      b: b.snapshot,
      summary: SUMMARY_METRICS.map((metric) => ({ metric, a: a.summary[metric], b: b.summary[metric], diff: diff(a.summary, b.summary, metric) })),
      goals: ids.map((id) => {
        const ga = a.goals.find((g) => g.goal_id === id);
        const gb = b.goals.find((g) => g.goal_id === id);
        return {
          goal_id: id,
          goal_name: (gb ?? ga).goal_name,
          status_a: ga?.status ?? null,
          status_b: gb?.status ?? null,
          metrics: GOAL_METRICS.map((metric) => ({ metric, a: ga?.[metric] ?? null, b: gb?.[metric] ?? null, diff: diff(ga, gb, metric) })),
        };
      }),
    });
  });
  return router;
}
