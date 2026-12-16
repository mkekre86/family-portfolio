// PURE calculation module (spec §6, NFR-15). No database access, and the only place the
// financial formulas exist. Money is integer paise; rates and percentages are fractions.

import { bankLabel } from './labels.js';

const MS_PER_DAY = 86400000;
const STALE_AFTER_DAYS = 90;
const DRIFT_LIMIT = 0.05; // Rebalancing rule: a goal more than 5 points off its equity target.
const GLIDE_PATH_YEARS = 3;
const GLIDE_PATH_EQUITY = 0.2;
const VALUES_OVERDUE_DAYS = 31; // Journey is monthly, so values should be updated at least once a month.
const CAS_IMPORT_OVERDUE_DAYS = 45;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const toUtc = (iso) => Date.parse(`${iso}T00:00:00Z`);
export const daysBetween = (from, to) => Math.round((toUtc(to) - toUtc(from)) / MS_PER_DAY);
export const addDays = (iso, n) => new Date(toUtc(iso) + n * MS_PER_DAY).toISOString().slice(0, 10);
export const yearOf = (iso) => Number(iso.slice(0, 4));
/** Same day n months later, or the month's last day when it is shorter: 31-Aug + 6 months is 28/29-Feb. */
export function addMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const year = Math.floor(total / 12);
  const month = total % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
/** FR-40a: cash in hand is due a count once `months` have passed since it was last entered. */
export const cashUpdateDue = (observed, D, months) => observed == null || addMonths(observed, months) <= D;
export const displayDate = (iso) => `${iso.slice(8, 10)}-${MONTHS[Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}`;

/**
 * A goal's horizon, worked out from its type and years left (it replaces the old hand-picked tier).
 * The 3-year line is the same one the "shift to debt" glide-path alert uses. Each horizon carries the
 * target equity and expected return the goal form suggests for a new goal; the user can change them.
 */
export const MEDIUM_TERM_MAX_YEARS = 7;
export const HORIZONS = {
  safety: { label: 'Safety', equity: 0, return: 0.06 },
  yearly: { label: 'Yearly bills', equity: 0, return: 0.06 },
  short: { label: 'Short term', equity: 0.1, return: 0.07 },
  medium: { label: 'Medium term', equity: 0.4, return: 0.09 },
  long: { label: 'Long term', equity: 0.6, return: 0.11 },
};

export function goalHorizon(goal, year) {
  let key;
  let yearsLeft = null;
  if (goal.cost_mode === 'emergency_months') key = 'safety';
  else if (goal.cost_mode === 'annual_commitments') key = 'yearly';
  else {
    yearsLeft = goal.target_year == null ? null : Math.max(0, goal.target_year - year);
    key = (yearsLeft ?? 0) <= GLIDE_PATH_YEARS ? 'short' : yearsLeft <= MEDIUM_TERM_MAX_YEARS ? 'medium' : 'long';
  }
  const h = HORIZONS[key];
  return { key, label: h.label, years_left: yearsLeft, suggested_equity_pct: h.equity, suggested_return: h.return };
}

/** A units × price valuation, in paise, as saved on the observation. */
export const valueFromUnits = (units, price) => Math.round(units * price * 100);

/** "Value as of D" is the latest observation on or before D. `obs` is sorted by date ascending. */
export function latestOnOrBefore(obs, D) {
  for (let i = obs.length - 1; i >= 0; i--) if (obs[i].as_of_date <= D) return obs[i];
  return null;
}

/** An observation more than 90 days older than D no longer reflects reality. */
export const isStale = (obsDate, D) => obsDate != null && daysBetween(obsDate, D) > STALE_AFTER_DAYS;

/** Allocation rows in force on D. Ended rows stay, so past dates use the split of that time. */
export const allocationsInForce = (allocs, D) =>
  allocs.filter((a) => a.effective_from <= D && (a.effective_to == null || a.effective_to >= D));

