// Runs the real app against a throwaway database.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, closeDb } from '../../server/db.js';
import { createApp } from '../../server/app.js';

export const MEMBERS = [
  { name: 'Self', kind: 'person', relation: 'Self' },
  { name: 'Spouse', kind: 'person', relation: 'Spouse' },
  { name: 'Child 1', kind: 'person', relation: 'Child', is_minor: 1 },
  { name: 'Joint', kind: 'joint' },
  { name: 'Family', kind: 'family' },
];

export async function startApp({ setup = true } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fpt-test-'));
  const dbFile = path.join(dataDir, 'portfolio.db');
  const db = openDb(dbFile, { backupDir: path.join(dataDir, 'backups') });
  const ctx = { db, version: 'test', boundToLan: false, config: { dataDir, dbFile, demo: false, port: 0 } };
  const server = await new Promise((resolve) => {
    const s = createApp(ctx).listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}/api`;

  async function req(method, url, body) {
    const res = await fetch(base + url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    return { status: res.status, body: json, text };
  }
  const app = {
    ctx, db, base, dataDir, req,
    get: (u) => req('GET', u),
    post: (u, b) => req('POST', u, b ?? {}),
    put: (u, b) => req('PUT', u, b),
    del: (u) => req('DELETE', u),
    async upload(url, fields) {
      const form = new FormData();
      for (const [k, v] of Object.entries(fields)) {
        if (v?.buffer) form.append(k, new Blob([v.buffer]), v.name);
        else form.append(k, v);
      }
      const res = await fetch(base + url, { method: 'POST', body: form });
      return { status: res.status, body: await res.json().catch(() => null) };
    },
    async close() {
      await new Promise((r) => { server.close(r); server.closeAllConnections(); });
      closeDb(db);
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
    backups: () => (fs.existsSync(path.join(dataDir, 'backups')) ? fs.readdirSync(path.join(dataDir, 'backups')) : []),
  };
  if (setup) {
    const r = await app.post('/setup', { householdName: 'Test Family', members: MEMBERS });
    if (r.status !== 201) throw new Error(`setup failed: ${r.text}`);
  }
  return app;
}

export const memberId = (app, name) => app.db.prepare('SELECT id FROM member WHERE name = ?').get(name).id;

export async function must(res, status = [200, 201, 204]) {
  const r = await res;
  const ok = [].concat(status).includes(r.status);
  if (!ok) throw new Error(`Unexpected ${r.status}: ${r.text ?? JSON.stringify(r.body)}`);
  return r.body;
}

export async function addGoal(app, name, over = {}) {
  return must(app.post('/goals', { name, tier: 'Tier 3 - Long term', priority: 'Important', cost_mode: 'manual', cost_today_paise: 100000000, target_year: 2040, inflation_rate: 0.06, expected_return: 0.1, ...over }));
}

export async function addInvestmentAccount(app, owner, over = {}) {
  return must(app.post('/investment-accounts', { owner_member_id: memberId(app, owner), account_type: 'MF - SoA', provider: 'Demo Mutual Fund', ...over }));
}

export async function addHolding(app, accountId, name, over = {}) {
  return must(app.post('/holdings', { investment_account_id: accountId, instrument: 'Equity MF', name, asset_class: 'Equity', valuation_mode: 'manual', ...over }));
}

export const dashboard = (app, asOf) => must(app.get(`/dashboard?asOf=${asOf}`));
