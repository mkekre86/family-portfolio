import test from 'node:test';
import assert from 'node:assert/strict';
import { addGoal, addHolding, addInvestmentAccount, dashboard, memberId, must, startApp } from './helpers/server.js';

const D = '2026-11-10';

async function withApp(fn, opts) {
  const app = await startApp(opts);
  try { await fn(app); } finally { await app.close(); }
}

async function holdingWithValue(app, value, date = D) {
  const acct = await addInvestmentAccount(app, 'Self');
  const h = await addHolding(app, acct.id, 'Fund');
  await must(app.post(`/holdings/${h.id}/valuations`, { asOfDate: date, value }));
  return h;
}

test('AT-11 setup wizard runs once', () => withApp(async (app) => {
  assert.equal((await app.get('/setup/status')).body.needsSetup, true);
  await must(app.post('/setup', { householdName: 'H', members: [{ name: 'Self' }], loadStarterGoals: true }));
  assert.equal((await app.get('/setup/status')).body.needsSetup, false);
  assert.equal((await app.get('/goals')).body.length, 4);
  assert.equal((await app.post('/setup', { householdName: 'H', members: [{ name: 'X' }] })).status, 409);
}, { setup: false }));

test('health reports version and schema', () => withApp(async (app) => {
  const h = await must(app.get('/health'));
  assert.equal(h.status, 'ok');
  assert.equal(h.schemaVersion, 14);
}));

