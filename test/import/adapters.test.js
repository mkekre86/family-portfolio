// CT-1 to CT-3, CT-9, CT-10: parsing, with golden files for every adapter.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pagesFromText, parseStatement, UnrecognisedFormat } from '../../server/import/parse.js';
import { classifyTransaction, normaliseName } from '../../server/import/common.js';
import { SELF, detailedText } from '../helpers/cas.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/cas');
const parseFixture = (name) => parseStatement(pagesFromText(fs.readFileSync(path.join(dir, `${name}.txt`), 'utf8')));
const golden = (name) => JSON.parse(fs.readFileSync(path.join(dir, `${name}.golden.json`), 'utf8'));
const holdings = (s) => s.accounts.flatMap((a) => a.holdings);

for (const name of ['detailed', 'summary', 'nsdl', 'cdsl']) {
  test(`golden: ${name}`, () => assert.deepEqual(parseFixture(name), golden(name)));
}

test('CT-1 detailed: 3 folios, 5 schemes, correct values', () => {
  const s = parseFixture('detailed');
  assert.equal(s.format, 'CAMS_KFIN_DETAILED');
  assert.equal(s.statementDate, '2026-10-31');
  assert.equal(s.accounts.length, 3);
  const h = holdings(s);
  assert.equal(h.length, 5);
  assert.deepEqual([h[0].isin, h[0].units, h[0].price, h[0].value], ['INF000D01017', 150, 210, 31500]);
  assert.equal(h[2].transactions[0].type, 'REDEMPTION');
  assert.equal(h[2].transactions[0].units, -100);
  assert.deepEqual(s.warnings, []);
  assert.equal(s.accounts[2].holders[1].role, 'second');
  assert.equal(s.accounts[0].last4, '6701');
});

test('CT-2 summary has no transactions', () => {
  const s = parseFixture('summary');
  assert.equal(s.format, 'CAMS_KFIN_SUMMARY');
  assert.ok(holdings(s).every((h) => h.transactions.length === 0));
  assert.equal(s.accounts[0].holders[0].panLast4, '234F');
});

test('CT-3 NSDL and CDSL: demat and MF sections', () => {
  const n = parseFixture('nsdl');
  assert.equal(n.format, 'NSDL_CAS');
  assert.deepEqual(n.accounts.map((a) => a.kind), ['demat', 'folio']);
  assert.equal(n.accounts[0].provider, 'DEMO BROKING LIMITED');
  assert.equal(n.accounts[0].last4, '5678');
  assert.equal(holdings(n).length, 3);
  assert.equal(holdings(n)[1].instrumentHint, 'ETF');
  const c = parseFixture('cdsl');
  assert.equal(c.format, 'CDSL_CAS');
  assert.equal(c.accounts[0].last4, '5678');
  assert.equal(holdings(c)[0].instrumentHint, 'Bonds');
});

const scheme = (over) => ({ name: 'Fund A', isin: 'INF000A01A11', units: 10, nav: 100, ...over });

test('CT-9 units × NAV mismatch warns', () => {
  const s = parseStatement(pagesFromText(detailedText({ folios: [{ folio: '11', holder: SELF, schemes: [scheme({ value: 5000 })] }] })));
  assert.ok(s.warnings.some((w) => w.includes('Fund A') && w.includes('NAV')));
});

test('CT-10 opening + transactions != closing warns', () => {
  const s = parseStatement(pagesFromText(detailedText({ folios: [{ folio: '11', holder: SELF, schemes: [scheme({ opening: 3 })] }] })));
  assert.ok(s.warnings.some((w) => w.includes('opening units')));
});

test('CT-6 unknown text is rejected', () => {
  assert.throws(() => parseStatement([['Invoice 42', 'Total due 100']]), UnrecognisedFormat);
});

test('a recognised header with no data fails safe', () => {
  assert.throws(() => parseStatement([['Consolidated Account Statement', 'Folio No', 'Opening Unit Balance']]), UnrecognisedFormat);
});

test('CT-15 names are normalised', () => assert.equal(normaliseName('Mr.  Asha  V'), 'ASHA V'));

test('transaction types', () => {
  assert.equal(classifyTransaction('Switch In - from Fund A'), 'SWITCH_IN');
  assert.equal(classifyTransaction('Switch Out - to Fund B'), 'SWITCH_OUT');
  assert.equal(classifyTransaction('Scheme Merger Out'), 'MERGER_OUT');
  assert.equal(classifyTransaction('Merger In'), 'MERGER_IN');
  assert.equal(classifyTransaction('Systematic Investment Purchase'), 'SIP');
  assert.equal(classifyTransaction('Something odd'), 'OTHER');
});
