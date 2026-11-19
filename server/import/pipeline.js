// CAS import steps 1 to 9: validate, parse, stage a batch and record the user's decisions.
import crypto from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { getSettings } from '../db.js';
import { ApiError, nowIso } from '../http.js';
import { displayDate } from './text.js';
import { accountHash, holdingKey } from './common.js';
import { resolveOwners } from './owners.js';
import { addValueConflict, matchRecords } from './match.js';
import { reconcile } from './reconcile.js';

export const MAX_PDF_BYTES = 20 * 1024 * 1024;
const PARSE_TIMEOUT_MS = 60000;
const CHANGE_ITEMS = ['close', 'link_successor', 'merge', 'demerge', 'missing', 'possible_redemption'];
export const BLOCKING_ITEMS = ['unmapped_owner', 'link_manual', 'value_conflict', ...CHANGE_ITEMS];

/** Runs extraction and parsing in a worker that can be stopped at the time limit. */
export function parseInWorker(buffer, password, { timeoutMs = PARSE_TIMEOUT_MS, simulateHang = false } = {}) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.js', import.meta.url), { workerData: { buffer, password, simulateHang } });
    const finish = (fn, value) => {
      clearTimeout(timer);
      worker.terminate().finally(() => fn(value));
    };
    const timer = setTimeout(() => finish(reject, new ApiError(400, 'PARSE_TIMEOUT', 'The statement took too long to read and was stopped')), timeoutMs);
    worker.once('message', (m) => finish(m.error ? reject : resolve, m.error ? new ApiError(400, m.error.code, m.error.message) : m.statement));
    worker.once('error', () => finish(reject, new ApiError(400, 'BAD_PDF', 'This PDF could not be read')));
  });
}

function guardDuplicate(db, sha) {
  const previous = db.prepare("SELECT created_at FROM import_batch WHERE file_sha256 = ? AND status IN ('staged','committed')").get(sha);
  if (previous) throw new ApiError(409, 'DUPLICATE_FILE', `This statement was already imported on ${displayDate(previous.created_at.slice(0, 10))}`);
}

/** Steps 1 to 8 for an uploaded PDF. */
export async function importPdf(ctx, { buffer, password, fileName, parseOptions }) {
  if (buffer.length > MAX_PDF_BYTES) throw new ApiError(400, 'FILE_TOO_LARGE', 'The PDF is larger than 20 MB');
  if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw new ApiError(400, 'NOT_PDF', 'This file is not a PDF');
  const sha = crypto.createHash('sha256').update(buffer).digest('hex');
  guardDuplicate(ctx.db, sha);
  const statement = await parseInWorker(buffer, password, parseOptions);
  return stageStatement(ctx, { statement, fileName, sha });
}