test('the page links a favicon, a touch icon and a web app manifest whose icons are all served', () => withApp(async (app) => {
  const root = app.base.replace(/\/api$/, '');
  const page = await (await fetch(`${root}/`)).text();
  const links = [...page.matchAll(/<link rel="(?:icon|apple-touch-icon|manifest)" href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(links, ['icons/favicon.svg', 'icons/favicon-32.png', 'icons/apple-touch-icon.png', 'manifest.webmanifest']);
  const manifest = await (await fetch(`${root}/manifest.webmanifest`)).json();
  assert.equal(manifest.name, 'Family Portfolio');
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'));
  for (const href of [...links, ...manifest.icons.map((i) => i.src), 'icons/mark.svg']) {
    const res = await fetch(`${root}/${href}`);
    assert.equal(res.status, 200, href);
    assert.ok((await res.arrayBuffer()).byteLength > 100, href);
  }
}));

test('AT-2 units × NAV through the API, 100% earmarked', () => withApp(async (app) => {
  const goal = await addGoal(app, 'Retirement');
  const acct = await addInvestmentAccount(app, 'Self');
  const h = await addHolding(app, acct.id, 'Fund', { valuation_mode: 'units_price' });
  await must(app.post(`/holdings/${h.id}/valuations`, { asOfDate: D, units: 1250.5, price: 245.3 }));
  await must(app.put(`/allocations/holding/${h.id}`, { effectiveFrom: D, splits: [{ goalId: goal.id, pct: 1 }] }));
  const d = await dashboard(app, D);
  assert.equal(d.summary.investments_total_paise, 30674765);
  assert.equal(d.goals[0].earmarked_paise, 30674765);
}));

test('AT-3 annual commitments goal', () => withApp(async (app) => {
  await must(app.post('/commitments', { item: 'Fees', category: 'School Fees', amount_per_payment_paise: 6000000, frequency: 'Quarterly' }));
  await must(app.post('/insurance', { policy_type: 'Term Life', annual_premium_paise: 3000000 }));
  await must(app.post('/insurance', { policy_type: 'Health - Individual', annual_premium_paise: 500000, is_employer_cover: 1, sum_insured_paise: 100 }));
  await addGoal(app, 'Annual', { cost_mode: 'annual_commitments', target_year: null });
  const d = await dashboard(app, D);
  assert.equal(d.goals[0].cost_today_paise, 27000000);
  assert.equal(d.summary.monthly_sinking_fund_paise, 2250000);
  assert.equal(d.summary.health_cover_paise, 100);
}));

test('AT-3 commitments summary matches the dashboard total', () => withApp(async (app) => {
  await must(app.post('/commitments', { item: 'Fees', category: 'School Fees', amount_per_payment_paise: 6000000, frequency: 'Quarterly' }));
  await must(app.post('/insurance', { policy_type: 'Term Life', annual_premium_paise: 3000000 }));
  const s = await must(app.get('/commitments/summary'));
  assert.equal(s.premiums_paise, 3000000);
  assert.equal(s.policy_count, 1);
  assert.equal(s.total_paise, (await dashboard(app, D)).summary.annual_commitments_paise);
  assert.equal((await must(app.get('/commitments'))).length, 1, 'the list route still works beside /summary');
}));

test('AT-3 commitments summary with nothing entered is all zeros', () => withApp(async (app) => {
  assert.deepEqual(await must(app.get('/commitments/summary')), {
    commitments_paise: 0, commitment_count: 0, premiums_paise: 0, policy_count: 0, total_paise: 0, monthly_sinking_fund_paise: 0,
    saved_paise: 0, saved_basis: 'purpose', saved_accounts: [], goal_funded_pct: null,
  });
}));

test('AT-3 commitments summary shows what is saved, and the purpose list says Annual Commitments', () => withApp(async (app) => {
  const purposes = (await must(app.get('/lookups'))).filter((l) => l.category === 'bank_purpose').map((l) => l.value);
  assert.ok(purposes.includes('Annual Commitments'));
  assert.ok(!purposes.includes('Sinking Fund'));
  const bank = await must(app.post('/bank-accounts', { owner_member_id: memberId(app, 'Self'), bank_name: 'Sample Bank', account_type: 'Savings', purpose: 'Annual Commitments', account_last4: '3333' }));
  await must(app.post(`/bank-accounts/${bank.id}/balances`, { asOfDate: D, balance: 1500000 }));
  const s = await must(app.get(`/commitments/summary?asOf=${D}`));
  assert.equal(s.saved_paise, 1500000);
  assert.deepEqual(s.saved_accounts, [{ kind: 'bank_account', id: bank.id, label: 'Self - Sample Bank - Savings - Annual Commitments - ••3333', pct: 1, saved_paise: 1500000 }]);
}));

test('FR-19b commitments summary counts a Household account allocated to the Annual Commitments goal', () => withApp(async (app) => {
  const goal = await addGoal(app, 'Annual Commitments', { cost_mode: 'annual_commitments', cost_today_paise: 0, target_year: null });
  const bank = await must(app.post('/bank-accounts', { owner_member_id: memberId(app, 'Self'), bank_name: 'Sample Bank', account_type: 'Savings', purpose: 'Household', account_last4: '1111' }));
  await must(app.post(`/bank-accounts/${bank.id}/balances`, { asOfDate: D, balance: 2000000 }));
  let s = await must(app.get(`/commitments/summary?asOf=${D}`));
  assert.deepEqual([s.saved_basis, s.saved_paise, s.saved_accounts], ['allocation', 0, []]);
  await must(app.put(`/allocations/bank_account/${bank.id}`, { effectiveFrom: D, splits: [{ goalId: goal.id, pct: 0.5 }] }));
  s = await must(app.get(`/commitments/summary?asOf=${D}`));
  assert.equal(s.saved_paise, 1000000);
  assert.deepEqual(s.saved_accounts.map((a) => [a.label, a.pct]), [['Self - Sample Bank - Savings - Household - ••1111', 0.5]]);
  assert.equal((await dashboard(app, D)).summary.sinking_fund_balance_paise, 1000000);
}));

test('AT-3 commitments summary leaves out employer cover and inactive rows', () => withApp(async (app) => {
  const fees = await must(app.post('/commitments', { item: 'Fees', category: 'School Fees', amount_per_payment_paise: 6000000, frequency: 'Quarterly' }));
  await must(app.post('/commitments', { item: 'Old club', category: 'Other', amount_per_payment_paise: 1000000, frequency: 'Annual', is_active: 0 }));
  await must(app.post('/insurance', { policy_type: 'Term Life', annual_premium_paise: 3000000 }));
  await must(app.post('/insurance', { policy_type: 'Health - Individual', annual_premium_paise: 500000, is_employer_cover: 1 }));
  await must(app.post('/insurance', { policy_type: 'Vehicle', annual_premium_paise: 800000, is_active: 0 }));
  const s = await must(app.get('/commitments/summary'));
  assert.deepEqual([s.commitment_count, s.policy_count, s.total_paise], [1, 1, 27000000]);
  assert.equal((await must(app.get(`/commitments/${fees.id}`))).item, 'Fees', 'GET by id is not shadowed by /summary');
}));

test('AT-4 over-allocation is rejected with 409', () => withApp(async (app) => {
  const a = await addGoal(app, 'A');
  const b = await addGoal(app, 'B');
  const h = await holdingWithValue(app, 100);
  const r = await app.put(`/allocations/holding/${h.id}`, { effectiveFrom: D, splits: [{ goalId: a.id, pct: 0.6 }, { goalId: b.id, pct: 0.5 }] });
  assert.equal(r.status, 409);
}));

test('FR-11 bulk allocation applies one split to several assets and keeps history', () => withApp(async (app) => {
  const a = await addGoal(app, 'A');
  const b = await addGoal(app, 'B');
  const h1 = await holdingWithValue(app, 1000, '2026-01-01');
  const h2 = await holdingWithValue(app, 3000, '2026-01-01');
  const bank = await must(app.post('/bank-accounts', { owner_member_id: memberId(app, 'Self'), bank_name: 'B', account_type: 'Fixed Deposit', purpose: 'Other' }));
  await must(app.post(`/bank-accounts/${bank.id}/balances`, { asOfDate: '2026-01-01', balance: 2000 }));
  await must(app.put(`/allocations/holding/${h1.id}`, { effectiveFrom: '2026-01-01', splits: [{ goalId: b.id, pct: 1 }] }));

  const assets = [{ kind: 'holding', id: h1.id }, { kind: 'holding', id: h2.id }, { kind: 'bank_account', id: bank.id }];
  const r = await must(app.put('/allocations/bulk', { effectiveFrom: '2026-06-01', assets, splits: [{ goalId: a.id, pct: 0.6 }, { goalId: b.id, pct: 0.4 }] }));
  assert.equal(r.updated, 3);
  const earmark = (d, id) => d.goals.find((g) => g.goal_id === id).earmarked_paise;
  const june = await dashboard(app, '2026-06-15');
  assert.equal(earmark(june, a.id), 3600);
  assert.equal(earmark(june, b.id), 2400);
  // h1's earlier split still applies before the effective date.
  const march = await dashboard(app, '2026-03-15');
  assert.equal(earmark(march, b.id), 1000);
  assert.equal(app.db.prepare("SELECT effective_to FROM allocation WHERE asset_id = ? AND asset_kind = 'holding' AND effective_from = '2026-01-01'").get(h1.id).effective_to, '2026-05-31');
}));

test('FR-11a an Emergency or Annual Commitments account is allocated 100% to that goal when nothing else is', () => withApp(async (app) => {
  const self = memberId(app, 'Self');
  const goalOf = (mode) => app.db.prepare("SELECT id, name FROM goal WHERE cost_mode = ? AND status = 'active'").get(mode);
  const splits = (id) => app.db.prepare("SELECT goal_id, pct, effective_from, effective_to FROM allocation WHERE asset_kind = 'bank_account' AND asset_id = ? ORDER BY id").all(id);
  await addGoal(app, 'Emergency Fund', { cost_mode: 'emergency_months', cost_today_paise: 0, target_year: null });
  await addGoal(app, 'Annual Commitments', { cost_mode: 'annual_commitments', cost_today_paise: 0, target_year: null });
  const emergency = goalOf('emergency_months');
  const annual = goalOf('annual_commitments');

  // New account: allocated, and the response says so.
  const e = await must(app.post('/bank-accounts', { owner_member_id: self, bank_name: 'E', account_type: 'Savings', purpose: 'Emergency' }));
  assert.equal(e.notice, `Saved. Allocated 100% to ${emergency.name}`);
  assert.deepEqual(splits(e.id).map((r) => [r.goal_id, r.pct, r.effective_to]), [[emergency.id, 1, null]]);

  // Changing the purpose of an account that never had an allocation back-dates to its first balance.
  const h = await must(app.post('/bank-accounts', { owner_member_id: self, bank_name: 'H', account_type: 'Savings', purpose: 'Household' }));
  assert.equal(h.notice, undefined);
  await must(app.post(`/bank-accounts/${h.id}/balances`, { asOfDate: '2026-02-01', balance: 5000 }));
  const moved = await must(app.put(`/bank-accounts/${h.id}`, { purpose: 'Annual Commitments' }));
  assert.equal(moved.auto_allocated_goal_id, annual.id);
  assert.deepEqual(splits(h.id).map((r) => [r.goal_id, r.effective_from]), [[annual.id, '2026-02-01']]);

  // An account already allocated is left alone, and so is an edit that keeps the purpose.
  const other = await addGoal(app, 'Holiday');
  const s = await must(app.post('/bank-accounts', { owner_member_id: self, bank_name: 'S', account_type: 'Savings', purpose: 'Other' }));
  await must(app.put(`/allocations/bank_account/${s.id}`, { effectiveFrom: '2026-01-01', splits: [{ goalId: other.id, pct: 0.3 }] }));
  const kept = await must(app.put(`/bank-accounts/${s.id}`, { purpose: 'Emergency' }));
  assert.equal(kept.notice, undefined);
  assert.deepEqual(splits(s.id).map((r) => [r.goal_id, r.pct]), [[other.id, 0.3]]);
  await must(app.put(`/allocations/bank_account/${e.id}`, { effectiveFrom: '2026-01-01', splits: [] }));
  const again = await must(app.put(`/bank-accounts/${e.id}`, { bank_name: 'E2' }));
  assert.equal(again.notice, undefined, 'removing the allocation by hand sticks');

  // No active goal of that type: nothing happens.
  app.db.prepare("UPDATE goal SET status = 'achieved' WHERE id = ?").run(emergency.id);
  const n = await must(app.post('/bank-accounts', { owner_member_id: self, bank_name: 'N', account_type: 'Savings', purpose: 'Emergency' }));
  assert.equal(n.notice, undefined);
  assert.deepEqual(splits(n.id), []);
}));

test('FR-11 bulk allocation changes nothing when any part is invalid', () => withApp(async (app) => {
  const a = await addGoal(app, 'A');
  const h = await holdingWithValue(app, 100);
  const count = () => app.db.prepare('SELECT COUNT(*) AS n FROM allocation').get().n;
  const split = [{ goalId: a.id, pct: 1 }];
  assert.equal((await app.put('/allocations/bulk', { effectiveFrom: D, assets: [{ kind: 'holding', id: h.id }, { kind: 'holding', id: 9999 }], splits: split })).status, 404);
  assert.equal((await app.put('/allocations/bulk', { effectiveFrom: D, assets: [{ kind: 'holding', id: h.id }], splits: [{ goalId: a.id, pct: 1.2 }] })).status, 400);
  assert.equal((await app.put('/allocations/bulk', { effectiveFrom: D, assets: [], splits: split })).status, 400);
  assert.equal((await app.put('/allocations/bulk', { effectiveFrom: D, assets: [{ kind: 'holding', id: h.id }, { kind: 'holding', id: h.id }], splits: split })).status, 400);
  assert.equal((await app.put('/allocations/bulk', { effectiveFrom: D, assets: [{ kind: 'liability', id: 1 }], splits: split })).status, 400);
  assert.equal(count(), 0);
}));

test('bank accounts carry one label everywhere they are listed', () => withApp(async (app) => {
  const self = memberId(app, 'Self');
  const bank = await must(app.post('/bank-accounts', { owner_member_id: self, bank_name: 'HDFC Bank', account_type: 'Savings', purpose: 'Salary', account_last4: '1234' }));
  await must(app.post('/bank-accounts', { owner_member_id: self, bank_name: 'Axis', account_type: 'Current', purpose: 'Other' }));
  const list = await must(app.get('/bank-accounts'));
  assert.deepEqual(list.map((b) => b.label), ['Self - Axis - Current - Other', 'Self - HDFC Bank - Savings - Salary - ••1234']);
  // Owner has its own column on these screens, so the name leaves it out.
  const grid = await must(app.get(`/observations/grid?asOf=${D}`));
  assert.equal(grid.bank.find((b) => b.id === bank.id).name, 'HDFC Bank - Savings - Salary - ••1234');
  const alloc = await must(app.get(`/allocations?asOf=${D}`));
  assert.equal(alloc.assets.find((a) => a.asset_kind === 'bank_account' && a.asset_id === bank.id).name, 'HDFC Bank - Savings - Salary - ••1234');
}));

test('the SIP list names the debit account in full, owner included', () => withApp(async (app) => {
  const self = memberId(app, 'Self');
  const bank = await must(app.post('/bank-accounts', { owner_member_id: self, bank_name: 'Sample Bank', account_type: 'Salary', purpose: 'Salary', account_last4: '1111' }));
  await must(app.post('/sips', { owner_member_id: self, scheme_name: 'Demo Fund', instalment_amount_paise: 100000, debit_bank_account_id: bank.id }));
  await must(app.post('/sips', { owner_member_id: self, scheme_name: 'No Account Fund', instalment_amount_paise: 100000 }));
  let list = await must(app.get('/sips'));
  assert.deepEqual(list.map((r) => r.debit_account_label), ['Self - Sample Bank - Salary - Salary - ••1111', null]);
  assert.equal(list[1].owner_name, 'Self', 'the owner is still sent for SIPs without an account');
  await must(app.put(`/bank-accounts/${bank.id}`, { is_active: 0 }));
  list = await must(app.get('/sips'));
  assert.equal(list[0].debit_account_label, 'Self - Sample Bank - Salary - Salary - ••1111 (inactive)');
}));

test('weekly and stock SIPs count at their monthly equivalent', () => withApp(async (app) => {
  const goal = await addGoal(app, 'Retirement');
  const self = memberId(app, 'Self');
  const weekly = await must(app.post('/sips', { owner_member_id: self, scheme_name: 'Sample Bank Ltd', sip_type: 'Stock', frequency: 'Weekly', instalment_amount_paise: 100000, debit_weekday: 1, debit_day: 5, goal_id: goal.id }));
  assert.equal(weekly.monthly_amount_paise, 433333, '₹1,000 a week = ₹4,333.33 a month');
  assert.equal(weekly.debit_day, null, 'a weekly SIP has no day of month');
  assert.equal(weekly.sip_type, 'Stock');
  const monthly = await must(app.post('/sips', { owner_member_id: self, scheme_name: 'Fund', instalment_amount_paise: 500000, debit_day: 5, goal_id: goal.id }));
  assert.equal(monthly.frequency, 'Monthly');
  assert.equal(monthly.sip_type, 'Mutual Fund');
  assert.equal(monthly.monthly_amount_paise, 500000);

  let d = await dashboard(app, D);
  assert.equal(d.summary.monthly_sip_paise, 933333);
  assert.equal(d.goals[0].current_sip_paise, 933333);

  // Changing only the frequency or only the amount re-derives the monthly figure.
  const toMonthly = await must(app.put(`/sips/${weekly.id}`, { frequency: 'Monthly', debit_day: 7 }));
  assert.equal(toMonthly.monthly_amount_paise, 100000);
  assert.equal(toMonthly.debit_weekday, null);
  const bigger = await must(app.put(`/sips/${monthly.id}`, { instalment_amount_paise: 600000 }));
  assert.equal(bigger.monthly_amount_paise, 600000);
  d = await dashboard(app, D);
  assert.equal(d.summary.monthly_sip_paise, 700000);

  assert.equal((await app.post('/sips', { owner_member_id: self, scheme_name: 'X', frequency: 'Daily', instalment_amount_paise: 100 })).status, 400);
  assert.equal((await app.post('/sips', { owner_member_id: self, scheme_name: 'X', sip_type: 'Bond', instalment_amount_paise: 100 })).status, 400);
  assert.equal((await app.post('/sips', { owner_member_id: self, scheme_name: 'X' })).status, 400, 'amount is required');
}));

test('AT-5 changing an allocation keeps history', () => withApp(async (app) => {
  const a = await addGoal(app, 'A');
  const b = await addGoal(app, 'B');
  const h = await holdingWithValue(app, 1000, '2026-01-01');
  await must(app.put(`/allocations/holding/${h.id}`, { effectiveFrom: '2026-01-01', splits: [{ goalId: a.id, pct: 1 }] }));
  await must(app.put(`/allocations/holding/${h.id}`, { effectiveFrom: '2026-12-01', splits: [{ goalId: b.id, pct: 1 }] }));
  const old = app.db.prepare('SELECT effective_to FROM allocation WHERE goal_id = ?').get(a.id);
  assert.equal(old.effective_to, '2026-11-30');
  const earmark = (d, id) => d.goals.find((g) => g.goal_id === id).earmarked_paise;
  const nov = await dashboard(app, '2026-11-15');
  assert.equal(earmark(nov, a.id), 1000);
  assert.equal(earmark(nov, b.id), 0);
  const dec = await dashboard(app, '2026-12-15');
  assert.equal(earmark(dec, a.id), 0);
  assert.equal(earmark(dec, b.id), 1000);
}));

const journey = (app) => must(app.get('/journey'));
const onDay = (app, day) => { app.ctx.today = () => day; };
const pointFor = (j, month) => j.points.find((p) => p.month === month);
const pause = () => new Promise((resolve) => setTimeout(resolve, 5));

test('FR-14 the current month appears by itself and updates itself', () => withApp(async (app) => {
  onDay(app, D);
  const h = await holdingWithValue(app, 100);
  const first = pointFor(await journey(app), '2026-11');
  assert.deepEqual([first.is_open, first.as_of_date, first.net_worth_paise], [true, D, 100]);
  await must(app.post(`/holdings/${h.id}/valuations`, { asOfDate: D, value: 250 }));
  const again = pointFor(await journey(app), '2026-11');
  assert.deepEqual([again.id, again.net_worth_paise], [first.id, 250]);
}));

test('AT-6 a month freezes when it ends, and later edits never change it', () => withApp(async (app) => {
  const goal = await addGoal(app, 'G', { cost_today_paise: 100000 });
  onDay(app, D);
  await holdingWithValue(app, 100);
  await journey(app);
  onDay(app, '2027-02-03');
  const j = await journey(app);
  assert.deepEqual(j.points.map((p) => [p.month, p.as_of_date, p.is_open]),
    [['2026-11', '2026-11-30', false], ['2026-12', '2026-12-31', false], ['2027-01', '2027-01-31', false], ['2027-02', '2027-02-03', true]]);
  assert.equal(pointFor(j, '2027-01').carried_forward, true);
  const nov = pointFor(j, '2026-11');
  const frozen = (await must(app.get(`/snapshots/${nov.id}`))).goals[0].inflated_target_paise;
  await must(app.put(`/goals/${goal.id}`, { inflation_rate: 0.12 }));
  assert.equal((await must(app.get(`/snapshots/${nov.id}`))).goals[0].inflated_target_paise, frozen);
  const open = await must(app.get(`/snapshots/${pointFor(j, '2027-02').id}`));
  assert.notEqual(open.goals[0].inflated_target_paise, frozen);
}));

test('a value saved after a month froze marks it out of date until refreshed', () => withApp(async (app) => {
  onDay(app, D);
  const h = await holdingWithValue(app, 100);
  await journey(app);
  onDay(app, '2026-12-02');
  const nov = pointFor(await journey(app), '2026-11');
  const review = await must(app.post('/reviews', { review_type: 'monthly', review_date: '2026-12-02', snapshot_id: nov.id }));
  await pause();
  await must(app.post(`/holdings/${h.id}/valuations`, { asOfDate: '2026-11-20', value: 400 }));
  const stale = pointFor(await journey(app), '2026-11');
  assert.deepEqual([stale.is_out_of_date, stale.net_worth_paise], [true, 100]);
  assert.equal((await app.post(`/snapshots/${nov.id}/refresh`)).status, 400);
  const before = app.backups().length;
  await must(app.post(`/snapshots/${nov.id}/refresh?confirm=1`));
  assert.equal(app.backups().length, before + 1);
  const fresh = pointFor(await journey(app), '2026-11');
  assert.deepEqual([fresh.id, fresh.is_out_of_date, fresh.net_worth_paise], [nov.id, false, 400]);
  assert.equal((await must(app.get(`/reviews/${review.id}`))).snapshot_id, nov.id);
}));

test('only frozen months can be deleted, and missing months can be added back', () => withApp(async (app) => {
  onDay(app, D);
  await holdingWithValue(app, 100, '2026-09-15');
  let j = await journey(app);
  assert.deepEqual(j.missing_months, ['2026-09', '2026-10']);
  assert.equal((await must(app.post('/snapshots/fill-missing'))).added, 2);
  j = await journey(app);
  assert.deepEqual(j.points.map((p) => p.month), ['2026-09', '2026-10', '2026-11']);
  assert.equal((await app.del(`/snapshots/${pointFor(j, '2026-11').id}?confirm=1`)).status, 400);
  const sep = pointFor(j, '2026-09').id;
  assert.equal((await app.del(`/snapshots/${sep}`)).status, 400);
  await must(app.del(`/snapshots/${sep}?confirm=1`));
  assert.deepEqual((await journey(app)).missing_months, ['2026-09']);
}));

test('AT-7 dashboard uses the latest value on or before the date', () => withApp(async (app) => {
  const h = await holdingWithValue(app, 100, '2026-10-01');
  await must(app.post(`/holdings/${h.id}/valuations`, { asOfDate: '2026-11-01', value: 200 }));
  assert.equal((await dashboard(app, '2026-10-15')).summary.investments_total_paise, 100);
}));

test('FR-8 bulk save is all-or-nothing', () => withApp(async (app) => {
  const bank = await must(app.post('/bank-accounts', { owner_member_id: memberId(app, 'Self'), bank_name: 'B', account_type: 'Savings', purpose: 'Other' }));
  const bad = await app.post('/observations/bulk', { asOfDate: D, bank: [{ id: bank.id, balance: 500 }, { id: 9999, balance: 1 }] });
  assert.equal(bad.status, 404);
  assert.equal(app.db.prepare('SELECT COUNT(*) n FROM bank_balance').get().n, 0);
  await must(app.post('/observations/bulk', { asOfDate: D, bank: [{ id: bank.id, balance: 500 }] }));
  await must(app.post('/observations/bulk', { asOfDate: D, bank: [{ id: bank.id, balance: 700 }] }));
  const rows = app.db.prepare('SELECT balance_paise FROM bank_balance').all();
  assert.deepEqual(rows, [{ balance_paise: 700 }]);
}));

test('FR-5 validation reports fields; last4 is enforced', () => withApp(async (app) => {
  const r = await app.post('/bank-accounts', { owner_member_id: memberId(app, 'Self'), bank_name: 'B', account_type: 'Savings', purpose: 'Other', account_last4: '123456789' });
  assert.equal(r.status, 400);
  assert.ok(r.body.error.fields.account_last4);
  const g = await app.post('/goals', { name: 'X', priority: 'Important', inflation_rate: 0.9 });
  assert.ok(g.body.error.fields.inflation_rate);
}));

test('FR-6 referenced member cannot be deleted', () => withApp(async (app) => {
  const self = memberId(app, 'Self');
  await must(app.post('/bank-accounts', { owner_member_id: self, bank_name: 'B', account_type: 'Savings', purpose: 'Other' }));
  const r = await app.del(`/members/${self}`);
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'IN_USE');
}));

test('asset classes that calculations depend on are protected', () => withApp(async (app) => {
  const id = app.db.prepare("SELECT id FROM lookup WHERE category = 'asset_class' AND value = 'Equity'").get().id;
  assert.equal((await app.del(`/lookups/${id}`)).status, 409);
}));

test('closing a holding keeps its history', () => withApp(async (app) => {
  const h = await holdingWithValue(app, 500, '2026-01-01');
  await must(app.post(`/holdings/${h.id}/close`, { closedDate: '2026-06-01' }));
  assert.equal((await dashboard(app, '2026-05-01')).summary.investments_total_paise, 500);
  assert.equal((await dashboard(app, '2026-07-01')).summary.investments_total_paise, 0);
}));

test('AT-12 export JSON then restore gives identical figures', () => withApp(async (app) => {
  const goal = await addGoal(app, 'G');
  const h = await holdingWithValue(app, 12345);
  await must(app.put(`/allocations/holding/${h.id}`, { effectiveFrom: D, splits: [{ goalId: goal.id, pct: 1 }] }));
  app.ctx.today = () => D;
  await must(app.get('/journey'));
  const exported = (await app.get('/export/json')).text;
  const before = await dashboard(app, D);

  await withApp(async (empty) => {
    const r = await empty.upload('/restore', { file: { buffer: Buffer.from(exported), name: 'x.json' }, confirm: 'RESTORE' });
    assert.equal(r.status, 200);
    const after = await dashboard(empty, D);
    assert.deepEqual(after.summary, before.summary);
    for (const t of ['goal', 'holding', 'allocation', 'snapshot', 'member', 'lookup']) {
      assert.equal(empty.db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n, app.db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n, t);
    }
  }, { setup: false });
}));

test('FR-27 restore needs the typed word and a valid file', () => withApp(async (app) => {
  const file = { buffer: Buffer.from('{}'), name: 'x.json' };
  assert.equal((await app.upload('/restore', { file, confirm: 'no' })).status, 400);
  assert.equal((await app.upload('/restore', { file, confirm: 'RESTORE' })).status, 400);
}));

test('restore from a .db backup', () => withApp(async (app) => {
  await addGoal(app, 'Keep me');
  const res = await fetch(`${app.base}/export/db`);
  const buffer = Buffer.from(await res.arrayBuffer());
  await withApp(async (empty) => {
    const r = await empty.upload('/restore', { file: { buffer, name: 'x.db' }, confirm: 'RESTORE' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await must(empty.get('/goals')))[0].name, 'Keep me');
  }, { setup: false });
}));

test('FR-26 CSV export is a zip and never contains the salt', () => withApp(async (app) => {
  const res = await fetch(`${app.base}/export/csv`);
  const buffer = Buffer.from(await res.arrayBuffer());
  assert.equal(buffer.subarray(0, 2).toString(), 'PK');
  const salt = app.db.prepare("SELECT value FROM setting WHERE key = 'import_salt'").get().value;
  assert.ok(!buffer.includes(salt));
}));

test('settings hide secrets', () => withApp(async (app) => {
  const s = await must(app.get('/settings'));
  assert.equal(s.import_salt, undefined);
  assert.equal(s.pin_hash, undefined);
  assert.equal((await app.put('/settings', { pin_hash: 'x' })).status, 400);
}));

test('NFR-9 LAN mode needs a PIN and locks out after 5 failures', () => withApp(async (app) => {
  assert.equal((await app.put('/auth/lan', { enabled: true, pin: '12' })).status, 400);
  await must(app.put('/auth/lan', { enabled: true, pin: '4321' }));
  assert.equal((await app.get('/goals')).status, 401);
  for (let i = 0; i < 5; i++) assert.equal((await app.post('/auth/login', { pin: '0000' })).status, 400);
  assert.equal((await app.post('/auth/login', { pin: '4321' })).status, 429);
}));

test('cross-site writes are refused', () => withApp(async (app) => {
  const res = await fetch(`${app.base}/goals`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' }, body: '{}' });
  assert.equal(res.status, 403);
}));

test('FR-21 review is built from templates and FR-31 cash flow reaches the Journey', () => withApp(async (app) => {
  const r = await must(app.post('/reviews', { review_type: 'quarterly', review_date: D, period_label: '2026-Q4' }));
  assert.equal(r.items.length, 4);
  assert.ok(r.items.some((i) => i.label === "Check this month's Journey"));
  await must(app.put('/cash-flow/2026-11', { essential_expense_paise: 5000, other_expense_paise: 1000, incomes: [{ member_id: memberId(app, 'Self'), income_paise: 10000 }] }));
  onDay(app, D);
  await holdingWithValue(app, 100);
  assert.equal(pointFor(await journey(app), '2026-11').savings_rate, 0.4);
}));

test('Journey and compare work month by month, carrying values forward', () => withApp(async (app) => {
  const h = await holdingWithValue(app, 100, '2026-01-01');
  await must(app.post(`/holdings/${h.id}/valuations`, { asOfDate: '2026-04-01', value: 300 }));
  onDay(app, '2026-05-10');
  await must(app.post('/snapshots/fill-missing'));
  const j = await journey(app);
  assert.deepEqual(j.points.map((p) => [p.month, p.net_worth_paise, p.carried_forward]),
    [['2026-01', 100, false], ['2026-02', 100, true], ['2026-03', 100, true], ['2026-04', 300, false], ['2026-05', 300, true]]);
  assert.equal(j.table.find((t) => t.month === '2026-04').change_paise, 200);
  const c = await must(app.get(`/compare?a=${pointFor(j, '2026-01').id}&b=${pointFor(j, '2026-04').id}`));
  assert.equal(c.summary.find((m) => m.metric === 'net_worth_paise').diff, 200);
}));

test('the dashboard warns when no values were saved for over a month', () => withApp(async (app) => {
  await holdingWithValue(app, 100, '2026-09-01');
  const d = await dashboard(app, D);
  assert.equal(d.last_value_date, '2026-09-01');
  assert.ok(d.alerts.some((a) => a.type === 'values_overdue'));
  assert.ok(!(await dashboard(app, '2026-09-20')).alerts.some((a) => a.type === 'values_overdue'));
}));

test('NFR-6 dashboard is fast with ten years of data', () => withApp(async (app) => {
  const self = memberId(app, 'Self');
  const now = new Date().toISOString();
  const acct = await addInvestmentAccount(app, 'Self');
  app.db.transaction(() => {
    for (let i = 0; i < 200; i++) {
      const id = app.db.prepare("INSERT INTO holding (investment_account_id, owner_member_id, instrument, name, asset_class, valuation_mode, created_at, updated_at) VALUES (?,?,'Equity MF',?,'Equity','manual',?,?)").run(acct.id, self, `H${i}`, now, now).lastInsertRowid;
      for (let m = 0; m < 125; m++) {
        const date = `${2016 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-01`;
        app.db.prepare("INSERT INTO holding_valuation (holding_id, as_of_date, value_paise, created_at) VALUES (?,?,?,?)").run(id, date, 1000 + m, now);
      }
    }
  })();
  const started = performance.now();
  await must(app.get(`/dashboard?asOf=${D}`));
  const ms = performance.now() - started;
  assert.ok(ms < 500, `took ${ms} ms`);
}));

test('FR-18 the server works out the horizon; a tier sent by the client is ignored', () => withApp(async (app) => {
  const year = new Date().getFullYear();
  const g = await addGoal(app, 'House', { tier: 'Tier 0 - Safety', target_year: year + 20 });
  assert.equal(app.db.prepare('SELECT tier FROM goal WHERE id = ?').get(g.id).tier, 'Long term');
  await must(app.put(`/goals/${g.id}`, { target_year: year + 2 }));
  assert.equal(app.db.prepare('SELECT tier FROM goal WHERE id = ?').get(g.id).tier, 'Short term');
  const row = (await dashboard(app, `${year}-01-31`)).goals.find((x) => x.goal_id === g.id);
  assert.equal(row.horizon, 'Short term');
}));

test('FR-18 the horizon endpoint suggests equity and return for the goal form', () => withApp(async (app) => {
  const year = new Date().getFullYear();
  const hz = await must(app.get(`/goals/horizon?cost_mode=manual&target_year=${year + 5}`));
  assert.deepEqual([hz.label, hz.years_left, hz.suggested_equity_pct, hz.suggested_return], ['Medium term', 5, 0.4, 0.09]);
  assert.equal((await must(app.get('/goals/horizon?cost_mode=emergency_months'))).label, 'Safety');
  const s = await must(app.get('/goals/horizon?cost_mode=annual_commitments'));
  assert.equal(s.label, 'Yearly bills');
}));

test('FR-3a cash in hand: several places, dated amounts, counted in assets and allocatable', () => withApp(async (app) => {
  const self = memberId(app, 'Self');
  const safe = await must(app.post('/cash-places', { owner_member_id: self, location: 'Home safe' }));
  const wallet = await must(app.post('/cash-places', { owner_member_id: self, location: 'Wallet' }));
  assert.equal((await app.post('/cash-places', { owner_member_id: self, location: '' })).status, 400);

  await must(app.post(`/cash-places/${safe.id}/balances`, { asOfDate: '2026-06-01', balance: 5000000 }));
  // Update Values lists cash with its last amount and saves it like a bank balance.
  const grid = await must(app.get(`/observations/grid?asOf=${D}`));
  assert.deepEqual(grid.cash.map((c) => [c.name, c.last_paise]), [['Home safe', 5000000], ['Wallet', null]]);
  await must(app.post('/observations/bulk', { asOfDate: D, cash: [{ id: wallet.id, balance: 300000 }] }));
  await must(app.post('/observations/bulk', { asOfDate: D, cash: [{ id: safe.id, balance: 4000000 }] }));

  const d = await dashboard(app, D);
  assert.equal(d.summary.cash_in_hand_paise, 4300000);
  assert.equal(d.summary.gross_assets_paise, 4300000);
  assert.equal(d.summary.stale_value_paise, 0);
  assert.equal(d.breakdowns.asset_class.find((b) => b.key === 'Cash').value_paise, 4300000);
  // An earlier date still uses the earlier amount.
  assert.equal((await dashboard(app, '2026-07-01')).summary.cash_in_hand_paise, 5000000);

  const list = await must(app.get('/cash-places'));
  assert.deepEqual(list.map((c) => [c.location, c.latest_paise, c.latest_date]), [['Home safe', 4000000, D], ['Wallet', 300000, D]]);

  const goal = await addGoal(app, 'Holiday');
  await must(app.put(`/allocations/cash_place/${safe.id}`, { effectiveFrom: D, splits: [{ goalId: goal.id, pct: 0.5 }] }));
  const after = await dashboard(app, D);
  assert.equal(after.summary.earmarked_paise, 2000000);
  assert.ok((await must(app.get(`/allocations?asOf=${D}`))).assets.some((a) => a.asset_kind === 'cash_place' && a.name === 'Cash - Wallet'));

  // A place that is no longer used drops out of the totals.
  await must(app.put(`/cash-places/${wallet.id}`, { is_active: 0 }));
  assert.equal((await dashboard(app, D)).summary.cash_in_hand_paise, 4000000);
}));

test('FR-40a cash in hand is flagged once the reminder period passes, and the period is a setting', () => withApp(async (app) => {
  const self = memberId(app, 'Self');
  const place = await must(app.post('/cash-places', { owner_member_id: self, location: 'Home safe' }));
  const types = async (asOf) => (await dashboard(app, asOf)).alerts.map((a) => a.type);
  assert.ok((await types(D)).includes('cash_not_entered'));

  await must(app.post(`/cash-places/${place.id}/balances`, { asOfDate: '2026-05-10', balance: 100000 }));
  assert.ok(!(await types('2026-11-09')).includes('cash_update_due'));
  assert.ok((await types('2026-11-10')).includes('cash_update_due'));
  assert.equal((await must(app.get('/observations/grid?asOf=2026-11-10'))).cash[0].due, true);

  await must(app.put('/settings', { cash_update_months: 12 }));
  assert.ok(!(await types('2026-11-10')).includes('cash_update_due'));
  assert.equal((await app.put('/settings', { cash_update_months: 0 })).status, 400);
  assert.equal((await app.put('/settings', { cash_update_months: 1.5 })).status, 400);
}));

test('FR-19d a bill or premium can say which account pays it, flagged when that account is outside the pool', () => withApp(async (app) => {
  const self = memberId(app, 'Self');
  const goal = await addGoal(app, 'Annual Commitments', { cost_mode: 'annual_commitments', cost_today_paise: 0, target_year: null });
  const bank = (purpose, last4) => must(app.post('/bank-accounts', { owner_member_id: self, bank_name: 'Sample Bank', account_type: 'Savings', purpose, account_last4: last4 }));
  const pool = await bank('Annual Commitments', '3333');
  const part = await bank('Household', '4444');
  const salary = await bank('Salary', '1111');
  for (const b of [pool, part, salary]) await must(app.post(`/bank-accounts/${b.id}/balances`, { asOfDate: D, balance: 1000000 }));
  await must(app.put(`/allocations/bank_account/${pool.id}`, { effectiveFrom: D, splits: [{ goalId: goal.id, pct: 1 }] }));
  await must(app.put(`/allocations/bank_account/${part.id}`, { effectiveFrom: D, splits: [{ goalId: goal.id, pct: 0.3 }] }));

  const bill = (item, paid) => must(app.post('/commitments', { item, category: 'School Fees', amount_per_payment_paise: 100000, frequency: 'Annual', next_due_date: '2026-12-20', paid_from_bank_account_id: paid }));
  await bill('Fees', pool.id);
  await bill('Tax', part.id);
  await bill('Club', salary.id);
  await bill('Repairs', null);
  await must(app.post('/insurance', { policy_type: 'Term Life', annual_premium_paise: 50000, next_due_date: '2026-12-25', paid_from_bank_account_id: salary.id }));

  const list = await must(app.get('/commitments'));
  assert.equal(list.find((c) => c.item === 'Fees').paid_from_label, 'Self - Sample Bank - Savings - Annual Commitments - ••3333');
  assert.equal(list.find((c) => c.item === 'Repairs').paid_from_label, null);
  assert.match((await must(app.get('/insurance')))[0].paid_from_label, /••1111$/);

  const before = await dashboard(app, D);
  const rows = Object.fromEntries(before.annual_commitments.map((r) => [r.item, r.paid_from]));
  assert.deepEqual([rows.Fees.in_pool, rows.Tax.in_pool, rows.Club.in_pool, rows.Repairs], [true, true, false, null]);
  assert.equal(rows['Term Life'].in_pool, false);

  // A label only: the same figures without any tags.
  for (const c of list) await must(app.put(`/commitments/${c.id}`, { paid_from_bank_account_id: null }));
  const after = await dashboard(app, D);
  assert.equal(after.summary.sinking_fund_balance_paise, before.summary.sinking_fund_balance_paise);
  assert.deepEqual(after.annual_commitments.map((r) => r.coverage.status), before.annual_commitments.map((r) => r.coverage.status));

  // An account still tagged on an active premium can't be deleted; a deactivated one keeps its label.
  assert.equal((await app.del(`/bank-accounts/${salary.id}`)).status, 409);
  await must(app.put(`/bank-accounts/${salary.id}`, { is_active: 0 }));
  assert.match((await must(app.get('/insurance')))[0].paid_from_label, /\(inactive\)$/);
  assert.equal((await dashboard(app, D)).annual_commitments.find((r) => r.item === 'Term Life').paid_from.active, false);
}));

test('FR-3a cash counts as a value on the Journey: back-dating it flags the frozen month, and refresh includes it', () => withApp(async (app) => {
  const place = await must(app.post('/cash-places', { owner_member_id: memberId(app, 'Self'), location: 'Home safe' }));
  const count = (asOfDate, balance) => must(app.post(`/cash-places/${place.id}/balances`, { asOfDate, balance }));
  onDay(app, '2026-11-20');
  await count('2026-11-20', 100000);
  assert.ok(pointFor(await journey(app), '2026-11'), 'cash alone starts the Journey');

  onDay(app, '2026-12-05');
  let row = (await journey(app)).table.find((t) => t.month === '2026-11');
  assert.equal(row.is_out_of_date, false);
  await pause();
  await count('2026-11-25', 300000);
  row = (await journey(app)).table.find((t) => t.month === '2026-11');
  assert.equal(row.is_out_of_date, true);

  await must(app.post(`/snapshots/${row.id}/refresh?confirm=1`));
  row = (await journey(app)).table.find((t) => t.month === '2026-11');
  assert.equal(row.is_out_of_date, false);
  assert.equal((await must(app.get(`/snapshots/${row.id}`))).summary.cash_in_hand_paise, 300000);

  // A month before the first value can be added, as for a bank balance.
  await count('2026-10-15', 50000);
  assert.deepEqual((await journey(app)).missing_months, ['2026-10']);
}));

test('FR-19e equity vs debt covers everything owned, and a holding\'s own equity share beats the assumed one', () => withApp(async (app) => {
  const owner = memberId(app, 'Self');
  const bank = await must(app.post('/bank-accounts', { owner_member_id: owner, bank_name: 'B', account_type: 'Savings', purpose: 'Household' }));
  await must(app.post(`/bank-accounts/${bank.id}/balances`, { asOfDate: D, balance: 100000 }));
  const place = await must(app.post('/cash-places', { owner_member_id: owner, location: 'Home' }));
  await must(app.post(`/cash-places/${place.id}/balances`, { asOfDate: D, balance: 50000 }));
  const account = await must(app.post('/investment-accounts', { owner_member_id: owner, account_type: 'NPS', provider: 'P' }));
  const add = async (instrument, asset_class, value, extra = {}) => {
    const x = await must(app.post('/holdings', { investment_account_id: account.id, instrument, asset_class, name: instrument, valuation_mode: 'manual', ...extra }));
    await must(app.post(`/holdings/${x.id}/valuations`, { asOfDate: D, value }));
    return x;
  };
  await add('Equity MF', 'Equity', 400000);
  await add('EPF', 'Debt', 200000);
  await add('Gold ETF / SGB', 'Gold', 50000);
  const nps = await add('NPS', 'Equity', 100000);
  await add('Hybrid MF', 'Hybrid', 100000);

  let d = await dashboard(app, D);
  // Blank shares: Equity 100%, Hybrid 50%, and everything else, cash and gold included, is debt.
  assert.deepEqual([d.equity_debt.equity_paise, d.equity_debt.debt_paise], [550000, 450000]);
  assert.equal(d.equity_debt.equity_paise + d.equity_debt.debt_paise, d.summary.gross_assets_paise);
  assert.equal(d.summary.equity_pct, 0.55);
  const row = (key) => d.equity_debt.rows.find((r) => r.key === key);
  for (const [key, debt] of [['Bank accounts', 100000], ['Cash in hand', 50000], ['Gold ETF / SGB', 50000], ['EPF', 200000]]) {
    assert.deepEqual([row(key).equity_paise, row(key).debt_paise], [0, debt], key);
  }
  assert.deepEqual(d.equity_debt.assumed.map((a) => [a.name, a.equity_share]).sort(), [['Hybrid MF', 0.5], ['NPS', 1]]);

  const goal = await addGoal(app, 'Retirement');
  await must(app.put(`/allocations/holding/${nps.id}`, { effectiveFrom: D, splits: [{ goalId: goal.id, pct: 1 }] }));
  await must(app.put(`/holdings/${nps.id}`, { equity_pct: 0.75 }));
  d = await dashboard(app, D);
  assert.deepEqual([row('NPS').equity_paise, row('NPS').debt_paise], [75000, 25000]);
  assert.equal(d.summary.equity_pct, 0.525);
  assert.equal(d.goals.find((g) => g.goal_id === goal.id).actual_equity_pct, 0.75);
  assert.deepEqual(d.equity_debt.assumed.map((a) => a.name), ['Hybrid MF']);
  const listed = (await must(app.get('/holdings'))).find((x) => x.id === nps.id);
  assert.deepEqual([listed.equity_share, listed.equity_share_assumed], [0.75, false]);

  // 0% is a real answer, not a blank; clearing it goes back to the assumption.
  await must(app.put(`/holdings/${nps.id}`, { equity_pct: 0 }));
  d = await dashboard(app, D);
  assert.equal(row('NPS').equity_paise, 0);
  assert.equal(d.equity_debt.assumed.length, 1);
  await must(app.put(`/holdings/${nps.id}`, { equity_pct: null }));
  d = await dashboard(app, D);
  assert.equal(row('NPS').equity_paise, 100000);
  assert.equal((await app.put(`/holdings/${nps.id}`, { equity_pct: 1.2 })).status, 400);
}));
