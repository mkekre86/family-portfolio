// Settings: household, members, lookups, assumptions, checklists, data safety, LAN, mappings.
import { api, confirmDialog, crudSection, fmt, buildForm, formDialog, guard, h, loadChoices, activeBadge, state, table, tabs, toast } from '../lib.js';


const GROUPS = ['bank_account_type', 'bank_purpose', 'inv_account_type', 'instrument', 'asset_class', 'liquidity', 'goal_priority', 'policy_type', 'commitment_category', 'frequency', 'liability_type'];

async function household(panel) {
  const [hh, settings] = await Promise.all([api('/household'), api('/settings')]);
  const name = buildForm([{ name: 'name', label: 'Household name', required: true, wide: true }], hh);
  const fields = [
    { name: 'hybrid_equity_weight', label: 'Hybrid funds: equity share %', type: 'pct', hint: 'Used for any Hybrid holding, NPS included, that has no Equity share % of its own' }, { name: 'due_soon_days', label: 'Due-soon window (days)', type: 'number' },
    { name: 'emergency_months', label: 'Emergency fund (months)', type: 'number' }, { name: 'default_inflation', label: 'Default inflation %', type: 'pct' },
    { name: 'education_inflation', label: 'Education inflation %', type: 'pct' }, { name: 'backup_keep', label: 'Backups to keep', type: 'number' },
    { name: 'cash_update_months', label: 'Remind me to count cash every (months)', type: 'number' },
  ];
  const assumptions = buildForm(fields, Object.fromEntries(Object.entries(settings).map(([k, v]) => [k, Number(v)])));
  const saveAll = () => guard(async () => {
    name.showErrors();
    assumptions.showErrors();
    try {
      state.household = await api('/household', { method: 'PUT', body: name.read() });
      window.dispatchEvent(new Event('household-changed'));
      await api('/settings', { method: 'PUT', body: assumptions.read() });
      toast('Saved');
    } catch (err) {
      name.showErrors(err.fields);
      assumptions.showErrors(err.fields);
      throw err;
    }
  });
  panel.replaceChildren(h('div', { class: 'card' }, name.el), h('h2', {}, 'Assumptions'), h('div', { class: 'card' }, assumptions.el), h('div', { class: 'actions' }, h('button', { class: 'primary', onclick: saveAll }, 'Save')));
}

const members = async (panel) => {
  const c = await loadChoices();
  await crudSection(panel, {
    title: 'Member', endpoint: '/members', deactivate: { is_active: 0 }, defaults: { is_active: 1, kind: 'person' },
    columns: [{ label: 'Name', value: (r) => [r.name, ' ', activeBadge(r.is_active)] }, { label: 'Type', value: (r) => r.kind }, { label: 'Relation', value: (r) => r.relation ?? '' }, { label: 'Minor', value: (r) => (r.is_minor ? 'Yes' : 'No') }],
    fields: () => [
      { name: 'name', label: 'Name', required: true }, { name: 'kind', label: 'Type', type: 'select', required: true, options: ['person', 'joint', 'family'].map((v) => ({ value: v, label: v })) },
      { name: 'relation', label: 'Relation' }, { name: 'guardian_member_id', label: 'Guardian', type: 'select', numeric: true, options: c.members }, { name: 'is_minor', label: 'Minor', type: 'checkbox' }, { name: 'is_active', label: 'Active', type: 'checkbox' },
    ],
  });
};

