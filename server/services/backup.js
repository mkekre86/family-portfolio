// FR-25: rotating database backups in <dataDir>/backups, using SQLite's online backup API.
import fs from 'node:fs';
import path from 'node:path';
import { getSettings } from '../db.js';

// Demo backups stay apart, so their rotation can never remove a real backup.
export const backupsDir = (config) => path.join(config.dataDir, config.demo ? 'demo-backups' : 'backups');

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function backupFiles(dir) {
  return fs.readdirSync(dir)
    .filter((f) => /^portfolio-\d{8}-\d{6}(-\d+)?\.db$/.test(f))
    .map((f) => ({ file: path.join(dir, f), name: f, mtime: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
}

export const listBackups = (config) => {
  const dir = backupsDir(config);
  if (!fs.existsSync(dir)) return [];
  return backupFiles(dir).map(({ name, mtime }) => ({ name, created_at: new Date(mtime).toISOString() }));
};

/** Copies the live database and removes all but the newest `backup_keep` copies. */
export async function createBackup(ctx) {
  const dir = backupsDir(ctx.config);
  fs.mkdirSync(dir, { recursive: true });
  const base = `portfolio-${stamp()}`;
  let target = path.join(dir, `${base}.db`);
  for (let n = 1; fs.existsSync(target); n++) target = path.join(dir, `${base}-${n}.db`);
  await ctx.db.backup(target);
  fs.chmodSync(target, 0o600);

  const keep = Number(getSettings(ctx.db).backup_keep) || 20;
  for (const old of backupFiles(dir).slice(keep)) fs.unlinkSync(old.file);
  return path.basename(target);
}
