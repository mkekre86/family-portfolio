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

  // Not allocated: the tile counts the account, the goal shows 0%, and the alert names the account and the goal.
  let r = run({ banks: [bank(), bank({ id: 2, purpose: 'Household', account_last4: '1111' })], goals: [annualGoal] });
  assert.equal(r.summary.sinking_fund_balance_paise, 120000, 'only the Annual Commitments account counts');
  assert.equal(r.summary.annual_commitments_goal_funded_pct, 0);
  assert.deepEqual(alerts(r).map((a) => a.message), ['Self - Sample Bank - Savings - Annual Commitments - ••3333 holds money for annual commitments but is not allocated to the Yearly bills goal. Allocate it on the Allocations page']);

  // Allocated, even partly: no alert, and the goal is funded.
  r = run({ banks: [bank()], goals: [annualGoal], allocations: [{ asset_kind: 'bank_account', asset_id: 1, goal_id: 7, pct: 0.5, effective_from: '2026-01-01', effective_to: null }] });
  assert.equal(alerts(r).length, 0);
  // The bill has no due date, so half of it (₹300) should be saved by now; ₹600 is allocated.
  assert.equal(r.summary.annual_commitments_goal_funded_pct, 60000 / 30000);

  // Quiet when there is nothing to fix: an empty account, no such goal, or the goal no longer active.
  assert.equal(alerts(run({ banks: [bank({ observations: [{ as_of_date: D, value_paise: 0 }] })], goals: [annualGoal] })).length, 0);
  assert.equal(alerts(run({ banks: [bank()], goals: [goal()] })).length, 0);
  assert.equal(alerts(run({ banks: [bank()], goals: [{ ...annualGoal, status: 'achieved' }] })).length, 0);
  assert.equal(run({ banks: [bank()] }).summary.annual_commitments_goal_funded_pct, null);
});

test('§6.3a annual commitments: what each bill should have built up by today', () => {
  const c = (over) => ({ is_active: 1, item: 'Bill', amount_per_payment_paise: 36500, frequency: 'Annual', next_due_date: null, ...over });
  const perYear = { Annual: 1, Quarterly: 4, Monthly: 12, 'One-time': 1 };
  const acc = (commitments, policies = []) => calc.annualCommitmentsAccrual(commitments, policies, perYear, D);
  const one = (over) => acc([c(over)]).should_have_paise;

  assert.equal(one({ next_due_date: calc.addDays(D, 100) }), 26500, '265 of 365 days built up');
  assert.equal(one({ next_due_date: calc.addDays(D, -3) }), 36500, 'overdue: the full amount');
  assert.equal(one({ next_due_date: calc.addDays(D, 365) }), 0, 'just paid: nothing yet');
  assert.equal(one({ next_due_date: calc.addDays(D, 400) }), 0, 'paid ahead');
  assert.equal(one({}), 18250, 'no due date: half');
  assert.equal(acc([c({})]).missing_due_dates, 1);
  // A quarterly bill builds up over about 91 days, not a year.
  assert.equal(one({ frequency: 'Quarterly', amount_per_payment_paise: 60000, next_due_date: calc.addDays(D, 20) }), Math.round(60000 * (365 / 4 - 20) / (365 / 4)));
  assert.equal(one({ is_active: 0, next_due_date: calc.addDays(D, -3) }), 0, 'inactive bills are left out');

  const policies = [
    { is_active: 1, is_employer_cover: 0, policy_type: 'Term Life', annual_premium_paise: 36500, next_due_date: calc.addDays(D, 65) },
    { is_active: 1, is_employer_cover: 1, policy_type: 'Health - Individual', annual_premium_paise: 99999, next_due_date: calc.addDays(D, -1) },
  ];
  assert.equal(acc([], policies).should_have_paise, 30000, 'premiums count, employer cover does not');
  assert.deepEqual(acc([c({ next_due_date: calc.addDays(D, 10) }), c({ next_due_date: calc.addDays(D, 60) }), c({ next_due_date: calc.addDays(D, -1) })])
    .dueWithin(45).map((it) => it.days_to_due), [10, -1], 'due within the window, overdue included');
});

test('§6.3a one-time commitments count only in the 12 months before they are due', () => {
  const perYear = { 'One-time': 1, Annual: 1 };
  const once = (days) => ({ is_active: 1, item: 'Car insurance excess', amount_per_payment_paise: 50000, frequency: 'One-time', next_due_date: days == null ? null : calc.addDays(D, days) });
  const total = (c) => calc.annualCommitmentsTotal([c], [], perYear, D);
  assert.equal(total(once(100)), 50000);
  assert.equal(total(once(500)), 0, 'more than a year away');
  assert.equal(total(once(-1)), 0, 'its date has passed');
  assert.equal(total(once(null)), 50000, 'no date: still counted');
  const r = calc.computeDashboard(emptyData({ perYear, commitments: [once(-1)] }), D);
  assert.deepEqual(r.alerts.filter((a) => a.type === 'one_time_past').map((a) => a.message),
    [`Car insurance excess was a one-time payment due on ${calc.displayDate(calc.addDays(D, -1))}. If it is paid, mark it inactive`]);
  assert.equal(r.summary.annual_commitments_paise, 0);
});