async function lookups(panel) {
  const select = h('select', { 'aria-label': 'List' }, GROUPS.map((g) => h('option', { value: g }, g.replaceAll('_', ' '))));
  const list = h('div', {});
  const draw = () => crudSection(list, {
    title: 'Value', endpoint: '/lookups', filter: (r) => r.category === select.value, deactivate: { is_active: 0 },
    defaults: { is_active: 1 },
    columns: [{ label: 'Value', value: (r) => [r.value, ' ', activeBadge(r.is_active)] }, { label: 'Order', num: true, value: (r) => r.sort_order }],
    fields: (row) => [
      { name: 'category', label: 'List', required: true, defaultValue: row?.category ?? select.value, hint: 'Keep as shown' }, { name: 'value', label: 'Value', required: true },
      { name: 'sort_order', label: 'Order', type: 'number', defaultValue: 0 }, { name: 'is_active', label: 'Active', type: 'checkbox' },
    ],
  });
  select.addEventListener('change', () => guard(draw));
  panel.replaceChildren(h('div', { class: 'filters' }, select), list);
  await draw();
}

const templates = (panel) => crudSection(panel, {
  title: 'Checklist Item', endpoint: '/checklist-templates', defaults: { is_active: 1 },
  columns: [{ label: 'Review', value: (r) => r.event_name ?? r.review_type }, { label: 'Item', value: (r) => [r.label, ' ', activeBadge(r.is_active)] }],
  fields: () => [
    { name: 'review_type', label: 'Review', type: 'select', required: true, options: ['monthly', 'quarterly', 'annual', 'event'].map((v) => ({ value: v, label: v })) },
    { name: 'event_name', label: 'Event name', showIf: (v) => v.review_type === 'event' }, { name: 'label', label: 'Item', required: true, wide: true }, { name: 'sort_order', label: 'Order', type: 'number', defaultValue: 0 }, { name: 'is_active', label: 'Active', type: 'checkbox' },
  ],
});

async function data(panel) {
  const backups = await api('/backups');
  const file = h('input', { type: 'file', accept: '.json,.db', 'aria-label': 'Backup file' });
  const restore = () => guard(async () => {
    if (!file.files[0]) { toast('Choose a file first'); return; }
    if (!(await confirmDialog('This replaces all current data with the file. A backup is taken first.', { title: 'Restore data', confirm: 'Restore', danger: true, requireText: 'RESTORE' }))) return;
    const form = new FormData();
    form.append('file', file.files[0]);
    form.append('confirm', 'RESTORE');
    await api('/restore', { method: 'POST', form });
    toast('Restored');
    location.reload();
  });
  panel.replaceChildren(
    h('h2', { style: 'margin-top:0' }, 'Backup'), h('div', { class: 'actions' }, h('button', { onclick: () => guard(async () => { const r = await api('/backup', { method: 'POST' }); toast(`Backup created: ${r.file}`); await data(panel); }) }, 'Back up now')),
    h('p', { class: 'muted' }, backups.length ? `Latest of ${backups.length}: ${backups[0].name}` : 'No backups yet.'),
    h('h2', {}, 'Export'), h('div', { class: 'actions' }, [['JSON', '/api/export/json'], ['CSV (zip)', '/api/export/csv'], ['Database file', '/api/export/db']].map(([label, href]) => h('a', { class: 'btn', href, download: true }, label))),
    h('h2', {}, 'Restore'), h('p', { class: 'muted' }, 'From a JSON export or a .db backup.'), file, h('div', { class: 'actions' }, h('button', { class: 'danger', onclick: restore }, 'Restore…')));
}

async function lan(panel) {
  const status = await api('/auth/status');
  const pin = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'new-password', 'aria-label': 'PIN, 4 to 8 digits' });
  const apply = (enabled) => guard(async () => {
    const r = await api('/auth/lan', { method: 'PUT', body: { enabled, pin: enabled ? pin.value : undefined } });
    toast(r.restartRequired ? 'Saved. Restart the app for this to take effect.' : 'Saved');
    await lan(panel);
  });
  panel.replaceChildren(h('p', {}, 'LAN mode lets phones on your home Wi-Fi open the app, protected by a PIN. It is off by default.'),
    h('p', { class: 'notice' }, status.lanMode ? 'LAN mode is ON.' : 'LAN mode is OFF.'),
    status.urls.length ? h('p', {}, 'Open on your phone: ', status.urls.join(', ')) : '',
    status.lanMode ? h('div', { class: 'actions' }, h('button', { onclick: () => apply(false) }, 'Turn off'))
      : h('div', {}, h('label', { class: 'field' }, h('span', { class: 'label' }, 'Choose a PIN (4 to 8 digits)'), pin), h('div', { class: 'actions' }, h('button', { class: 'primary', onclick: () => apply(true) }, 'Turn on'))));
}

