// Field definitions and CRUD routers for the record-keeping tables (FR-3 to FR-6).
import express from 'express';
import { ApiError, asOfParam, crudRouter, latestFirst, requireDate, requireInt, todayIso } from '../http.js';
import { closeHolding, saveBankBalance, saveCashBalance, saveLiabilityBalance, saveValuation } from '../services/observations.js';
import { getSettings } from '../db.js';
import { bankLabel } from '../labels.js';
import { autoAllocateByPurpose } from './values.js';
import { SIP_PER_YEAR, SIP_TYPES, annualCommitmentsBreakdown, equityShareOf, goalHorizon, needsEquityShare, sipMonthlyEquivalent, yearOf } from '../calc.js';
import { dashboardFor, perYearMap } from '../services/dataset.js';

const member = (extra = {}) => ({ type: 'fk', table: 'member', ...extra });
const notes = { type: 'text' };
const active = { type: 'bool' };
const money = { type: 'money' };

function needRow(db, table, id) {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(requireInt(id));
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Record not found');
  return row;
}

function requireMoney(v, field) {
  if (!Number.isInteger(v) || v < 0) throw new ApiError(400, 'VALIDATION', 'Amount must be zero or more', { [field]: 'Must be zero or more' });
  return v;
}

export function membersRouter(ctx) {
  return crudRouter(ctx, {
    table: 'member',
    fields: {
      name: { type: 'text', required: true, max: 80 },
      kind: { type: 'enum', values: ['person', 'joint', 'family'], required: true, default: 'person' },
      relation: { type: 'text', max: 40 },
      is_minor: { type: 'bool', default: 0 },
      guardian_member_id: member(),
      is_active: { ...active, default: 1 },
    },
    references: [
      { table: 'bank_account', column: 'owner_member_id', active: 'is_active = 1', label: 'bank accounts' },
      { table: 'cash_place', column: 'owner_member_id', active: 'is_active = 1', label: 'cash in hand' },
      { table: 'investment_account', column: 'owner_member_id', active: 'is_active = 1', label: 'investment accounts' },
      { table: 'holding', column: 'owner_member_id', active: "status = 'active'", label: 'holdings' },
      { table: 'sip', column: 'owner_member_id', active: 'is_active = 1', label: 'SIPs' },
      { table: 'liability', column: 'owner_member_id', active: 'is_active = 1', label: 'liabilities' },
      { table: 'goal', column: 'for_member_id', active: "status = 'active'", label: 'goals' },
      { table: 'insurance_policy', column: 'policyholder_member_id', active: 'is_active = 1', label: 'insurance' },
      { table: 'insurance_policy', column: 'premium_payer_member_id', active: 'is_active = 1', label: 'insurance' },
      { table: 'commitment', column: 'for_member_id', active: 'is_active = 1', label: 'commitments' },
      { table: 'commitment', column: 'payer_member_id', active: 'is_active = 1', label: 'commitments' },
      { table: 'member', column: 'guardian_member_id', active: 'is_active = 1', label: 'guardian of another member' },
      { table: 'investment_account', column: 'guardian_member_id', active: 'is_active = 1', label: 'guardian of an investment account' },
      { table: 'owner_map', column: 'member_id', label: 'statement owner mappings' },
    ],
  });
}