/**
 * What the family pays yearly for known recurring costs, which the sinking fund must cover.
 * Employer-paid insurance is excluded: it adds cover but costs the family nothing.
 */
export function annualCommitmentsBreakdown(commitments, policies, perYear) {
  const active = commitments.filter((c) => c.is_active);
  const paid = policies.filter((p) => p.is_active && !p.is_employer_cover);
  const recurring = active.reduce((sum, c) => sum + c.amount_per_payment_paise * (perYear[c.frequency] ?? 1), 0);
  const premiums = paid.reduce((sum, p) => sum + (p.annual_premium_paise ?? 0), 0);
  return {
    commitments_paise: recurring, commitment_count: active.length,
    premiums_paise: premiums, policy_count: paid.length,
    total_paise: recurring + premiums, monthly_sinking_fund_paise: Math.round((recurring + premiums) / 12),
  };
}

/**
 * One row per yearly bill, for the Dashboard's Annual commitments table: active commitments and the
 * premiums of active policies the family pays. Soonest due first; rows with no due date last.
 */
export function annualCommitmentItems(commitments, policies, perYear) {
  const rows = [
    ...commitments.filter((c) => c.is_active).map((c) => ({
      kind: 'commitment', id: c.id, item: c.item, category: c.category, frequency: c.frequency,
      per_payment_paise: c.amount_per_payment_paise, yearly_paise: c.amount_per_payment_paise * (perYear[c.frequency] ?? 1),
      next_due_date: c.next_due_date ?? null, paid_from_bank_account_id: c.paid_from_bank_account_id ?? null,
    })),
    ...policies.filter((p) => p.is_active && !p.is_employer_cover && p.annual_premium_paise).map((p) => ({
      kind: 'premium', id: p.id, item: [p.policy_type, p.insurer].filter(Boolean).join(', '), category: 'Insurance premium', frequency: 'Annual',
      per_payment_paise: p.annual_premium_paise, yearly_paise: p.annual_premium_paise, next_due_date: p.next_due_date ?? null,
      paid_from_bank_account_id: p.paid_from_bank_account_id ?? null,
    })),
  ];
  for (const r of rows) r.monthly_paise = Math.round(r.yearly_paise / 12);
  return rows.sort((a, b) => (a.next_due_date ?? '9999').localeCompare(b.next_due_date ?? '9999') || a.item.localeCompare(b.item));
}

/** Whole months from D until `date`: 0 when it is less than a month away or already past. */
function wholeMonthsUntil(D, date) {
  let m = 0;
  while (addMonths(D, m + 1) <= date) m += 1;
  return m;
}

/**
 * FR-19c: whether the money saved for annual commitments will pay each bill when it is due. Bills are paid in
 * due-date order, so each one needs its own payment plus every earlier payment due in the next 12 months,
 * a quarterly bill's later instalments included. By its due date there is what is saved today plus the monthly
 * set-aside for each whole month until then. Adds `coverage` to each row.
 */
export function annualCommitmentsCoverage(rows, { saved, monthly, perYear, D }) {
  const horizon = addMonths(D, 12);
  const payments = [];
  for (const r of rows) {
    if (!r.next_due_date) continue;
    const step = Math.max(1, Math.round(12 / (perYear[r.frequency] ?? 1)));
    payments.push({ date: r.next_due_date, amount: r.per_payment_paise });
    for (let n = 1; ; n += 1) {
      const d = addMonths(r.next_due_date, step * n);
      if (d > horizon) break;
      if (d >= D) payments.push({ date: d, amount: r.per_payment_paise });
    }
  }
  for (const r of rows) {
    if (!r.next_due_date) { r.coverage = { status: 'no_date' }; continue; }
    const needed = payments.filter((p) => p.date <= r.next_due_date).reduce((s, p) => s + p.amount, 0);
    const setAside = monthly * wholeMonthsUntil(D, r.next_due_date);
    const byThen = saved + setAside;
    const status = needed <= saved ? 'covered' : needed <= byThen ? 'on_track' : 'short';
    r.coverage = { status, needed_paise: needed, saved_paise: saved, set_aside_paise: setAside, short_paise: Math.max(0, needed - byThen) };
  }
  return rows;
}

