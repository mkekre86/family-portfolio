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

test('AT-3 a commitment that looks like an insurance premium gets a hint, not a block', async () => {
  const { premiumWarning } = await import('../public/js/views/commitments.js');
  for (const item of ['Car insurance', 'LIC premium', 'Mediclaim renewal', 'Policy renewal', 'HEALTH INSURANCE']) {
    assert.match(premiumWarning({ item }) ?? '', /Insurance tab/, item);
  }
  // Whole words only, so ordinary bills that merely contain the letters stay quiet.
  for (const item of ['School fees', 'Driving licence', 'Policybazaar subscription', 'Relic museum pass', '', null, undefined]) {
    assert.equal(premiumWarning({ item }), null, String(item));
  }
});

// Just enough of a page to run a list screen in Node. Native append/replaceChildren turn null into the text "null", so this does too.
function fakePage() {
  class FakeNode {}
  class FakeText extends FakeNode { constructor(text) { super(); this.text = text; } }
  class FakeElement extends FakeNode {
    constructor(tag) { super(); this.tag = tag; this.children = []; this.attrs = {}; this.className = ''; }
    addEventListener() {}
    setAttribute(k, v) { this.attrs[k] = v; }
    append(...nodes) { this.children.push(...nodes.map((n) => (n instanceof FakeNode ? n : new FakeText(String(n))))); }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    get textContent() { return this.children.map((c) => (c instanceof FakeText ? c.text : c.textContent)).join(''); }
  }
  return {
    Node: FakeNode,
    document: { createElement: (tag) => new FakeElement(tag), createTextNode: (t) => new FakeText(t) },
    fetch: async () => ({ status: 200, ok: true, json: async () => [{ id: 1, name: 'Asha' }] }),
  };
}

test('a list screen without a summary shows no stray "null" (Settings → Members)', async (t) => {
  const page = fakePage();
  for (const [k, v] of Object.entries(page)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
    t.after(() => (before ? Object.defineProperty(globalThis, k, before) : delete globalThis[k]));
  }
  const { crudSection } = await import('../public/js/lib.js');
  const columns = [{ label: 'Name', value: (r) => r.name }];
  const plain = page.document.createElement('div');
  await crudSection(plain, { title: 'Member', endpoint: '/members', columns, fields: () => [] });
  assert.doesNotMatch(plain.textContent, /null|undefined/);
  assert.match(plain.textContent, /Add Member.*Asha/);

  const withHeader = page.document.createElement('div');
  await crudSection(withHeader, { title: 'Commitment', endpoint: '/commitments', columns, fields: () => [], header: async () => 'Annual total' });
  assert.match(withHeader.textContent, /Add Commitment.*Annual total.*Asha/);
});