/** Writes the batch and its records (only hashes and last-4s), then analyses it. */
export function stageStatement(ctx, { statement, fileName, sha }) {
  const { db } = ctx;
  guardDuplicate(db, sha);
  const salt = getSettings(db).import_salt;
  const investorSummary = statement.investors.map((i) => `${i.name}${i.panLast4 ? ` (PAN …${i.panLast4})` : ''}`).join(', ');

  const batchId = db.transaction(() => {
    // A discarded or reverted copy of this file must not block importing it again.
    db.prepare('DELETE FROM import_batch WHERE file_sha256 = ?').run(sha);
    const id = Number(db.prepare(`INSERT INTO import_batch (file_name, file_sha256, format, layout_version, statement_date, period_from, period_to,
        investor_summary, status, warnings, created_at) VALUES (?,?,?,?,?,?,?,?, 'staged', ?, ?)`)
      .run(fileName, sha, statement.format, statement.layoutVersion, statement.statementDate, statement.periodFrom, statement.periodTo,
        investorSummary, JSON.stringify(statement.warnings), nowIso()).lastInsertRowid);

    const insert = db.prepare(`INSERT INTO import_record (batch_id, account_hash, account_last4, provider, account_kind, holders, is_minor,
      holding_key, isin, scheme_code, name, instrument_hint, units, price, value_paise, transactions) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    for (const a of statement.accounts) {
      for (const h of a.holdings) {
        insert.run(id, accountHash(salt, a.identifier), a.last4, a.provider, a.kind, JSON.stringify(a.holders), a.isMinor ? 1 : 0,
          holdingKey(salt, a.identifier, h.isin ?? h.schemeCode), h.isin, h.schemeCode, h.name, h.instrumentHint, h.units, h.price,
          Math.round(h.value * 100), JSON.stringify(h.transactions));
      }
    }
    resolveOwners(db, id);
    analyse(db, id);
    return id;
  })();
  return batchSummary(db, batchId);
}

const countUnresolved = (db, batchId) => db.prepare("SELECT COUNT(*) AS n FROM import_review_item WHERE batch_id = ? AND item_type = 'unmapped_owner' AND decision != 'approved'").get(batchId).n;

/** Steps 6 and 7 need every owner known, so they (re)run once the owners are settled. */
function analyse(db, batchId) {
  db.prepare("DELETE FROM import_review_item WHERE batch_id = ? AND item_type != 'unmapped_owner'").run(batchId);
  if (countUnresolved(db, batchId) > 0) return;
  const batch = db.prepare('SELECT * FROM import_batch WHERE id = ?').get(batchId);
  matchRecords(db, batch);
  const { incomplete } = reconcile(db, batch);
  db.prepare('UPDATE import_batch SET counts = ? WHERE id = ?').run(JSON.stringify(computeCounts(db, batchId, incomplete)), batchId);
}

function computeCounts(db, batchId, incomplete) {
  const n = (sql, ...args) => db.prepare(sql).get(batchId, ...args).n;
  const items = (...types) => n(`SELECT COUNT(*) AS n FROM import_review_item WHERE batch_id = ? AND item_type IN (${types.map(() => '?').join(',')})`, ...types);
  return {
    accounts: n('SELECT COUNT(DISTINCT account_hash) AS n FROM import_record WHERE batch_id = ?'),
    holdings: n('SELECT COUNT(*) AS n FROM import_record WHERE batch_id = ?'),
    new: n("SELECT COUNT(*) AS n FROM import_record WHERE batch_id = ? AND action = 'create'"),
    updated: n("SELECT COUNT(*) AS n FROM import_record WHERE batch_id = ? AND action = 'update'"),
    closed: items('close', 'backfill_close'),
    linked: items('link_successor', 'merge'),
    missing: items('missing', 'possible_redemption'),
    incomplete: Boolean(incomplete),
  };
}

export function batchBlockers(db, batch) {
  const pending = db.prepare(`SELECT item_type, COUNT(*) AS n FROM import_review_item WHERE batch_id = ? AND decision = 'pending' GROUP BY item_type`).all(batch.id);
  return pending.filter((p) => BLOCKING_ITEMS.includes(p.item_type));
}

export function batchSummary(db, batchId) {
  const batch = db.prepare('SELECT * FROM import_batch WHERE id = ?').get(batchId);
  const reviewCounts = Object.fromEntries(db.prepare('SELECT item_type, COUNT(*) AS n FROM import_review_item WHERE batch_id = ? GROUP BY item_type').all(batchId).map((r) => [r.item_type, r.n]));
  return {
    batchId,
    summary: { format: batch.format, statementDate: batch.statement_date, investors: batch.investor_summary, counts: JSON.parse(batch.counts ?? '{}'), warnings: JSON.parse(batch.warnings ?? '[]') },
    reviewCounts,
  };
}

export function batchDetail(db, batchId) {
  const batch = db.prepare('SELECT * FROM import_batch WHERE id = ?').get(batchId);
  if (!batch) throw new ApiError(404, 'NOT_FOUND', 'Batch not found');
  const records = db.prepare(`SELECT r.id, r.account_last4, r.provider, r.account_kind, r.holders, r.is_minor, r.isin, r.name, r.units, r.price, r.value_paise,
      r.resolved_member_id, r.matched_holding_id, r.action, m.name AS member_name,
      (SELECT value_paise FROM holding_valuation v WHERE v.holding_id = r.matched_holding_id AND v.as_of_date < ? ORDER BY as_of_date DESC LIMIT 1) AS previous_paise
    FROM import_record r LEFT JOIN member m ON m.id = r.resolved_member_id WHERE r.batch_id = ? ORDER BY r.id`).all(batch.statement_date, batchId);
  const items = db.prepare('SELECT * FROM import_review_item WHERE batch_id = ? ORDER BY id').all(batchId)
    .map((i) => ({ ...i, proposal: JSON.parse(i.proposal), old_holding_ids: JSON.parse(i.old_holding_ids ?? '[]'), import_record_ids: JSON.parse(i.import_record_ids ?? '[]') }));
  const { file_sha256: _hash, ...visible } = batch;
  return {
    batch: { ...visible, counts: JSON.parse(batch.counts ?? '{}'), warnings: JSON.parse(batch.warnings ?? '[]') },
    records, items, blockers: batchBlockers(db, batch),
  };
}

export function requireStaged(db, batchId) {
  const batch = db.prepare('SELECT * FROM import_batch WHERE id = ?').get(batchId);
  if (!batch) throw new ApiError(404, 'NOT_FOUND', 'Batch not found');
  if (batch.status !== 'staged') throw new ApiError(409, 'NOT_STAGED', 'This batch is no longer open for review');
  return batch;
}

/** FR-36: records one approve or reject, with any options chosen. */
export function decideItem(ctx, batchId, itemId, { decision, options = {} }) {
  const { db } = ctx;
  const batch = requireStaged(db, batchId);
  const item = db.prepare('SELECT * FROM import_review_item WHERE id = ? AND batch_id = ?').get(itemId, batchId);
  if (!item) throw new ApiError(404, 'NOT_FOUND', 'Item not found');
  if (!['approved', 'rejected', 'pending'].includes(decision)) throw new ApiError(400, 'VALIDATION', 'Decision must be approved, rejected or pending');
  const recordIds = JSON.parse(item.import_record_ids ?? '[]');

  db.transaction(() => {
    const proposal = { ...JSON.parse(item.proposal), options };
    db.prepare('UPDATE import_review_item SET decision = ?, proposal = ?, decided_at = ? WHERE id = ?').run(decision, JSON.stringify(proposal), nowIso(), itemId);

    if (item.item_type === 'backfill_close' && options.closeDate && !(options.closeDate > batch.statement_date)) {
      throw new ApiError(400, 'VALIDATION', `The closing date must be after the statement date, ${batch.statement_date}`, { closeDate: 'Too early' });
    }
    if (item.item_type === 'unmapped_owner') {
      if (decision === 'rejected') throw new ApiError(400, 'VALIDATION', 'Choose a member for this statement owner');
      if (decision === 'approved') {
        if (!db.prepare('SELECT 1 FROM member WHERE id = ?').get(options.member_id)) throw new ApiError(400, 'VALIDATION', 'Choose a member', { member_id: 'Required' });
        for (const id of recordIds) db.prepare('UPDATE import_record SET resolved_member_id = ? WHERE id = ?').run(options.member_id, id);
      }
      analyse(db, batchId);
    } else if (item.item_type === 'link_manual') {
      const [holdingId] = JSON.parse(item.old_holding_ids);
      const [recordId] = recordIds;
      if (decision === 'approved') {
        db.prepare("UPDATE import_record SET action = 'update', matched_holding_id = ? WHERE id = ?").run(holdingId, recordId);
        addValueConflict(db, batch, db.prepare('SELECT * FROM import_record WHERE id = ?').get(recordId), holdingId);
      } else {
        db.prepare("UPDATE import_record SET action = 'create', matched_holding_id = NULL WHERE id = ?").run(recordId);
      }
    } else if (item.item_type === 'new_holding') {
      db.prepare('UPDATE import_record SET action = ? WHERE id = ?').run(decision === 'rejected' ? 'skip' : 'create', recordIds[0]);
    }
  })();
  return batchDetail(db, batchId);
}

/** FR-36: "Approve all safe items". Never approves closes, merges, missing or conflicts. */
export function approveSafe(db, batchId) {
  requireStaged(db, batchId);
  const pending = db.prepare("SELECT id, proposal FROM import_review_item WHERE batch_id = ? AND item_type = 'new_holding' AND decision = 'pending'").all(batchId);
  const safe = pending.filter((p) => JSON.parse(p.proposal).confident);
  db.transaction(() => {
    for (const p of safe) db.prepare("UPDATE import_review_item SET decision = 'approved', decided_at = ? WHERE id = ?").run(nowIso(), p.id);
  })();
  return batchDetail(db, batchId);
}

export function discardBatch(db, batchId) {
  requireStaged(db, batchId);
  db.transaction(() => {
    db.prepare('DELETE FROM import_record WHERE batch_id = ?').run(batchId);
    db.prepare('DELETE FROM import_review_item WHERE batch_id = ?').run(batchId);
    db.prepare("UPDATE import_batch SET status = 'discarded' WHERE id = ?").run(batchId);
  })();
}
