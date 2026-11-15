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
export function annualCommitmentsBreakdown(commitments, policies, perYear, D) {
  const active = commitments.filter((c) => c.is_active && oneTimeCounts(c, D));
  const paid = policies.filter((p) => p.is_active && !p.is_employer_cover);
  const recurring = active.reduce((sum, c) => sum + c.amount_per_payment_paise * (perYear[c.frequency] ?? 1), 0);
  const premiums = paid.reduce((sum, p) => sum + (p.annual_premium_paise ?? 0), 0);
  return {
    commitments_paise: recurring, commitment_count: active.length,
    premiums_paise: premiums, policy_count: paid.length,
    total_paise: recurring + premiums, monthly_sinking_fund_paise: Math.round((recurring + premiums) / 12),
  };
}

export const annualCommitmentsTotal = (commitments, policies, perYear, D) =>
  annualCommitmentsBreakdown(commitments, policies, perYear, D).total_paise;

const DAYS_PER_YEAR = 365;
const isOneTime = (c) => c.frequency === 'One-time';
/**
 * A one-time commitment counts only in the 12 months before its due date, and not at all once that
 * date has passed (it is then assumed paid; an alert asks to mark it inactive). Without a date it counts.
 */
function oneTimeCounts(c, D) {
  if (!isOneTime(c) || !D || !c.next_due_date) return true;
  const days = daysBetween(D, c.next_due_date);
  return days >= 0 && days <= DAYS_PER_YEAR;
}

/**
 * Annual commitments are a revolving fund, not a lump-sum goal: each bill fills up evenly between payments.
 * For each active bill (and each premium the family pays), what should be saved for it on D:
 *   cycle = 365 ÷ payments per year days (a premium or a one-time bill: 365)
 *   due date passed → the full amount · due a full cycle or more away → 0 · no due date → half the amount
 *   otherwise → amount × (cycle − days to due) ÷ cycle
 */
export function annualCommitmentsAccrual(commitments, policies, perYear, D) {
  const items = [];
  for (const c of commitments) {
    if (!c.is_active || !oneTimeCounts(c, D)) continue;
    const cycle = isOneTime(c) ? DAYS_PER_YEAR : DAYS_PER_YEAR / (perYear[c.frequency] ?? 1);
    items.push({ name: c.item, amount: c.amount_per_payment_paise, due: c.next_due_date ?? null, cycle });
  }
  for (const p of policies) {
    if (!p.is_active || p.is_employer_cover || !p.annual_premium_paise) continue;
    items.push({ name: `${p.policy_type} premium`, amount: p.annual_premium_paise, due: p.next_due_date ?? null, cycle: DAYS_PER_YEAR });
  }
  for (const it of items) {
    it.days_to_due = it.due ? daysBetween(D, it.due) : null;
    if (it.due == null) it.should_have = it.amount / 2;
    else if (it.days_to_due < 0) it.should_have = it.amount;
    else if (it.days_to_due >= it.cycle) it.should_have = 0;
    else it.should_have = (it.amount * (it.cycle - it.days_to_due)) / it.cycle;
  }
  /** Bills due on or before D + days, overdue ones included. */
  const dueWithin = (days) => items.filter((it) => it.due != null && it.days_to_due <= days);
  return {
    should_have_paise: Math.round(items.reduce((s, it) => s + it.should_have, 0)),
    missing_due_dates: items.filter((it) => it.due == null).length,
    dueWithin,
    items,
  };
}

