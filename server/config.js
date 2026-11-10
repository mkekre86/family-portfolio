// Resolves port, data directory and flags. Precedence: defaults < config.json < environment < CLI.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function expandHome(p) {
  return p === '~' || p.startsWith('~/') ? path.join(os.homedir(), p.slice(1)) : p;
}

export function loadConfig(argv = process.argv.slice(2), env = process.env) {
  let file = {};
  const configPath = path.join(APP_ROOT, 'config.json');
  if (fs.existsSync(configPath)) file = JSON.parse(fs.readFileSync(configPath, 'utf8'));

  const demo = argv.includes('--demo');
  const dataDir = path.resolve(expandHome(env.FPT_DATA_DIR || file.dataDir || '~/FamilyPortfolioData'));
  return {
    port: Number(env.FPT_PORT || file.port || 4810),
    dataDir,
    demo,
    dbFile: path.join(dataDir, demo ? 'demo.db' : 'portfolio.db'),
    openBrowser: !argv.includes('--no-open') && !env.FPT_NO_OPEN && file.openBrowser !== false,
    pidFile: path.join(dataDir, demo ? 'demo.pid' : 'app.pid'), // Stop.command must only ever stop the real app.
  };
}

// `node server/config.js --data-dir` lets the shell launchers find the PID file.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cfg = loadConfig([]);
  console.log(process.argv.includes('--port') ? cfg.port : cfg.dataDir);
}
