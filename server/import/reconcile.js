// Step 7: explains holdings that are no longer in the statement, by rules R1 to R7 (§12.7).
import { daysBetween } from '../calc.js';
import { DEMERGER_TEXT } from './common.js';
import { addItem, isHeld } from './match.js';
import { displayDate, inrText } from './text.js';

const SWITCH_DAYS = 3;
const SWITCH_AMOUNT_TOLERANCE = 0.02;
const SUCCESSOR_VALUE_TOLERANCE = 0.05;
const INCOMPLETE_SHARE = 0.3;

const family = (source) => {
  if (/CAMS|KFIN|MF Central/i.test(source ?? '')) return 'mf';
  if (/NSDL|CDSL/i.test(source ?? '')) return 'demat';
  return null;
};
const txnsOf = (record) => (record?.transactions ? JSON.parse(record.transactions) : []);
const closeTo = (a, b, tolerance) => Math.abs(a - b) <= Math.abs(b) * tolerance;

function latestObservation(db, holdingId) {
  return db.prepare('SELECT as_of_date, value_paise FROM holding_valuation WHERE holding_id = ? ORDER BY as_of_date DESC LIMIT 1').get(holdingId);
}

function hasAllocations(db, holdingId, date) {
  return Boolean(db.prepare(`SELECT 1 FROM allocation WHERE asset_kind = 'holding' AND asset_id = ? AND effective_from <= ?
    AND (effective_to IS NULL OR effective_to >= ?)`).get(holdingId, date, date));
}

const heldInOwnName = (record) => JSON.parse(record.holders ?? '[]').filter((h) => h.role !== 'guardian').length <= 1;

/**
 * A statement can only speak for holdings it covers, so a spouse's or an EPF holding is never "missing".
 * A joint account can sit in another person's statement, so it covers that account only, not all its owner's holdings.
 */
function holdingsInScope(db, batch, records) {
  const hashes = new Set(records.map((r) => r.account_hash));
  const members = new Set(records.filter(heldInOwnName).map((r) => r.resolved_member_id));
  const fam = family(batch.format);
  return db.prepare(`SELECT h.*, a.account_hash, a.statement_source FROM holding h
    JOIN investment_account a ON a.id = h.investment_account_id WHERE h.status = 'active'`).all()
    .filter((h) => hashes.has(h.account_hash) || (members.has(h.owner_member_id) && family(h.statement_source) === fam));
}

function successorProposal(db, batch, h, record, last, linkDate, extra = {}) {
  return {
    old_name: h.name, new_name: record.name, old_isin: h.isin, new_isin: record.isin, old_value_paise: last?.value_paise ?? 0,
    new_value_paise: record.value_paise, link_date: linkDate,
    new_has_allocations: record.matched_holding_id ? hasAllocations(db, record.matched_holding_id, linkDate) : false, ...extra,
  };
}