export function bankAccountsRouter(ctx) {
  const router = crudRouter(ctx, {
    table: 'bank_account',
    list: (db) => db.prepare(`SELECT b.*, m.name AS owner_name,
        (SELECT balance_paise FROM bank_balance x WHERE x.bank_account_id = b.id ORDER BY as_of_date DESC LIMIT 1) AS latest_paise,
        (SELECT MAX(as_of_date) FROM bank_balance x WHERE x.bank_account_id = b.id) AS latest_date
      FROM bank_account b JOIN member m ON m.id = b.owner_member_id ORDER BY m.id, b.bank_name COLLATE NOCASE, b.id`).all()
      .map((b) => ({ ...b, label: bankLabel(b) })),
    fields: {
      owner_member_id: member({ required: true }),
      bank_name: { type: 'text', required: true, max: 80 },
      account_type: { type: 'lookup', category: 'bank_account_type', required: true },
      account_last4: { type: 'last4' },
      purpose: { type: 'lookup', category: 'bank_purpose', required: true },
      nominee_registered: { type: 'bool' },
      nominee_name: { type: 'text', max: 80 },
      maturity_date: { type: 'date' },
      notes,
      is_active: { ...active, default: 1 },
    },
    references: [
      { table: 'sip', column: 'debit_bank_account_id', active: 'is_active = 1', label: 'SIPs' },
      { table: 'commitment', column: 'paid_from_bank_account_id', active: 'is_active = 1', label: 'annual commitments' },
      { table: 'insurance_policy', column: 'paid_from_bank_account_id', active: 'is_active = 1', label: 'insurance' },
    ],
    afterSave: (db, row, existing) => autoAllocateByPurpose(db, row, existing),
  });
  router.get('/:id/balances', (req, res) => res.json(latestFirst(ctx.db, 'bank_balance', 'bank_account_id', requireInt(req.params.id))));
  router.post('/:id/balances', (req, res) => {
    const row = needRow(ctx.db, 'bank_account', req.params.id);
    const { asOfDate, balance } = req.body ?? {};
    requireDate(asOfDate, 'asOfDate');
    requireMoney(balance, 'balance');
    ctx.db.transaction(() => saveBankBalance(ctx.db, row.id, asOfDate, balance))();
    res.status(201).json({ ok: true });
  });
  return router;
}

/** FR-3a: cash kept outside banks, one row per place, with dated balances like a bank account. */
export function cashPlacesRouter(ctx) {
  const router = crudRouter(ctx, {
    table: 'cash_place',
    list: (db) => db.prepare(`SELECT c.*, m.name AS owner_name,
        (SELECT balance_paise FROM cash_balance x WHERE x.cash_place_id = c.id ORDER BY as_of_date DESC LIMIT 1) AS latest_paise,
        (SELECT MAX(as_of_date) FROM cash_balance x WHERE x.cash_place_id = c.id) AS latest_date
      FROM cash_place c JOIN member m ON m.id = c.owner_member_id ORDER BY m.id, c.location COLLATE NOCASE, c.id`).all(),
    fields: {
      owner_member_id: member({ required: true }),
      location: { type: 'text', required: true, max: 80 },
      notes,
      is_active: { ...active, default: 1 },
    },
  });
  router.get('/:id/balances', (req, res) => res.json(latestFirst(ctx.db, 'cash_balance', 'cash_place_id', requireInt(req.params.id))));
  router.post('/:id/balances', (req, res) => {
    const row = needRow(ctx.db, 'cash_place', req.params.id);
    const { asOfDate, balance } = req.body ?? {};
    requireDate(asOfDate, 'asOfDate');
    requireMoney(balance, 'balance');
    ctx.db.transaction(() => saveCashBalance(ctx.db, row.id, asOfDate, balance))();
    res.status(201).json({ ok: true });
  });
  return router;
}

export function investmentAccountsRouter(ctx) {
  const label = "m.name || ' | ' || a.provider || ' | ' || a.account_type";
  return crudRouter(ctx, {
    table: 'investment_account',
    list: (db) => db.prepare(`SELECT a.*, m.name AS owner_name, ${label} AS label
      FROM investment_account a JOIN member m ON m.id = a.owner_member_id ORDER BY m.id, a.id`).all(),
    fields: {
      owner_member_id: member({ required: true }),
      account_type: { type: 'lookup', category: 'inv_account_type', required: true },
      provider: { type: 'text', required: true, max: 80 },
      account_last4: { type: 'last4' },
      is_minor_account: { type: 'bool', default: 0 },
      guardian_member_id: member(),
      nominee_registered: { type: 'bool' },
      statement_source: { type: 'text', max: 80 },
      notes,
      is_active: { ...active, default: 1 },
    },
    references: [
      { table: 'holding', column: 'investment_account_id', active: "status = 'active'", label: 'holdings' },
      { table: 'sip', column: 'investment_account_id', active: 'is_active = 1', label: 'SIPs' },
    ],
  });
}