export const annualCommitmentsTotal = (commitments, policies, perYear) =>
  annualCommitmentsBreakdown(commitments, policies, perYear).total_paise;

/** Bank accounts with this purpose hold the money saved for annual commitments (the sinking fund). */
export const ANNUAL_COMMITMENTS_PURPOSE = 'Annual Commitments';

export const SIP_TYPES = ['Mutual Fund', 'Stock'];
export const SIP_PER_YEAR = { Weekly: 52, Monthly: 12 };

/** A SIP instalment as a monthly amount, in paise: weekly ₹1,000 is ₹4,333 a month. */
export const sipMonthlyEquivalent = (instalment, frequency) => Math.round((instalment * SIP_PER_YEAR[frequency]) / 12);

/** The monthly saving that grows to `gap` over the goal's remaining years (Excel PMT(r,n,0,-gap)). */
export function sipNeeded(gap, expectedReturn, yearsLeft) {
  if (gap <= 0 || yearsLeft <= 0) return 0;
  const r = expectedReturn / 12;
  const n = yearsLeft * 12;
  return r === 0 ? gap / n : (gap * r) / ((1 + r) ** n - 1);
}

/** Today's cost of a goal, by how the household chose to define it. */
export function goalCostToday(goal, { annualCommitments, emergencyMonths }) {
  if (goal.cost_mode === 'annual_commitments') return annualCommitments;
  if (goal.cost_mode === 'emergency_months') return (goal.monthly_essential_expense_paise ?? 0) * emergencyMonths;
  return goal.cost_today_paise ?? 0;
}

/**
 * Goal metrics as of a date (§6.3): how much is needed by the target year, how far the money
 * set aside gets there if it grows at the expected return, and what monthly SIP closes the gap.
 * `equityEarmarked` is the equity-equivalent part of the earmarked money.
 */
export function goalMetrics(goal, { earmarked, equityEarmarked, currentSip, costToday, year }) {
  const yearsLeft = goal.target_year == null ? 0 : Math.max(0, goal.target_year - year);
  const inflatedTarget = costToday * (1 + goal.inflation_rate) ** yearsLeft;
  const projected = earmarked * (1 + goal.expected_return) ** yearsLeft;
  const gap = Math.max(0, inflatedTarget - projected);
  const sip = sipNeeded(gap, goal.expected_return, yearsLeft);

  let status;
  if (inflatedTarget === 0) status = 'Set target';
  else if (projected >= inflatedTarget) status = 'On track';
  else if (yearsLeft === 0) status = 'Shortfall – top up now';
  else if (currentSip >= sip) status = 'On track with SIP';
  else status = 'SIP shortfall';

  const actualEquity = earmarked > 0 ? equityEarmarked / earmarked : 0;
  const drift = goal.target_equity_pct == null ? null : actualEquity - goal.target_equity_pct;

  return {
    goal_id: goal.id,
    goal_name: goal.name,
    tier: goalHorizon(goal, year).label, // snapshots keep this in their tier column
    horizon: goalHorizon(goal, year).label,
    cost_mode: goal.cost_mode,
    priority: goal.priority,
    lifecycle: goal.status,
    cost_today_paise: Math.round(costToday),
    target_year: goal.target_year,
    inflation_rate: goal.inflation_rate,
    expected_return: goal.expected_return,
    target_equity_pct: goal.target_equity_pct,
    years_left: yearsLeft,
    inflated_target_paise: Math.round(inflatedTarget),
    earmarked_paise: Math.round(earmarked),
    funded_pct: inflatedTarget > 0 ? earmarked / inflatedTarget : 0,
    projected_paise: Math.round(projected),
    gap_paise: Math.round(gap),
    sip_needed_paise: Math.round(sip),
    current_sip_paise: currentSip,
    actual_equity_pct: actualEquity,
    equity_drift: drift,
    drift_flag: drift != null && earmarked > 0 && Math.abs(drift) > DRIFT_LIMIT,
    status,
  };
}

