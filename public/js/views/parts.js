// Pieces shared by the live dashboard and the frozen snapshot view.
import { fmt, h, statusBadge, table, tipProps } from '../lib.js';

// One-line explanations for someone new to money terms, shown on hover, focus or tap.
export const TILE_TIPS = {
  'Net worth': 'Everything your family owns minus everything it owes. If this grows over time, you are getting wealthier.',
  'Gross assets': 'All your money added up: bank balances plus investments, before taking off any loans.',
  Liabilities: 'What you still owe on loans, such as a home, car or education loan.',
  'Bank total': 'Money in bank accounts, including fixed and recurring deposits.',
  'Cash in hand': 'Cash kept outside banks, at the places listed under Accounts, Cash. It counts towards gross assets.',
  Investments: 'Today\'s value of your mutual funds, shares, PF, NPS and other investments.',
  Earmarked: 'Money you have set aside for a goal on the Allocations page.',
  Unallocated: 'Money not set aside for any goal yet. Give every rupee a job by allocating it to a goal.',
  'Monthly SIPs': 'What you invest automatically every month through SIPs. Weekly SIPs are counted as a monthly amount.',
  'Annual commitments': 'Bills that come once or a few times a year, like school fees and insurance premiums, added up for a year. Below it: how much to save each month to pay them.',
  'Saved for annual commitments': 'Money already saved for those yearly bills: whatever is allocated to the Annual Commitments goal, from any account. Below it: how much of this year\'s bills it covers.',
  'Emergency fund': 'Money kept ready for surprises like a job loss or a hospital bill, compared with your target of a few months\' expenses.',
  'Term cover': 'The total your family would receive from term life insurance if the insured person dies.',
  'Health cover': 'The most your health insurance policies will pay towards hospital bills, added up. Below it: when the next premium is due.',
  'Equity share': 'Shares, equity funds and the equity part of NPS and hybrid funds, out of all you own. Cash, gold and the rest are debt. NPS without an Equity share % goes by its asset class.',
  'Stale values': 'Money whose value has not been updated for over 90 days, so the figures above may be out of date. Update it on Update Values.',
};

export const GOAL_COLUMN_TIPS = {
  Goal: 'What you are saving for. Click a goal to see its details and history.',
  Status: 'Whether you are on track to have the money in time.',
  'Years left': 'How many years until you need the money.',
  'Cost today': 'What this goal would cost if you paid for it today.',
  Target: 'What it will cost in the year you need it, after prices rise with inflation.',
  Earmarked: 'Money already set aside for this goal.',
  Funded: 'How much of the target you have already set aside, as a percentage.',
  Projected: 'What the money set aside today could grow to by the target year, if you add nothing more.',
  Gap: 'How far the projected amount falls short of the target.',
  'SIP needed': 'How much to invest every month from now on to close the gap in time.',
  'Current SIP': 'What you already invest every month towards this goal.',
  Equity: 'How much of this goal\'s money is in shares, equity funds and the equity part of NPS and hybrid funds. Cash, gold and everything else count as debt.',
};

export function tile(label, value, sub, hero) {
  return h('div', { class: `tile${hero ? ' hero' : ''}`, ...tipProps(TILE_TIPS[label]) },
    h('div', { class: 'k' }, label), h('div', { class: 'v' }, value), sub ? h('div', { class: 's' }, sub) : null);
}

export function summaryTiles(s, extra = {}) {
  return h('div', { class: 'tiles' },
    tile('Net worth', fmt.compact(s.net_worth_paise), fmt.inr(s.net_worth_paise), true),
    tile('Gross assets', fmt.compact(s.gross_assets_paise)),
    tile('Liabilities', fmt.compact(s.liabilities_total_paise)),
    tile('Bank total', fmt.compact(s.bank_total_paise)),
    s.cash_place_count || s.cash_in_hand_paise ? tile('Cash in hand', fmt.compact(s.cash_in_hand_paise ?? 0)) : null,
    tile('Investments', fmt.compact(s.investments_total_paise)),
    tile('Earmarked', fmt.compact(s.earmarked_paise)),
    tile('Unallocated', fmt.compact(s.unallocated_paise)),
    tile('Monthly SIPs', fmt.inr(s.monthly_sip_paise)),
    tile('Annual commitments', fmt.compact(s.annual_commitments_paise), extra.sinkingMonthly != null ? `${fmt.inr(extra.sinkingMonthly)} a month` : null),
    extra.sinkingBalance != null ? tile('Saved for annual commitments', fmt.compact(extra.sinkingBalance),
      extra.annualFunded != null ? `Goal ${fmt.pct(extra.annualFunded, 0)} funded` : 'In accounts with this purpose') : null,
    tile('Emergency fund', fmt.compact(s.emergency_earmarked_paise), `of ${fmt.compact(s.emergency_target_paise)} target`),
    tile('Term cover', fmt.compact(s.term_cover_paise)),
    tile('Health cover', fmt.compact(s.health_cover_paise), extra.nextDue ? `Next premium ${fmt.date(extra.nextDue)}` : null),
    tile('Equity share', fmt.pct(s.equity_pct), s.gross_assets_paise > 0 ? `Equity ${Math.round(s.equity_pct * 100)} : debt ${100 - Math.round(s.equity_pct * 100)}` : null),
    tile('Stale values', fmt.compact(s.stale_value_paise), 'Older than 90 days'));
}

/** FR-19: same columns as the Excel Goals sheet. */
const HORIZON_TIP = 'How far away the goal is. Short term is up to 3 years, medium term 4 to 7, long term 8 or more. The nearer the goal, the less of its money should be in shares.';

