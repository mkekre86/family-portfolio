// One-time import of the v2 Excel workbook (FR-28, FR-29).
import express from 'express';
import multer from 'multer';
import XLSX from 'xlsx';
import { ANNUAL_COMMITMENTS_PURPOSE, goalHorizon, valueFromUnits, yearOf } from '../calc.js';
import { ApiError, audit, nowIso, todayIso } from '../http.js';
import { createBackup } from '../services/backup.js';

const RUPEE = 100;
// Workbooks made before the rename still say "Sinking Fund" for the money kept for annual commitments.
const purposeOf = (v) => (v == null ? 'Other' : /^\s*sinking[\s-]*fund\s*$/i.test(String(v)) ? ANNUAL_COMMITMENTS_PURPOSE : v);
const SHEETS = ['Bank Accounts', 'Investment Accounts', 'Holdings', 'SIPs', 'Insurance', 'Annual Commitments', 'Goals'];
const normHeader = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const HEADER_SCAN_ROWS = 15;

/** Finds the header row, since the workbook may have titles above it, and returns row objects. */
function readSheet(workbook, name) {
  const sheet = workbook.Sheets[name];
  if (!sheet) return null;
  const grid = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null, raw: true });
  let headerIndex = 0;
  let best = -1;
  grid.slice(0, HEADER_SCAN_ROWS).forEach((row, i) => {
    const filled = row.filter((c) => typeof c === 'string' && c.trim()).length;
    if (filled > best) { best = filled; headerIndex = i; }
  });
  const headers = grid[headerIndex].map(normHeader);
  return grid.slice(headerIndex + 1)
    .filter((row) => row.some((c) => c !== null && c !== ''))
    .map((row, i) => ({ rowNumber: headerIndex + i + 2, get: (...names) => {
      for (const n of names) {
        const idx = headers.indexOf(normHeader(n));
        if (idx >= 0 && row[idx] !== null && row[idx] !== '') return row[idx];
      }
      return null;
    }, isExample: row.some((c) => typeof c === 'string' && /EXAMPLE/.test(c)) }));
}

