// CT-11 to CT-40: owners, matching, reconciliation, commit, backfill and undo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addGoal, addHolding, addInvestmentAccount, dashboard, memberId, must, startApp } from '../helpers/server.js';
import { SELF, SPOUSE, detailedText, importText, items, summaryText } from '../helpers/cas.js';
import { approveSafe, decideItem } from '../../server/import/pipeline.js';
import { commitBatch } from '../../server/import/commit.js';
import { revertBatch } from '../../server/import/revert.js';

const DATE = '2026-10-31';
const A = { code: 'A1', name: 'Fund A Equity Direct', isin: 'INF000AAA111', units: 100, nav: 100 };
const B = { code: 'B1', name: 'Fund B Equity Direct', isin: 'INF000BBB222', units: 50, nav: 200 };
const folio = (schemes, over = {}) => ({ folio: '777001', holder: SELF, schemes, ...over });
const detailed = (schemes, over = {}, opts = {}) => detailedText({ folios: [folio(schemes, over)], ...opts });

async function withApp(fn) {
  const app = await startApp();
  try { await fn(app); } finally { await app.close(); }
}
const decide = (app, batchId, item, decision, options) => decideItem(app.ctx, batchId, item.id, { decision, options });
const commit = (app, batchId, opts) => commitBatch(app.ctx, batchId, opts);
const holdingByIsin = (app, isin) => app.db.prepare('SELECT * FROM holding WHERE isin = ?').get(isin);
const count = (app, table) => app.db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n;
const allocs = (app, id) => app.db.prepare("SELECT goal_id, pct, effective_from, effective_to FROM allocation WHERE asset_kind = 'holding' AND asset_id = ? ORDER BY id").all(id);

/** Maps the statement owner (remembering it), so later imports need no owner prompts. */
function mapOwner(app, batchId, member = 'Self') {
  for (const item of items(app, batchId, 'unmapped_owner')) decide(app, batchId, item, 'approved', { member_id: memberId(app, member), remember: true });
}

/** Imports and commits a first statement, so its holdings exist with keys. */
async function seedImport(app, text) {
  const { batchId } = importText(app, text);
  mapOwner(app, batchId);
  approveAll(app, batchId);
  await commit(app, batchId);
  return batchId;
}

function approveAll(app, batchId) {
  const pending = app.db.prepare("SELECT * FROM import_review_item WHERE batch_id = ? AND decision = 'pending'").all(batchId);
  for (const item of pending) decide(app, batchId, item, 'approved', {});
}

async function allocate(app, holdingId, goalId, date = '2026-01-01') {
  await must(app.put(`/allocations/holding/${holdingId}`, { effectiveFrom: date, splits: [{ goalId, pct: 1 }] }));
}

const next = { date: '2026-11-30', from: '2026-11-01' };

test('CT-11 commit is blocked until owners are mapped', () => withApp(async (app) => {
  const { batchId } = importText(app, detailed([A]));
  assert.equal(items(app, batchId, 'unmapped_owner').length, 1);
  await assert.rejects(commit(app, batchId), (e) => e.status === 409);
}));

test('CT-12 remembered owner auto-maps by PAN next month', () => withApp(async (app) => {
  await seedImport(app, detailed([A]));
  assert.equal(app.db.prepare('SELECT match_type FROM owner_map').get().match_type, 'pan');
  const { batchId } = importText(app, detailed([A], {}, next));
  assert.equal(items(app, batchId, 'unmapped_owner').length, 0);
}));

