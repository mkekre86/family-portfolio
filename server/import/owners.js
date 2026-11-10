// Step 5: decides which household member each statement record belongs to.
import { normaliseName } from './common.js';

const holdersOf = (record) => JSON.parse(record.holders ?? '[]');
const mapLookup = (db, type, value) => db.prepare('SELECT member_id FROM owner_map WHERE match_type = ? AND match_value = ?').get(type, value)?.member_id ?? null;

export const panKey = (holder) => `${holder.panLast4}|${normaliseName(holder.name)}`;

/** Applies the §12.7 rules in priority order. Returns a member id, or a `needsItem` reason. */
export function resolveOwner(db, record) {
  const byAccount = mapLookup(db, 'account', record.account_hash);
  if (byAccount) return { memberId: byAccount };

  const holders = holdersOf(record);
  const first = holders[0];
  const isMinor = Boolean(record.is_minor) || holders.some((h) => h.role === 'guardian');
  // The guardian's PAN would assign a child's account to the parent, so minors need an account rule.
  if (isMinor) return { needsItem: 'minor' };

  let suggested = null;
  if (first?.panLast4) suggested = mapLookup(db, 'pan', panKey(first));
  if (!suggested && first) suggested = mapLookup(db, 'name', normaliseName(first.name));

  if (holders.filter((h) => h.role !== 'guardian').length > 1) return { needsItem: 'joint', suggested };
  return suggested ? { memberId: suggested } : { needsItem: 'unmapped' };
}

/** Sets resolved_member_id and creates one review item per person, or per joint or minor account. */
export function resolveOwners(db, batchId) {
  const records = db.prepare('SELECT * FROM import_record WHERE batch_id = ?').all(batchId);
  const groups = new Map();
  const setMember = db.prepare('UPDATE import_record SET resolved_member_id = ? WHERE id = ?');

  for (const r of records) {
    const outcome = resolveOwner(db, r);
    if (outcome.memberId) {
      setMember.run(outcome.memberId, r.id);
      continue;
    }
    const holders = holdersOf(r);
    const first = holders[0] ?? { name: 'Unknown holder', panLast4: null };
    const key = outcome.needsItem === 'unmapped' && holders.length ? `person:${panKey(first)}` : `account:${r.account_hash}`;
    if (!groups.has(key)) groups.set(key, { kind: outcome.needsItem, suggested: outcome.suggested ?? null, record: r, holders, ids: [] });
    groups.get(key).ids.push(r.id);
  }

  const minorMember = db.prepare("SELECT id FROM member WHERE is_minor = 1 AND is_active = 1 ORDER BY id LIMIT 1").get()?.id ?? null;
  const insert = db.prepare(`INSERT INTO import_review_item (batch_id, item_type, import_record_ids, proposal, reason) VALUES (?, 'unmapped_owner', ?, ?, ?)`);
  for (const g of groups.values()) {
    const where = `${g.record.provider ?? 'Account'} ••${g.record.account_last4 ?? ''}`;
    const who = g.holders.map((h) => `${h.name}${h.panLast4 ? ` (PAN …${h.panLast4})` : ''}${h.role === 'guardian' ? ' [guardian]' : ''}`).join(', ') || where;
    const reason = {
      minor: `${where} is a minor's account held with a guardian, so it can't be matched by PAN. Choose the child it belongs to.`,
      joint: `${where} is held jointly by ${who}. It defaults to the first holder, or you can choose Joint.`,
      unmapped: `No household member is mapped to ${who} yet.`,
    }[g.kind];
    const proposal = {
      kind: g.kind, holders: g.holders, provider: g.record.provider, account_last4: g.record.account_last4,
      suggested_member_id: g.kind === 'minor' ? minorMember : g.suggested, remember_default: true,
    };
    insert.run(batchId, JSON.stringify(g.ids), JSON.stringify(proposal), reason);
  }
  return groups.size;
}

/** The owner_map row a remembered decision creates: per account for minor and joint, else per person. */
export function ownerRuleFor(kind, record) {
  if (kind === 'minor' || kind === 'joint') return { match_type: 'account', match_value: record.account_hash };
  const first = holdersOf(record)[0];
  if (!first) return { match_type: 'account', match_value: record.account_hash };
  if (first?.panLast4) return { match_type: 'pan', match_value: panKey(first) };
  return { match_type: 'name', match_value: normaliseName(first?.name) };
}