export function goalsTable(goals) {
  const headers = [{ label: 'Goal' }, { label: 'Status' }, { label: 'Years left', num: true }, { label: 'Cost today', num: true }, { label: 'Target', num: true }, { label: 'Earmarked', num: true },
    { label: 'Funded', num: true }, { label: 'Projected', num: true }, { label: 'Gap', num: true }, { label: 'SIP needed', num: true }, { label: 'Current SIP', num: true }, { label: 'Equity', num: true }]
    .map((c) => ({ ...c, tip: GOAL_COLUMN_TIPS[c.label] }));
  const num = (v) => h('td', { class: 'num' }, v);
  return table(headers, goals.map((g) => h('tr', {},
    h('td', {}, h('a', { href: `#/goals/${g.goal_id}` }, g.goal_name), g.horizon ? h('div', { class: 'muted small', ...tipProps(HORIZON_TIP) }, g.horizon) : null), h('td', {}, statusBadge(g.status)),
    num(g.years_left), num(fmt.inr(g.cost_today_paise)), num(fmt.inr(g.inflated_target_paise)), num(fmt.inr(g.earmarked_paise)), num(fmt.pct(g.funded_pct)),
    num(fmt.inr(g.projected_paise)), num(fmt.inr(g.gap_paise)), num(fmt.inr(g.sip_needed_paise)), num(fmt.inr(g.current_sip_paise)), num(fmt.pct(g.actual_equity_pct, 0)))));
}

export function breakdown(title, rows) {
  const total = rows.reduce((s, r) => s + r.value_paise, 0);
  return h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, title), rows.length ? rows.map((r) => {
    const fill = h('i', {});
    fill.style.width = `${total ? (r.value_paise / total) * 100 : 0}%`;
    return h('div', { class: 'meter-row' }, h('span', {}, r.key), h('span', {}, `${fmt.compact(r.value_paise)} · ${fmt.pct(total ? r.value_paise / total : 0, 0)}`), h('div', { class: 'meter' }, fill));
  }) : h('p', { class: 'muted' }, 'No values yet.'));
}

export const ANNUAL_COLUMN_TIPS = {
  Item: 'A bill that comes once or a few times a year. Insurance premiums come from the Insurance tab.',
  'How often': 'How many times a year it is paid.',
  'Each payment': 'The amount paid each time.',
  'A year': 'Each payment multiplied by the number of payments in a year.',
  'Set aside a month': 'A year\'s amount divided by 12: what to save each month so the money is there when the bill comes.',
  'Next due': 'When the next payment is due. After paying, move this date on in Cash Commitments.',
  'Covered?': 'Whether the money saved for annual commitments will pay this bill on time. Bills are paid in date order, and the monthly set-aside adds up until each due date.',
};

const NOT_IN_POOL_TIP = 'This account is not allocated to the Annual Commitments goal, so its money is not counted as saved for these bills. Allocate it on the Allocations page.';

/** FR-19d: the account a bill is paid from, flagged when that account is outside the Annual Commitments pool. */
function paidFromLine(p) {
  if (!p) return null;
  return h('div', { class: 'muted small' }, `Paid from ${p.label}${p.active ? '' : ' (inactive)'}`,
    p.in_pool === false ? h('span', { class: 'badge status-warn', style: 'margin-left:.4rem', ...tipProps(NOT_IN_POOL_TIP) }, 'Not in pool') : null);
}

/** FR-19c: a word for each status, so colour never carries the meaning on its own. */
function coverageCell(c, dueDate) {
  if (!c || c.status === 'no_date') return h('td', { class: 'muted' }, 'Add a due date');
  const detail = `Due ${fmt.date(dueDate)}: ${fmt.inr(c.needed_paise)} due by then, including earlier bills. ${fmt.inr(c.saved_paise)} saved now`
    + (c.set_aside_paise ? ` + ${fmt.inr(c.set_aside_paise)} set aside by then.` : '.');
  const [cls, text] = {
    covered: ['status-good', 'Covered'],
    on_track: ['', 'On track'],
    short: ['status-warn', `Short ${fmt.inr(c.short_paise)}`],
  }[c.status];
  return h('td', { style: 'white-space:nowrap' }, h('span', { class: `badge ${cls}`.trim(), ...tipProps(detail) }, text));
}

/** The Dashboard's Annual commitments table: one row per yearly bill and premium, with totals. */
export function annualCommitmentsTable(rows, asOf) {
  const headers = ['Item', 'How often', 'Each payment', 'A year', 'Set aside a month', 'Next due', 'Covered?']
    .map((label, i) => ({ label, num: i >= 2 && i <= 4, tip: ANNUAL_COLUMN_TIPS[label] }));
  const num = (v) => h('td', { class: 'num' }, v);
  const sum = (k) => rows.reduce((s, r) => s + r[k], 0);
  return table(headers, [
    ...rows.map((r) => h('tr', {},
      h('td', {}, r.item, h('div', { class: 'muted small' }, r.category), paidFromLine(r.paid_from)), h('td', {}, r.frequency),
      num(fmt.inr(r.per_payment_paise)), num(fmt.inr(r.yearly_paise)), num(fmt.inr(r.monthly_paise)),
      h('td', { style: 'white-space:nowrap' }, r.next_due_date ? fmt.date(r.next_due_date) : '—',
        r.next_due_date && r.next_due_date < asOf ? h('div', { class: 'muted small' }, 'Overdue') : null),
      coverageCell(r.coverage, r.next_due_date))),
    h('tr', { class: 'total' }, h('td', {}, h('strong', {}, 'Total')), h('td', {}), h('td', {}),
      h('td', { class: 'num' }, h('strong', {}, fmt.inr(sum('yearly_paise')))), h('td', { class: 'num' }, h('strong', {}, fmt.inr(sum('monthly_paise')))), h('td', {}), h('td', {})),
  ]);
}
