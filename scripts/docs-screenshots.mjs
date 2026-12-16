// Takes the screenshots in site/images from the demo app, so the user guide can be refreshed in one step:
//   npm run docs:screenshots
// It starts two throwaway copies of the app (made-up demo data, and an empty one for the setup wizard)
// in a temporary folder, drives Google Chrome in headless mode, and never touches your real data.
// Needs Google Chrome installed. Set CHROME_PATH if it is not in the usual place.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detailedText, pdfFromText, SELF } from '../test/helpers/cas.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'site', 'images');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fpt-docs-'));
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DESKTOP = { width: 1280, height: 820 };
const PHONE = { width: 390, height: 844 };
const only = process.argv.slice(2); // optional: names of shots to retake

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const children = [];

function startApp(name, port, demo) {
  const env = { ...process.env, FPT_DATA_DIR: path.join(tmp, name), FPT_PORT: String(port), FPT_NO_OPEN: '1' };
  const child = spawn(process.execPath, ['server/index.js', '--no-open', ...(demo ? ['--demo'] : [])], { cwd: root, env, stdio: 'ignore' });
  children.push(child);
  return `http://127.0.0.1:${port}`;
}

async function waitForHttp(url) {
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`${url}/api/health`)).ok) return; } catch { /* not up yet */ }
    await sleep(250);
  }
  throw new Error(`${url} did not start`);
}

