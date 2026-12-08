import test from 'node:test';
import assert from 'node:assert/strict';
import * as calc from '../server/calc.js';

const D = '2026-11-10';
const settings = { hybrid_equity_weight: '0.5', due_soon_days: '45', emergency_months: '6' };
const goal = (over = {}) => ({
  id: 1, name: 'G', tier: 'T', priority: 'P', status: 'active', cost_mode: 'manual',
  cost_today_paise: 0, target_year: null, inflation_rate: 0.06, expected_return: 0.1,
  target_equity_pct: null, ...over,
});
const emptyData = (over = {}) => ({
  settings, banks: [], holdings: [], investmentAccounts: [], liabilities: [], goals: [],
  allocations: [], sips: [], policies: [], commitments: [], perYear: { Quarterly: 4, Annual: 1 }, ...over,
});

test('AT-1 car replacement goal', () => {
  const m = calc.goalMetrics(goal({ cost_today_paise: 120000000, target_year: 2031, expected_return: 0.08 }),
    { earmarked: 0, equityEarmarked: 0, currentSip: 0, costToday: 120000000, year: 2026 });
  assert.equal(m.years_left, 5);
  assert.equal(Math.round(m.inflated_target_paise / 100), 1605871);
  assert.ok(Math.abs(m.sip_needed_paise / 100 - 21855) <= 1, `sip ${m.sip_needed_paise / 100}`);
  assert.equal(m.status, 'SIP shortfall');
});

test('AT-2 units × price, 100% earmarked', () => {
  assert.equal(calc.valueFromUnits(1250.5, 245.3), 30674765);
  const r = calc.computeDashboard(emptyData({
    holdings: [{ id: 1, owner_name: 'Self', asset_class: 'Equity', observations: [{ as_of_date: D, value_paise: 30674765 }] }],
    goals: [goal({ cost_today_paise: 100 })],
    allocations: [{ asset_kind: 'holding', asset_id: 1, goal_id: 1, pct: 1, effective_from: D, effective_to: null }],
  }), D);
  assert.equal(r.goals[0].earmarked_paise, 30674765);
  assert.equal(r.summary.unallocated_paise, 0);
});

test('AT-3 annual commitments exclude employer cover', () => {
  const commitments = [{ is_active: 1, amount_per_payment_paise: 6000000, frequency: 'Quarterly' }];
  const policies = [
    { is_active: 1, is_employer_cover: 0, annual_premium_paise: 3000000 },
    { is_active: 1, is_employer_cover: 1, annual_premium_paise: 9900000 },
  ];
  const total = calc.annualCommitmentsTotal(commitments, policies, { Quarterly: 4 });
  assert.equal(total, 27000000);
  assert.equal(total / 12, 2250000);
});

test('AT-3 annual commitments breakdown separates premiums, counting each policy once', () => {
  const commitments = [
    { is_active: 1, amount_per_payment_paise: 6000000, frequency: 'Quarterly' },
    { is_active: 0, amount_per_payment_paise: 9900000, frequency: 'Annual' },
  ];
  const policies = [
    { is_active: 1, is_employer_cover: 0, annual_premium_paise: 3000000 },
    { is_active: 1, is_employer_cover: 1, annual_premium_paise: 9900000 },
    { is_active: 0, is_employer_cover: 0, annual_premium_paise: 9900000 },
  ];
  assert.deepEqual(calc.annualCommitmentsBreakdown(commitments, policies, { Quarterly: 4, Annual: 1 }), {
    commitments_paise: 24000000, commitment_count: 1, premiums_paise: 3000000, policy_count: 1,
    total_paise: 27000000, monthly_sinking_fund_paise: 2250000,
  });
});

