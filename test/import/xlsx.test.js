// FR-28, FR-29: the one-time workbook import, using a synthetic workbook.
import test from 'node:test';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';
import { dashboard, must, startApp } from '../helpers/server.js';

function workbook(overrides = {}) {
  const wb = XLSX.utils.book_new();
  const sheets = {
    Goals: [['Title row'], ['Goal', 'Tier', 'Priority', 'Cost Today', 'Target Year', 'Inflation', 'Expected Return'], ['Retirement', 'Tier 3 - Long term', 'Must-have', 5000000, 2045, 0.06, 0.1]],
    'Bank Accounts': [['Owner', 'Bank', 'Type', 'Last 4', 'Purpose', 'Balance', 'As Of', 'Goal', 'Notes'], ['Self', 'Sample Bank', 'Savings', '1234', 'Other', 1000, '2026-10-01', 'Retirement', ''], ['Self', 'Skip Bank', 'Savings', '9999', 'Other', 5, '2026-10-01', '', 'EXAMPLE row']],
    'Investment Accounts': [['Owner', 'Account Type', 'Provider', 'Last 4'], ['Self', 'MF - SoA', 'Demo AMC', '5678']],
    Holdings: [['Account', 'Instrument', 'Name', 'Asset Class', 'Units', 'NAV', 'As Of', 'Goal'], ['Self | Demo AMC | MF - SoA', 'Equity MF', 'Demo Fund', 'Equity', 10, 100, '2026-10-01', 'Retirement']],
    SIPs: [['Owner', 'Scheme', 'Monthly Amount', 'Goal'], ['Self', 'Demo Fund', 500, 'Retirement']],
    Insurance: [['Policy Type', 'Insurer', 'Sum Insured', 'Annual Premium'], ['Term Life', 'Sample Life', 1000000, 1000]],
    'Annual Commitments': [['Item', 'Category', 'Amount', 'Frequency'], ['Fees', 'School Fees', 2000, 'Quarterly']],
    ...overrides,
  };
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

test('FR-28 preview then commit; EXAMPLE rows are skipped; Goal becomes 100%', async () => {
  const app = await startApp();
  try {
    const file = { buffer: workbook(), name: 'tracker.xlsx' };
    const p = await app.upload('/import/xlsx/preview', { file });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.deepEqual(p.body.problems, []);
    assert.equal(p.body.counts.banks, 1);
    assert.equal((await must(app.get('/bank-accounts'))).length, 0);

    const c = await app.upload('/import/xlsx/commit', { file });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    const d = await dashboard(app, '2026-11-10');
    assert.equal(d.summary.bank_total_paise, 100000);
    assert.equal(d.summary.investments_total_paise, 100000);
    assert.equal(d.goals[0].earmarked_paise, 200000);
    assert.equal(d.summary.annual_commitments_paise, 900000);
    assert.equal(d.summary.monthly_sip_paise, 50000);
  } finally {
    await app.close();
  }
});

test('FR-28 an older workbook\'s "Sinking Fund" purpose imports as Annual Commitments', async () => {
  const app = await startApp();
  try {
    const banks = [['Owner', 'Bank', 'Type', 'Last 4', 'Purpose', 'Balance', 'As Of'], ['Self', 'Bills Bank', 'Savings', '4321', 'sinking fund', 800, '2026-10-01']];
    const c = await app.upload('/import/xlsx/commit', { file: { buffer: workbook({ 'Bank Accounts': banks }), name: 'tracker.xlsx' } });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal((await must(app.get('/bank-accounts')))[0].purpose, 'Annual Commitments');
    assert.equal((await dashboard(app, '2026-11-10')).summary.sinking_fund_balance_paise, 80000);
  } finally {
    await app.close();
  }
});

test('FR-29 an unknown owner is listed and blocks the import', async () => {
  const app = await startApp();
  try {
    const file = { buffer: workbook({ 'Bank Accounts': [['Owner', 'Bank'], ['Stranger', 'Sample Bank']] }), name: 'tracker.xlsx' };
    const p = await app.upload('/import/xlsx/preview', { file });
    assert.match(p.body.problems[0].message, /Stranger/);
    assert.equal((await app.upload('/import/xlsx/commit', { file })).status, 409);
  } finally {
    await app.close();
  }
});