/** Valuations resolved to a date, with staleness. Every observation is `{as_of_date, value_paise}`. */
function resolveAssets({ banks, holdings, cashPlaces = [] }, D) {
  const assets = [];
  const push = (kind, row, assetClass) => {
    const obs = latestOnOrBefore(row.observations, D);
    const value = obs ? obs.value_paise : 0;
    // Cash follows its own reminder period (FR-40a), not the 90-day rule.
    const stale = kind !== 'cash_place' && value > 0 && (isStale(obs.as_of_date, D) || Boolean(row.missing_since));
    assets.push({ kind, id: row.id, row, value, observed: obs?.as_of_date ?? null, stale, assetClass });
  };
  for (const b of banks) push('bank_account', b, 'Cash'); // Bank balances count as Cash (§6.4).
  for (const h of holdings) push('holding', h, h.asset_class);
  for (const c of cashPlaces) push('cash_place', c, 'Cash'); // Cash in hand (FR-3a) also counts as Cash.
  return assets;
}

const assetLabel = (a) => (a.kind === 'bank_account' ? bankLabel(a.row) : a.kind === 'cash_place' ? `Cash - ${a.row.location}` : a.row.name);

/**
 * FR-19b: money saved for annual commitments is what is allocated to an active Annual Commitments goal,
 * from any asset and at its allocated share, so it always matches the goal's earmarked amount. With no such
 * goal there is nothing to allocate to, so bank accounts whose purpose is Annual Commitments count in full.
 */
function annualCommitmentsSaved(assets, goals) {
  const ids = new Set(goals.filter((g) => g.cost_mode === 'annual_commitments' && g.status === 'active').map((g) => g.id));
  const items = [];
  if (ids.size) {
    for (const a of assets) {
      const pct = a.splits.filter((s) => ids.has(s.goal_id)).reduce((s, x) => s + x.pct, 0);
      if (pct > 0) items.push({ kind: a.kind, id: a.id, label: assetLabel(a), pct, saved_paise: Math.round(a.value * pct) });
    }
    return { basis: 'allocation', items };
  }
  for (const a of assets) {
    if (a.kind === 'bank_account' && a.row.purpose === ANNUAL_COMMITMENTS_PURPOSE) items.push({ kind: a.kind, id: a.id, label: assetLabel(a), pct: 1, saved_paise: a.value });
  }
  return { basis: 'purpose', items };
}

/**
 * FR-19d: each bill's "Paid from" account, and whether that account is in the Annual Commitments pool
 * (allocated, even partly, to an active Annual Commitments goal). `in_pool` is null when there is no such goal.
 * A label only: it changes no figure.
 */
function annualPaidFrom(rows, banks, saved) {
  const byId = new Map(banks.map((b) => [b.id, b]));
  const pool = new Set(saved.items.filter((x) => x.kind === 'bank_account').map((x) => x.id));
  for (const r of rows) {
    const b = byId.get(r.paid_from_bank_account_id);
    r.paid_from = b ? { id: b.id, label: bankLabel(b), active: Boolean(b.is_active), in_pool: saved.basis === 'allocation' ? pool.has(b.id) : null } : null;
  }
  return rows;
}

function sumMap(map, key, amount) {
  map.set(key, (map.get(key) ?? 0) + amount);
}

/**
 * FR-19e: how much of a holding is equity, 0 to 1. The user's own figure wins. Left blank, it is assumed from the
 * asset class: Equity 100%, Hybrid the Settings weight, everything else 0%.
 */
