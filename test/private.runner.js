// `npm run test:private`: checks real statements in the git-ignored test/private folder (§12.12).
// Each <name>.pdf has <name>.expected.json: {"format","statementDate","holdings","totalValue"}.
// Passwords come from the environment variable FPT_CAS_PASSWORD.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseInWorker } from '../server/import/pipeline.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'private');
const pdfs = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.pdf')) : [];

if (!pdfs.length) test('no private statements found', { skip: true }, () => {});
for (const file of pdfs) {
  test(file, async () => {
    const expected = JSON.parse(fs.readFileSync(path.join(dir, file.replace(/\.pdf$/, '.expected.json')), 'utf8'));
    const statement = await parseInWorker(fs.readFileSync(path.join(dir, file)), process.env.FPT_CAS_PASSWORD ?? '');
    const holdings = statement.accounts.flatMap((a) => a.holdings);
    assert.equal(statement.format, expected.format);
    assert.equal(statement.statementDate, expected.statementDate);
    assert.equal(holdings.length, expected.holdings);
    assert.ok(Math.abs(holdings.reduce((s, h) => s + h.value, 0) - expected.totalValue) <= 1);
  });
}
