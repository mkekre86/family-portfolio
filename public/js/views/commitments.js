// Cash commitments: SIPs, annual commitments, insurance, and the monthly cash-flow log (FR-31).
import { activeBadge, api, crudSection, fmt, formDialog, guard, h, loadChoices, table, tabs, toast, todayIso } from '../lib.js';

const noteField = { name: 'notes', label: 'Notes', type: 'textarea' };
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const activeField = { name: 'is_active', label: 'Active', type: 'checkbox' };

// Active accounts, plus the SIP's current one if it has since been deactivated, so editing never silently switches it.
const debitAccounts = (banks, currentId) => banks.filter((b) => b.is_active || b.id === currentId)
  .map((b) => ({ value: b.id, label: b.is_active ? b.label : `${b.label} (inactive)` }));

async function sips(el, c) {
  const [holdings, banks] = await Promise.all([api('/holdings'), api('/bank-accounts')]);
  return crudSection(el, {
    title: 'SIP', endpoint: '/sips', deactivate: { is_active: 0 }, defaults: { is_active: 1 },
    columns: [
      { label: 'Fund or stock', value: (r) => [r.scheme_name, ' ', h('span', { class: 'badge' }, r.sip_type), activeBadge(r.is_active)] },
      { label: 'Debit account', value: (r) => r.debit_account_label ?? h('span', { class: 'muted' }, `Not set (${r.owner_name})`) },
      { label: 'Goal', value: (r) => r.goal_name ?? '' },
      { label: 'Instalment', num: true, value: (r) => [fmt.inr(r.instalment_amount_paise ?? r.monthly_amount_paise), h('div', { class: 'muted' }, r.frequency)] },
      { label: 'Monthly equivalent', num: true, value: (r) => fmt.inr(r.monthly_amount_paise) },
      { label: 'Debits on', value: (r) => (r.frequency === 'Weekly' ? (WEEKDAYS[r.debit_weekday - 1] ?? '') : (r.debit_day ? `Day ${r.debit_day}` : '')) },
      { label: 'Step-up', num: true, value: (r) => fmt.pct(r.annual_stepup_pct, 0) },
    ],
    fields: (row) => [
      { name: 'owner_member_id', label: 'Owner', type: 'select', numeric: true, required: true, options: c.members },
      { name: 'sip_type', label: 'SIP into', type: 'select', required: true, defaultValue: 'Mutual Fund', options: ['Mutual Fund', 'Stock'].map((v) => ({ value: v, label: v })) },
      { name: 'scheme_name', label: 'Fund or stock name', required: true },
      { name: 'frequency', label: 'Frequency', type: 'select', required: true, defaultValue: 'Monthly', options: ['Monthly', 'Weekly'].map((v) => ({ value: v, label: v })) },
      { name: 'instalment_amount_paise', label: 'Amount per instalment (₹)', type: 'money', required: true, hint: 'Dashboards and goals use the monthly equivalent: weekly × 52 ÷ 12' },
      { name: 'debit_day', label: 'Debit day of month', type: 'number', showIf: (v) => v.frequency !== 'Weekly' },
      { name: 'debit_weekday', label: 'Debit day of week', type: 'select', numeric: true, options: WEEKDAYS.map((d, i) => ({ value: i + 1, label: d })), showIf: (v) => v.frequency === 'Weekly' },
      { name: 'goal_id', label: 'Goal', type: 'select', numeric: true, options: c.goals },
      { name: 'holding_id', label: 'Holding', type: 'select', numeric: true, options: holdings.filter((x) => x.status === 'active').map((x) => ({ value: x.id, label: `${x.name} (${x.instrument})` })) },
      { name: 'debit_bank_account_id', label: 'Debit bank account', type: 'select', numeric: true, options: debitAccounts(banks, row?.debit_bank_account_id), wide: true },
      { name: 'annual_stepup_pct', label: 'Annual step-up %', type: 'pct' }, { name: 'start_date', label: 'Start date', type: 'date' }, { name: 'end_date', label: 'End date', type: 'date' }, activeField, noteField,
    ],
  });
}

// Premiums belong on the Insurance tab, which already feeds the annual total.
const INSURANCE_WORDS = /\b(insurance|premium|policy|lic|mediclaim)\b/i;
export const premiumWarning = (v) => (INSURANCE_WORDS.test(v.item ?? '')
  ? 'Insurance premiums are already counted from the Insurance tab. Add the policy there instead, unless this is not an insurance policy.' : null);