test('CT-13 minor folio skips PAN rules, then an account rule works', () => withApp(async (app) => {
  await seedImport(app, detailed([A]));
  const minor = { folio: '888001', holder: { name: 'KID VERMA', pan: null }, guardian: SELF, schemes: [B] };
  const { batchId } = importText(app, detailedText({ folios: [minor] }));
  const [item] = items(app, batchId, 'unmapped_owner');
  assert.equal(JSON.parse(item.proposal).suggested_member_id, memberId(app, 'Child 1'));
  decide(app, batchId, item, 'approved', { member_id: memberId(app, 'Child 1'), remember: true });
  approveAll(app, batchId);
  await commit(app, batchId);
  assert.equal(app.db.prepare("SELECT COUNT(*) n FROM owner_map WHERE match_type = 'account'").get().n, 1);
  const later = importText(app, detailedText({ folios: [minor], ...next }));
  assert.equal(items(app, later.batchId, 'unmapped_owner').length, 0);
  assert.equal(holdingByIsin(app, B.isin).owner_member_id, memberId(app, 'Child 1'));
}));

test('CT-14 joint folio remembered as Joint', () => withApp(async (app) => {
  const { batchId } = importText(app, detailed([A], { joint: [SPOUSE] }));
  const [item] = items(app, batchId, 'unmapped_owner');
  assert.equal(JSON.parse(item.proposal).kind, 'joint');
  decide(app, batchId, item, 'approved', { member_id: memberId(app, 'Joint'), remember: true });
  approveAll(app, batchId);
  await commit(app, batchId);
  const later = importText(app, detailed([A], { joint: [SPOUSE] }, next));
  assert.equal(items(app, later.batchId, 'unmapped_owner').length, 0);
  assert.equal(holdingByIsin(app, A.isin).owner_member_id, memberId(app, 'Joint'));
}));

test('CT-15 name rule matches a holder with titles and spaces', () => withApp(async (app) => {
  await must(app.post('/owner-map', { match_type: 'name', match_value: 'ASHA V', member_id: memberId(app, 'Self') }));
  const { batchId } = importText(app, detailed([A], { holder: { name: 'Mr.  Asha  V', pan: 'ZZZZZ9999Z' } }));
  assert.equal(items(app, batchId, 'unmapped_owner').length, 0);
}));

test('CT-16 update never touches owner, allocations, class or notes', () => withApp(async (app) => {
  await seedImport(app, detailed([A]));
  const goal = await addGoal(app, 'Retirement');
  const h = holdingByIsin(app, A.isin);
  await allocate(app, h.id, goal.id);
  await must(app.put(`/holdings/${h.id}`, { notes: 'mine', asset_class: 'Hybrid', equity_pct: 0.65 }));
  const { batchId } = importText(app, detailed([{ ...A, units: 110, nav: 105 }], {}, next));
  await commit(app, batchId);
  const after = holdingByIsin(app, A.isin);
  assert.deepEqual([after.owner_member_id, after.notes, after.asset_class, after.equity_pct], [h.owner_member_id, 'mine', 'Hybrid', 0.65]);
  assert.equal(allocs(app, h.id).length, 1);
  const v = app.db.prepare('SELECT * FROM holding_valuation WHERE holding_id = ? AND as_of_date = ?').get(h.id, '2026-11-30');
  assert.deepEqual([v.units, v.price, v.value_paise, v.source], [110, 105, 1155000, 'import_cas']);
}));

async function manualHolding(app) {
  const acct = await addInvestmentAccount(app, 'Self', { provider: 'Demo Mutual Fund' });
  return addHolding(app, acct.id, 'My Fund A', { isin: A.isin });
}
function stageWithOwner(app, text) {
  const { batchId } = importText(app, text);
  mapOwner(app, batchId);
  return batchId;
}

test('CT-17 approving link_manual writes the key without a duplicate', () => withApp(async (app) => {
  const manual = await manualHolding(app);
  const batchId = stageWithOwner(app, detailed([A]));
  const [item] = items(app, batchId, 'link_manual');
  decide(app, batchId, item, 'approved', {});
  await commit(app, batchId);
  assert.equal(count(app, 'holding'), 1);
  assert.ok(holdingByIsin(app, A.isin).holding_key);
  assert.equal(holdingByIsin(app, A.isin).id, manual.id);
}));

