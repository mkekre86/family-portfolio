// Steps 10 and 11: applies a reviewed batch in one transaction and records how to undo it.
import { addDays, allocationsInForce, mergeAllocationSplits } from '../calc.js';
import { ApiError, audit, nowIso } from '../http.js';
import { createBackup } from '../services/backup.js';
import { inferClassification } from './classify.js';
import { ownerRuleFor } from './owners.js';
import { batchBlockers, requireStaged } from './pipeline.js';


/** Every write goes through here, so revert can replay the inverse operations (FR-41). */
class TrackedWrites {
  constructor(db) {
    this.db = db;
    this.undo = [];
  }

  insert(table, values) {
    const keys = Object.keys(values);
    const id = Number(this.db.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
      .run(...keys.map((k) => values[k])).lastInsertRowid);
    this.undo.push({ op: 'delete', table, id });
    return id;
  }

  update(table, id, values) {
    const keys = Object.keys(values);
    const before = this.db.prepare(`SELECT ${keys.join(',')} FROM ${table} WHERE id = ?`).get(id);
    this.db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => values[k]), id);
    this.undo.push({ op: 'update', table, id, values: before });
  }

  remove(table, id) {
    const row = this.db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
    this.db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
    this.undo.push({ op: 'insert', table, row });
  }

  /** One observation per holding per date: replaces that date's row if there is one. */
  valuation(holdingId, date, values) {
    const row = this.db.prepare('SELECT id FROM holding_valuation WHERE holding_id = ? AND as_of_date = ?').get(holdingId, date);
    if (row) this.update('holding_valuation', row.id, { ...values, created_at: nowIso() });
    else this.insert('holding_valuation', { holding_id: holdingId, as_of_date: date, created_at: nowIso(), ...values });
  }
}

function inForceSplits(db, holdingId, date) {
  return allocationsInForce(db.prepare("SELECT * FROM allocation WHERE asset_kind = 'holding' AND asset_id = ?").all(holdingId), date);
}

/** Ends the holding's splits in force the day before `date`. Rows starting that day are removed. */
function endSplits(db, w, holdingId, date) {
  for (const a of inForceSplits(db, holdingId, date)) {
    if (a.effective_from >= date) w.remove('allocation', a.id);
    else w.update('allocation', a.id, { effective_to: addDays(date, -1) });
  }
}

function startSplits(w, holdingId, date, splits) {
  for (const s of splits) {
    w.insert('allocation', { asset_kind: 'holding', asset_id: holdingId, goal_id: s.goal_id, pct: s.pct, effective_from: date, effective_to: null, created_at: nowIso() });
  }
}

function retireHolding(db, w, holding, status, date, successorId) {
  const update = { status, updated_at: nowIso(), missing_since: null };
  if (status === 'linked') update.successor_holding_id = successorId;
  else update.closed_date = date;
  w.update('holding', holding.id, update);
  const units = holding.valuation_mode === 'units_price' ? 0 : null;
  w.valuation(holding.id, date, { units, price: units, value_paise: 0, source: 'import_cas', import_batch_id: w.batchId });
}

function classificationFor(items, record) {
  const pick = (type) => items.find((i) => i.item_type === type && i.record_ids.includes(record.id));
  const chosen = pick('classification')?.options ?? {};
  const item = pick('new_holding');
  const fromItem = item?.options ?? {};
  const base = item?.proposal ?? inferClassification(record);
  return {
    instrument: chosen.instrument ?? fromItem.instrument ?? base.instrument,
    asset_class: chosen.asset_class ?? fromItem.asset_class ?? base.asset_class,
    confirmed: item?.decision === 'approved' ? 1 : 0,
  };
}