test('§6.3a the Annual Commitments goal is judged against what should be saved by today', () => {
  const perYear = { Quarterly: 4, Annual: 1 };
  // ₹600 quarterly due in 20 days (about ₹468 built up) + ₹365 a year due in 265 days (₹100 built up).
  const commitments = [
    { is_active: 1, item: 'School fees', amount_per_payment_paise: 60000, frequency: 'Quarterly', next_due_date: calc.addDays(D, 20) },
    { is_active: 1, item: 'Society', amount_per_payment_paise: 36500, frequency: 'Annual', next_due_date: calc.addDays(D, 265) },
  ];
  const shouldHave = Math.round(60000 * (365 / 4 - 20) / (365 / 4) + 10000);
  const annualGoal = goal({ id: 7, name: 'Annual Commitments', cost_mode: 'annual_commitments' });
  const run = (balance, goals = [annualGoal, goal({ id: 8, name: 'Car', cost_today_paise: 100000, target_year: 2030 })]) => calc.computeDashboard(emptyData({
    perYear, commitments, goals,
    banks: [{ id: 1, owner_name: 'Self', bank_name: 'Sample Bank', account_type: 'Savings', purpose: 'Annual Commitments', observations: [{ as_of_date: D, value_paise: balance }] }],
    allocations: [{ asset_kind: 'bank_account', asset_id: 1, goal_id: 7, pct: 1, effective_from: '2026-01-01', effective_to: null }],
  }), D);

  let r = run(shouldHave);
  let g = r.goals.find((x) => x.goal_id === 7);
  assert.equal(g.cost_today_paise, 60000 * 4 + 36500, 'cost today is still the yearly total');
  assert.equal(g.inflated_target_paise, shouldHave, 'target is what should be saved by now');
  assert.equal(g.status, 'On track', 'a fund that is exactly where it should be is on track');
  assert.equal(g.gap_paise, 0);
  assert.equal(g.funded_pct, 1);
  assert.equal(g.sip_needed_paise, Math.round(276500 / 12), 'SIP needed is the monthly set-aside');
  assert.equal(g.years_left, 0);
  assert.equal(r.summary.annual_commitments_should_have_paise, shouldHave);
  assert.equal(r.alerts.filter((a) => a.type === 'annual_short').length, 0);

  // ₹568 saved for a ₹600 bill due in 20 days: the next monthly top-up covers it, so no alarm.
  assert.ok(shouldHave < 60000);

  r = run(40000);
  g = r.goals.find((x) => x.goal_id === 7);
  assert.equal(g.status, 'Shortfall – top up now');
  assert.equal(g.gap_paise, shouldHave - 40000);
  // ₹400 saved + about ₹151 of monthly top-ups in the next 20 days is still short of the ₹600 bill.
  assert.deepEqual(r.alerts.filter((a) => a.type === 'annual_short').map((a) => a.message),
    [`Annual commitments: ₹600 due by ${calc.displayDate(calc.addDays(D, 20))}, but only ₹400 is saved and the monthly set-aside will not cover the rest in time`]);

  // ₹450 + ₹151 covers the bill in time: behind on the goal, but no alarm about the due date.
  r = run(45000);
  assert.equal(r.goals.find((x) => x.goal_id === 7).status, 'Shortfall – top up now');
  assert.equal(r.alerts.filter((a) => a.type === 'annual_short').length, 0);


  // Other goals keep the lump-sum maths.
  const car = r.goals.find((x) => x.goal_id === 8);
  assert.equal(car.inflated_target_paise, Math.round(100000 * 1.06 ** (2030 - 2026)));
  assert.equal(r.goals.find((x) => x.goal_id === 7).cost_mode, 'annual_commitments');

  // With no bills at all, there is nothing to aim for.
  assert.equal(calc.computeDashboard(emptyData({ goals: [annualGoal] }), D).goals[0].status, 'Set target');
});

test('an alert asks for a goal when annual commitments have none', () => {
  const commitments = [{ is_active: 1, item: 'Fees', amount_per_payment_paise: 6000000, frequency: 'Quarterly', next_due_date: calc.addDays(D, 60) }];
  const alerts = (over) => calc.computeDashboard(emptyData({ commitments, ...over }), D).alerts.filter((a) => a.type === 'annual_no_goal').map((a) => a.message);
  assert.deepEqual(alerts({ goals: [goal()] }), ['Annual commitments of ₹2,40,000 a year have no goal tracking them. On Goals, add a goal with its cost set "From annual commitments"']);
  assert.deepEqual(alerts({ goals: [goal({ cost_mode: 'annual_commitments' })] }), [], 'quiet once a goal tracks them');
  assert.equal(alerts({ goals: [goal({ cost_mode: 'annual_commitments', status: 'achieved' })] }).length, 1, 'an achieved goal no longer tracks them');
  assert.deepEqual(alerts({ commitments: [], goals: [] }), [], 'quiet with no commitments');
  assert.deepEqual(alerts({ commitments: [{ ...commitments[0], is_active: 0 }] }), [], 'quiet when every commitment is inactive');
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