async function annualSummary() {
  const s = await api('/commitments/summary');
  const parts = [`${fmt.inr(s.commitments_paise)} from ${s.commitment_count} commitment${s.commitment_count === 1 ? '' : 's'}`,
    `${fmt.inr(s.premiums_paise)} insurance premiums from ${s.policy_count} polic${s.policy_count === 1 ? 'y' : 'ies'} on the Insurance tab`];
  // FR-19b: what is allocated to the Annual Commitments goal, wherever it is kept, at its allocated share.
  const where = (a) => (a.pct < 0.9999 ? `${a.label} (${fmt.pct(a.pct, 0)}: ${fmt.inr(a.saved_paise)})` : a.label);
  let saved;
  if (s.saved_accounts.length) {
    saved = [h('strong', {}, `Saved so far ${fmt.inr(s.saved_paise)}`), ` in ${s.saved_accounts.map(where).join(', ')}`,
      s.goal_funded_pct != null ? `. The goal is ${fmt.pct(s.goal_funded_pct, 0)} funded.` : '.'];
  } else if (s.saved_basis === 'allocation') {
    saved = ['Nothing is saved for this yet. On the Allocations page, allocate the money you keep for these bills to the ', h('strong', {}, 'Annual Commitments'), ' goal.'];
  } else {
    saved = ['No account is set aside for this yet. Give a bank account the purpose ', h('strong', {}, 'Annual Commitments'), ' on the Accounts page.'];
  }
  return h('div', { class: 'notice' },
    h('p', {}, h('strong', {}, `Annual total ${fmt.inr(s.total_paise)}`), ` = ${parts.join(' + ')}. `,
      `Set aside ${fmt.inr(s.monthly_sinking_fund_paise)} a month. Employer-paid policies are not counted.`),
    h('p', {}, saved));
}

// FR-19d: which account pays a bill or premium. A label only; the Dashboard says if it is outside the pool.
const paidFromField = (banks, row) => ({ name: 'paid_from_bank_account_id', label: 'Paid from', type: 'select', numeric: true, wide: true,
  options: debitAccounts(banks, row?.paid_from_bank_account_id), hint: 'Optional. The bank account this is paid from' });
const paidFromColumn = { label: 'Paid from', value: (r) => r.paid_from_label ?? h('span', { class: 'muted' }, '—') };

const commitments = async (el, c) => { const banks = await api('/bank-accounts'); return crudSection(el, {
  title: 'Commitment', endpoint: '/commitments', deactivate: { is_active: 0 }, defaults: { is_active: 1 }, header: annualSummary,
  columns: [
    { label: 'Item', value: (r) => [r.item, ' ', activeBadge(r.is_active)] }, { label: 'Category', value: (r) => r.category }, { label: 'For', value: (r) => r.for_member_name ?? '' },
    { label: 'Amount', num: true, value: (r) => fmt.inr(r.amount_per_payment_paise) }, { label: 'Frequency', value: (r) => r.frequency }, { label: 'Next due', value: (r) => fmt.date(r.next_due_date) }, paidFromColumn,
  ],
  fields: (row) => [
    { name: 'item', label: 'Item', required: true, wide: true, warnIf: premiumWarning }, { name: 'category', label: 'Category', type: 'select', required: true, options: c.lookup('commitment_category') },
    { name: 'frequency', label: 'Frequency', type: 'select', required: true, options: c.lookup('frequency') }, { name: 'amount_per_payment_paise', label: 'Amount per payment (₹)', type: 'money', required: true },
    { name: 'next_due_date', label: 'Next due', type: 'date' }, { name: 'for_member_id', label: 'For', type: 'select', numeric: true, options: c.members }, { name: 'payer_member_id', label: 'Paid by', type: 'select', numeric: true, options: c.members }, paidFromField(banks, row), activeField, noteField,
  ],
}); };