function isoDate(v) {
  if (v == null) return null;
  if (typeof v === 'number') {
    const d = XLSX.SSF.parse_date_code(v);
    return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
  }
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? null : `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
}

const paise = (v) => (v == null || Number.isNaN(Number(v)) ? null : Math.round(Number(v) * RUPEE));
const rate = (v) => (v == null ? null : Number(v) > 1 ? Number(v) / 100 : Number(v));
const yesNo = (v) => (v == null ? null : /^(y|yes|1|true)/i.test(String(v)) ? 1 : 0);
const last4 = (v) => (v == null ? null : String(v).replace(/\s/g, '').slice(-4));

function parseWorkbook(buffer, db) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false });
  const members = new Map(db.prepare('SELECT id, name FROM member').all().map((m) => [m.name.toLowerCase(), m.id]));
  const goalNames = new Set(db.prepare('SELECT name FROM goal').all().map((g) => g.name.toLowerCase()));
  const problems = [];
  const preview = {};
  const today = todayIso();
  const missingSheets = SHEETS.filter((s) => !workbook.Sheets[s]);
  if (missingSheets.length === SHEETS.length) throw new ApiError(400, 'BAD_FILE', 'This workbook does not look like the Family Portfolio Tracker v2');

  const rowsOf = (sheet) => (readSheet(workbook, sheet) ?? []).filter((r) => !r.isExample && !/EXAMPLE/.test(String(r.get('Notes') ?? '')));
  const owner = (sheet, r, field = 'Owner') => {
    const name = r.get(field, 'Member', 'Owner Name');
    if (name == null) return null;
    const id = members.get(String(name).trim().toLowerCase());
    if (!id) problems.push({ sheet, row: r.rowNumber, message: `Unknown owner "${name}". Add this member first, or correct the sheet.` });
    return id ?? null;
  };
  const goalOf = (sheet, r) => {
    const name = r.get('Goal');
    if (name == null) return null;
    if (!goalNames.has(String(name).trim().toLowerCase()) && !workbookGoals.has(String(name).trim().toLowerCase())) {
      problems.push({ sheet, row: r.rowNumber, message: `Unknown goal "${name}".` });
    }
    return String(name).trim();
  };

  preview.goals = rowsOf('Goals').map((r) => ({
    name: r.get('Goal', 'Goal Name', 'Name'), priority: r.get('Priority'),
    cost_today_paise: paise(r.get('Cost Today', 'Cost Today (₹)', 'Cost')), target_year: r.get('Target Year') == null ? null : Number(r.get('Target Year')),
    inflation_rate: rate(r.get('Inflation', 'Inflation %')) ?? 0.06, expected_return: rate(r.get('Expected Return', 'Return', 'Return %')) ?? 0.1,
    target_equity_pct: rate(r.get('Target Equity', 'Target Equity %')),
  })).filter((g) => g.name);
  var workbookGoals = new Set(preview.goals.map((g) => String(g.name).trim().toLowerCase())); // eslint-disable-line no-var

  preview.banks = rowsOf('Bank Accounts').map((r) => ({
    row: r.rowNumber, owner_member_id: owner('Bank Accounts', r), bank_name: r.get('Bank', 'Bank Name'), account_type: r.get('Type', 'Account Type') ?? 'Savings',
    account_last4: last4(r.get('Last 4', 'Account Last 4', 'A/c Last 4')), purpose: purposeOf(r.get('Purpose')), nominee_registered: yesNo(r.get('Nominee', 'Nominee Registered')),
    balance_paise: paise(r.get('Balance', 'Balance (₹)', 'Current Balance')), as_of: isoDate(r.get('As Of', 'As Of Date')) ?? today, goal: goalOf('Bank Accounts', r), notes: r.get('Notes'),
  })).filter((b) => b.bank_name);

  preview.accounts = rowsOf('Investment Accounts').map((r) => ({
    row: r.rowNumber, owner_member_id: owner('Investment Accounts', r), owner_name: r.get('Owner'), account_type: r.get('Account Type', 'Type') ?? 'Other',
    provider: r.get('Provider', 'Broker / DP / AMC', 'Institution'), account_last4: last4(r.get('Last 4', 'Account Last 4')), nominee_registered: yesNo(r.get('Nominee', 'Nominee Registered')),
    statement_source: r.get('Statement Source', 'Source'), notes: r.get('Notes'),
  })).filter((a) => a.provider);

  const accountByLabel = (label) => preview.accounts.find((a) => `${a.owner_name} | ${a.provider} | ${a.account_type}`.toLowerCase() === String(label).trim().toLowerCase());
  preview.holdings = rowsOf('Holdings').map((r) => {
    const label = r.get('Account', 'Investment Account');
    const account = label == null ? null : accountByLabel(label);
    if (!account) problems.push({ sheet: 'Holdings', row: r.rowNumber, message: `Unknown investment account "${label ?? ''}".` });
    const units = r.get('Units') == null ? null : Number(r.get('Units'));
    const price = r.get('Price', 'NAV', 'NAV / Price') == null ? null : Number(r.get('Price', 'NAV', 'NAV / Price'));
    const mode = units != null && price != null ? 'units_price' : 'manual';
    return {
      row: r.rowNumber, account, owner_member_id: account?.owner_member_id ?? owner('Holdings', r), instrument: r.get('Instrument') ?? 'Other',
      name: r.get('Name', 'Scheme', 'Scheme / Security'), isin: r.get('ISIN'), folio_last4: last4(r.get('Folio Last 4', 'Folio')), asset_class: r.get('Asset Class') ?? 'Other',
      liquidity: r.get('Liquidity'), maturity_date: isoDate(r.get('Maturity', 'Maturity Date')), valuation_mode: mode, units, price,
      value_paise: mode === 'units_price' ? valueFromUnits(units, price) : paise(r.get('Value', 'Current Value', 'Value (₹)')),
      as_of: isoDate(r.get('As Of', 'As Of Date')) ?? today, goal: goalOf('Holdings', r), notes: r.get('Notes'),
    };
  }).filter((h) => h.name);

  preview.sips = rowsOf('SIPs').map((r) => ({
    owner_member_id: owner('SIPs', r), scheme_name: r.get('Scheme', 'Scheme Name'), monthly_amount_paise: paise(r.get('Monthly Amount', 'Monthly SIP', 'Amount')),
    debit_day: r.get('Debit Day') == null ? null : Number(r.get('Debit Day')), goal: goalOf('SIPs', r), annual_stepup_pct: rate(r.get('Step-up', 'Annual Step-up', 'Step-up %')) ?? 0, notes: r.get('Notes'),
  })).filter((s) => s.scheme_name);

  preview.insurance = rowsOf('Insurance').map((r) => ({
    policy_type: r.get('Policy Type', 'Type') ?? 'Other', insurer: r.get('Insurer'), plan_name: r.get('Plan', 'Plan Name'), policy_last4: last4(r.get('Last 4', 'Policy Last 4')),
    members_covered: r.get('Members Covered', 'Covered'), sum_insured_paise: paise(r.get('Sum Insured', 'Cover')), annual_premium_paise: paise(r.get('Annual Premium', 'Premium')),
    next_due_date: isoDate(r.get('Next Due', 'Next Due Date')), policy_end_date: isoDate(r.get('End Date', 'Policy End')), nominee: r.get('Nominee'), is_employer_cover: yesNo(r.get('Employer Cover', 'Employer')) ?? 0, notes: r.get('Notes'),
  })).filter((p) => p.insurer || p.plan_name);

  preview.commitments = rowsOf('Annual Commitments').map((r) => ({
    item: r.get('Item'), category: r.get('Category') ?? 'Other', amount_per_payment_paise: paise(r.get('Amount', 'Amount per Payment')), frequency: r.get('Frequency') ?? 'Annual',
    next_due_date: isoDate(r.get('Next Due', 'Next Due Date')), notes: r.get('Notes'),
  })).filter((c) => c.item);

  return { preview, problems, missingSheets };
}

function allocateFully(db, kind, assetId, goalName, date, goalIds, now) {
  const goalId = goalName ? goalIds.get(goalName.toLowerCase()) : null;
  if (goalId) db.prepare('INSERT INTO allocation (asset_kind, asset_id, goal_id, pct, effective_from, created_at) VALUES (?,?,?,1,?,?)').run(kind, assetId, goalId, date, now);
}

function commitPreview(db, preview) {
  const now = nowIso();
  const ts = [now, now];
  const insertRow = (table, values) => {
    const keys = Object.keys(values);
    return Number(db.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => values[k] ?? null)).lastInsertRowid);
  };
  const stamp = { created_at: ts[0], updated_at: ts[1] };

  for (const g of preview.goals) {
    if (db.prepare('SELECT 1 FROM goal WHERE lower(name) = lower(?)').get(g.name)) continue;
    insertRow('goal', { ...g, tier: goalHorizon({ cost_mode: 'manual', target_year: g.target_year }, yearOf(todayIso())).label, priority: g.priority ?? 'Important', cost_mode: 'manual', ...stamp });
  }
  const goalIds = new Map(db.prepare('SELECT id, name FROM goal').all().map((g) => [g.name.toLowerCase(), g.id]));

  for (const b of preview.banks) {
    const { row, balance_paise: bal, as_of: asOf, goal, ...fields } = b;
    const id = insertRow('bank_account', { ...fields, ...stamp });
    if (bal != null) insertRow('bank_balance', { bank_account_id: id, as_of_date: asOf, balance_paise: bal, created_at: now });
    allocateFully(db, 'bank_account', id, goal, asOf, goalIds, now);
  }
  for (const a of preview.accounts) {
    const { row, owner_name: ownerName, ...fields } = a;
    a.id = insertRow('investment_account', { ...fields, ...stamp });
  }
  for (const h of preview.holdings) {
    const { row, account, units, price, value_paise: value, as_of: asOf, goal, ...fields } = h;
    const id = insertRow('holding', { ...fields, investment_account_id: account.id, ...stamp });
    if (value != null) insertRow('holding_valuation', { holding_id: id, as_of_date: asOf, units, price, value_paise: value, source: 'import_xlsx', created_at: now });
    allocateFully(db, 'holding', id, goal, asOf, goalIds, now);
  }
  for (const s of preview.sips) {
    const { goal, ...fields } = s;
    // The workbook only has a monthly amount, so these become monthly mutual-fund SIPs.
    insertRow('sip', { ...fields, instalment_amount_paise: fields.monthly_amount_paise, goal_id: goal ? goalIds.get(goal.toLowerCase()) : null, ...stamp });
  }
  for (const p of preview.insurance) insertRow('insurance_policy', { ...p, ...stamp });
  for (const c of preview.commitments) insertRow('commitment', { ...c, ...stamp });
  audit(db, 'import_xlsx', null, 'create', { rows: [null, Object.fromEntries(Object.entries(preview).map(([k, v]) => [k, v.length]))] });
}

export function xlsxImportRouter(ctx) {
  const router = express.Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
  const parse = (req) => {
    if (!req.file) throw new ApiError(400, 'VALIDATION', 'Choose the workbook file', { file: 'Required' });
    return parseWorkbook(req.file.buffer, ctx.db);
  };

  router.post('/preview', upload.single('file'), (req, res) => {
    const { preview, problems, missingSheets } = parse(req);
    res.json({ counts: Object.fromEntries(Object.entries(preview).map(([k, v]) => [k, v.length])), preview, problems, missingSheets });
  });

  router.post('/commit', upload.single('file'), async (req, res) => {
    const { preview, problems } = parse(req);
    if (problems.length) throw new ApiError(409, 'MAPPING_PROBLEMS', `Fix ${problems.length} problem(s) before importing`);
    await createBackup(ctx);
    ctx.db.transaction(() => commitPreview(ctx.db, preview))();
    res.json({ ok: true, counts: Object.fromEntries(Object.entries(preview).map(([k, v]) => [k, v.length])) });
  });
  return router;
}
