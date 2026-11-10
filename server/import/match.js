// Step 6: matches each statement record to an existing holding, and step 8: value conflicts.
import { inferClassification } from './classify.js';
import { inrText } from './text.js';

const sameProvider = (a, b) => (a ?? '').trim().split(/\s+/)[0].toLowerCase() === (b ?? '').trim().split(/\s+/)[0].toLowerCase();
const HELD = 1e-6; // Below this many units, a statement row is a closed position.

export const isHeld = (record) => (record.units ?? 0) > HELD;

export function addItem(db, batchId, type, { oldHoldingIds = [], recordIds = [], proposal, reason, preApproved = false }) {
  db.prepare(`INSERT INTO import_review_item (batch_id, item_type, old_holding_ids, import_record_ids, proposal, reason, decision, decided_at)
    VALUES (?,?,?,?,?,?,?,?)`).run(batchId, type, JSON.stringify(oldHoldingIds), JSON.stringify(recordIds), JSON.stringify(proposal), reason,
    preApproved ? 'approved' : 'pending', preApproved ? new Date().toISOString() : null);
}

/** Step 8: a manual value already saved on the statement date needs a human choice. */
export function addValueConflict(db, batch, record, holdingId) {
  const existing = db.prepare('SELECT * FROM holding_valuation WHERE holding_id = ? AND as_of_date = ?').get(holdingId, batch.statement_date);
  if (!existing || existing.source !== 'manual' || existing.value_paise === record.value_paise) return;
  addItem(db, batch.id, 'value_conflict', {
    oldHoldingIds: [holdingId], recordIds: [record.id],
    proposal: { name: record.name, manual_paise: existing.value_paise, cas_paise: record.value_paise, date: batch.statement_date, default_choice: 'use_cas' },
    reason: `${record.name} already has a manual value of ${inrText(existing.value_paise)} on this date. The statement says ${inrText(record.value_paise)}.`,
  });
}

function findManualCandidate(db, record) {
  const rows = db.prepare(`SELECT h.*, a.provider FROM holding h JOIN investment_account a ON a.id = h.investment_account_id
    WHERE h.holding_key IS NULL AND h.status = 'active' AND h.isin = ? AND h.owner_member_id = ?`).all(record.isin, record.resolved_member_id);
  return rows.find((h) => sameProvider(h.provider, record.provider)) ?? null;
}

export function matchRecords(db, batch) {
  const records = db.prepare('SELECT * FROM import_record WHERE batch_id = ?').all(batch.id);
  const setAction = db.prepare('UPDATE import_record SET action = ?, matched_holding_id = ? WHERE id = ?');

  for (const r of records) {
    if (!isHeld(r)) {
      setAction.run('skip', null, r.id); // Zero-unit rows only feed the reconciliation rules.
      continue;
    }
    const existing = db.prepare('SELECT id FROM holding WHERE holding_key = ?').get(r.holding_key);
    if (existing) {
      setAction.run('update', existing.id, r.id);
      addValueConflict(db, batch, r, existing.id);
      continue;
    }

    setAction.run('create', null, r.id);
    const manual = findManualCandidate(db, r);
    if (manual) {
      addItem(db, batch.id, 'link_manual', {
        oldHoldingIds: [manual.id], recordIds: [r.id],
        proposal: { manual_name: manual.name, name: r.name, isin: r.isin, value_paise: r.value_paise },
        reason: `Is this your manually entered "${manual.name}"? It has the same ISIN, owner and provider.`,
      });
      continue;
    }

    const known = db.prepare('SELECT instrument, asset_class FROM holding WHERE isin = ? AND classification_confirmed = 1 LIMIT 1').get(r.isin);
    const guess = known ? { ...known, confident: true } : inferClassification(r);
    addItem(db, batch.id, 'new_holding', {
      recordIds: [r.id],
      proposal: { name: r.name, isin: r.isin, provider: r.provider, value_paise: r.value_paise, units: r.units, instrument: guess.instrument, asset_class: guess.asset_class, confident: guess.confident, reused: Boolean(known) },
      reason: known ? `New holding. Classification reused from your earlier choice for this ISIN.` : `New holding in ${r.provider ?? 'this account'}, worth ${inrText(r.value_paise)}. It will be unallocated until you assign it to a goal.`,
    });
    if (!guess.confident) {
      addItem(db, batch.id, 'classification', {
        recordIds: [r.id],
        proposal: { name: r.name, isin: r.isin, instrument: guess.instrument, asset_class: guess.asset_class },
        reason: `Could not tell what kind of investment "${r.name}" is. Please choose its instrument and asset class.`,
      });
    }
  }
}