function applyRecords(db, w, batch, items) {
  const records = db.prepare('SELECT * FROM import_record WHERE batch_id = ?').all(batch.id);
  const keepManual = new Set(items
    .filter((i) => i.item_type === 'value_conflict' && (i.decision === 'rejected' || i.options?.choice === 'keep_manual'))
    .flatMap((i) => i.record_ids));
  const linked = new Map(items.filter((i) => i.item_type === 'link_manual' && i.decision === 'approved').map((i) => [i.record_ids[0], i.old_ids[0]]));
  const holdingByRecord = new Map();
  let created = 0;
  let updated = 0;

  for (const r of records) {
    if (r.action === 'skip' || r.action == null) continue;
    let account = db.prepare('SELECT * FROM investment_account WHERE account_hash = ?').get(r.account_hash);
    let holdingId = r.matched_holding_id;

    if (linked.has(r.id)) {
      // Linking a manual entry teaches both its key and its account hash for next time.
      holdingId = linked.get(r.id);
      w.update('holding', holdingId, { holding_key: r.holding_key, updated_at: nowIso() });
      const manual = db.prepare('SELECT investment_account_id AS a FROM holding WHERE id = ?').get(holdingId);
      if (!account) w.update('investment_account', manual.a, { account_hash: r.account_hash, updated_at: nowIso() });
    }

    if (r.action === 'create') {
      if (!account) {
        const id = w.insert('investment_account', {
          owner_member_id: r.resolved_member_id, account_type: r.account_kind === 'demat' ? 'Demat' : 'MF - SoA', provider: r.provider ?? 'Unknown',
          account_last4: r.account_last4, is_minor_account: r.is_minor, statement_source: batch.format, account_hash: r.account_hash,
          created_at: nowIso(), updated_at: nowIso(),
        });
        account = { id };
      }
      const c = classificationFor(items, r);
      holdingId = w.insert('holding', {
        investment_account_id: account.id, owner_member_id: r.resolved_member_id, instrument: c.instrument, name: r.name, isin: r.isin,
        folio_last4: r.account_last4, asset_class: c.asset_class, valuation_mode: 'units_price', holding_key: r.holding_key,
        classification_confirmed: c.confirmed, created_at: nowIso(), updated_at: nowIso(),
      });
      created += 1;
    } else {
      updated += 1;
    }
    holdingByRecord.set(r.id, holdingId);

    if (!keepManual.has(r.id)) {
      w.valuation(holdingId, batch.statement_date, { units: r.units, price: r.price, value_paise: r.value_paise, source: 'import_cas', import_batch_id: batch.id });
    }

    // Only a newer statement can bring a missing or closed holding back.
    const holding = db.prepare('SELECT * FROM holding WHERE id = ?').get(holdingId);
    if (holding.missing_since && batch.statement_date >= holding.missing_since) {
      w.update('holding', holdingId, { missing_since: null, updated_at: nowIso() });
    }
    if (holding.status === 'closed' && holding.closed_date && batch.statement_date > holding.closed_date) {
      w.update('holding', holdingId, { status: 'active', closed_date: null, updated_at: nowIso() });
    }

    for (const t of JSON.parse(r.transactions ?? '[]')) {
      const info = db.prepare(`INSERT OR IGNORE INTO holding_transaction (holding_id, txn_date, txn_type, units, amount_paise, price, balance_units, description, import_batch_id)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(holdingId, t.date, t.type, t.units ?? 0, Math.round((t.amount ?? 0) * 100), t.price, t.balanceUnits, t.description, batch.id);
      if (info.changes) w.undo.push({ op: 'delete', table: 'holding_transaction', id: Number(info.lastInsertRowid) });
    }
  }
  return { holdingByRecord, created, updated };
}

function applyLink(db, w, item, holdingByRecord) {
  const newId = holdingByRecord.get(item.record_ids[0]);
  const old = db.prepare('SELECT * FROM holding WHERE id = ?').get(item.old_ids[0]);
  if (!newId) return; // The user rejected the successor as a new holding.
  const date = item.proposal.link_date;
  const carry = inForceSplits(db, old.id, date).map((a) => ({ goal_id: a.goal_id, pct: a.pct }));
  endSplits(db, w, old.id, date);
  if (item.options?.allocation_winner !== 'new') {
    endSplits(db, w, newId, date);
    startSplits(w, newId, date, carry);
  }
  retireHolding(db, w, old, 'linked', date, newId);
  if (item.options?.save_isin_change && old.isin && item.proposal.new_isin) {
    if (!db.prepare('SELECT 1 FROM isin_map WHERE old_isin = ? AND new_isin = ?').get(old.isin, item.proposal.new_isin)) {
      w.insert('isin_map', { old_isin: old.isin, new_isin: item.proposal.new_isin, effective_date: date, units_ratio: item.options.units_ratio ?? null, reason: 'ISIN change', source: 'import_confirmed', created_at: nowIso() });
    }
  }
}

function applyMerge(db, w, item, holdingByRecord) {
  const newId = holdingByRecord.get(item.record_ids[0]);
  if (!newId) return;
  const date = item.proposal.link_date;
  const olds = item.old_ids.map((id) => {
    const value = db.prepare('SELECT value_paise AS v FROM holding_valuation WHERE holding_id = ? AND as_of_date <= ? ORDER BY as_of_date DESC LIMIT 1').get(id, date)?.v ?? 0;
    return { id, value, splits: inForceSplits(db, id, date) };
  });
  const merged = mergeAllocationSplits(olds);
  for (const o of olds) {
    endSplits(db, w, o.id, date);
    retireHolding(db, w, db.prepare('SELECT * FROM holding WHERE id = ?').get(o.id), 'linked', date, newId);
  }
  endSplits(db, w, newId, date);
  startSplits(w, newId, date, merged);
}

function applyDemerge(db, w, item, holdingByRecord) {
  const newId = holdingByRecord.get(item.record_ids[0]);
  if (!newId) return;
  const date = item.proposal.link_date;
  startSplits(w, newId, date, inForceSplits(db, item.old_ids[0], date).map((a) => ({ goal_id: a.goal_id, pct: a.pct })));
}

function applyItems(db, w, batch, items, holdingByRecord) {
  let closed = 0;
  let linked = 0;
  let missing = 0;
  const markMissing = (id) => {
    w.update('holding', id, { missing_since: batch.statement_date, updated_at: nowIso() });
    missing += 1;
  };
  const close = (id, date) => {
    retireHolding(db, w, db.prepare('SELECT * FROM holding WHERE id = ?').get(id), 'closed', date);
    closed += 1;
  };
  for (const item of items.filter((i) => i.decision === 'approved')) {
    switch (item.item_type) {
      case 'close': close(item.old_ids[0], item.options?.closeDate ?? item.proposal.date); break;
      case 'link_successor': applyLink(db, w, item, holdingByRecord); linked += 1; break;
      case 'merge': applyMerge(db, w, item, holdingByRecord); linked += item.old_ids.length; break;
      case 'demerge': applyDemerge(db, w, item, holdingByRecord); break;
      case 'missing': markMissing(item.old_ids[0]); break;
      case 'backfill_close': {
        const id = holdingByRecord.get(item.record_ids[0]);
        const date = item.options?.closeDate || item.proposal.close_date;
        if (!(date > batch.statement_date)) throw new ApiError(400, 'VALIDATION', `${item.proposal.name}: the closing date must be after ${batch.statement_date}`);
        if (id) close(id, date);
        break;
      }
      case 'possible_redemption':
        if (item.options?.action === 'close') {
          if (!item.options.closeDate) throw new ApiError(400, 'VALIDATION', `${item.proposal.name}: choose a closing date`);
          close(item.old_ids[0], item.options.closeDate);
        } else {
          markMissing(item.old_ids[0]);
        }
        break;
      default:
    }
  }
  return { closed, linked, missing };
}

function applyOwnerRules(db, w, batch, items) {
  for (const item of items.filter((i) => i.item_type === 'unmapped_owner' && i.options?.remember !== false)) {
    const record = db.prepare('SELECT * FROM import_record WHERE id = ?').get(item.record_ids[0]);
    const rule = ownerRuleFor(item.proposal.kind, record);
    if (!rule.match_value) continue;
    if (db.prepare('SELECT 1 FROM owner_map WHERE match_type = ? AND match_value = ?').get(rule.match_type, rule.match_value)) continue;
    w.insert('owner_map', { ...rule, member_id: item.options.member_id, note: `From ${batch.format} import`, created_at: nowIso() });
  }
}

/** `failBeforeFinish` is a test hook proving a mid-commit error leaves the database unchanged. */
export async function commitBatch(ctx, batchId, { overrideIncomplete = false, failBeforeFinish = false } = {}) {
  const { db } = ctx;
  const batch = requireStaged(db, batchId);
  const blockers = batchBlockers(db, batch);
  if (blockers.length) {
    throw new ApiError(409, 'REVIEW_PENDING', `Some items still need a decision: ${blockers.map((b) => `${b.n} ${b.item_type.replaceAll('_', ' ')}`).join(', ')}`);
  }
  const counts = JSON.parse(batch.counts ?? '{}');
  if (counts.incomplete && !overrideIncomplete) {
    throw new ApiError(409, 'INCOMPLETE_STATEMENT', "This statement looks incomplete: check the date range, the PAN, or whether it's the right file.");
  }

  await createBackup(ctx);

  const items = db.prepare('SELECT * FROM import_review_item WHERE batch_id = ?').all(batchId).map((i) => {
    const proposal = JSON.parse(i.proposal);
    return { ...i, proposal, options: proposal.options ?? {}, record_ids: JSON.parse(i.import_record_ids ?? '[]'), old_ids: JSON.parse(i.old_holding_ids ?? '[]') };
  });

  const finalCounts = db.transaction(() => {
    const w = new TrackedWrites(db);
    w.batchId = batchId;
    const { holdingByRecord, created, updated } = applyRecords(db, w, batch, items);
    const changed = applyItems(db, w, batch, items, holdingByRecord);
    applyOwnerRules(db, w, batch, items);
    if (failBeforeFinish) throw new Error('Forced failure');

    const result = { ...counts, new: created, updated, ...changed };
    db.prepare("UPDATE import_batch SET status = 'committed', committed_at = ?, counts = ?, override_incomplete = ? WHERE id = ?")
      .run(nowIso(), JSON.stringify(result), overrideIncomplete ? 1 : 0, batchId);
    audit(db, 'import_batch', batchId, 'update', { undo: w.undo });
    return result;
  })();

  // The Journey's open month refreshes itself. A frozen month shows as out of date until the user refreshes it.
  return { counts: finalCounts, statementMonth: batch.statement_date.slice(0, 7) };
}