export function equityShareOf({ asset_class: assetClass, equity_pct: own }, hybridWeight) {
  if (own != null) return own;
  if (assetClass === 'Equity') return 1;
  return assetClass === 'Hybrid' ? hybridWeight : 0;
}

/** FR-19e: holdings that usually mix equity and debt, so an assumed share deserves a second look. */
export const needsEquityShare = (h) => h.equity_pct == null && (h.instrument === 'NPS' || h.asset_class === 'Hybrid');

/** FR-19e: everything owned, split into equity and debt. Whatever is not equity is debt: cash, gold and property too. */
function equityDebtSplit(assets) {
  const rows = new Map();
  const assumed = [];
  for (const a of assets) {
    if (a.value === 0) continue;
    const key = a.kind === 'bank_account' ? 'Bank accounts' : a.kind === 'cash_place' ? 'Cash in hand' : a.row.instrument;
    const equity = Math.round(a.value * a.equityShare);
    const r = rows.get(key) ?? { key, value_paise: 0, equity_paise: 0, debt_paise: 0 };
    r.value_paise += a.value;
    r.equity_paise += equity;
    r.debt_paise += a.value - equity;
    rows.set(key, r);
    if (a.kind === 'holding' && needsEquityShare(a.row)) {
      assumed.push({ id: a.id, name: a.row.name, owner_name: a.row.owner_name, asset_class: a.assetClass, value_paise: a.value, equity_share: a.equityShare });
    }
  }
  const list = [...rows.values()].sort((a, b) => b.value_paise - a.value_paise);
  const sum = (k) => list.reduce((s, r) => s + r[k], 0);
  return { equity_paise: sum('equity_paise'), debt_paise: sum('debt_paise'), rows: list, assumed };
}