test('CT-18 rejecting link_manual creates a separate holding', () => withApp(async (app) => {
  await manualHolding(app);
  const batchId = stageWithOwner(app, detailed([A]));
  decide(app, batchId, items(app, batchId, 'link_manual')[0], 'rejected', {});
  await commit(app, batchId);
  assert.equal(count(app, 'holding'), 2);
}));

test('CT-19 a new fund is unallocated and raises an alert', () => withApp(async (app) => {
  const batchId = stageWithOwner(app, detailed([A]));
  const before = (await dashboard(app, DATE)).summary.unallocated_paise;
  await commit(app, batchId);
  const d = await dashboard(app, DATE);
  assert.equal(d.summary.unallocated_paise - before, 1000000);
  assert.ok(d.alerts.some((a) => a.message === '1 new holding not allocated to a goal'));
}));

test('CT-20 liquid fund classification is reused for the same ISIN', () => withApp(async (app) => {
  const liquid = { code: 'L1', name: 'XYZ Liquid Fund – Direct Growth', isin: 'INF000LLL333', units: 10, nav: 100 };
  const batchId = stageWithOwner(app, detailed([liquid]));
  const [item] = items(app, batchId, 'new_holding');
  const p = JSON.parse(item.proposal);
  assert.deepEqual([p.instrument, p.asset_class], ['Liquid / Overnight MF', 'Debt']);
  decide(app, batchId, item, 'approved', {});
  await commit(app, batchId);
  assert.equal(holdingByIsin(app, liquid.isin).classification_confirmed, 1);
  const later = importText(app, detailedText({ folios: [folio([liquid], { folio: '777002' })], ...next }));
  const [again] = items(app, later.batchId, 'new_holding');
  assert.equal(JSON.parse(again.proposal).reused, true);
  assert.equal(items(app, later.batchId, 'classification').length, 0);
}));

test('an unclassifiable fund gets a classification item', () => withApp(async (app) => {
  const batchId = stageWithOwner(app, detailed([{ code: 'Q1', name: 'Mystery Plan', isin: 'INF000QQQ444', units: 1, nav: 1 }]));
  assert.equal(items(app, batchId, 'classification').length, 1);
}));

for (const [choice, expected] of [['use_cas', 1000000], ['keep_manual', 5000]]) {
  test(`CT-21 value conflict: ${choice}`, () => withApp(async (app) => {
    await seedImport(app, detailed([A], {}, { date: '2026-09-30', from: '2026-09-01' }));
    const h = holdingByIsin(app, A.isin);
    await must(app.post(`/holdings/${h.id}/valuations`, { asOfDate: DATE, units: 1, price: 50 }));
    const { batchId } = importText(app, detailed([A]));
    const [item] = items(app, batchId, 'value_conflict');
    decide(app, batchId, item, 'approved', { choice });
    await commit(app, batchId);
    assert.equal(app.db.prepare('SELECT value_paise v FROM holding_valuation WHERE holding_id = ? AND as_of_date = ?').get(h.id, DATE).v, expected);
  }));
}

test('CT-22 full identifiers are stored nowhere', () => withApp(async (app) => {
  const fullFolio = '987654321012';
  const nsdlText = ['NSDL Consolidated Account Statement', 'Statement for the period from 01-Oct-2026 to 31-Oct-2026', 'Holdings as on 31-Oct-2026', 'DP Name: DEMO BROKING', 'DP ID: IN300777 Client ID: 44556677', `First Holder: ${SELF.name} PAN: ${SELF.pan}`, 'INE000A01011 DEMO INDUSTRIES LIMITED 10.000 100.00 1,000.00'].join('\n');
  await seedImport(app, detailedText({ folios: [{ folio: fullFolio, holder: SELF, schemes: [A] }] }));
  await seedImport(app, nsdlText);
  const dump = (await app.get('/export/json')).text;
  for (const secret of [fullFolio, SELF.pan, 'IN30077744556677', '44556677']) assert.ok(!dump.includes(secret), secret);
}));