test('FR-19a the Dashboard lists each yearly bill and paid premium, soonest due first', () => {
  const commitments = [
    { id: 1, is_active: 1, item: 'Society', category: 'Property Tax / Society', amount_per_payment_paise: 3600000, frequency: 'Annual', next_due_date: '2027-03-01' },
    { id: 2, is_active: 1, item: 'School fees', category: 'School Fees', amount_per_payment_paise: 6000000, frequency: 'Quarterly', next_due_date: '2026-12-05' },
    { id: 3, is_active: 0, item: 'Old club', category: 'Other', amount_per_payment_paise: 100, frequency: 'Annual', next_due_date: null },
    { id: 4, is_active: 1, item: 'Car service', category: 'Other', amount_per_payment_paise: 1200000, frequency: 'Annual', next_due_date: null },
  ];
  const policies = [
    { id: 9, is_active: 1, is_employer_cover: 0, policy_type: 'Term Life', insurer: 'Sample Life', annual_premium_paise: 2200000, next_due_date: '2026-12-15' },
    { id: 10, is_active: 1, is_employer_cover: 1, policy_type: 'Health - Individual', annual_premium_paise: 900000, next_due_date: '2026-12-01' },
  ];
  const rows = calc.annualCommitmentItems(commitments, policies, { Quarterly: 4, Annual: 1 });
  assert.deepEqual(rows.map((r) => r.item), ['School fees', 'Term Life, Sample Life', 'Society', 'Car service']);
  assert.deepEqual([rows[0].per_payment_paise, rows[0].yearly_paise, rows[0].monthly_paise], [6000000, 24000000, 2000000]);
  assert.equal(rows[1].category, 'Insurance premium');
  const total = rows.reduce((s, r) => s + r.yearly_paise, 0);
  assert.equal(total, calc.annualCommitmentsTotal(commitments, policies, { Quarterly: 4, Annual: 1 }), 'rows add up to the tile');
  const d = calc.computeDashboard(emptyData({ commitments, policies, perYear: { Quarterly: 4, Annual: 1 } }), D);
  assert.equal(d.annual_commitments.length, 4);
});

test('FR-19c each bill is covered, on track or short, paying bills in date order', () => {
  const perYear = { Quarterly: 4, Annual: 1 };
  const row = (item, next_due_date, per_payment_paise, frequency = 'Annual') => ({ item, next_due_date, per_payment_paise, frequency });
  const cover = (rows, saved, monthly) => calc.annualCommitmentsCoverage(rows, { saved, monthly, perYear, D }).map((r) => r.coverage);
  // D is 10-Nov-2026. Fees are quarterly, so the 10-Mar and 10-Jun instalments come before the June bill.
  const rows = () => [
    row('Overdue tax', '2026-11-01', 20000),
    row('Fees', '2026-12-10', 60000, 'Quarterly'),
    row('Society', '2027-06-20', 36000),
    row('Car service', null, 12000),
  ];
  const [tax, fees, society, car] = cover(rows(), 100000, 10000);
  assert.deepEqual([tax.status, tax.needed_paise, tax.set_aside_paise], ['covered', 20000, 0], 'overdue: only what is saved now');
  assert.deepEqual([fees.status, fees.needed_paise], ['covered', 80000], 'the overdue bill is paid first');
  // By 20-Jun: tax + fees in Dec, Mar and Jun + society = 2,36,000; saved 1,00,000 + 7 months × 10,000.
  assert.deepEqual([society.status, society.needed_paise, society.set_aside_paise, society.short_paise], ['short', 236000, 70000, 66000]);
  assert.deepEqual(car, { status: 'no_date' });

  const onTrack = cover(rows(), 100000, 20000)[2];
  assert.equal(onTrack.status, 'on_track', '1,00,000 + 7 × 20,000 = 2,40,000 is enough');
  assert.equal(cover(rows(), 0, 0)[0].status, 'short');
  assert.equal(cover(rows(), 0, 0)[0].short_paise, 20000);

  // The Dashboard runs it with the saved amount and the monthly set-aside.
  const d = calc.computeDashboard(emptyData({ commitments: [{ id: 1, is_active: 1, item: 'Fees', category: 'School Fees', amount_per_payment_paise: 60000, frequency: 'Quarterly', next_due_date: '2026-12-10' }], perYear }), D);
  // Nothing saved; a month of set-aside (2,40,000 a year ÷ 12) by 10-Dec leaves 40,000 short.
  assert.deepEqual([d.annual_commitments[0].coverage.status, d.annual_commitments[0].coverage.set_aside_paise, d.annual_commitments[0].coverage.short_paise], ['short', 20000, 40000]);
});

test('AT-5 allocation in force follows the effective dates', () => {
  const rows = [
    { goal_id: 1, effective_from: '2026-01-01', effective_to: '2026-11-30' },
    { goal_id: 2, effective_from: '2026-12-01', effective_to: null },
  ];
  assert.deepEqual(calc.allocationsInForce(rows, '2026-11-15').map((r) => r.goal_id), [1]);
  assert.deepEqual(calc.allocationsInForce(rows, '2026-12-15').map((r) => r.goal_id), [2]);
  assert.deepEqual(calc.allocationsInForce(rows, '2026-11-30').map((r) => r.goal_id), [1]);
});