// A minimal Chrome DevTools Protocol client over Node's built-in WebSocket.
async function launchChrome() {
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${path.join(tmp, 'chrome')}`,
    '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--force-color-profile=srgb', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  children.push(chrome);
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = '';
    chrome.stderr.on('data', (d) => {
      buf += d;
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) resolve(m[1]);
    });
    chrome.on('exit', () => reject(new Error('Chrome exited. Is it installed? Set CHROME_PATH.')));
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const page = (method, params) => send(method, params, sessionId);
  await page('Page.enable');
  return { page, close: () => ws.close() };
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const demo = startApp('demo', 4831, true);
  const fresh = startApp('fresh', 4832, false);
  await Promise.all([waitForHttp(demo), waitForHttp(fresh)]);
  const { page, close } = await launchChrome();

  const size = async ({ width, height }, mobile = false) => page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1.5, mobile });
  const js = async (expr) => {
    const r = await page('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  // Page helpers: find a button or link by its text, wait for text to appear, fill a field by name.
  const helpers = `
    window.__byText = (text, scope = document) => [...scope.querySelectorAll('button, a, [role=tab], summary')].find((b) => b.textContent.trim() === text);
    window.__click = (text, scope) => { const b = __byText(text, scope); if (!b) throw new Error('No button: ' + text); b.click(); };
    window.__dialog = () => document.querySelector('dialog[open]');
    window.__set = (name, value, scope = __dialog() ?? document) => {
      const el = scope.querySelector('[name="' + name + '"]');
      if (!el) throw new Error('No field: ' + name);
      el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
    };`;
  const waitFor = async (test, what) => {
    for (let i = 0; i < 60; i++) {
      if (await js(`return Boolean(${test});`)) return;
      await sleep(100);
    }
    throw new Error(`Timed out waiting for ${what ?? test}`);
  };
  const go = async (url, readyText) => {
    await page('Page.navigate', { url });
    await waitFor(`document.readyState === 'complete'`);
    await js(helpers);
    if (readyText) await waitFor(`document.body.innerText.includes(${JSON.stringify(readyText)})`, readyText);
    await sleep(500); // charts and fonts settle
  };
  const shot = async (name, { full = false } = {}) => {
    if (only.length && !only.includes(name)) return;
    await sleep(250);
    let params = { format: 'png' };
    if (full) {
      const h = await js('return Math.ceil(document.documentElement.scrollHeight);');
      params = { ...params, captureBeyondViewport: true, clip: { x: 0, y: 0, width: await js('return document.documentElement.clientWidth;'), height: Math.min(h, 3000), scale: 1 } };
    }
    const { data } = await page('Page.captureScreenshot', params);
    fs.writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(data, 'base64'));
    console.log(`  ${name}.png`);
  };
  const closeDialog = () => js(`const d = __dialog(); if (d) { (__byText('Cancel', d) ?? __byText('Close', d))?.click(); if (__dialog()) __dialog().close(); }`);

  await size(DESKTOP);

  console.log('Setup wizard');
  await go(`${fresh}/`, 'Welcome');
  await js(`__set('hh-name', 'Sharma Family'); document.getElementById('hh-name').value = 'Sharma Family';`).catch(() => js(`document.getElementById('hh-name').value = 'Sharma Family';`));
  await shot('setup-1-household');
  await js(`__click('Next');`);
  await waitFor(`document.body.innerText.includes('Who is in the household?')`);
  await shot('setup-2-members');
  await js(`__click('Next');`);
  await waitFor(`document.body.innerText.includes('Starter goals')`);
  await shot('setup-3-goals');
  await js(`__click('Finish');`);
  await waitFor(`document.querySelector('.layout')`, 'the app after setup');
  await sleep(800);
  await shot('setup-4-empty-dashboard');

  console.log('Demo household');
  await go(`${demo}/#/dashboard`, 'Goals');
  await shot('dashboard');
  // A tile's explanation, as it appears on hover or tap.
  await js(`[...document.querySelectorAll('.tile')].find((t) => t.querySelector('.k').textContent === 'Unallocated').focus();`);
  await shot('dashboard-tip');
  await js('document.activeElement.blur();');
  // The goals table has 12 columns, so this shot uses a wider window to show all of them.
  await size({ width: 1720, height: 640 });
  await js(`document.head.append(Object.assign(document.createElement('style'), { id: 'wide', textContent: '.content { max-width: none !important; }' }));`);
  await sleep(300);
  await js(`window.scrollTo(0, [...document.querySelectorAll('h2')].find((x) => x.textContent === 'Goals').offsetTop - 80);`);
  await shot('dashboard-goals');
  await js(`window.scrollTo(0, [...document.querySelectorAll('h2')].find((x) => x.textContent === 'Annual commitments').offsetTop - 80);`);
  await shot('dashboard-annual');
  await js(`document.getElementById('wide').remove();`);
  await size({ width: DESKTOP.width, height: 900 });
  await js(`window.scrollTo(0, document.getElementById('equity-debt').getBoundingClientRect().top + window.scrollY - 80);`);
  await shot('dashboard-equity');
  await size(DESKTOP);
  await js('window.scrollTo(0, 0);');

  await go(`${demo}/#/settings`, 'Household');
  await shot('settings-household');
  await js(`__click('Members');`);
  await sleep(500);
  await shot('settings-members');

  await go(`${demo}/#/accounts`, 'Add Bank Account');
  await shot('accounts-bank');
  await js(`__click('Add Bank Account');`);
  await waitFor('__dialog()');
  await js(`__set('bank_name', 'HDFC Bank'); __set('account_type', 'Fixed Deposit'); __set('purpose', 'Emergency'); __set('account_last4', '4321');`);
  await shot('accounts-bank-add');
  await closeDialog();
  await js(`__click('Cash');`);
  await waitFor(`__byText('Add Cash')`);
  await shot('accounts-cash');
  await js(`__click('Investment');`);
  await waitFor(`__byText('Add Investment Account')`);
  await shot('accounts-investment');
  await js(`__click('Holdings');`);
  await waitFor(`__byText('Add Holding')`);
  await shot('accounts-holdings');
  await js(`__click('Add Holding');`);
  await waitFor('__dialog()');
  await js(`__set('name', 'Sample Large Cap Fund - Direct Growth'); __set('instrument', 'Equity MF'); __set('asset_class', 'Equity');`);
  await shot('accounts-holding-add');
  await closeDialog();
  await js(`[...document.querySelectorAll('tr')].find((r) => r.textContent.includes('NPS Tier I - Self')).querySelector('.row-actions button:nth-last-child(2)').click();`);
  await waitFor('__dialog()');
  await shot('accounts-nps-equity');
  await closeDialog();
  await js(`__click('Liabilities');`);
  await waitFor(`__byText('Add Liability')`);
  await shot('accounts-liabilities');

  await go(`${demo}/#/goals`, 'Calculate retirement corpus');
  await shot('goals');
  await js(`__click('Add goal');`);
  await waitFor('__dialog()');
  await js(`__set('name', 'Car upgrade'); __set('target_year', '2030');`);
  await waitFor(`/Horizon: Medium/.test(__dialog().textContent)`, 'the goal horizon note');
  await shot('goals-add');
  await closeDialog();
  await js(`__click('Calculate retirement corpus');`);
  await waitFor('__dialog()');
  await js(`const inputs = __dialog().querySelectorAll('input'); [['60000', 0], ['22', 1]].forEach(([v, i]) => { inputs[i].value = v; inputs[i].dispatchEvent(new Event('input', { bubbles: true })); }); document.activeElement.blur();`);
  await shot('goals-retirement-helper');
  await closeDialog();
  await js(`location.hash = [...document.querySelectorAll('a[href^="#/goals/"]')][0].getAttribute('href');`);
  await waitFor(`document.body.innerText.includes('Assets earmarked to this goal')`);
  await sleep(600);
  await shot('goal-detail', { full: true });

  await go(`${demo}/#/allocations`, 'Unallocated only');
  await shot('allocations');
  await js(`[...document.querySelectorAll('tbody tr')].find((r) => r.textContent.includes('Fund')).querySelector('button').click();`);
  await waitFor('__dialog()');
  await shot('allocations-edit');
  await closeDialog();
  await js(`const boxes = document.querySelectorAll('tbody input[type=checkbox]'); boxes[0].click(); boxes[1].click();`);
  await sleep(200);
  await shot('allocations-multi');

  await go(`${demo}/#/commitments`, 'Add SIP');
  await shot('commitments-sips');
  await js(`__click('Add SIP');`);
  await waitFor('__dialog()');
  await js(`__set('owner_member_id', __dialog().querySelector('[name=owner_member_id]').options[1].value); __set('sip_type', 'Mutual Fund'); __set('scheme_name', 'Sample Large Cap Fund'); __set('frequency', 'Monthly'); __set('instalment_amount_paise', '10000'); __set('debit_day', '5');`);
  await shot('commitments-sip-add');
  await closeDialog();
  await js(`__click('Annual commitments');`);
  await waitFor(`__byText('Add Commitment')`);
  await shot('commitments-annual');
  await js(`__click('Insurance');`);
  await sleep(600);
  await shot('commitments-insurance');
  await js(`__click('Cash flow');`);
  await sleep(600);
  await shot('commitments-cashflow');

  await go(`${demo}/#/update`, 'Save all');
  await shot('update-values');

  // A made-up statement for a made-up investor, so the review screens have something to show.
  const lastMonthEnd = new Date(new Date().getFullYear(), new Date().getMonth(), 0);
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const date = iso(lastMonthEnd);
  const pdf = await pdfFromText(detailedText({ date, from: `${date.slice(0, 8)}01`, folios: [
    { folio: '1234567/89', holder: SELF, amc: 'Sample Mutual Fund', schemes: [
      { code: 'S1', name: 'Sample Large Cap Fund - Direct Plan - Growth', isin: 'INF000A01AA1', units: 812.345, nav: 98.1234 },
      { code: 'S2', name: 'Sample Short Duration Fund - Direct Plan - Growth', isin: 'INF000A01BB2', units: 1500.5, nav: 31.4567 },
    ] },
  ] }));
  const pdfPath = path.join(tmp, 'sample-cas.pdf');
  fs.writeFileSync(pdfPath, pdf);

  await go(`${demo}/#/import`, 'Import statements');
  await shot('import');
  const { root: doc } = await page('DOM.getDocument', { depth: -1 });
  const { nodeId } = await page('DOM.querySelector', { nodeId: doc.nodeId, selector: 'input[type=file]' });
  await page('DOM.setFileInputFiles', { nodeId, files: [pdfPath] });
  await js(`document.querySelector('input[type=file]').dispatchEvent(new Event('change', { bubbles: true })); __click('Read statements');`);
  await waitFor(`document.body.innerText.includes('Owners to map')`, 'the import review');
  await sleep(600);
  await shot('import-review-owners');
  // Map the statement's investor to the first member so the rest of the review appears.
  await js(`__click('Approve');`);
  await waitFor(`document.body.innerText.includes('approved')`, 'the owner approval');
  await js(`[...document.querySelectorAll('button, [role=tab]')].find((x) => x.textContent.trim().startsWith('New holdings')).click();`);
  await sleep(800);
  await shot('import-review', { full: true });

  await go(`${demo}/#/journey`, 'Net worth over time');
  await sleep(800);
  await shot('journey');
  await shot('journey-full', { full: true });
  await js(`__click('Compare');`);
  await waitFor(`document.body.innerText.includes('Difference')`, 'the comparison');
  await sleep(800);
  await shot('journey-compare');

  await go(`${demo}/#/reviews`, 'Start review');
  await shot('reviews');
  await js(`__click('Start review');`);
  await waitFor('__dialog()');
  await shot('reviews-start');
  await js(`const d = __dialog(); (__byText('Start', d) ?? __byText('Save', d) ?? d.querySelector('button.primary')).click();`);
  await sleep(1000);
  await shot('reviews-checklist', { full: true });
  await closeDialog();

  await go(`${demo}/#/settings`, 'Household');
  await js(`__click('Backup & data');`);
  await sleep(600);
  await shot('settings-backup');
  await js(`__click('LAN mode');`);
  await sleep(600);
  await shot('settings-lan');

  console.log('Phone');
  await size(PHONE, true);
  await go(`${demo}/#/dashboard`, 'Goals');
  await shot('phone-dashboard');
  await go(`${demo}/#/update`, 'Save all');
  await shot('phone-update');

  close();
}

main()
  .then(() => console.log(`Done. Screenshots are in ${path.relative(root, outDir)}`))
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => {
    for (const c of children) c.kill();
    setTimeout(() => fs.rmSync(tmp, { recursive: true, force: true }), 500);
  });