test('CT-23 full redemption closes the holding', () => withApp(async (app) => {
  await seedImport(app, detailed([A, B]));
  const goal = await addGoal(app, 'Retirement');
  const h = holdingByIsin(app, A.isin);
  await allocate(app, h.id, goal.id);
  const sold = { ...A, opening: 100, units: 0, txns: [['2026-11-15', 'Redemption', -11000, -100, 110, 0]] };
  const batchId = stageWithOwner(app, detailed([sold, B], {}, next));
  const [item] = items(app, batchId, 'close');
  decide(app, batchId, item, 'approved', {});
  await commit(app, batchId);
  const after = holdingByIsin(app, A.isin);
  assert.deepEqual([after.status, after.closed_date], ['closed', '2026-11-15']);
  assert.equal(app.db.prepare('SELECT value_paise v FROM holding_valuation WHERE holding_id = ? AND as_of_date = ?').get(h.id, '2026-11-15').v, 0);
  assert.equal((await dashboard(app, '2026-11-20')).goals[0].earmarked_paise, 0);
  assert.equal((await dashboard(app, DATE)).goals[0].earmarked_paise, 1000000);
}));

test('CT-24 switch links to the successor and carries the allocation', () => withApp(async (app) => {
  await seedImport(app, detailed([A]));
  const goal = await addGoal(app, 'Retirement');
  const h = holdingByIsin(app, A.isin);
  await allocate(app, h.id, goal.id);
  const out = { ...A, units: 0, opening: 100, txns: [['2026-11-12', 'Switch Out to Fund B', -200000, -100, 2000, 0]] };
  const into = { ...B, opening: 0, txns: [['2026-11-12', 'Switch In from Fund A', 199800, 50, 3996, 50]] };
  const batchId = stageWithOwner(app, detailed([out, into], {}, next));
  const [item] = items(app, batchId, 'link_successor');
  assert.match(item.reason, /₹2,00,000/);
  decide(app, batchId, item, 'approved', {});
  await commit(app, batchId);
  const old = holdingByIsin(app, A.isin);
  const fresh = holdingByIsin(app, B.isin);
  assert.deepEqual([old.status, old.successor_holding_id], ['linked', fresh.id]);
  assert.equal(allocs(app, old.id)[0].effective_to, '2026-11-11');
  assert.deepEqual(allocs(app, fresh.id)[0], { goal_id: goal.id, pct: 1, effective_from: '2026-11-12', effective_to: null });
}));

test('CT-25 merger splits goals by value', () => withApp(async (app) => {
  const a = { ...A, units: 6000, nav: 100 };
  const b = { ...B, units: 4000, nav: 100 };
  await seedImport(app, detailed([a, b]));
  const retirement = await addGoal(app, 'Retirement');
  const edu = await addGoal(app, 'Child 1 Edu');
  await allocate(app, holdingByIsin(app, a.isin).id, retirement.id);
  await allocate(app, holdingByIsin(app, b.isin).id, edu.id);
  const C = { code: 'C1', name: 'Fund C Equity Direct', isin: 'INF000CCC555', units: 10000, nav: 100, opening: 0, txns: [['2026-11-20', 'Scheme Merger In', 1000000, 10000, 100, 10000]] };
  const gone = (s) => ({ ...s, opening: s.units, units: 0, txns: [['2026-11-20', 'Scheme Merger Out', -600000, -s.units, 100, 0]] });
  const batchId = stageWithOwner(app, detailed([gone(a), gone(b), C], {}, next));
  const [item] = items(app, batchId, 'merge');
  decide(app, batchId, item, 'approved', {});
  await commit(app, batchId);
  const splits = allocs(app, holdingByIsin(app, C.isin).id).map((x) => [x.goal_id, x.pct]);
  assert.deepEqual(splits, [[retirement.id, 0.6], [edu.id, 0.4]]);
  assert.equal(holdingByIsin(app, a.isin).status, 'linked');
}));