export function holdingsRouter(ctx) {
  const db = () => ctx.db;
  const router = crudRouter(ctx, {
    table: 'holding',
    list: (database) => database.prepare(`SELECT h.*, m.name AS owner_name,
        ma.name || ' | ' || a.provider || ' | ' || a.account_type AS account_label,
        s.name AS successor_name,
        (SELECT value_paise FROM holding_valuation v WHERE v.holding_id = h.id ORDER BY as_of_date DESC LIMIT 1) AS latest_paise,
        (SELECT MAX(as_of_date) FROM holding_valuation v WHERE v.holding_id = h.id) AS latest_date
      FROM holding h JOIN member m ON m.id = h.owner_member_id
      JOIN investment_account a ON a.id = h.investment_account_id
      JOIN member ma ON ma.id = a.owner_member_id
      LEFT JOIN holding s ON s.id = h.successor_holding_id ORDER BY m.id, h.id`).all()
      .map((r) => ({ ...r, equity_share: equityShareOf(r, Number(getSettings(database).hybrid_equity_weight)), equity_share_assumed: needsEquityShare(r) })),
    fields: {
      investment_account_id: { type: 'fk', table: 'investment_account', required: true },
      owner_member_id: member(),
      instrument: { type: 'lookup', category: 'instrument', required: true },
      name: { type: 'text', required: true, max: 160 },
      isin: { type: 'text', max: 20 },
      folio_last4: { type: 'last4' },
      asset_class: { type: 'lookup', category: 'asset_class', required: true },
      equity_pct: { type: 'pct' },
      liquidity: { type: 'lookup', category: 'liquidity' },
      maturity_date: { type: 'date' },
      valuation_mode: { type: 'enum', values: ['units_price', 'manual'], required: true, default: 'manual' },
      notes,
    },
    validate: (values, existing, database) => {
      // A holding belongs to its account's owner unless the form says otherwise (§5.4).
      if (!existing && values.owner_member_id == null) {
        values.owner_member_id = database.prepare('SELECT owner_member_id AS o FROM investment_account WHERE id = ?')
          .get(values.investment_account_id).o;
      }
    },
    deactivate: { status: 'closed' },
    references: [
      { table: 'holding_valuation', column: 'holding_id', label: 'valuation history (close it instead)' },
      { table: 'sip', column: 'holding_id', active: 'is_active = 1', label: 'SIPs' },
    ],
  });
  router.get('/:id/valuations', (req, res) => res.json(latestFirst(db(), 'holding_valuation', 'holding_id', requireInt(req.params.id))));
  router.post('/:id/valuations', (req, res) => {
    const row = needRow(db(), 'holding', req.params.id);
    const { asOfDate, units, price, value } = req.body ?? {};
    requireDate(asOfDate, 'asOfDate');
    const v = db().transaction(() => saveValuation(db(), row, asOfDate, { units, price, value }))();
    res.status(201).json(v);
  });
  router.post('/:id/close', (req, res) => {
    const row = needRow(db(), 'holding', req.params.id);
    const closedDate = requireDate(req.body?.closedDate, 'closedDate');
    if (row.status !== 'active') throw new ApiError(409, 'NOT_ACTIVE', 'This holding is already closed');
    db().transaction(() => closeHolding(db(), row, closedDate))();
    res.json(needRow(db(), 'holding', row.id));
  });
  return router;
}

export function liabilitiesRouter(ctx) {
  const router = crudRouter(ctx, {
    table: 'liability',
    list: (db) => db.prepare(`SELECT l.*, m.name AS owner_name,
        (SELECT outstanding_paise FROM liability_balance x WHERE x.liability_id = l.id ORDER BY as_of_date DESC LIMIT 1) AS latest_paise,
        (SELECT MAX(as_of_date) FROM liability_balance x WHERE x.liability_id = l.id) AS latest_date
      FROM liability l JOIN member m ON m.id = l.owner_member_id ORDER BY m.id, l.id`).all(),
    fields: {
      owner_member_id: member({ required: true }),
      liability_type: { type: 'lookup', category: 'liability_type', required: true },
      lender: { type: 'text', max: 80 },
      account_last4: { type: 'last4' },
      sanctioned_paise: money,
      interest_rate: { type: 'rate' },
      emi_paise: money,
      start_date: { type: 'date' },
      end_date: { type: 'date' },
      notes,
      is_active: { ...active, default: 1 },
    },
    references: [{ table: 'liability_balance', column: 'liability_id', label: 'balance history' }],
  });
  router.get('/:id/balances', (req, res) => res.json(latestFirst(ctx.db, 'liability_balance', 'liability_id', requireInt(req.params.id))));
  router.post('/:id/balances', (req, res) => {
    const row = needRow(ctx.db, 'liability', req.params.id);
    const { asOfDate, outstanding } = req.body ?? {};
    requireDate(asOfDate, 'asOfDate');
    requireMoney(outstanding, 'outstanding');
    ctx.db.transaction(() => saveLiabilityBalance(ctx.db, row.id, asOfDate, outstanding))();
    res.status(201).json({ ok: true });
  });
  return router;
}

