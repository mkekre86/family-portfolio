// The front end has no build step, so a syntax slip would otherwise only show up in the browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/js');
const files = fs.readdirSync(root, { recursive: true }).filter((f) => f.endsWith('.js'));

test('every front-end module is valid JavaScript', () => {
  assert.ok(files.includes(path.join('views', 'import.js')));
  for (const file of files) {
    const result = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: fs.readFileSync(path.join(root, file)) });
    assert.equal(result.status, 0, `${file}: ${result.stderr}`);
  }
});