/** Dashboard metrics, goal table, breakdowns and alerts for one date (§6.3 to §6.5, FR-40). */
export function computeDashboard(data, D) {
  const { settings, goals, allocations, sips, policies, commitments, perYear } = data;
  const year = yearOf(D);
  const hybridWeight = Number(settings.hybrid_equity_weight);
  const dueSoonDays = Number(settings.due_soon_days);
  const assets = resolveAssets(data, D);

  const inForce = allocationsInForce(allocations, D);
  const allocsByAsset = new Map();
  for (const a of inForce) {
    const key = `${a.asset_kind}:${a.asset_id}`;
    if (!allocsByAsset.has(key)) allocsByAsset.set(key, []);
    allocsByAsset.get(key).push(a);
  }

  // Earmarking: each asset's value is shared across goals by its allocation percentages.
  const earmarkedByGoal = new Map();
  const equityByGoal = new Map();
  const unallocatedHoldings = [];
  for (const asset of assets) {
    const splits = allocsByAsset.get(`${asset.kind}:${asset.id}`) ?? [];
    asset.splits = splits.map((s) => ({ goal_id: s.goal_id, pct: s.pct }));
    if (!splits.length && asset.kind === 'holding') unallocatedHoldings.push(asset);
    asset.equityShare = asset.kind === 'holding' ? equityShareOf(asset.row, hybridWeight) : 0;
    for (const s of splits) {
      sumMap(earmarkedByGoal, s.goal_id, asset.value * s.pct);
      sumMap(equityByGoal, s.goal_id, asset.value * s.pct * asset.equityShare);
    }
  }

  const annualCommitments = annualCommitmentsTotal(commitments, policies, perYear);
  const emergencyMonths = Number(settings.emergency_months);
  const sipTotalsByGoal = new Map();
  for (const s of sips) if (s.is_active && s.goal_id) sumMap(sipTotalsByGoal, s.goal_id, s.monthly_amount_paise);

  const goalRows = goals.map((g) => goalMetrics(g, {
    earmarked: earmarkedByGoal.get(g.id) ?? 0,
    equityEarmarked: equityByGoal.get(g.id) ?? 0,
    currentSip: sipTotalsByGoal.get(g.id) ?? 0,
    costToday: goalCostToday(g, { annualCommitments, emergencyMonths }),
    year,
  }));
  const activeGoals = goalRows.filter((g) => g.lifecycle === 'active');

  const sumAssets = (kind) => assets.filter((a) => a.kind === kind).reduce((s, a) => s + a.value, 0);
  const bankTotal = sumAssets('bank_account');
  const investmentsTotal = sumAssets('holding');
  const cashInHand = sumAssets('cash_place');
  const grossAssets = bankTotal + investmentsTotal + cashInHand;
  const liabilitiesResolved = data.liabilities.map((l) => {
    const obs = latestOnOrBefore(l.observations, D);
    return { row: l, value: obs ? obs.value_paise : 0, observed: obs?.as_of_date ?? null };
  });
  const liabilitiesTotal = liabilitiesResolved.reduce((s, l) => s + l.value, 0);
  const earmarked = Math.round([...earmarkedByGoal.values()].reduce((a, b) => a + b, 0));

  const byOwner = new Map();
  const byClass = new Map();
  for (const a of assets) {
    if (a.value === 0) continue;
    sumMap(byOwner, a.row.owner_name, a.value);
    sumMap(byClass, a.assetClass, a.value);
  }
  const equityValue = assets.reduce((s, a) => s + a.value * a.equityShare, 0);

  const staleValue = assets.filter((a) => a.stale).reduce((s, a) => s + a.value, 0);

  const activePolicies = policies.filter((p) => p.is_active);
  const coverOf = (test) => activePolicies.filter((p) => test(p.policy_type))
    .reduce((s, p) => s + (p.sum_insured_paise ?? 0), 0);
  const nextDue = activePolicies.map((p) => p.next_due_date).filter((d) => d && d >= D).sort()[0] ?? null;

  const emergency = activeGoals.filter((g) => goals.find((x) => x.id === g.goal_id).cost_mode === 'emergency_months');
  const annualSaved = annualCommitmentsSaved(assets, goals);
  const sinkingBalance = annualSaved.items.reduce((s, x) => s + x.saved_paise, 0);
  const annualGoal = activeGoals.find((g) => goals.find((x) => x.id === g.goal_id).cost_mode === 'annual_commitments');

  const statusCounts = {};
  for (const g of activeGoals) statusCounts[g.status] = (statusCounts[g.status] ?? 0) + 1;

  const summary = {
    bank_total_paise: bankTotal,
    investments_total_paise: investmentsTotal,
    cash_in_hand_paise: cashInHand,
    cash_place_count: assets.filter((a) => a.kind === 'cash_place').length,
    liabilities_total_paise: liabilitiesTotal,
    gross_assets_paise: grossAssets,
    net_worth_paise: grossAssets - liabilitiesTotal,
    earmarked_paise: earmarked,
    unallocated_paise: grossAssets - earmarked,
    monthly_sip_paise: sips.filter((s) => s.is_active).reduce((a, s) => a + s.monthly_amount_paise, 0),
    annual_commitments_paise: annualCommitments,
    monthly_sinking_fund_paise: Math.round(annualCommitments / 12),
    sinking_fund_balance_paise: sinkingBalance,
    sinking_fund_basis: annualSaved.basis,
    annual_commitments_goal_funded_pct: annualGoal ? annualGoal.funded_pct : null,
    emergency_target_paise: emergency.reduce((s, g) => s + g.inflated_target_paise, 0),
    emergency_earmarked_paise: emergency.reduce((s, g) => s + g.earmarked_paise, 0),
    term_cover_paise: coverOf((t) => t === 'Term Life'),
    health_cover_paise: coverOf((t) => t.startsWith('Health')),
    next_insurance_due: nextDue,
    equity_pct: grossAssets > 0 ? equityValue / grossAssets : 0,
    stale_value_paise: staleValue,
  };

  return {
    asOf: D,
    summary,
    goals: goalRows,
    status_counts: statusCounts,
    annual_commitments: annualPaidFrom(annualCommitmentsCoverage(annualCommitmentItems(commitments, policies, perYear),
      { saved: sinkingBalance, monthly: Math.round(annualCommitments / 12), perYear, D }), data.allBanks ?? data.banks, annualSaved),
    annual_saved: annualSaved.items,
    equity_debt: equityDebtSplit(assets),
    breakdowns: {
      owner: [...byOwner].map(([key, value_paise]) => ({ key, value_paise })).sort((a, b) => b.value_paise - a.value_paise),
      asset_class: [...byClass].map(([key, value_paise]) => ({ key, value_paise })).sort((a, b) => b.value_paise - a.value_paise),
    },
    assets: assets.map(({ row, ...a }) => a),
    last_value_date: data.lastValueDate ?? null,
    days_since_values: data.lastValueDate ? daysBetween(data.lastValueDate, D) : null,
    alerts: computeAlerts({ data, D, year, dueSoonDays, assets, activeGoals, staleValue, unallocatedHoldings }),
  };
}

