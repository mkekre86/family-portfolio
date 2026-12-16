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

test('every Dashboard tile and goals-table column has a one-line explanation', async () => {
  const parts = await import('../public/js/views/parts.js');
  const source = fs.readFileSync(path.join(root, 'views', 'parts.js'), 'utf8');
  const tiles = [...source.matchAll(/tile\('([^']+)'/g)].map((m) => m[1]);
  assert.ok(tiles.length >= 15, `found ${tiles.length} tiles`);
  for (const label of tiles) assert.ok(parts.TILE_TIPS[label], `tile "${label}" has no explanation`);
  assert.deepEqual(Object.keys(parts.GOAL_COLUMN_TIPS), ['Goal', 'Status', 'Years left', 'Cost today', 'Target', 'Earmarked', 'Funded', 'Projected', 'Gap', 'SIP needed', 'Current SIP', 'Equity']);
  for (const text of [...Object.values(parts.TILE_TIPS), ...Object.values(parts.GOAL_COLUMN_TIPS)]) {
    assert.ok(text.length <= 200, `keep it short: ${text}`);
    assert.doesNotMatch(text, /paise|calc|NULL|undefined/i);
  }
});

test('a header with an explanation is focusable and carries it; one without stays plain', async (t) => {
  const page = fakePage();
  for (const [k, v] of Object.entries(page)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
    t.after(() => (before ? Object.defineProperty(globalThis, k, before) : delete globalThis[k]));
  }
  const { table } = await import('../public/js/lib.js');
  const th = table([{ label: 'Gap', tip: 'How far short' }, { label: 'Plain' }], []).children[0].children[0].children[0].children;
  assert.deepEqual(th[0].attrs, { scope: 'col', 'data-tip': 'How far short', tabindex: 0 });
  assert.deepEqual(th[1].attrs, { scope: 'col' });
});

test('every icon the app uses has a style and a file, and matches the brand artwork', () => {
  const pub = path.join(root, '..');
  const css = fs.readFileSync(path.join(pub, 'css/app.css'), 'utf8');
  const styled = new Set([...css.matchAll(/\.icon-([a-z-]+) \{ --icon: url\(\.\.\/icons\/feature\/([a-z-]+)\.svg\)/g)].map((m) => (assert.equal(m[1], m[2]), m[1])));
  const js = files.map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
  const used = new Set([
    ...[...js.matchAll(/(?:icon|emptyState)\('([a-z-]+)'/g)].map((m) => m[1]),
    ...[...js.matchAll(/icon: '([a-z-]+)'/g)].map((m) => m[1]),
    ...Object.values(JSON.parse(`{${/const ICONS = \{([^}]*)\}/s.exec(js)[1].replace(/(\w+):/g, '"$1":').replace(/'/g, '"').replace(/,\s*$/, '')}}`)),
  ]);
  assert.ok(used.size >= 12);
  for (const name of used) assert.ok(styled.has(name), `no .icon-${name} style`);
  const brandDir = path.join(pub, '../brand/feature-icons');
  for (const name of styled) {
    const file = fs.readFileSync(path.join(pub, 'icons/feature', `${name}.svg`), 'utf8');
    assert.equal(file, fs.readFileSync(path.join(brandDir, `${name}.svg`), 'utf8'), `${name}.svg differs from brand/`);
    assert.match(file, /stroke="currentColor"/);
  }
});

test('FR-19e the holding form says what a blank equity share means', async () => {
  const { assumedText } = await import('../public/js/views/equity.js');
  assert.match(assumedText('Equity', 0.5), /100% equity, because the asset class is Equity/);
  assert.match(assumedText('Hybrid', 0.4), /40% equity/);
  assert.match(assumedText('Gold', 0.5), /0% equity/);
  assert.match(assumedText(null, 0.5), /Left blank/);
});
