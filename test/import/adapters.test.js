// CT-1 to CT-3, CT-9, CT-10: parsing, with golden files for every adapter.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pagesFromText, parseStatement, UnrecognisedFormat } from '../../server/import/parse.js';
import { classifyTransaction, normaliseName } from '../../server/import/common.js';
import { extractPages, toLines } from '../../server/import/extract.js';
import { inferClassification } from '../../server/import/classify.js';
import { ownerRuleFor } from '../../server/import/owners.js';
import { hintFor } from '../../server/import/adapters/dematCommon.js';
import { SELF, detailedText, pdfFromText } from '../helpers/cas.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/cas');
const parseFixture = (name) => parseStatement(pagesFromText(fs.readFileSync(path.join(dir, `${name}.txt`), 'utf8')));
const golden = (name) => JSON.parse(fs.readFileSync(path.join(dir, `${name}.golden.json`), 'utf8'));
const holdings = (s) => s.accounts.flatMap((a) => a.holdings);

for (const name of ['detailed', 'summary', 'nsdl', 'cdsl', 'cdsl_issued']) {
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

test('CT-3 CDSL-issued statement: three sections, wrapped names, joint folios', () => {
  const s = parseFixture('cdsl_issued');
  assert.equal(s.format, 'CDSL_CAS');
  assert.equal(s.layoutVersion, 'cdsl-issued-1');
  assert.equal(s.statementDate, '2026-08-31');
  assert.deepEqual(s.warnings, []);
  assert.deepEqual(s.accounts.map((a) => [a.kind, a.last4, a.holdings.length]), [['demat', '5678', 2], ['demat', '4321', 1], ['folio', '123', 1], ['folio', '234', 1], ['folio', '345', 1]]);
  assert.equal(s.accounts[0].provider, 'DEMO BROKING LIMITED');
  assert.equal(s.accounts[1].provider, 'SAMPLE SECURITIES LIMITED');
  assert.equal(s.accounts[2].provider, 'Sample Mutual Fund');
  assert.equal(holdings(s)[0].name, 'SAMPLE POWER LIMITED # EQUITY SHARES OF RS. 10/-');
  assert.deepEqual([holdings(s)[2].units, holdings(s)[2].price, holdings(s)[2].value], [5, 200, 1000]);
  assert.deepEqual(s.accounts[4].holders.map((h) => h.role), ['first', 'second']);
  assert.equal(s.accounts[0].isMinor, true);
});

test('CDSL-issued: a fund with no ISIN is named and keyed from Account Details', () => {
  const h = parseFixture('cdsl_issued').accounts[3].holdings[0];
  assert.deepEqual([h.isin, h.schemeCode, h.name], [null, 'SMPL2', 'Sample Closed Ended Fund - Growth']);
});

test('CDSL-issued: lock-in rows are not holdings, and a missing row warns', () => {
  const text = fs.readFileSync(path.join(dir, 'cdsl_issued.txt'), 'utf8');
  assert.equal(holdings(parseFixture('cdsl_issued')).filter((h) => h.isin === 'INE000L01011').length, 0);
  const s = parseStatement(pagesFromText(text.replace(/^INE000B01019 EQUITY.*\n/m, '')));
  assert.ok(s.warnings.some((w) => w.includes('Statement total')));
});

test('CDSL-issued beats the NSDL adapter even though it mentions NSDL accounts', () => {
  assert.equal(parseFixture('cdsl_issued').format, 'CDSL_CAS');
});

test('extraction marks large vertical gaps with an empty line', () => {
  const item = (str, y) => ({ str, transform: [1, 0, 0, 1, 10, y] });
  assert.deepEqual(toLines([item('NAME TOP', 100), item('INE000', 91), item('NAME END', 82), item('NEXT ROW', 68)]), ['NAME TOP', 'INE000', 'NAME END', '', 'NEXT ROW']);
});

const issuedText = fs.readFileSync(path.join(dir, 'cdsl_issued.txt'), 'utf8');
const parseIssued = (text) => parseStatement(pagesFromText(text));
const DEMAT_ROW = /^INE000B01019 EQUITY.*$/m;
const withoutFirstHolding = (text) => text.replace('3,500.00 as on', '500.00 as on').replace('Grand Total 5,700.00', 'Grand Total 2,700.00');

test('statements issued by NSDL are rejected with a clear message', () => {
  const text = 'National Securities Depository Limited\nConsolidated Account Statement for the month of Aug 2026\nDP ID:IN300999 Client ID:12345678\nINE000B01019 SAMPLE 10.00 12 250.00 3,000.00';
  assert.throws(() => parseIssued(text), /issued by NSDL/);
});

test('footnote markers leave the ISIN and name clean', () => {
  const s = parseIssued(issuedText.replace(DEMAT_ROW, 'INE000B01019!! EQUITY SHARES OF 12.000 -- -- -- 12.000 250.00 3,000.00').replace('Cap Fund INF000S01039 1/23', 'Cap Fund INF000S01039!! 1/23').replace('SERIES A', 'SERIES A!!'));
  const h = holdings(s);
  assert.equal(h[0].name, 'SAMPLE POWER LIMITED # EQUITY SHARES OF RS. 10/-');
  assert.equal(h[2].name, 'SAMPLE BONDS LIMITED 7.5% SERIES A');
  assert.equal(h[3].isin, 'INF000S01039');
  assert.deepEqual(s.warnings, []);
});

test('units with a blank value are left out and warned about', () => {
  const s = parseIssued(withoutFirstHolding(issuedText).replace(DEMAT_ROW, 'INE000B01019 EQUITY SHARES OF 12.000 -- -- -- 12.000 -- --'));
  assert.equal(holdings(s).some((h) => h.isin === 'INE000B01019'), false);
  assert.ok(s.warnings.some((w) => w.includes('no value')));
});

test('a zero-balance line is not a holding', () => {
  const s = parseIssued(withoutFirstHolding(issuedText).replace(DEMAT_ROW, 'INE000B01019 EQUITY SHARES OF -- -- -- -- -- -- --'));
  assert.equal(holdings(s).some((h) => h.isin === 'INE000B01019'), false);
  assert.deepEqual(s.warnings, []);
});

test('missing printed totals warn instead of looking clean', () => {
  const s = parseIssued(issuedText.replace('Grand Total 5,700.00\n', '').replace(/^Portfolio Value.*$/mg, '').replace(/^Grand Total .*$/mg, ''));
  assert.equal(s.warnings.filter((w) => w.includes('could not be cross-checked')).length, 4);
});

test('a folio missing from Account Details has no assumed owner', () => {
  const s = parseIssued(issuedText.replace('Folio No : 1/23 Mode', 'Folio No : 9/99 Mode'));
  const folio = s.accounts.find((a) => a.last4 === '123');
  assert.deepEqual(folio.holders, []);
  assert.ok(s.warnings.some((w) => w.includes('••123') && !w.includes('1/23')));
  assert.deepEqual(ownerRuleFor('unmapped', { holders: '[]', account_hash: 'h' }), { match_type: 'account', match_value: 'h' });
});

test('a folio listed twice keeps its fund with no ISIN', () => {
  const second = 'ISIN : NA UCC : MFSMPL RTA : CAMS\nScheme Name : Sample Other Fund Scheme Code : SMPL9\nFolio No : 2/34 Mode of Holding : Single\nISIN : INF000S01088 UCC : X RTA : CAMS';
  const h = holdings(parseIssued(issuedText.replace('ISIN : NA UCC : MFSMPL RTA : CAMS', second))).find((x) => !x.isin);
  assert.deepEqual([h.schemeCode, h.name], ['SMPL2', 'Sample Closed Ended Fund - Growth']);
});

test('numeric period dates and a funds-only statement are read', () => {
  const s = parseIssued(['Central Depository Services (India) Limited', 'FOR THE PERIOD', 'FROM 01-08-2026', 'TO 31-08-2026', 'Grand Total 500.00', 'ASHA VERMA PAN: ABCDE1234F', 'MF Folios', 'AMC Name : Sample Mutual Fund', 'Folio No : 1/23 Mode of Holding : Single', '', 'MUTUAL FUND UNITS HELD AS ON 31-08-2026', '', 'Cap Fund INF000S01039 1/23 10.000 50.00 400.00 500.00 100.00 25.00', '', 'Grand Total 400.00 500.00'].join('\n'));
  assert.deepEqual([s.periodFrom, s.periodTo, s.statementDate], ['2026-08-01', '2026-08-31', '2026-08-31']);
  assert.deepEqual(s.warnings, []);
});

test('classification handles government, gold, trust, preference and bond names', () => {
  const guess = (isin, name) => { const c = inferClassification({ isin, name, instrument_hint: hintFor(isin, name) }); return [c.instrument, c.asset_class, c.confident]; };
  assert.deepEqual(guess('IN0020230085', 'GOI 7.26% 2033'), ['Bonds / NCD', 'Debt', true]);
  assert.deepEqual(guess('IN0020210095', 'SGB SEP 2027'), ['Gold ETF / SGB', 'Gold', true]);
  assert.deepEqual(guess('INE000N01016', 'SAMPLE 8% SECURED NON CONVERTIBLE'), ['Bonds / NCD', 'Debt', true]);
  assert.deepEqual(guess('INE000R01018', 'SAMPLE REIT'), ['Other', 'Real Estate', false]);
  assert.deepEqual(guess('INE000I01014', 'SAMPLE INVIT'), ['Other', 'Other', false]);
  assert.deepEqual(guess('INE000P01012', 'SAMPLE PREFERENCE SHARES'), ['Other', 'Other', false]);
  assert.deepEqual(guess('INE000G01011', 'GOLDIAM LIMITED EQUITY'), ['Direct Equity', 'Equity', true]);
  assert.deepEqual(guess('INE000B01019', 'BONDADA ENGINEERING LIMITED'), ['Direct Equity', 'Equity', true]);
});

test('a lowercase PAN password also opens the PDF, and a wrong one still fails', async () => {
  const pdf = await pdfFromText('hello', { password: 'ABCDE1234F' });
  assert.deepEqual((await extractPages(pdf, 'abcde1234f')).flat(), ['hello']);
  await assert.rejects(extractPages(pdf, 'wrongpass'), (e) => e.code === 'BAD_PASSWORD');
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