function computeAlerts({ data, D, year, dueSoonDays, assets, activeGoals, staleValue, unallocatedHoldings }) {
  const alerts = [];
  const add = (type, message) => alerts.push({ type, message });

  for (const p of data.policies) {
    if (!p.is_active || !p.next_due_date) continue;
    const days = daysBetween(D, p.next_due_date);
    const name = `${p.policy_type}${p.insurer ? ` (${p.insurer})` : ''}`;
    if (days < 0) add('insurance_overdue', `Overdue: ${name} premium was due ${displayDate(p.next_due_date)}`);
    else if (days <= dueSoonDays) add('insurance_due', `Due soon: ${name} premium due ${displayDate(p.next_due_date)} (${days} days)`);
  }
  for (const c of data.commitments) {
    if (!c.is_active || !c.next_due_date) continue;
    const days = daysBetween(D, c.next_due_date);
    if (days >= 0 && days <= dueSoonDays) add('commitment_due', `Due soon: ${c.item} on ${displayDate(c.next_due_date)} (${days} days)`);
  }
  // FDs, RDs and bonds with a maturity date: warn ahead, and keep reminding while money sits in a matured one.
  for (const a of assets) {
    const date = a.row.maturity_date;
    if (!date || (a.kind === 'holding' && a.row.status !== 'active')) continue;
    const name = assetLabel(a);
    const days = daysBetween(D, date);
    if (days < 0 && a.value > 0) add('matured', `Matured: ${name} matured on ${displayDate(date)}. Renew it (update the maturity date) or close it`);
    else if (days >= 0 && days <= dueSoonDays) add('maturity_due', `Maturing soon: ${name} matures on ${displayDate(date)} (${days} days)`);
  }
  // Money kept for annual commitments should also be allocated to that goal, or the goal reads less funded than it is.
  const annualGoals = data.goals.filter((g) => g.cost_mode === 'annual_commitments' && g.status === 'active');
  if (annualGoals.length) {
    const ids = new Set(annualGoals.map((g) => g.id));
    for (const a of assets) {
      if (a.kind !== 'bank_account' || a.row.purpose !== ANNUAL_COMMITMENTS_PURPOSE || a.value <= 0) continue;
      if (a.splits.some((s) => ids.has(s.goal_id))) continue;
      add('annual_unallocated', `${bankLabel(a.row)} holds money for annual commitments but is not allocated to the ${annualGoals[0].name} goal. Allocate it on the Allocations page`);
    }
  }
  for (const g of activeGoals) {
    if (g.drift_flag) add('equity_drift', `${g.goal_name}: equity is ${(g.equity_drift * 100).toFixed(1)} points off target, so rebalancing is due`);
    if (g.target_year != null && g.target_year - year <= GLIDE_PATH_YEARS && g.actual_equity_pct > GLIDE_PATH_EQUITY) {
      add('glide_path', `${g.goal_name}: target year is within ${GLIDE_PATH_YEARS} years and equity is ${(g.actual_equity_pct * 100).toFixed(0)}%. Start shifting to debt`);
    }
  }
  if (!data.lastValueDate) add('values_overdue', 'No values entered yet. Update your values to start your journey');
  else if (daysBetween(data.lastValueDate, D) > VALUES_OVERDUE_DAYS) {
    add('values_overdue', `No values updated since ${displayDate(data.lastValueDate)}, so this month's Journey may be out of date`);
  }
  if (staleValue > 0) add('stale_values', 'Some values have not been updated in over 90 days');

  // FR-40a: cash in hand is counted by hand, so remind once the household's chosen period has passed.
  const cashMonths = Number(data.settings.cash_update_months) || 6;
  for (const a of assets.filter((x) => x.kind === 'cash_place')) {
    if (!a.observed) add('cash_not_entered', `Cash at ${a.row.location} has no amount yet. Enter it on Update Values`);
    else if (cashUpdateDue(a.observed, D, cashMonths)) {
      add('cash_update_due', `Cash at ${a.row.location} was last counted on ${displayDate(a.observed)}, ${cashMonths} or more months ago. Count it and update it on Update Values`);
    }
  }

  const noNominee = [...data.banks, ...data.investmentAccounts].filter((a) => a.nominee_registered === 0).length;
  if (noNominee) add('nominee_missing', `Nominee missing on ${noNominee} account${noNominee > 1 ? 's' : ''}`);

  const missing = assets.filter((a) => a.kind === 'holding' && a.row.missing_since).length;
  if (missing) add('holdings_missing', `${missing} holding${missing > 1 ? 's' : ''} missing from latest statements`);
  const newUnallocated = unallocatedHoldings.filter((a) => a.row.holding_key && a.value > 0).length;
  if (newUnallocated) add('new_unallocated', `${newUnallocated} new holding${newUnallocated > 1 ? 's' : ''} not allocated to a goal`);
  if (data.lastCasImportDate) {
    const days = daysBetween(data.lastCasImportDate, D);
    if (days > CAS_IMPORT_OVERDUE_DAYS) add('cas_overdue', `Last CAS import ${days} days ago`);
  }
  return alerts;
}

