// Reviews, checklist templates, decision journal (FR-21 to FR-24) and the cash-flow log (FR-31).
import express from 'express';
import { savingsRate } from '../calc.js';
import { ApiError, audit, crudRouter, nowIso, requireInt, validateBody } from '../http.js';

const reviewTypes = ['monthly', 'quarterly', 'annual', 'event'];

function readReview(db, id) {
  const session = db.prepare('SELECT * FROM review_session WHERE id = ?').get(id);
  if (!session) throw new ApiError(404, 'NOT_FOUND', 'Review not found');
  return { ...session, items: db.prepare('SELECT * FROM review_item WHERE review_session_id = ? ORDER BY id').all(id) };
}

export function reviewsRouter(ctx) {
  const router = express.Router();
  const fields = {
    review_type: { type: 'enum', values: reviewTypes, required: true },
    event_name: { type: 'text', max: 80 },
    review_date: { type: 'date', required: true },
    period_label: { type: 'text', max: 20 },
    done_by: { type: 'text', max: 80 },
    notes: { type: 'text' },
    snapshot_id: { type: 'fk', table: 'snapshot' },
  };

  router.get('/', (req, res) => {
    res.json(ctx.db.prepare(`SELECT r.*,
        (SELECT COUNT(*) FROM review_item i WHERE i.review_session_id = r.id) AS total_items,
        (SELECT COUNT(*) FROM review_item i WHERE i.review_session_id = r.id AND i.is_done = 1) AS done_items
      FROM review_session r ORDER BY r.review_date DESC, r.id DESC`).all());
  });

  // FR-21: labels are copied from the templates so later template edits leave this review alone.
  router.post('/', (req, res) => {
    const { db } = ctx;
    const v = validateBody(fields, req.body ?? {}, db);
    if (v.review_type === 'event' && !v.event_name) throw new ApiError(400, 'VALIDATION', 'Choose an event', { event_name: 'Required' });
    const templates = db.prepare(`SELECT label FROM checklist_template WHERE is_active = 1 AND review_type = ?
      AND (? != 'event' OR event_name = ?) ORDER BY sort_order, id`).all(v.review_type, v.review_type, v.event_name);
    const id = db.transaction(() => {
      const rid = Number(db.prepare(`INSERT INTO review_session (review_type, event_name, review_date, period_label, done_by, notes, snapshot_id, created_at)
        VALUES (?,?,?,?,?,?,?,?)`).run(v.review_type, v.event_name, v.review_date, v.period_label, v.done_by, v.notes, v.snapshot_id, nowIso()).lastInsertRowid);
      const insert = db.prepare('INSERT INTO review_item (review_session_id, label) VALUES (?, ?)');
      for (const t of templates) insert.run(rid, t.label);
      audit(db, 'review_session', rid, 'create');
      return rid;
    })();
    res.status(201).json(readReview(db, id));
  });

  router.get('/:id', (req, res) => res.json(readReview(ctx.db, requireInt(req.params.id))));

  router.put('/:id', (req, res) => {
    const { db } = ctx;
    const id = requireInt(req.params.id);
    readReview(db, id);
    const body = req.body ?? {};
    const v = validateBody({ review_date: fields.review_date, period_label: fields.period_label, done_by: fields.done_by, notes: fields.notes, snapshot_id: fields.snapshot_id }, body, db, { partial: true });
    db.transaction(() => {
      const keys = Object.keys(v);
      if (keys.length) db.prepare(`UPDATE review_session SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => v[k]), id);
      const update = db.prepare('UPDATE review_item SET is_done = ?, comment = ? WHERE id = ? AND review_session_id = ?');
      for (const i of body.items ?? []) update.run(i.is_done ? 1 : 0, i.comment ?? null, i.id, id);
      audit(db, 'review_session', id, 'update');
    })();
    res.json(readReview(db, id));
  });

  router.delete('/:id', (req, res) => {
    const { db } = ctx;
    const id = requireInt(req.params.id);
    readReview(db, id);
    db.transaction(() => {
      db.prepare('UPDATE decision SET review_session_id = NULL WHERE review_session_id = ?').run(id);
      db.prepare('DELETE FROM review_item WHERE review_session_id = ?').run(id);
      db.prepare('DELETE FROM review_session WHERE id = ?').run(id);
      audit(db, 'review_session', id, 'delete');
    })();
    res.status(204).end();
  });
  return router;
}

export const checklistTemplatesRouter = (ctx) => crudRouter(ctx, {
  table: 'checklist_template',
  order: "CASE review_type WHEN 'monthly' THEN 1 WHEN 'quarterly' THEN 2 WHEN 'annual' THEN 3 ELSE 4 END, event_name, sort_order, id",
  fields: {
    review_type: { type: 'enum', values: reviewTypes, required: true },
    event_name: { type: 'text', max: 80 },
    label: { type: 'text', required: true, max: 200 },
    sort_order: { type: 'int', default: 0 },
    is_active: { type: 'bool', default: 1 },
  },
});

export const decisionsRouter = (ctx) => crudRouter(ctx, {
  table: 'decision',
  list: (db) => db.prepare(`SELECT d.*, g.name AS goal_name FROM decision d LEFT JOIN goal g ON g.id = d.goal_id ORDER BY d.decision_date DESC, d.id DESC`).all(),
  fields: {
    decision_date: { type: 'date', required: true },
    title: { type: 'text', required: true, max: 200 },
    rationale: { type: 'text' },
    rule_followed: { type: 'text', max: 200 },
    goal_id: { type: 'fk', table: 'goal' },
    review_session_id: { type: 'fk', table: 'review_session' },
  },
});

export function cashFlowRouter(ctx) {
  const router = express.Router();
  const read = (db, row) => {
    const incomes = db.prepare(`SELECT i.member_id, m.name AS member_name, i.income_paise FROM cash_flow_income i
      JOIN member m ON m.id = i.member_id WHERE i.month_id = ?`).all(row.id);
    const income = incomes.reduce((s, i) => s + i.income_paise, 0);
    return { ...row, incomes, income_paise: income, savings_rate: savingsRate(income, row.essential_expense_paise + row.other_expense_paise) };
  };

  router.get('/', (req, res) => {
    const { db } = ctx;
    res.json(db.prepare('SELECT * FROM cash_flow_month ORDER BY month DESC').all().map((r) => read(db, r)));
  });

  // One row per month: saving the same month again replaces it.
  router.put('/:month', (req, res) => {
    const { db } = ctx;
    const { month } = req.params;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ApiError(400, 'VALIDATION', 'Month must be YYYY-MM');
    const body = req.body ?? {};
    const v = validateBody({ essential_expense_paise: { type: 'money', default: 0 }, other_expense_paise: { type: 'money', default: 0 }, notes: { type: 'text' } }, body, db);
    const now = nowIso();
    const row = db.transaction(() => {
      db.prepare(`INSERT INTO cash_flow_month (month, essential_expense_paise, other_expense_paise, notes, created_at, updated_at) VALUES (?,?,?,?,?,?)
        ON CONFLICT (month) DO UPDATE SET essential_expense_paise = excluded.essential_expense_paise,
          other_expense_paise = excluded.other_expense_paise, notes = excluded.notes, updated_at = excluded.updated_at`)
        .run(month, v.essential_expense_paise, v.other_expense_paise, v.notes, now, now);
      const saved = db.prepare('SELECT * FROM cash_flow_month WHERE month = ?').get(month);
      db.prepare('DELETE FROM cash_flow_income WHERE month_id = ?').run(saved.id);
      const insert = db.prepare('INSERT INTO cash_flow_income (month_id, member_id, income_paise) VALUES (?,?,?)');
      for (const i of body.incomes ?? []) {
        const paise = Number(i.income_paise);
        if (!Number.isInteger(paise) || paise < 0) throw new ApiError(400, 'VALIDATION', 'Income must be zero or more');
        insert.run(saved.id, requireInt(i.member_id, 'member_id'), paise);
      }
      audit(db, 'cash_flow_month', saved.id, 'update');
      return saved;
    })();
    res.json(read(db, row));
  });

  router.delete('/:month', (req, res) => {
    ctx.db.prepare('DELETE FROM cash_flow_month WHERE month = ?').run(req.params.month);
    res.status(204).end();
  });
  return router;
}
