// FR-41: undoes the most recent committed batch by replaying its recorded inverse operations.
import { ApiError, audit, nowIso } from '../http.js';

const blocked = (message) => new ApiError(409, 'REVERT_BLOCKED', `${message} You can restore the backup taken before this import from Settings instead.`);

function undoLog(db, batchId) {
  const row = db.prepare(`SELECT changes FROM audit_log WHERE entity = 'import_batch' AND entity_id = ? AND changes LIKE '{"undo":%' ORDER BY id DESC LIMIT 1`).get(batchId);
  return row ? JSON.parse(row.changes).undo : null;
}

function assertNoLaterEdits(db, batch, undo) {
  const createdHoldings = undo.filter((u) => u.op === 'delete' && u.table === 'holding').map((u) => u.id);
  const trackedAllocations = new Set(undo.filter((u) => u.op === 'delete' && u.table === 'allocation').map((u) => u.id));
  for (const id of createdHoldings) {
    const own = db.prepare("SELECT id FROM allocation WHERE asset_kind = 'holding' AND asset_id = ?").all(id);
    if (own.some((a) => !trackedAllocations.has(a.id))) throw blocked('A holding from this import has since been allocated to a goal.');
  }
  for (const u of undo) {
    if (u.op !== 'update' || u.table !== 'holding') continue;
    const row = db.prepare('SELECT updated_at FROM holding WHERE id = ?').get(u.id);
    if (row && row.updated_at > batch.committed_at) throw blocked('A holding from this import has been edited since.');
  }
}

function applyInverse(db, u) {
  if (u.op === 'delete') {
    db.prepare(`DELETE FROM ${u.table} WHERE id = ?`).run(u.id);
  } else if (u.op === 'update') {
    const keys = Object.keys(u.values);
    db.prepare(`UPDATE ${u.table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => u.values[k]), u.id);
  } else {
    const keys = Object.keys(u.row);
    db.prepare(`INSERT INTO ${u.table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => u.row[k]));
  }
}

export function revertBatch(ctx, batchId) {
  const { db } = ctx;
  const batch = db.prepare('SELECT * FROM import_batch WHERE id = ?').get(batchId);
  if (!batch) throw new ApiError(404, 'NOT_FOUND', 'Batch not found');
  if (batch.status !== 'committed') throw new ApiError(409, 'NOT_COMMITTED', 'Only a committed batch can be reverted');
  const newest = db.prepare("SELECT id FROM import_batch WHERE status = 'committed' ORDER BY committed_at DESC, id DESC LIMIT 1").get();
  if (newest.id !== batchId) throw blocked('A newer import depends on this one.');

  const undo = undoLog(db, batchId);
  if (!undo) throw blocked('The undo record for this import was not found.');
  assertNoLaterEdits(db, batch, undo);

  try {
    db.transaction(() => {
      for (const u of [...undo].reverse()) applyInverse(db, u);
      db.prepare("UPDATE import_batch SET status = 'reverted', reverted_at = ? WHERE id = ?").run(nowIso(), batchId);
      audit(db, 'import_batch', batchId, 'delete');
    })();
  } catch (err) {
    if (String(err.code).startsWith('SQLITE_CONSTRAINT')) throw blocked('Other records now depend on this import.');
    throw err;
  }
}
