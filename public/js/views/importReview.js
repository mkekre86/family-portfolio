// Import review: every proposed change, in plain English, before commit (FR-36).
import { api, confirmDialog, fmt, guard, h, loadChoices, table, tabs, toast } from '../lib.js';

const GROUPS = [
  { id: 'owners', label: 'Owners to map', types: ['unmapped_owner'] },
  { id: 'new', label: 'New holdings', types: ['new_holding', 'link_manual', 'classification'] },
  { id: 'updates', label: 'Updates', types: [] },
  { id: 'changes', label: 'Changes & closures', types: ['close', 'backfill_close', 'link_successor', 'merge', 'demerge', 'missing', 'possible_redemption'] },
  { id: 'conflicts', label: 'Conflicts', types: ['value_conflict'] },
  { id: 'warnings', label: 'Warnings', types: [] },
];

function optionControls(item, c) {
  const p = item.proposal;
  const inputs = {};
  const select = (key, label, options, value) => {
    inputs[key] = h('select', { 'aria-label': label }, options.map((o) => h('option', { value: o.value, selected: String(o.value) === String(value ?? '') }, o.label)));
    return h('label', { class: 'field' }, h('span', { class: 'label' }, label), inputs[key]);
  };
  const check = (key, label, on) => {
    inputs[key] = h('input', { type: 'checkbox', checked: on });
    return h('label', { class: 'field check' }, inputs[key], h('span', {}, label));
  };
  const nodes = [];
  switch (item.item_type) {
    case 'unmapped_owner':
      nodes.push(select('member_id', 'Household member', c.members, p.options?.member_id ?? p.suggested_member_id), check('remember', 'Remember this for future imports', p.options?.remember ?? true));
      break;
    case 'new_holding': case 'classification':
      nodes.push(select('instrument', 'Instrument', c.lookup('instrument'), p.options?.instrument ?? p.instrument), select('asset_class', 'Asset class', c.lookup('asset_class'), p.options?.asset_class ?? p.asset_class),
        h('p', { class: 'muted small', style: 'grid-column:1/-1;margin:0' }, 'The asset class decides how much counts as equity: Equity 100%, Hybrid your Settings figure, anything else 0%. If the fund is a mix, set its exact Equity share % after the import, under Accounts → Holdings → Edit.'));
      break;
    case 'value_conflict':
      nodes.push(select('choice', 'Which value?', [{ value: 'use_cas', label: `Use statement (${fmt.inr(p.cas_paise)})` }, { value: 'keep_manual', label: `Keep manual (${fmt.inr(p.manual_paise)})` }], p.options?.choice ?? 'use_cas'));
      break;
    case 'link_successor':
      if (p.can_save_isin_change) nodes.push(check('save_isin_change', 'Save as ISIN change', true));
      if (p.new_has_allocations) nodes.push(select('allocation_winner', 'The new holding already has goals. Which split wins?', [{ value: 'old', label: "The old holding's" }, { value: 'new', label: "The new holding's" }], 'old'));
      break;
    case 'possible_redemption': {
      inputs.closeDate = h('input', { type: 'date', 'aria-label': 'Closing date', value: p.options?.closeDate ?? p.statement_date });
      nodes.push(select('action', 'What happened?', [{ value: 'close', label: 'It was closed' }, { value: 'missing', label: 'Mark as missing' }], p.options?.action ?? 'close'),
        h('label', { class: 'field' }, h('span', { class: 'label' }, 'Closing date'), inputs.closeDate));
      break;
    }
    case 'backfill_close':
      inputs.closeDate = h('input', { type: 'date', 'aria-label': 'Closing date', min: p.statement_date, value: p.options?.closeDate ?? p.close_date });
      nodes.push(h('label', { class: 'field' }, h('span', { class: 'label' }, 'Closing date'), inputs.closeDate,
        h('span', { class: 'hint' }, 'If you know when you sold it, use that date. Reject to keep it open.')));
      break;
    default:
  }
  const read = () => {
    const out = {};
    for (const [k, el] of Object.entries(inputs)) out[k] = el.type === 'checkbox' ? el.checked : k === 'member_id' ? Number(el.value) : el.value;
    return out;
  };
  return { nodes, read };
}

function itemCard(item, c, decide) {
  const { nodes, read } = optionControls(item, c);
  const decided = item.decision !== 'pending';
  return h('div', { class: 'card' },
    h('p', {}, item.reason),
    item.proposal.preapproved ? h('p', { class: 'muted' }, 'Approved automatically from a saved rule.') : null,
    nodes.length ? h('div', { class: 'form-grid' }, nodes) : null,
    h('div', { class: 'actions' },
      h('button', { class: 'primary', onclick: () => decide(item, 'approved', read()) }, 'Approve'),
      item.item_type === 'unmapped_owner' ? null : h('button', { onclick: () => decide(item, 'rejected', read()) }, 'Reject'),
      decided ? h('span', { class: `badge ${item.decision === 'approved' ? 'status-good' : ''}` }, item.decision) : h('span', { class: 'badge status-warn' }, 'Needs a decision')));
}