test('CT-26 saved ISIN change links automatically', () => withApp(async (app) => {
  await seedImport(app, detailed([A]));
  const goal = await addGoal(app, 'Retirement');
  const h = holdingByIsin(app, A.isin);
  await allocate(app, h.id, goal.id);
  const newIsin = 'INF000NEW999';
  await must(app.post('/isin-map', { old_isin: A.isin, new_isin: newIsin, effective_date: '2026-11-01', units_ratio: '5' }));
  const batchId = stageWithOwner(app, detailed([{ ...A, isin: newIsin, units: 500, nav: 20 }], {}, next));
  const [item] = items(app, batchId, 'link_successor');
  assert.equal(item.decision, 'approved');
  await commit(app, batchId);
  assert.equal(holdingByIsin(app, A.isin).status, 'linked');
  assert.equal(allocs(app, holdingByIsin(app, newIsin).id).at(-1).goal_id, goal.id);
}));

test('CT-27 unknown ISIN change is suggested and can be saved', () => withApp(async (app) => {
  await seedImport(app, detailed([A]));
  const newIsin = 'INF000NEW888';
  const batchId = stageWithOwner(app, detailed([{ ...A, isin: newIsin, units: 500, nav: 20.5 }], {}, next));
  const [item] = items(app, batchId, 'link_successor');
  assert.equal(JSON.parse(item.proposal).can_save_isin_change, true);
  decide(app, batchId, item, 'approved', { save_isin_change: true });
  await commit(app, batchId);
  const row = app.db.prepare('SELECT * FROM isin_map').get();
  assert.deepEqual([row.old_isin, row.new_isin, row.source], [A.isin, newIsin, 'import_confirmed']);
}));

test('CT-28 demerger takes the parent split; parent stays active', () => withApp(async (app) => {
  await seedImport(app, detailed([A]));
  const goal = await addGoal(app, 'Retirement');
  const parent = holdingByIsin(app, A.isin);
  await allocate(app, parent.id, goal.id);
  const seg = { code: 'A2', name: 'Fund A Equity Direct Segregated', isin: 'INF000SEG777', units: 10, nav: 10, opening: 0, txns: [['2026-11-10', 'Segregated Portfolio Allotment', 0, 10, 0, 10]] };
  const batchId = stageWithOwner(app, detailed([A, seg], {}, next));
  const [item] = items(app, batchId, 'demerge');
  decide(app, batchId, item, 'approved', {});
  await commit(app, batchId);
  assert.equal(holdingByIsin(app, A.isin).status, 'active');
  assert.equal(allocs(app, holdingByIsin(app, seg.isin).id)[0].goal_id, goal.id);
}));

test('CT-29, CT-30 missing holding is flagged, then cleared when it returns', () => withApp(async (app) => {
  const extras = Array.from({ length: 3 }, (_, i) => ({ code: `E${i}`, name: `Extra Equity ${i}`, isin: `INF000EX${i}00${i}`.padEnd(12, 'X'), units: 1000, nav: 100 }));
  await seedImport(app, detailed([{ ...A, units: 1 }, ...extras]));
  const batchId = stageWithOwner(app, detailed(extras, {}, next));
  const [item] = items(app, batchId, 'missing');
  decide(app, batchId, item, 'approved', {});
  await commit(app, batchId);
  const h = holdingByIsin(app, A.isin);
  assert.equal(h.missing_since, '2026-11-30');
  const d = await dashboard(app, '2026-11-30');
  assert.ok(d.summary.stale_value_paise >= 10000);
  assert.ok(d.alerts.some((a) => a.type === 'holdings_missing'));
  const back = stageWithOwner(app, detailed([{ ...A, units: 1 }, ...extras], {}, { date: '2026-12-31', from: '2026-12-01' }));
  await commit(app, back);
  assert.equal(holdingByIsin(app, A.isin).missing_since, null);
}));