async function mappings(panel) {
  const c = await loadChoices();
  const [owners] = await Promise.all([api('/owner-map')]);
  const ownerDesc = (r) => (r.match_type === 'account' ? `Account: ${r.provider ?? 'Unknown'} ••${r.account_last4 ?? ''}` : `${r.match_type === 'pan' ? 'PAN and name' : 'Name'}: ${r.match_value}`);
  const editOwner = (r) => formDialog({ title: 'Change owner', fields: [{ name: 'member_id', label: 'Member', type: 'select', numeric: true, required: true, options: c.members }, { name: 'note', label: 'Note' }], values: r, submit: async (v) => { await api(`/owner-map/${r.id}`, { method: 'PUT', body: v }); await guard(() => mappings(panel)); } });
  const removeOwner = (r) => guard(async () => { await api(`/owner-map/${r.id}`, { method: 'DELETE' }); await mappings(panel); });
  const isinHolder = h('div', {});
  panel.replaceChildren(h('h2', { style: 'margin-top:0' }, 'Statement owners'),
    table(['Rule', 'Member', 'Note', ''], owners.map((r) => h('tr', {}, h('td', {}, ownerDesc(r)), h('td', {}, r.member_name), h('td', {}, r.note ?? ''), h('td', {}, h('div', { class: 'row-actions' }, h('button', { onclick: () => editOwner(r) }, 'Edit'), h('button', { onclick: () => removeOwner(r) }, 'Delete')))))),
    h('h2', {}, 'ISIN changes'), isinHolder);
  await crudSection(isinHolder, {
    title: 'ISIN Change', endpoint: '/isin-map',
    columns: [{ label: 'Old ISIN', value: (r) => r.old_isin }, { label: 'New ISIN', value: (r) => r.new_isin }, { label: 'Date', value: (r) => fmt.date(r.effective_date) }, { label: 'Ratio', num: true, value: (r) => r.units_ratio ?? '' }, { label: 'Reason', value: (r) => r.reason ?? '' }, { label: 'Source', value: (r) => r.source }],
    fields: () => [{ name: 'old_isin', label: 'Old ISIN', required: true }, { name: 'new_isin', label: 'New ISIN', required: true }, { name: 'effective_date', label: 'Effective date', type: 'date', required: true }, { name: 'units_ratio', label: 'New units per old unit' }, { name: 'reason', label: 'Reason', hint: 'Split, merger, face-value change', wide: true }],
  });
}

async function about(panel) {
  const health = await api('/health');
  panel.replaceChildren(h('p', {}, `Family Portfolio version ${health.version}, database schema ${health.schemaVersion}.`), h('p', { class: 'muted' }, 'Your data stays on this computer. The app makes no outside network requests.'));
}

export async function renderSettings(el) {
  const panel = h('div', {});
  const views = { household, members, lookups, templates, data, lan, mappings, about };
  const bar = tabs([{ id: 'household', label: 'Household' }, { id: 'members', label: 'Members' }, { id: 'lookups', label: 'Lists' }, { id: 'templates', label: 'Checklists' }, { id: 'data', label: 'Backup & data' }, { id: 'lan', label: 'LAN mode' }, { id: 'mappings', label: 'Mappings' }, { id: 'about', label: 'About' }],
    (id) => guard(() => views[id](panel)));
  el.append(h('h1', {}, 'Settings'), bar.el, panel);
  bar.select('household');
}