/** Rupees for alert text, Indian grouping, no paise: ₹46,800. */
const rupees = (paise) => `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;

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
export function goalMetrics(goal, { earmarked, equityEarmarked, currentSip, costToday, year, annual }) {
  // Annual commitments (§6.3a): measured against what should be saved by today, topped up monthly.
  const revolving = goal.cost_mode === 'annual_commitments' && annual != null;
  const yearsLeft = revolving || goal.target_year == null ? 0 : Math.max(0, goal.target_year - year);
  const inflatedTarget = revolving ? annual.shouldHave : costToday * (1 + goal.inflation_rate) ** yearsLeft;
  const projected = earmarked * (1 + goal.expected_return) ** yearsLeft;
  const gap = Math.max(0, inflatedTarget - projected);
  const sip = revolving ? costToday / 12 : sipNeeded(gap, goal.expected_return, yearsLeft);

  let status;
  if (revolving) status = costToday === 0 ? 'Set target' : earmarked >= inflatedTarget ? 'On track' : 'Shortfall – top up now';
  else if (inflatedTarget === 0) status = 'Set target';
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
    priority: goal.priority,
    cost_mode: goal.cost_mode,
    lifecycle: goal.status,
    cost_today_paise: Math.round(costToday),
    target_year: goal.target_year,
    inflation_rate: goal.inflation_rate,
    expected_return: goal.expected_return,
    target_equity_pct: goal.target_equity_pct,
    years_left: yearsLeft,
    inflated_target_paise: Math.round(inflatedTarget),
    earmarked_paise: Math.round(earmarked),
    funded_pct: inflatedTarget > 0 ? earmarked / inflatedTarget : revolving && costToday > 0 ? 1 : 0,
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
function resolveAssets({ banks, holdings }, D) {
  const assets = [];
  const push = (kind, row, assetClass) => {
    const obs = latestOnOrBefore(row.observations, D);
    const value = obs ? obs.value_paise : 0;
    const stale = value > 0 && (isStale(obs.as_of_date, D) || Boolean(row.missing_since));
    assets.push({ kind, id: row.id, row, value, observed: obs?.as_of_date ?? null, stale, assetClass });
  };
  for (const b of banks) push('bank_account', b, 'Cash'); // Bank balances count as Cash (§6.4).
  for (const h of holdings) push('holding', h, h.asset_class);
  return assets;
}

function sumMap(map, key, amount) {
  map.set(key, (map.get(key) ?? 0) + amount);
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
    const equityShare = asset.assetClass === 'Equity' ? 1 : asset.assetClass === 'Hybrid' ? hybridWeight : 0;
    for (const s of splits) {
      sumMap(earmarkedByGoal, s.goal_id, asset.value * s.pct);
      sumMap(equityByGoal, s.goal_id, asset.value * s.pct * equityShare);
    }
  }

  const annualCommitments = annualCommitmentsTotal(commitments, policies, perYear, D);
  const accrual = annualCommitmentsAccrual(commitments, policies, perYear, D);
  const emergencyMonths = Number(settings.emergency_months);
  const sipTotalsByGoal = new Map();
  for (const s of sips) if (s.is_active && s.goal_id) sumMap(sipTotalsByGoal, s.goal_id, s.monthly_amount_paise);

  const goalRows = goals.map((g) => goalMetrics(g, {
    earmarked: earmarkedByGoal.get(g.id) ?? 0,
    equityEarmarked: equityByGoal.get(g.id) ?? 0,
    currentSip: sipTotalsByGoal.get(g.id) ?? 0,
    costToday: goalCostToday(g, { annualCommitments, emergencyMonths }),
    year,
    annual: { shouldHave: accrual.should_have_paise },
  }));
  const activeGoals = goalRows.filter((g) => g.lifecycle === 'active');

  const sumAssets = (kind) => assets.filter((a) => a.kind === kind).reduce((s, a) => s + a.value, 0);
  const bankTotal = sumAssets('bank_account');
  const investmentsTotal = sumAssets('holding');
  const grossAssets = bankTotal + investmentsTotal;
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
  const equityValue = (byClass.get('Equity') ?? 0) + hybridWeight * (byClass.get('Hybrid') ?? 0);

  const staleValue = assets.filter((a) => a.stale).reduce((s, a) => s + a.value, 0);

  const activePolicies = policies.filter((p) => p.is_active);
  const coverOf = (test) => activePolicies.filter((p) => test(p.policy_type))
    .reduce((s, p) => s + (p.sum_insured_paise ?? 0), 0);
  const nextDue = activePolicies.map((p) => p.next_due_date).filter((d) => d && d >= D).sort()[0] ?? null;

  const emergency = activeGoals.filter((g) => goals.find((x) => x.id === g.goal_id).cost_mode === 'emergency_months');
  const sinkingBalance = assets
    .filter((a) => a.kind === 'bank_account' && a.row.purpose === ANNUAL_COMMITMENTS_PURPOSE)
    .reduce((s, a) => s + a.value, 0);
  const annualGoal = activeGoals.find((g) => goals.find((x) => x.id === g.goal_id).cost_mode === 'annual_commitments');

  const statusCounts = {};
  for (const g of activeGoals) statusCounts[g.status] = (statusCounts[g.status] ?? 0) + 1;

  const summary = {
    bank_total_paise: bankTotal,
    investments_total_paise: investmentsTotal,
    liabilities_total_paise: liabilitiesTotal,
    gross_assets_paise: grossAssets,
    net_worth_paise: grossAssets - liabilitiesTotal,
    earmarked_paise: earmarked,
    unallocated_paise: grossAssets - earmarked,
    monthly_sip_paise: sips.filter((s) => s.is_active).reduce((a, s) => a + s.monthly_amount_paise, 0),
    annual_commitments_paise: annualCommitments,
    monthly_sinking_fund_paise: Math.round(annualCommitments / 12),
    sinking_fund_balance_paise: sinkingBalance,
    annual_commitments_goal_funded_pct: annualGoal ? annualGoal.funded_pct : null,
    annual_commitments_should_have_paise: accrual.should_have_paise,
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
    breakdowns: {
      owner: [...byOwner].map(([key, value_paise]) => ({ key, value_paise })).sort((a, b) => b.value_paise - a.value_paise),
      asset_class: [...byClass].map(([key, value_paise]) => ({ key, value_paise })).sort((a, b) => b.value_paise - a.value_paise),
    },
    assets: assets.map(({ row, ...a }) => a),
    last_value_date: data.lastValueDate ?? null,
    days_since_values: data.lastValueDate ? daysBetween(data.lastValueDate, D) : null,
    alerts: computeAlerts({ data, D, year, dueSoonDays, assets, activeGoals, staleValue, unallocatedHoldings, accrual, annualSaved: annualGoal ? annualGoal.earmarked_paise : sinkingBalance, annualMonthly: annualCommitments / 12 }),
  };
}

function computeAlerts({ data, D, year, dueSoonDays, assets, activeGoals, staleValue, unallocatedHoldings, accrual, annualSaved, annualMonthly }) {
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
    if (isOneTime(c) && days < 0) add('one_time_past', `${c.item} was a one-time payment due on ${displayDate(c.next_due_date)}. If it is paid, mark it inactive`);
  }
  // Bills due within the due-soon window (overdue ones included) that the money saved, plus the monthly
  // set-aside still to come before each due date, cannot cover. Checked in date order, so the first
  // shortfall is reported.
  let dueSoFar = 0;
  for (const it of accrual.dueWithin(dueSoonDays).sort((a, b) => a.days_to_due - b.days_to_due)) {
    dueSoFar += it.amount;
    const topUps = annualMonthly * (Math.max(0, it.days_to_due) / (DAYS_PER_YEAR / 12));
    if (annualSaved + topUps < dueSoFar) {
      add('annual_short', `Annual commitments: ${rupees(dueSoFar)} due by ${displayDate(it.days_to_due < 0 ? D : it.due)}, but only ${rupees(annualSaved)} is saved and the monthly set-aside will not cover the rest in time`);
      break;
    }
  }
  // FDs, RDs and bonds with a maturity date: warn ahead, and keep reminding while money sits in a matured one.
  for (const a of assets) {
    const date = a.row.maturity_date;
    if (!date || (a.kind === 'holding' && a.row.status !== 'active')) continue;
    const name = a.kind === 'bank_account' ? bankLabel(a.row) : a.row.name;
    const days = daysBetween(D, date);
    if (days < 0 && a.value > 0) add('matured', `Matured: ${name} matured on ${displayDate(date)}. Renew it (update the maturity date) or close it`);
    else if (days >= 0 && days <= dueSoonDays) add('maturity_due', `Maturing soon: ${name} matures on ${displayDate(date)} (${days} days)`);
  }
  // Money kept for annual commitments should also be allocated to that goal, or the goal reads less funded than it is.
  const annualGoals = data.goals.filter((g) => g.cost_mode === 'annual_commitments' && g.status === 'active');
  // Yearly bills with no goal to track them: the goals table has no row for them and nothing measures them.
  if (!annualGoals.length && annualMonthly > 0) {
    add('annual_no_goal', `Annual commitments of ${rupees(annualMonthly * 12)} a year have no goal tracking them. On Goals, add a goal with its cost set "From annual commitments"`);
  }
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