export function reconcile(db, batch) {
  const records = db.prepare('SELECT * FROM import_record WHERE batch_id = ?').all(batch.id);
  const heldKeys = new Set(records.filter(isHeld).map((r) => r.holding_key));
  const zeroByKey = new Map(records.filter((r) => !isHeld(r)).map((r) => [r.holding_key, r]));
  const hasTxns = batch.format === 'CAMS_KFIN_DETAILED';

  const linkCandidates = new Set(db.prepare(`SELECT old_holding_ids AS ids FROM import_review_item WHERE batch_id = ? AND item_type = 'link_manual'`)
    .all(batch.id).flatMap((r) => JSON.parse(r.ids)));

  const scope = holdingsInScope(db, batch, records);
  // A backfill statement says nothing about holdings that have newer values.
  const absent = scope
    .filter((h) => !linkCandidates.has(h.id) && !(h.holding_key && heldKeys.has(h.holding_key)))
    .map((h) => ({ h, last: latestObservation(db, h.id), zero: zeroByKey.get(h.holding_key) }))
    .filter(({ last }) => !last || last.as_of_date <= batch.statement_date);

  const usedSuccessors = new Set();
  const merges = new Map();
  let unexplainedCount = 0;
  let unexplainedValue = 0;
  const held = records.filter(isHeld);

  for (const { h, last, zero } of absent) {
    const txns = txnsOf(zero);
    const lastValue = last?.value_paise ?? 0;

    // R1: the statement shows the position sold down to zero.
    const exit = txns.filter((t) => t.type === 'REDEMPTION' || t.type === 'TRANSFER_OUT').at(-1);
    if (exit) {
      const proceeds = txns.filter((t) => t.type === 'REDEMPTION' || t.type === 'TRANSFER_OUT').reduce((s, t) => s + Math.abs(t.amount), 0);
      addItem(db, batch.id, 'close', {
        oldHoldingIds: [h.id], recordIds: [zero.id],
        proposal: { name: h.name, date: exit.date, proceeds_paise: Math.round(proceeds * 100) },
        reason: `${h.name} was fully redeemed on ${displayDate(exit.date)} for ${inrText(Math.round(proceeds * 100))}.`,
      });
      continue;
    }

    // R2: a previously confirmed ISIN change, so no question is asked.
    const mapped = h.isin ? db.prepare('SELECT * FROM isin_map WHERE old_isin = ?').all(h.isin) : [];
    const viaMap = mapped.map((m) => ({ m, r: held.find((x) => x.isin === m.new_isin && x.account_hash === h.account_hash && !usedSuccessors.has(x.id)) })).find((x) => x.r);
    if (viaMap) {
      usedSuccessors.add(viaMap.r.id);
      addItem(db, batch.id, 'link_successor', {
        oldHoldingIds: [h.id], recordIds: [viaMap.r.id], preApproved: true,
        proposal: successorProposal(db, batch, h, viaMap.r, last, batch.statement_date, { preapproved: true, units_ratio: viaMap.m.units_ratio }),
        reason: `${h.name} changed to ${viaMap.r.name}, using your saved ISIN change.`,
      });
      continue;
    }

    // R3: a switch out matched to a switch in for the same owner.
    const out = txns.find((t) => t.type === 'SWITCH_OUT');
    if (out) {
      const target = held.map((r) => ({ r, txn: txnsOf(r).find((t) => t.type === 'SWITCH_IN'
          && Math.abs(daysBetween(out.date, t.date)) <= SWITCH_DAYS && closeTo(Math.abs(t.amount), Math.abs(out.amount), SWITCH_AMOUNT_TOLERANCE)) }))
        .find((x) => x.txn && x.r.resolved_member_id === h.owner_member_id);
      if (target) {
        usedSuccessors.add(target.r.id);
        const paise = Math.round(Math.abs(out.amount) * 100);
        addItem(db, batch.id, 'link_successor', {
          oldHoldingIds: [h.id], recordIds: [target.r.id],
          proposal: successorProposal(db, batch, h, target.r, last, out.date),
          reason: `Switch-out of ${inrText(paise)} on ${displayDate(out.date)} matched a switch-in to ${target.r.name} on ${displayDate(target.txn.date)}.`,
        });
        continue;
      }
    }

    // R4: scheme merger. Several old holdings may flow into one new holding.
    const mergeOut = txns.find((t) => t.type === 'MERGER_OUT');
    if (mergeOut) {
      const target = held.find((r) => txnsOf(r).some((t) => t.type === 'MERGER_IN' && t.date === mergeOut.date));
      if (target) {
        usedSuccessors.add(target.id);
        if (!merges.has(target.id)) merges.set(target.id, { target, date: mergeOut.date, olds: [] });
        merges.get(target.id).olds.push({ h, last });
        continue;
      }
    }

    // R5: same account, a new key whose value is about what this holding was worth.
    const possible = held.find((r) => r.action === 'create' && !usedSuccessors.has(r.id) && h.account_hash && r.account_hash === h.account_hash
      && lastValue > 0 && closeTo(r.value_paise, lastValue, SUCCESSOR_VALUE_TOLERANCE));
    if (possible) {
      usedSuccessors.add(possible.id);
      addItem(db, batch.id, 'link_successor', {
        oldHoldingIds: [h.id], recordIds: [possible.id],
        proposal: successorProposal(db, batch, h, possible, last, batch.statement_date, { can_save_isin_change: Boolean(h.isin && possible.isin) }),
        reason: `${h.name} is no longer listed, and ${possible.name} appeared in the same account with a similar value (${inrText(possible.value_paise)}). This may be an ISIN change.`,
      });
      continue;
    }

    unexplainedCount += 1;
    unexplainedValue += lastValue;
    if (!hasTxns) {
      // R6: a summary statement can't say why a holding disappeared.
      addItem(db, batch.id, 'possible_redemption', {
        oldHoldingIds: [h.id],
        proposal: { name: h.name, last_value_paise: lastValue, statement_date: batch.statement_date },
        reason: `${h.name} is not in this summary statement, which has no transactions to explain why. Close it with a date, or mark it missing.`,
      });
    } else {
      // R7: keep the last value and flag it.
      addItem(db, batch.id, 'missing', {
        oldHoldingIds: [h.id],
        proposal: { name: h.name, last_value_paise: lastValue, since: batch.statement_date },
        reason: `${h.name} is not in this statement and nothing explains why. It will keep its last value and be marked missing.`,
      });
    }
  }

  for (const { target, date, olds } of merges.values()) {
    addItem(db, batch.id, 'merge', {
      oldHoldingIds: olds.map((o) => o.h.id), recordIds: [target.id],
      proposal: { new_name: target.name, link_date: date, olds: olds.map((o) => ({ id: o.h.id, name: o.h.name, value_paise: o.last?.value_paise ?? 0 })) },
      reason: `${olds.map((o) => o.h.name).join(' and ')} merged into ${target.name} on ${displayDate(date)}. The new holding takes a weighted goal split.`,
    });
  }

  addDemergers(db, batch, held, records);
  addBackfillClosures(db, batch, held);

  const scopeValue = absent.reduce((s, a) => s + (a.last?.value_paise ?? 0), 0)
    + scope.filter((h) => !absent.some((a) => a.h.id === h.id)).reduce((s, h) => s + (latestObservation(db, h.id)?.value_paise ?? 0), 0);
  const incomplete = scope.length > 0 && (unexplainedCount / scope.length > INCOMPLETE_SHARE || (scopeValue > 0 && unexplainedValue / scopeValue > INCOMPLETE_SHARE));
  return { incomplete };
}