const insurance = async (el, c) => { const banks = await api('/bank-accounts'); return crudSection(el, {
  title: 'Policy', endpoint: '/insurance', deactivate: { is_active: 0 }, defaults: { is_active: 1 },
  columns: [
    { label: 'Type', value: (r) => [r.policy_type, ' ', activeBadge(r.is_active), r.is_employer_cover ? h('span', { class: 'badge' }, 'Employer') : null] }, { label: 'Insurer', value: (r) => r.insurer ?? '' }, { label: 'Covered', value: (r) => r.members_covered ?? '' },
    { label: 'Cover', num: true, value: (r) => fmt.inr(r.sum_insured_paise) }, { label: 'Premium', num: true, value: (r) => fmt.inr(r.annual_premium_paise) }, { label: 'Next due', value: (r) => fmt.date(r.next_due_date) }, paidFromColumn, { label: 'Nominee', value: (r) => r.nominee ?? '' },
  ],
  fields: (row) => [
    { name: 'policy_type', label: 'Type', type: 'select', required: true, options: c.lookup('policy_type') }, { name: 'insurer', label: 'Insurer' }, { name: 'plan_name', label: 'Plan' }, { name: 'policy_last4', label: 'Policy last 4', max: 4 },
    { name: 'policyholder_member_id', label: 'Policyholder', type: 'select', numeric: true, options: c.members }, { name: 'premium_payer_member_id', label: 'Premium payer', type: 'select', numeric: true, options: c.members }, { name: 'members_covered', label: 'Members covered', wide: true },
    { name: 'sum_insured_paise', label: 'Sum insured (₹)', type: 'money' }, { name: 'annual_premium_paise', label: 'Annual premium (₹)', type: 'money' }, { name: 'next_due_date', label: 'Next due', type: 'date' }, { name: 'policy_end_date', label: 'Policy end', type: 'date' }, { name: 'nominee', label: 'Nominee' },
    paidFromField(banks, row), { name: 'is_employer_cover', label: 'Employer-provided cover', type: 'checkbox' }, activeField, noteField,
  ],
}); };

async function cashFlow(el, c) {
  const months = await api('/cash-flow');
  const people = c.rawMembers.filter((m) => m.is_active && m.kind === 'person');
  const edit = (row) => formDialog({
    title: row ? `Cash flow for ${row.month}` : 'Log a month',
    fields: [
      { name: 'month', label: 'Month (YYYY-MM)', required: true, defaultValue: todayIso().slice(0, 7) },
      ...people.map((p) => ({ name: `income_${p.id}`, label: `${p.name}: income (₹)`, type: 'money' })),
      { name: 'essential_expense_paise', label: 'Essential expenses (₹)', type: 'money' }, { name: 'other_expense_paise', label: 'Other expenses (₹)', type: 'money' }, noteField,
    ],
    values: row ? { ...row, ...Object.fromEntries(row.incomes.map((i) => [`income_${i.member_id}`, i.income_paise])) } : undefined,
    submit: async (v) => {
      await api(`/cash-flow/${v.month}`, { method: 'PUT', body: {
        essential_expense_paise: v.essential_expense_paise ?? 0, other_expense_paise: v.other_expense_paise ?? 0, notes: v.notes,
        incomes: people.filter((p) => v[`income_${p.id}`] != null).map((p) => ({ member_id: p.id, income_paise: v[`income_${p.id}`] })),
      } });
      toast('Saved');
      await guard(() => cashFlow(el, c));
    },
  });
  el.replaceChildren(h('div', { class: 'actions' }, h('button', { class: 'primary', onclick: () => edit(null) }, 'Log a month')),
    table(['Month', { label: 'Income', num: true }, { label: 'Essential', num: true }, { label: 'Other', num: true }, { label: 'Savings rate', num: true }, ''],
      months.map((m) => h('tr', {}, h('td', {}, m.month), h('td', { class: 'num' }, fmt.inr(m.income_paise)), h('td', { class: 'num' }, fmt.inr(m.essential_expense_paise)), h('td', { class: 'num' }, fmt.inr(m.other_expense_paise)), h('td', { class: 'num' }, fmt.pct(m.savings_rate)), h('td', {}, h('button', { onclick: () => edit(m) }, 'Edit'))))));
}

export async function renderCommitments(el) {
  const c = await loadChoices();
  const panel = h('div', {});
  const views = { sips, commitments, insurance, cashFlow };
  const bar = tabs([{ id: 'sips', label: 'SIPs' }, { id: 'commitments', label: 'Annual commitments' }, { id: 'insurance', label: 'Insurance' }, { id: 'cashFlow', label: 'Cash flow' }],
    (id) => guard(() => views[id](panel, c)));
  el.append(h('h1', {}, 'Cash Commitments'), bar.el, panel);
  bar.select('sips');
}