test('AT-7 uses the latest observation on or before the date', () => {
  const obs = [{ as_of_date: '2026-10-01', value_paise: 1 }, { as_of_date: '2026-11-01', value_paise: 2 }];
  assert.equal(calc.latestOnOrBefore(obs, '2026-10-15').value_paise, 1);
  assert.equal(calc.latestOnOrBefore(obs, '2026-09-30'), null);
});

test('status ladder and r = 0 SIP', () => {
  const base = { earmarked: 0, equityEarmarked: 0, currentSip: 0, year: 2026 };
  assert.equal(calc.goalMetrics(goal(), { ...base, costToday: 0 }).status, 'Set target');
  assert.equal(calc.goalMetrics(goal(), { ...base, costToday: 100, earmarked: 100 }).status, 'On track');
  assert.equal(calc.goalMetrics(goal(), { ...base, costToday: 100 }).status, 'Shortfall – top up now');
  assert.equal(calc.goalMetrics(goal({ target_year: 2027 }), { ...base, costToday: 100, currentSip: 1000 }).status, 'On track with SIP');
  assert.equal(calc.sipNeeded(1200, 0, 1), 100);
});

test('hybrid counts at its equity weight and drift is flagged above 5 points', () => {
  const m = calc.goalMetrics(goal({ target_equity_pct: 0.4 }),
    { earmarked: 100, equityEarmarked: 50, currentSip: 0, costToday: 100, year: 2026 });
  assert.equal(m.actual_equity_pct, 0.5);
  assert.equal(m.drift_flag, true);
});

test('AT-9 insurance due-soon alert', () => {
  const r = calc.computeDashboard(emptyData({
    policies: [{ is_active: 1, is_employer_cover: 0, policy_type: 'Health - Individual', next_due_date: '2027-03-20' }],
  }), '2027-02-10');
  assert.ok(r.alerts.some((a) => a.type === 'insurance_due'));
});

test('FD maturity alerts for bank accounts and holdings', () => {
  const obs = [{ as_of_date: '2027-01-01', value_paise: 100000 }];
  const bank = (over) => ({ id: 1, owner_name: 'Self', purpose: 'Other', bank_name: 'SBI', account_type: 'Fixed Deposit', account_last4: '2222', observations: obs, ...over });
  const holding = (over) => ({ id: 2, owner_name: 'Self', status: 'active', name: 'Corp FD', instrument: 'Fixed Deposit', asset_class: 'Debt', observations: obs, ...over });
  const types = (data) => calc.computeDashboard(emptyData(data), '2027-02-10').alerts.filter((a) => a.type.startsWith('matur'));

  const soon = types({ banks: [bank({ maturity_date: '2027-03-01' })] });
  assert.equal(soon.length, 1);
  assert.equal(soon[0].type, 'maturity_due');
  assert.match(soon[0].message, /Self - SBI - Fixed Deposit - Other - ••2222 matures on .* \(19 days\)/);
  assert.equal(types({ banks: [bank({ maturity_date: '2027-12-01' })] }).length, 0, 'beyond the due-soon window');
  assert.equal(types({ holdings: [holding({ maturity_date: '2027-02-01' })] })[0].type, 'matured');
  assert.equal(types({ holdings: [holding({ maturity_date: '2027-02-01', status: 'closed' })] }).length, 0, 'closed holdings stay quiet');
  assert.equal(types({ banks: [bank({ maturity_date: '2027-02-01', observations: [{ as_of_date: '2027-02-05', value_paise: 0 }] })] }).length, 0, 'paid out');
});

test('stale values and net worth', () => {
  const r = calc.computeDashboard(emptyData({
    banks: [{ id: 1, owner_name: 'Self', purpose: 'Annual Commitments', observations: [{ as_of_date: '2026-01-01', value_paise: 500 }] }],
    liabilities: [{ id: 1, observations: [{ as_of_date: D, value_paise: 200 }] }],
  }), D);
  assert.equal(r.summary.net_worth_paise, 300);
  assert.equal(r.summary.stale_value_paise, 500);
  assert.equal(r.summary.sinking_fund_balance_paise, 500);
  assert.deepEqual(r.breakdowns.asset_class, [{ key: 'Cash', value_paise: 500 }]);
});