/**
 * FR-36a: an older statement can bring in a holding that was sold before a later statement already imported.
 * Without this it would stay active with its old value. The earliest later committed statement that covers the
 * same account (or the same owner, for a statement of the same kind) and does not list it gives the closing date.
 */
function addBackfillClosures(db, batch, held) {
  // A record already explained as a link to another holding is left to that item.
  const reviewed = new Set(db.prepare(`SELECT import_record_ids AS ids FROM import_review_item WHERE batch_id = ?
    AND item_type IN ('link_manual', 'link_successor', 'merge', 'demerge')`).all(batch.id)
    .flatMap((r) => JSON.parse(r.ids ?? '[]')));
  const fresh = held.filter((r) => r.action === 'create' && !reviewed.has(r.id));
  if (!fresh.length) return;
  const later = db.prepare(`SELECT id, file_name, format, statement_date FROM import_batch
    WHERE status = 'committed' AND statement_date > ? AND id <> ? ORDER BY statement_date, id`).all(batch.statement_date, batch.id)
    .map((b) => ({ ...b, records: db.prepare('SELECT account_hash, resolved_member_id, holders, holding_key, units FROM import_record WHERE batch_id = ?').all(b.id) }));
  const fam = family(batch.format);
  for (const r of fresh) {
    const covers = (b) => b.records.some((x) => x.account_hash === r.account_hash)
      || (heldInOwnName(r) && family(b.format) === fam && b.records.some((x) => heldInOwnName(x) && x.resolved_member_id === r.resolved_member_id));
    const gone = later.find((b) => covers(b) && !b.records.some((x) => x.holding_key === r.holding_key && isHeld(x)));
    if (!gone) continue;
    addItem(db, batch.id, 'backfill_close', {
      recordIds: [r.id],
      proposal: { name: r.name, value_paise: r.value_paise, statement_date: batch.statement_date, close_date: gone.statement_date, later_file: gone.file_name },
      reason: `${r.name} is not in your later statement of ${displayDate(gone.statement_date)} (${gone.file_name}), so it was sold or moved by then. It will be added with its ${displayDate(batch.statement_date)} value and closed on ${displayDate(gone.statement_date)}.`,
      preApproved: true,
    });
  }
}

/** A new ISIN with a demerger description or zero cost, beside a parent that is still held. */
function addDemergers(db, batch, held, records) {
  for (const r of held.filter((x) => x.action === 'create')) {
    const txns = txnsOf(r);
    if (!txns.length) continue;
    const described = txns.some((t) => DEMERGER_TEXT.test(t.description));
    const zeroCost = txns.every((t) => (t.amount ?? 0) === 0) && !txns.some((t) => t.type === 'BONUS');
    if (!described && !zeroCost) continue;
    const parent = records.filter((x) => isHeld(x) && x.id !== r.id && x.account_hash === r.account_hash && x.matched_holding_id)
      .sort((a, b) => sharedPrefix(b.name, r.name) - sharedPrefix(a.name, r.name))[0];
    if (!parent) continue;
    addItem(db, batch.id, 'demerge', {
      oldHoldingIds: [parent.matched_holding_id], recordIds: [r.id],
      proposal: { parent_name: parent.name, new_name: r.name, link_date: txns[0].date },
      reason: `${r.name} looks like a demerger or segregated portfolio of ${parent.name}. It would take over the parent's goal split, and the parent stays active.`,
    });
  }
}

function sharedPrefix(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}