export function goalsRouter(ctx) {
  const router = express.Router();
  // The horizon for a goal being typed into the form, and the defaults suggested for it (§6.3b).
  router.get('/horizon', (req, res) => {
    const targetYear = req.query.target_year ? requireInt(req.query.target_year) : null;
    res.json(goalHorizon({ cost_mode: req.query.cost_mode ?? 'manual', target_year: targetYear }, yearOf(todayIso())));
  });
  router.use(crudRouter(ctx, {
    table: 'goal',
    order: 'sort_order, id',
    // The tier column holds the horizon worked out from the goal itself; a tier sent by a client is ignored.
    validate: (values, existing) => {
      values.tier = goalHorizon({ ...existing, ...values }, yearOf(todayIso())).label;
    },
    fields: {
      name: { type: 'text', required: true, max: 120 },
      priority: { type: 'lookup', category: 'goal_priority', required: true },
      for_member_id: member(),
      cost_mode: { type: 'enum', values: ['manual', 'annual_commitments', 'emergency_months'], default: 'manual' },
      cost_today_paise: money,
      monthly_essential_expense_paise: money,
      target_year: { type: 'int', min: 1990, max: 2125 },
      inflation_rate: { type: 'rate', default: 0.06 },
      expected_return: { type: 'rate', default: 0.1 },
      target_equity_pct: { type: 'pct' },
      status: { type: 'enum', values: ['active', 'achieved', 'abandoned'], default: 'active' },
      sort_order: { type: 'int', default: 0 },
      notes,
    },
    deactivate: { status: 'abandoned' },
    references: [
      { table: 'allocation', column: 'goal_id', active: 'effective_to IS NULL', label: 'allocations' },
      { table: 'sip', column: 'goal_id', active: 'is_active = 1', label: 'SIPs' },
      { table: 'decision', column: 'goal_id', label: 'decisions' },
    ],
  }));
  return router;
}

export function sipsRouter(ctx) {
  return crudRouter(ctx, {
    table: 'sip',
    // The debit account is shown by its full label (owner included), so the list needs no separate owner column.
    list: (db) => db.prepare(`SELECT s.*, m.name AS owner_name, g.name AS goal_name,
        b.bank_name, b.account_type, b.purpose, b.account_last4, b.is_active AS debit_is_active, bm.name AS debit_owner_name
      FROM sip s JOIN member m ON m.id = s.owner_member_id LEFT JOIN goal g ON g.id = s.goal_id
      LEFT JOIN bank_account b ON b.id = s.debit_bank_account_id LEFT JOIN member bm ON bm.id = b.owner_member_id
      ORDER BY m.id, s.id`).all()
      .map(({ bank_name, account_type, purpose, account_last4, debit_owner_name, debit_is_active, ...r }) => ({ ...r,
        debit_account_label: r.debit_bank_account_id
          ? bankLabel({ owner_name: debit_owner_name, bank_name, account_type, purpose, account_last4 }) + (debit_is_active ? '' : ' (inactive)')
          : null })),
    fields: {
      owner_member_id: member({ required: true }),
      scheme_name: { type: 'text', required: true, max: 160 },
      holding_id: { type: 'fk', table: 'holding' },
      investment_account_id: { type: 'fk', table: 'investment_account' },
      sip_type: { type: 'enum', values: SIP_TYPES, default: 'Mutual Fund' },
      frequency: { type: 'enum', values: Object.keys(SIP_PER_YEAR), default: 'Monthly' },
      instalment_amount_paise: { type: 'money', required: true },
      debit_day: { type: 'int', min: 1, max: 31 },
      debit_weekday: { type: 'int', min: 1, max: 7 },
      debit_bank_account_id: { type: 'fk', table: 'bank_account' },
      goal_id: { type: 'fk', table: 'goal' },
      annual_stepup_pct: { type: 'rate', default: 0 },
      start_date: { type: 'date' },
      end_date: { type: 'date' },
      is_active: { ...active, default: 1 },
      notes,
    },
    // The monthly equivalent is derived, never typed, so dashboards and goals keep one formula.
    validate: (values, existing) => {
      const merged = { ...existing, ...values };
      values.monthly_amount_paise = sipMonthlyEquivalent(merged.instalment_amount_paise, merged.frequency);
      if (merged.frequency === 'Weekly') values.debit_day = null;
      else values.debit_weekday = null;
    },
  });
}