const summaryFolios = (schemes) => [{ folio: '777001', schemes }];

test('CT-31 summary statement: possible redemption, closed with a date', () => withApp(async (app) => {
  const extras = Array.from({ length: 3 }, (_, i) => ({ code: `E${i}`, name: `Extra Equity ${i}`, isin: `INF000EX${i}00${i}`.padEnd(12, 'X'), units: 1000, nav: 100 }));
  await seedImport(app, detailed([{ ...A, units: 1 }, ...extras]));
  const batchId = stageWithOwner(app, summaryText({ date: '2026-11-30', folios: summaryFolios(extras) }));
  const [item] = items(app, batchId, 'possible_redemption');
  decide(app, batchId, item, 'approved', { action: 'close', closeDate: '2026-11-05' });
  await commit(app, batchId);
  assert.deepEqual([holdingByIsin(app, A.isin).status, holdingByIsin(app, A.isin).closed_date], ['closed', '2026-11-05']);
}));

test('CT-32 only this statement\'s scope can go missing', () => withApp(async (app) => {
  const spouseAcct = await addInvestmentAccount(app, 'Spouse', { statement_source: 'CAMS/KFintech CAS' });
  const spouseH = await addHolding(app, spouseAcct.id, 'Spouse Fund');
  await must(app.post(`/holdings/${spouseH.id}/valuations`, { asOfDate: '2026-01-01', value: 500 }));
  const epf = await addInvestmentAccount(app, 'Self', { account_type: 'EPF / UAN', provider: 'EPFO', statement_source: 'EPFO passbook' });
  const epfH = await addHolding(app, epf.id, 'EPF', { instrument: 'EPF', asset_class: 'Debt' });
  await must(app.post(`/holdings/${epfH.id}/valuations`, { asOfDate: '2026-01-01', value: 500 }));
  await must(app.post('/owner-map', { match_type: 'name', match_value: SELF.name, member_id: memberId(app, 'Self') }));
  const { batchId } = importText(app, detailed([A]));
  assert.equal(items(app, batchId, 'missing').length, 0);
  assert.equal(items(app, batchId, 'possible_redemption').length, 0);
}));

test('CT-32 a joint folio in someone else\'s statement covers only that folio', () => withApp(async (app) => {
  const C = { code: 'C1', name: 'Fund C Equity Direct', isin: 'INF000CCC333', units: 10, nav: 100 };
  const D = { code: 'D1', name: 'Fund D Equity Direct', isin: 'INF000DDD444', units: 10, nav: 100 };
  await seedImport(app, detailed([A, B]));
  const spouseStatement = detailedText({ ...next, folios: [{ folio: '888001', holder: SPOUSE, schemes: [C] }, { folio: '999001', holder: SPOUSE, joint: [SELF], schemes: [D] }] });
  const { batchId } = importText(app, spouseStatement);
  for (const item of items(app, batchId, 'unmapped_owner')) {
    const member = JSON.parse(item.proposal).kind === 'joint' ? 'Self' : 'Spouse';
    decide(app, batchId, item, 'approved', { member_id: memberId(app, member), remember: true });
  }
  assert.equal(items(app, batchId, 'missing').length, 0);
  assert.equal(items(app, batchId, 'possible_redemption').length, 0);
  assert.equal(JSON.parse(app.db.prepare('SELECT counts FROM import_batch WHERE id = ?').get(batchId).counts).incomplete, false);
}));

test('CT-33 mostly-absent statement needs an override', () => withApp(async (app) => {
  const funds = Array.from({ length: 5 }, (_, i) => ({ code: `F${i}`, name: `Fund Equity ${i}`, isin: `INF000FU${i}00${i}`.padEnd(12, 'X'), units: 10, nav: 100 }));
  await seedImport(app, detailed(funds));
  const batchId = stageWithOwner(app, detailed(funds.slice(0, 3), {}, next));
  approveAll(app, batchId);
  await assert.rejects(commit(app, batchId), (e) => e.code === 'INCOMPLETE_STATEMENT');
  await commit(app, batchId, { overrideIncomplete: true });
  assert.equal(app.db.prepare('SELECT override_incomplete o FROM import_batch WHERE id = ?').get(batchId).o, 1);
}));