test('merge weights goal splits by last value', () => {
  const splits = calc.mergeAllocationSplits([
    { value: 60000000, splits: [{ goal_id: 1, pct: 1 }] },
    { value: 40000000, splits: [{ goal_id: 2, pct: 1 }] },
  ]);
  assert.deepEqual(splits, [{ goal_id: 1, pct: 0.6 }, { goal_id: 2, pct: 0.4 }]);
});

test('retirement corpus with zero real return is expense × years', () => {
  const r = calc.retirementCorpus({ monthlyExpensePaise: 100, yearsToRetirement: 0, yearsInRetirement: 25, inflation: 0.06, postReturn: 0.06 });
  assert.equal(r.corpus_today_paise, 100 * 12 * 25);
});

test('bank label: owner - bank - type - purpose - last 4, empty parts left out', async () => {
  const { bankLabel } = await import('../server/labels.js');
  const b = { owner_name: 'Self', bank_name: 'HDFC Bank', account_type: 'Savings', purpose: 'Salary', account_last4: '1234' };
  assert.equal(bankLabel(b), 'Self - HDFC Bank - Savings - Salary - ••1234');
  assert.equal(bankLabel(b, { withOwner: false }), 'HDFC Bank - Savings - Salary - ••1234');
  assert.equal(bankLabel({ ...b, account_last4: null }), 'Self - HDFC Bank - Savings - Salary');
  assert.equal(bankLabel({ ...b, account_last4: '' }), 'Self - HDFC Bank - Savings - Salary');
});

test('saved for annual commitments: the tile, the goal beside it, and the not-allocated alert', () => {
  const obs = [{ as_of_date: D, value_paise: 120000 }];
  const bank = (over) => ({ id: 1, owner_name: 'Self', bank_name: 'Sample Bank', account_type: 'Savings', purpose: 'Annual Commitments', account_last4: '3333', observations: obs, ...over });
  const annualGoal = goal({ id: 7, name: 'Yearly bills', cost_mode: 'annual_commitments' });
  const commitments = [{ is_active: 1, amount_per_payment_paise: 60000, frequency: 'Quarterly' }];
  const run = (over) => calc.computeDashboard(emptyData({ commitments, ...over }), D);
  const alerts = (r) => r.alerts.filter((a) => a.type === 'annual_unallocated');

  // Not allocated: nothing counts as saved (FR-19b), the goal shows 0%, and the alert names the account and the goal.
  let r = run({ banks: [bank(), bank({ id: 2, purpose: 'Household', account_last4: '1111' })], goals: [annualGoal] });
  assert.equal(r.summary.sinking_fund_balance_paise, 0, 'the purpose alone does not count once the goal exists');
  assert.equal(r.summary.annual_commitments_goal_funded_pct, 0);
  assert.deepEqual(alerts(r).map((a) => a.message), ['Self - Sample Bank - Savings - Annual Commitments - ••3333 holds money for annual commitments but is not allocated to the Yearly bills goal. Allocate it on the Allocations page']);

  // Allocated, even partly: no alert, and the goal is funded.
  r = run({ banks: [bank()], goals: [annualGoal], allocations: [{ asset_kind: 'bank_account', asset_id: 1, goal_id: 7, pct: 0.5, effective_from: '2026-01-01', effective_to: null }] });
  assert.equal(alerts(r).length, 0);
  assert.equal(r.summary.annual_commitments_goal_funded_pct, 60000 / 240000);

  // Quiet when there is nothing to fix: an empty account, no such goal, or the goal no longer active.
  assert.equal(alerts(run({ banks: [bank({ observations: [{ as_of_date: D, value_paise: 0 }] })], goals: [annualGoal] })).length, 0);
  assert.equal(alerts(run({ banks: [bank()], goals: [goal()] })).length, 0);
  assert.equal(alerts(run({ banks: [bank()], goals: [{ ...annualGoal, status: 'achieved' }] })).length, 0);
  assert.equal(run({ banks: [bank()] }).summary.annual_commitments_goal_funded_pct, null);
});