function commitSummary(d) {
  const by = (action) => d.records.filter((r) => r.action === action).length;
  const approved = (types) => d.items.filter((i) => types.includes(i.item_type) && i.decision === 'approved').length;
  return `This will update ${by('update')} holdings, add ${by('create')} new ones, close ${approved(['close', 'backfill_close'])}, link ${approved(['link_successor', 'merge'])} and mark ${approved(['missing'])} as missing, all as of ${fmt.date(d.batch.statement_date)}. New holdings stay unallocated until you assign them. A backup is taken first.`;
}

export async function renderImportReview(el, id) {
  const c = await loadChoices();
  let d = await api(`/import/batches/${id}`);
  let current = 'owners';
  const header = h('div', {});
  const tabHolder = h('div', {});
  const panel = h('div', {});
  const footer = h('div', {});
  const open = () => d.batch.status === 'staged';

  const decide = (item, decision, options) => guard(async () => {
    d = await api(`/import/batches/${id}/items/${item.id}`, { method: 'PUT', body: { decision, options } });
    draw();
  });

  const commit = () => guard(async () => {
    const incomplete = d.batch.counts.incomplete;
    if (incomplete && !(await confirmDialog("This statement looks incomplete: check the date range, the PAN, or whether it's the right file.", { title: 'Import anyway?', confirm: 'I understand, import anyway', danger: true }))) return;
    if (!incomplete && !(await confirmDialog(commitSummary(d), { title: 'Commit this import?', confirm: 'Commit' }))) return;
    const result = await api(`/import/batches/${id}/commit`, { method: 'POST', body: { overrideIncomplete: Boolean(incomplete) } });
    toast(`Import committed. Journey updated for ${fmt.month(result.statementMonth)}.`);
    location.hash = '#/import';
  });

  function drawPanel() {
    const group = GROUPS.find((g) => g.id === current);
    if (current === 'updates') {
      const rows = d.records.filter((r) => r.action === 'update');
      panel.replaceChildren(rows.length ? table(['Holding', 'Owner', { label: 'Old value', num: true }, { label: 'New value', num: true }, { label: 'Change', num: true }], rows.map((r) => h('tr', {}, h('td', {}, r.name), h('td', {}, r.member_name ?? ''), h('td', { class: 'num' }, fmt.inr(r.previous_paise)), h('td', { class: 'num' }, fmt.inr(r.value_paise)), h('td', { class: 'num' }, r.previous_paise == null ? '—' : fmt.signed(r.value_paise - r.previous_paise))))) : h('p', { class: 'muted' }, 'No updates.'));
    } else if (current === 'warnings') {
      panel.replaceChildren(d.batch.warnings.length ? h('ul', { class: 'alert-list' }, d.batch.warnings.map((w) => h('li', {}, w))) : h('p', { class: 'muted' }, 'No warnings.'));
    } else {
      const items = d.items.filter((i) => group.types.includes(i.item_type));
      panel.replaceChildren(...(items.length ? items.map((i) => (open() ? itemCard(i, c, decide) : h('div', { class: 'card' }, h('p', {}, i.reason), h('span', { class: 'badge' }, i.decision)))) : [h('p', { class: 'muted' }, 'Nothing to review here.')]));
    }
  }

  function draw() {
    const b = d.batch;
    const count = (g) => {
      if (g.id === 'updates') return d.records.filter((r) => r.action === 'update').length;
      if (g.id === 'warnings') return b.warnings.length;
      return d.items.filter((i) => g.types.includes(i.item_type)).length;
    };
    const ownersPending = d.items.some((i) => i.item_type === 'unmapped_owner' && i.decision === 'pending');
    header.replaceChildren(h('h1', {}, `Review: ${b.file_name}`),
      h('p', {}, `${b.format} · statement date ${fmt.date(b.statement_date)} · ${b.investor_summary}`), h('p', { class: 'muted' }, `Status: ${b.status}. ${b.counts.holdings ?? d.records.length} holdings in this statement.`),
      b.counts.incomplete ? h('p', { class: 'notice warn' }, "This statement looks incomplete: check the date range, the PAN, or whether it's the right file.") : '',
      ownersPending ? h('p', { class: 'notice' }, 'Map the owners first. Holdings are matched once every owner is known.') : '');
    const bar = tabs(GROUPS.map((g) => ({ id: g.id, label: `${g.label} (${count(g)})` })), (tab) => { current = tab; drawPanel(); });
    tabHolder.replaceChildren(bar.el);
    bar.select(current);
    footer.replaceChildren(open() ? h('div', { class: 'actions' },
      h('button', { onclick: () => guard(async () => { d = await api(`/import/batches/${id}/approve-safe`, { method: 'POST' }); draw(); }) }, 'Approve all safe items'),
      h('button', { class: 'primary', disabled: d.blockers.length > 0, onclick: commit }, 'Commit'),
      d.blockers.length ? h('span', { class: 'muted' }, `Still to decide: ${d.blockers.map((x) => `${x.n} ${x.item_type.replaceAll('_', ' ')}`).join(', ')}`) : null) : '');
  }
  draw();
  el.append(header, tabHolder, panel, footer);
}