test('CT-34 backup first, and a failure mid-commit changes nothing', () => withApp(async (app) => {
  const batchId = stageWithOwner(app, detailed([A]));
  const before = app.backups().length;
  await assert.rejects(commit(app, batchId, { failBeforeFinish: true }), /Forced failure/);
  assert.equal(app.backups().length, before + 1);
  assert.equal(count(app, 'holding'), 0);
  assert.equal(count(app, 'holding_valuation'), 0);
  assert.equal(app.db.prepare('SELECT status FROM import_batch WHERE id = ?').get(batchId).status, 'staged');
}));

const backfill = (nav, date) => detailed([{ ...A, nav }], {}, { date, from: `${date.slice(0, 8)}01` });

test('CT-35 backfill adds history without moving today', () => withApp(async (app) => {
  await seedImport(app, detailed([A]));
  const today = (await dashboard(app, '2026-11-10')).summary;
  const batchId = stageWithOwner(app, backfill(50, '2025-03-31'));
  assert.equal(items(app, batchId, 'missing').length, 0);
  await commit(app, batchId);
  assert.deepEqual((await dashboard(app, '2026-11-10')).summary, today);
  assert.equal((await dashboard(app, '2025-04-01')).summary.investments_total_paise, 500000);
  app.ctx.today = () => '2026-11-10';
  await must(app.post('/snapshots/fill-missing'));
  const march = (await must(app.get('/journey'))).points.find((p) => p.month === '2025-03');
  assert.equal(march.investments_total_paise, 500000);
}));

test('CT-36 four quarterly backfills fill the monthly Journey in order', () => withApp(async (app) => {
  const dates = ['2026-09-30', '2026-06-30', '2026-03-31', '2025-12-31'];
  await seedImport(app, backfill(100, dates[0]));
  for (const [i, d] of dates.slice(1).entries()) await commit(app, stageWithOwner(app, backfill(90 - i * 10, d)));
  app.ctx.today = () => '2026-10-15';
  await must(app.post('/snapshots/fill-missing'));
  const j = await must(app.get('/journey'));
  assert.deepEqual(j.points.filter((p) => dates.includes(p.as_of_date)).map((p) => p.as_of_date), [...dates].reverse());
  assert.equal(j.points.length, 11);
}));

test('CT-41 an older statement closes a fund that a later statement no longer lists', () => withApp(async (app) => {
  await seedImport(app, detailed([A]));
  const today = (await dashboard(app, '2026-11-10')).summary;
  const old = { date: '2025-03-31', from: '2025-03-01' };
  const batchId = stageWithOwner(app, detailed([{ ...A, nav: 50 }, B], {}, old));
  const [item] = items(app, batchId, 'backfill_close');
  assert.ok(item, 'B is flagged');
  assert.equal(item.decision, 'approved', 'ticked by default');
  assert.equal(JSON.parse(item.proposal).close_date, DATE);
  assert.match(item.reason, /later statement of 31-Oct-2026/);
  assert.throws(() => decide(app, batchId, item, 'approved', { closeDate: '2025-01-01' }), /after the statement date/);
  decide(app, batchId, item, 'approved', { closeDate: '2026-06-30' });

  await commit(app, batchId);
  const b = holdingByIsin(app, B.isin);
  assert.deepEqual([b.status, b.closed_date], ['closed', '2026-06-30']);
  assert.deepEqual((await dashboard(app, '2026-11-10')).summary, today, 'today is unchanged');
  assert.equal((await dashboard(app, '2025-04-01')).summary.investments_total_paise, 500000 + 1000000, 'the past includes B');

  revertBatch(app.ctx, batchId);
  assert.equal(holdingByIsin(app, B.isin), undefined, 'undo removes it again');
}));