/** §12.7 merge: goal split of the new holding, weighted by each old holding's last value. */
export function mergeAllocationSplits(olds) {
  const total = olds.reduce((s, o) => s + o.value, 0);
  if (total <= 0) return [];
  const byGoal = new Map();
  for (const o of olds) for (const s of o.splits) sumMap(byGoal, s.goal_id, o.value * s.pct);
  return [...byGoal].map(([goal_id, weighted]) => ({ goal_id, pct: weighted / total }));
}

/** FR-31: share of income left after expenses, or null when no income was logged. */
export const savingsRate = (income, expense) => (income > 0 ? (income - expense) / income : null);

/**
 * FR-33: corpus needed to fund an inflation-linked yearly expense through retirement.
 * Discounting at the real return makes the result "in today's rupees", ready for a goal's cost.
 */
export function retirementCorpus({ monthlyExpensePaise, yearsToRetirement, yearsInRetirement, inflation, postReturn }) {
  const annual = monthlyExpensePaise * 12;
  const real = (1 + postReturn) / (1 + inflation) - 1;
  // Annuity-due: each year's withdrawal happens at the start of that year.
  const factor = real === 0
    ? yearsInRetirement
    : ((1 - (1 + real) ** -yearsInRetirement) / real) * (1 + real);
  const corpusToday = annual * factor;
  return {
    corpus_today_paise: Math.round(corpusToday),
    corpus_at_retirement_paise: Math.round(corpusToday * (1 + inflation) ** yearsToRetirement),
  };
}