test('FR-19b saved for annual commitments is what is allocated to the goal, from any asset, at its share', () => {
  const obs = (v) => [{ as_of_date: D, value_paise: v }];
  const bank = (id, purpose, v) => ({ id, owner_name: 'Self', bank_name: 'Sample Bank', account_type: 'Savings', purpose, account_last4: String(id).repeat(4), observations: obs(v) });
  const alloc = (asset_kind, asset_id, goal_id, pct) => ({ asset_kind, asset_id, goal_id, pct, effective_from: '2026-01-01', effective_to: null });
  const annualGoal = goal({ id: 7, name: 'Yearly bills', cost_mode: 'annual_commitments' });
  const data = {
    commitments: [{ is_active: 1, amount_per_payment_paise: 1000000, frequency: 'Annual' }],
    banks: [bank(1, 'Household', 300000), bank(2, 'Household', 100000), bank(3, 'Annual Commitments', 50000)],
    holdings: [{ id: 9, name: 'Demo Liquid Fund', owner_name: 'Self', asset_class: 'Debt', observations: obs(200000) }],
    cashPlaces: [{ id: 4, location: 'Home safe', owner_name: 'Self', observations: obs(10000) }],
    goals: [annualGoal, goal({ id: 8, name: 'Holiday' })],
    allocations: [alloc('bank_account', 1, 7, 1), alloc('bank_account', 2, 7, 0.4), alloc('bank_account', 2, 8, 0.6),
      alloc('holding', 9, 7, 0.25), alloc('cash_place', 4, 7, 1)],
  };
  const r = calc.computeDashboard(emptyData(data), D);
  // 3,000 + 40% of 1,000 + 25% of 2,000 + 100 in cash. The Annual Commitments account is not allocated, so it does not count.
  assert.equal(r.summary.sinking_fund_balance_paise, 300000 + 40000 + 50000 + 10000);
  assert.equal(r.summary.sinking_fund_basis, 'allocation');
  assert.equal(r.summary.sinking_fund_balance_paise, r.goals.find((g) => g.goal_id === 7).earmarked_paise);
  assert.deepEqual(r.annual_saved.map((x) => [x.label, x.pct, x.saved_paise]), [
    ['Self - Sample Bank - Savings - Household - ••1111', 1, 300000],
    ['Self - Sample Bank - Savings - Household - ••2222', 0.4, 40000],
    ['Demo Liquid Fund', 0.25, 50000],
    ['Cash - Home safe', 1, 10000],
  ]);

  // With no active Annual Commitments goal, accounts with that purpose count in full.
  const none = calc.computeDashboard(emptyData({ ...data, goals: [goal({ id: 8 })] }), D);
  assert.equal(none.summary.sinking_fund_basis, 'purpose');
  assert.equal(none.summary.sinking_fund_balance_paise, 50000);
});

test('FR-18 goal horizon comes from the goal type and years left', () => {
  const at = (over) => calc.goalHorizon({ cost_mode: 'manual', target_year: null, ...over }, 2026);
  assert.equal(at({ cost_mode: 'emergency_months' }).label, 'Safety');
  assert.equal(at({ cost_mode: 'annual_commitments', target_year: 2040 }).label, 'Yearly bills');
  assert.equal(at({}).key, 'short'); // rolling goal with no year
  assert.equal(at({ target_year: 2020 }).years_left, 0); // past year counts as now
  assert.equal(at({ target_year: 2029 }).key, 'short'); // 3 years
  assert.equal(at({ target_year: 2030 }).key, 'medium'); // 4 years
  assert.equal(at({ target_year: 2033 }).key, 'medium'); // 7 years
  assert.equal(at({ target_year: 2034 }).key, 'long'); // 8 years
  const long = at({ target_year: 2046 });
  assert.deepEqual([long.years_left, long.suggested_equity_pct, long.suggested_return], [20, 0.6, 0.11]);
});

test('FR-18 goal metrics carry the horizon, and the snapshot tier matches it', () => {
  const m = calc.goalMetrics(goal({ cost_today_paise: 100000, target_year: 2030 }),
    { earmarked: 0, equityEarmarked: 0, currentSip: 0, costToday: 100000, year: 2026 });
  assert.equal(m.horizon, 'Medium term');
  assert.equal(m.tier, 'Medium term');
});

test('FR-40a addMonths clamps to the last day, and cash is due on the anniversary', () => {
  assert.equal(calc.addMonths('2026-08-31', 6), '2027-02-28');
  assert.equal(calc.addMonths('2026-01-15', 12), '2027-01-15');
  assert.equal(calc.cashUpdateDue(null, '2026-01-01', 6), true);
  assert.equal(calc.cashUpdateDue('2026-01-15', '2026-07-14', 6), false);
  assert.equal(calc.cashUpdateDue('2026-01-15', '2026-07-15', 6), true);
});
