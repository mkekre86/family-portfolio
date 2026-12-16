// Accounts: bank, cash, investment, holdings and liabilities tabs (FR-3, FR-3a, FR-39).
import { activeBadge, api, crudSection, fmt, formDialog, guard, h, loadChoices, tabs, todayIso, toast, yesNo } from '../lib.js';
import { EQUITY_MEANS, equityFields, equityShareCell } from './equity.js';

const noteField = { name: 'notes', label: 'Notes', type: 'textarea' };
const activeField = { name: 'is_active', label: 'Active', type: 'checkbox' };

function latest(row) {
  return [fmt.inr(row.latest_paise), h('div', { class: 'muted' }, fmt.date(row.latest_date))];
}

// Shows the maturity date, flagged once it has passed while the account is still open.
function maturity(row) {
  if (!row.maturity_date) return '';
  const open = row.is_active === 1 || row.status === 'active';
  return [fmt.date(row.maturity_date), open && row.maturity_date < todayIso() ? h('div', {}, h('span', { class: 'badge status-warn' }, 'Matured')) : null];
}

function holdingBadges(row) {
  return [
    h('span', { class: 'badge' }, row.holding_key ? 'Imported' : 'Manual'),
    row.status !== 'active' ? h('span', { class: 'badge' }, row.status === 'linked' ? `Linked → ${row.successor_name ?? ''}` : 'Closed') : null,
    row.missing_since ? h('span', { class: 'badge status-warn' }, `Missing since ${fmt.date(row.missing_since)}`) : null,
    row.classification_confirmed ? null : h('span', { class: 'badge status-warn' }, 'Check classification'),
  ];
}

const bank = (el, c) => crudSection(el, {
  icon: 'accounts', title: 'Bank Account', endpoint: '/bank-accounts', deactivate: { is_active: 0 }, defaults: { is_active: 1 },
  columns: [
    { label: 'Bank', value: (r) => [r.bank_name, ' ', activeBadge(r.is_active)] }, { label: 'Owner', value: (r) => r.owner_name }, { label: 'Type', value: (r) => r.account_type },
    { label: 'Last 4', value: (r) => r.account_last4 ?? '' }, { label: 'Purpose', value: (r) => r.purpose }, { label: 'Matures', value: maturity }, { label: 'Nominee', value: (r) => yesNo(r.nominee_registered) }, { label: 'Latest balance', num: true, value: latest },
  ],
  fields: () => [
    { name: 'owner_member_id', label: 'Owner', type: 'select', numeric: true, required: true, options: c.members },
    { name: 'bank_name', label: 'Bank', required: true },
    { name: 'account_type', label: 'Type', type: 'select', required: true, options: c.lookup('bank_account_type') },
    { name: 'purpose', label: 'Purpose', type: 'select', required: true, options: c.lookup('bank_purpose'), hint: 'Emergency or Annual Commitments: if nothing is allocated from this account yet, it goes 100% to that goal' },
    { name: 'account_last4', label: 'Last 4 characters', max: 4, hint: 'Never the full number' },
    { name: 'maturity_date', label: 'Maturity date', type: 'date', hint: 'For FDs and RDs. Update it when you renew' },
    { name: 'nominee_registered', label: 'Nominee registered', type: 'triState' },
    { name: 'nominee_name', label: 'Nominee name' }, activeField, noteField,
  ],
});

// FR-3a: each place cash is kept is its own row, so the Dashboard can say where it is.
const cash = (el, c) => crudSection(el, {
  icon: 'accounts', title: 'Cash', endpoint: '/cash-places', deactivate: { is_active: 0 }, defaults: { is_active: 1 },
  columns: [
    { label: 'Kept at', value: (r) => [r.location, ' ', activeBadge(r.is_active)] }, { label: 'Owner', value: (r) => r.owner_name },
    { label: 'Notes', value: (r) => r.notes ?? '' }, { label: 'Latest amount', num: true, value: latest },
  ],
  fields: () => [
    { name: 'owner_member_id', label: 'Owner', type: 'select', numeric: true, required: true, options: c.members },
    { name: 'location', label: 'Kept at', required: true, max: 80, hint: 'e.g. Home safe, Wallet, Bank locker' },
    activeField, noteField,
  ],
  extra: (r, reload) => (r.is_active ? h('button', { onclick: () => formDialog({
    title: `Count cash at ${r.location}`, intro: 'Enter what is there today. Earlier amounts are kept.',
    fields: [
      { name: 'asOfDate', label: 'Counted on', type: 'date', required: true, defaultValue: todayIso() },
      { name: 'balance', label: 'Amount (₹)', type: 'money', required: true },
    ],
    submit: async (v) => {
      await api(`/cash-places/${r.id}/balances`, { method: 'POST', body: v });
      toast('Saved');
      await reload();
    },
  }) }, 'Count') : null),
});

const investment = (el, c) => crudSection(el, {
  icon: 'accounts', title: 'Investment Account', endpoint: '/investment-accounts', deactivate: { is_active: 0 }, defaults: { is_active: 1 },
  columns: [
    { label: 'Account', value: (r) => [r.label, ' ', activeBadge(r.is_active)] }, { label: 'Last 4', value: (r) => r.account_last4 ?? '' },
    { label: 'Nominee', value: (r) => yesNo(r.nominee_registered) }, { label: 'Statement source', value: (r) => r.statement_source ?? '' },
  ],
  fields: () => [
    { name: 'owner_member_id', label: 'Owner', type: 'select', numeric: true, required: true, options: c.members },
    { name: 'account_type', label: 'Type', type: 'select', required: true, options: c.lookup('inv_account_type') },
    { name: 'provider', label: 'Provider (broker, DP, AMC, RTA, bank)', required: true },
    { name: 'account_last4', label: 'Last 4 characters', max: 4 },
    { name: 'is_minor_account', label: 'Minor account', type: 'checkbox' },
    { name: 'guardian_member_id', label: 'Guardian', type: 'select', numeric: true, options: c.members },
    { name: 'nominee_registered', label: 'Nominee registered', type: 'triState' },
    { name: 'statement_source', label: 'Statement source', hint: 'e.g. CDSL CAS, CAMS/KFintech CAS' }, activeField, noteField,
  ],
});