// FR-19d: a bill's or policy's "Paid from" account, shown by its full label like a SIP's debit account.
const PAID_FROM_SQL = `LEFT JOIN bank_account pb ON pb.id = x.paid_from_bank_account_id LEFT JOIN member pbm ON pbm.id = pb.owner_member_id`;
const PAID_FROM_COLS = 'pb.bank_name AS pf_bank, pb.account_type AS pf_type, pb.purpose AS pf_purpose, pb.account_last4 AS pf_last4, pb.is_active AS pf_active, pbm.name AS pf_owner';
const withPaidFrom = ({ pf_bank, pf_type, pf_purpose, pf_last4, pf_active, pf_owner, ...r }) => ({ ...r,
  paid_from_label: r.paid_from_bank_account_id
    ? bankLabel({ owner_name: pf_owner, bank_name: pf_bank, account_type: pf_type, purpose: pf_purpose, account_last4: pf_last4 }) + (pf_active ? '' : ' (inactive)')
    : null });

export function insuranceRouter(ctx) {
  return crudRouter(ctx, {
    table: 'insurance_policy',
    list: (db) => db.prepare(`SELECT x.*, m.name AS policyholder_name, ${PAID_FROM_COLS} FROM insurance_policy x
      LEFT JOIN member m ON m.id = x.policyholder_member_id ${PAID_FROM_SQL} ORDER BY x.id`).all().map(withPaidFrom),
    fields: {
      policy_type: { type: 'lookup', category: 'policy_type', required: true },
      insurer: { type: 'text', max: 80 },
      plan_name: { type: 'text', max: 120 },
      policy_last4: { type: 'last4' },
      policyholder_member_id: member(),
      members_covered: { type: 'text', max: 200 },
      sum_insured_paise: money,
      annual_premium_paise: money,
      premium_payer_member_id: member(),
      next_due_date: { type: 'date' },
      policy_end_date: { type: 'date' },
      nominee: { type: 'text', max: 80 },
      is_employer_cover: { type: 'bool', default: 0 },
      paid_from_bank_account_id: { type: 'fk', table: 'bank_account' },
      is_active: { ...active, default: 1 },
      notes,
    },
  });
}

export function commitmentsRouter(ctx) {
  const router = express.Router();
  // What the annual total is made of, so the screen can show that insurance premiums are already in it.
  router.get('/summary', (req, res) => {
    const db = ctx.db;
    const breakdown = annualCommitmentsBreakdown(db.prepare('SELECT * FROM commitment').all(),
      db.prepare('SELECT * FROM insurance_policy').all(), perYearMap(db));
    // FR-19b: what is already saved, and where: the same figures as the Dashboard.
    const d = dashboardFor(db, asOfParam(req));
    res.json({ ...breakdown, saved_paise: d.summary.sinking_fund_balance_paise, saved_basis: d.summary.sinking_fund_basis,
      saved_accounts: d.annual_saved, goal_funded_pct: d.summary.annual_commitments_goal_funded_pct });
  });
  router.use(crudRouter(ctx, {
    table: 'commitment',
    list: (db) => db.prepare(`SELECT x.*, m.name AS for_member_name, ${PAID_FROM_COLS} FROM commitment x
      LEFT JOIN member m ON m.id = x.for_member_id ${PAID_FROM_SQL} ORDER BY x.next_due_date IS NULL, x.next_due_date, x.id`).all().map(withPaidFrom),
    fields: {
      item: { type: 'text', required: true, max: 120 },
      category: { type: 'lookup', category: 'commitment_category', required: true },
      for_member_id: member(),
      payer_member_id: member(),
      amount_per_payment_paise: { type: 'money', required: true },
      frequency: { type: 'lookup', category: 'frequency', required: true },
      next_due_date: { type: 'date' },
      paid_from_bank_account_id: { type: 'fk', table: 'bank_account' },
      is_active: { ...active, default: 1 },
      notes,
    },
  }));
  return router;
}
