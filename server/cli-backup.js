// `npm run backup`: takes one backup without starting the server.
import fs from 'node:fs';
import { loadConfig } from './config.js';
import { closeDb, openDb } from './db.js';
import { backupsDir, createBackup } from './services/backup.js';

const config = loadConfig();
if (!fs.existsSync(config.dbFile)) {
  console.error(`No database found at ${config.dbFile}`);
  process.exit(1);
}
const db = openDb(config.dbFile, { backupDir: backupsDir(config) });
console.log(`Backup created: ${await createBackup({ db, config })}`);
closeDb(db);
