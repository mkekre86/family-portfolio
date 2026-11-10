// CT-4 to CT-8, CT-41, CT-42: real PDF handling, end to end over HTTP.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { must, startApp } from '../helpers/server.js';
import { SELF, detailedText, pdfFromText } from '../helpers/cas.js';
import { parseInWorker } from '../../server/import/pipeline.js';

const fixture = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/cas/detailed.txt'), 'utf8');
const batches = (app) => app.db.prepare('SELECT COUNT(*) n FROM import_batch').get().n;
const upload = (app, buffer, password = '', name = 'cas.pdf') => app.upload('/import/cas', { file: { buffer, name }, password });

async function withApp(fn) {
  const app = await startApp();
  try { await fn(app); } finally { await app.close(); }
}

test('CT-4 password-protected PDF parses and the password is stored nowhere', () => withApp(async (app) => {
  const password = 'Secret-Pass-9931';
  const r = await upload(app, await pdfFromText(fixture, { password }), password);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.summary.format, 'CAMS_KFIN_DETAILED');
  const detail = await must(app.get(`/import/batches/${r.body.batchId}`));
  assert.equal(detail.records.length, 5);
  assert.ok(!JSON.stringify(r.body).includes(password));
  assert.ok(!JSON.stringify(detail).includes(password));
  app.db.pragma('wal_checkpoint(TRUNCATE)');
  assert.ok(!fs.readFileSync(path.join(app.dataDir, 'portfolio.db')).includes(password));
}));

test('CT-5 wrong password', () => withApp(async (app) => {
  const r = await upload(app, await pdfFromText(fixture, { password: 'right' }), 'wrong');
  assert.equal(r.status, 400);
  assert.equal(r.body.error.message, 'Incorrect password');
  assert.equal(batches(app), 0);
}));

test('CT-6 a non-CAS PDF', () => withApp(async (app) => {
  const r = await upload(app, await pdfFromText('Invoice 42\nTotal due 100'));
  assert.equal(r.status, 400);
  assert.match(r.body.error.message, /Unrecognised statement format/);
  assert.equal(batches(app), 0);
}));

test('CT-7 fake PDFs and oversized files are rejected', () => withApp(async (app) => {
  const jpg = await upload(app, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]), '', 'photo.pdf');
  assert.equal(jpg.status, 400);
  assert.equal(jpg.body.error.code, 'NOT_PDF');
  const big = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(25 * 1024 * 1024)]);
  const r = await upload(app, big);
  assert.equal(r.status, 400);
  assert.equal(r.body.error.code, 'FILE_TOO_LARGE');
}));

test('CT-8 same file twice', () => withApp(async (app) => {
  const pdf = await pdfFromText(fixture);
  assert.equal((await upload(app, pdf)).status, 201);
  const before = app.db.prepare('SELECT COUNT(*) n FROM import_record').get().n;
  const second = await upload(app, pdf);
  assert.equal(second.status, 409);
  assert.match(second.body.error.message, /already imported on/);
  assert.equal(app.db.prepare('SELECT COUNT(*) n FROM import_record').get().n, before);
}));

test('CT-41 sixty pages and 40 folios stage quickly', () => withApp(async (app) => {
  const folios = Array.from({ length: 40 }, (_, f) => ({
    folio: `90${String(f).padStart(4, '0')}`, holder: SELF,
    schemes: Array.from({ length: 3 }, (__, s) => ({
      code: `C${f}${s}`, name: `Perf Equity Fund ${f} ${s}`, isin: `INF9${String(f).padStart(3, '0')}${s}0000A`.slice(0, 12), opening: 1000, units: 1020, nav: 10,
      txns: Array.from({ length: 2 }, (___, t) => [`2026-10-0${t + 1}`, 'Purchase - SIP', 100, 10, 10, 1010 + t * 10]),
    })),
  }));
  const pdf = await pdfFromText(detailedText({ folios }), { linesPerPage: 13 });
  const started = performance.now();
  const r = await upload(app, pdf);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.ok(performance.now() - started < 15000);
  assert.ok(r.body.reviewCounts.unmapped_owner >= 1);
  const t2 = performance.now();
  await must(app.get(`/import/batches/${r.body.batchId}`));
  assert.ok(performance.now() - t2 < 1000);
}));

test('CT-42 a stuck parse is stopped at the limit', async () => {
  await assert.rejects(parseInWorker(Buffer.from('%PDF-'), '', { timeoutMs: 300, simulateHang: true }), (e) => e.code === 'PARSE_TIMEOUT');
});