test('CT-41 rejecting the close keeps the fund open, and no later statement means no question', () => withApp(async (app) => {
  await seedImport(app, detailed([A]));
  const old = { date: '2025-03-31', from: '2025-03-01' };
  const batchId = stageWithOwner(app, detailed([A, B], {}, old));
  decide(app, batchId, items(app, batchId, 'backfill_close')[0], 'rejected', {});
  await commit(app, batchId);
  assert.equal(holdingByIsin(app, B.isin).status, 'active');

  // A statement newer than everything imported says nothing about later dates.
  const fresh = stageWithOwner(app, detailed([A, { ...B, isin: 'INF000CCC333', code: 'C1', name: 'Fund C Equity Direct' }], {}, next));
  assert.equal(items(app, fresh, 'backfill_close').length, 0);
}));

test('CT-37 revert restores the pre-import state', () => withApp(async (app) => {
  await seedImport(app, detailed([A]));
  const goal = await addGoal(app, 'Retirement');
  const h = holdingByIsin(app, A.isin);
  await allocate(app, h.id, goal.id);
  const before = await dashboard(app, '2026-11-30');
  const allocBefore = allocs(app, h.id);
  const out = { ...A, units: 0, opening: 100, txns: [['2026-11-12', 'Switch Out to Fund B', -200000, -100, 2000, 0]] };
  const into = { ...B, opening: 0, txns: [['2026-11-12', 'Switch In from Fund A', 199800, 50, 3996, 50]] };
  const batchId = stageWithOwner(app, detailed([out, into], {}, next));
  decide(app, batchId, items(app, batchId, 'link_successor')[0], 'approved', {});
  await commit(app, batchId);
  assert.equal(count(app, 'holding'), 2);
  revertBatch(app.ctx, batchId);
  assert.equal(count(app, 'holding'), 1);
  assert.equal(holdingByIsin(app, A.isin).status, 'active');
  assert.deepEqual(allocs(app, h.id), allocBefore);
  assert.equal(app.db.prepare('SELECT status FROM import_batch WHERE id = ?').get(batchId).status, 'reverted');
  const after = await dashboard(app, '2026-11-30');
  assert.deepEqual(after.summary, before.summary);
}));

test('CT-38 an older batch cannot be reverted', () => withApp(async (app) => {
  const first = await seedImport(app, detailed([A]));
  await commit(app, stageWithOwner(app, detailed([A], {}, next)));
  assert.throws(() => revertBatch(app.ctx, first), (e) => e.code === 'REVERT_BLOCKED' && /restore the backup/.test(e.message));
}));

test('CT-39 overlapping transactions are not duplicated', () => withApp(async (app) => {
  const txns = [['2026-10-05', 'Purchase - SIP', 1000, 10, 100, 100]];
  await seedImport(app, detailed([{ ...A, opening: 90, txns }]));
  await commit(app, stageWithOwner(app, detailed([{ ...A, opening: 90, txns }], {}, next)));
  assert.equal(count(app, 'holding_transaction'), 1);
}));

test('CT-40 approve-safe leaves anything risky pending', () => withApp(async (app) => {
  const extras = Array.from({ length: 3 }, (_, i) => ({ code: `E${i}`, name: `Extra Equity ${i}`, isin: `INF000EX${i}00${i}`.padEnd(12, 'X'), units: 1000, nav: 100 }));
  await seedImport(app, detailed([{ ...A, units: 1 }, ...extras]));
  const batchId = stageWithOwner(app, detailed([...extras, { ...B, units: 1000 }], {}, next));
  approveSafe(app.db, batchId);
  assert.equal(items(app, batchId, 'new_holding')[0].decision, 'approved');
  assert.equal(items(app, batchId, 'missing')[0].decision, 'pending');
}));