async function holdings(el, c) {
  const [rows, settings] = await Promise.all([api('/investment-accounts'), api('/settings')]);
  const accounts = rows.filter((a) => a.is_active).map((a) => ({ value: a.id, label: a.label }));
  const missingOnly = h('input', { type: 'checkbox' });
  const list = h('div', {});
  const draw = () => crudSection(list, {
    icon: 'accounts', title: 'Holding', endpoint: '/holdings',
    filter: (r) => !missingOnly.checked || r.missing_since,
    columns: [
      { label: 'Name', value: (r) => [r.name, h('div', {}, holdingBadges(r))] }, { label: 'Account', value: (r) => r.account_label }, { label: 'Owner', value: (r) => r.owner_name },
      { label: 'Instrument', value: (r) => r.instrument }, { label: 'Class', value: (r) => r.asset_class }, { label: 'Equity', num: true, tip: `How much of this holding counts as equity. ${EQUITY_MEANS}`, value: equityShareCell }, { label: 'Matures', value: maturity }, { label: 'Latest value', num: true, value: latest },
    ],
    extra: (r, reload) => (r.status === 'active' ? h('button', { onclick: () => formDialog({
      title: `Close ${r.name}`, intro: 'Use this when a holding is redeemed or sold. Its history is kept.',
      fields: [{ name: 'closedDate', label: 'Closing date', type: 'date', required: true, defaultValue: todayIso() }],
      submit: async (v) => {
        await api(`/holdings/${r.id}/close`, { method: 'POST', body: v });
        toast('Closed');
        await reload();
      },
    }) }, 'Close') : null),
    fields: () => [
      { name: 'investment_account_id', label: 'Investment account', type: 'select', numeric: true, required: true, options: accounts, wide: true },
      { name: 'name', label: 'Scheme or security name', required: true, wide: true },
      ...equityFields(c, Number(settings.hybrid_equity_weight)),
      { name: 'valuation_mode', label: 'Valued by', type: 'select', required: true, defaultValue: 'units_price', options: [{ value: 'units_price', label: 'Units × price' }, { value: 'manual', label: 'Enter a value' }] },
      { name: 'owner_member_id', label: 'Owner', type: 'select', numeric: true, options: c.members, hint: "Defaults to the account's owner" },
      { name: 'isin', label: 'ISIN' }, { name: 'folio_last4', label: 'Folio last 4', max: 4 },
      { name: 'liquidity', label: 'Liquidity', type: 'select', options: c.lookup('liquidity') },
      { name: 'maturity_date', label: 'Maturity date', type: 'date' }, noteField,
    ],
  });
  missingOnly.addEventListener('change', () => guard(draw));
  el.replaceChildren(h('label', { class: 'field check' }, missingOnly, h('span', {}, 'Missing only')), list);
  await draw();
}

const liabilities = (el, c) => crudSection(el, {
  icon: 'accounts', title: 'Liability', endpoint: '/liabilities', deactivate: { is_active: 0 }, defaults: { is_active: 1 },
  columns: [
    { label: 'Type', value: (r) => [r.liability_type, ' ', activeBadge(r.is_active)] }, { label: 'Lender', value: (r) => r.lender ?? '' }, { label: 'Owner', value: (r) => r.owner_name },
    { label: 'Rate', num: true, value: (r) => fmt.pct(r.interest_rate) }, { label: 'EMI', num: true, value: (r) => fmt.inr(r.emi_paise) }, { label: 'Latest outstanding', num: true, value: latest },
  ],
  fields: () => [
    { name: 'owner_member_id', label: 'Owner', type: 'select', numeric: true, required: true, options: c.members },
    { name: 'liability_type', label: 'Type', type: 'select', required: true, options: c.lookup('liability_type') },
    { name: 'lender', label: 'Lender' }, { name: 'account_last4', label: 'Last 4 characters', max: 4 },
    { name: 'sanctioned_paise', label: 'Sanctioned amount (₹)', type: 'money' }, { name: 'interest_rate', label: 'Interest rate %', type: 'pct' },
    { name: 'emi_paise', label: 'EMI (₹)', type: 'money' }, { name: 'start_date', label: 'Start date', type: 'date' }, { name: 'end_date', label: 'End date', type: 'date' }, activeField, noteField,
  ],
});

export async function renderAccounts(el, args = []) {
  const c = await loadChoices();
  const panel = h('div', {});
  const views = { bank, cash, investment, holdings, liabilities };
  const bar = tabs([{ id: 'bank', label: 'Bank' }, { id: 'cash', label: 'Cash' }, { id: 'investment', label: 'Investment' }, { id: 'holdings', label: 'Holdings' }, { id: 'liabilities', label: 'Liabilities' }],
    (id) => guard(() => views[id](panel, c)));
  el.append(h('h1', {}, 'Accounts'), bar.el, panel);
  bar.select(views[args[0]] ? args[0] : 'bank'); // #/accounts/holdings opens that tab
}
