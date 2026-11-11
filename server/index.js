// Startup and shutdown: backup on start, PID file, port-conflict detection, graceful close.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { APP_ROOT, loadConfig } from './config.js';
import { closeDb, getSettings, openDb } from './db.js';
import { createApp } from './app.js';
import { backupsDir, createBackup } from './services/backup.js';
import { seedDemo } from './services/demo.js';
import { syncMonths } from './services/snapshot.js';

const { version } = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8'));

function openBrowser(url) {
  const command = { darwin: 'open', win32: 'explorer' }[process.platform] ?? 'xdg-open';
  execFile(command, [url], () => {});
}

async function isThisApp(url) {
  try {
    const res = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(2000) });
    return (await res.json()).app === 'family-portfolio';
  } catch {
    return false;
  }
}

async function main() {
  const config = loadConfig();
  fs.mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
  const db = openDb(config.dbFile, { backupDir: backupsDir(config) });
  const ctx = { db, config, version };
  if (config.demo) await seedDemo(db);

  const lan = getSettings(db).lan_mode === '1';
  ctx.boundToLan = lan;
  const host = lan ? '0.0.0.0' : '127.0.0.1';
  const url = `http://127.0.0.1:${config.port}`;

  const server = createApp(ctx).listen(config.port, host);

  server.on('error', async (err) => {
    db.close();
    if (err.code !== 'EADDRINUSE') throw err;
    if (await isThisApp(url)) {
      console.log(`Family Portfolio is already running at ${url}`);
      if (config.openBrowser) openBrowser(url);
      process.exit(0);
    }
    console.error(`Port ${config.port} is in use by another program. Set a different "port" in config.json.`);
    process.exit(1);
  });

  server.on('listening', async () => {
    fs.writeFileSync(config.pidFile, String(process.pid));
    await createBackup(ctx);
    syncMonths(ctx); // Freezes any month that ended while the app was closed.
    console.log(`Family Portfolio ${version}${config.demo ? ' (DEMO data)' : ''} running at ${url}`);
    console.log(`Data folder: ${config.dataDir}`);
    if (config.openBrowser) openBrowser(url);
  });

  let closing = false;
  const shutdown = () => {
    if (closing) return;
    closing = true;
    server.close(() => {
      closeDb(db);
      fs.rmSync(config.pidFile, { force: true });
      process.exit(0);
    });
    server.closeAllConnections?.();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
