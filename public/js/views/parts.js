// Pieces shared by the live dashboard and the frozen snapshot view.
import { api, confirmDialog, fmt, h, statusBadge, table, toast } from '../lib.js';

export function tile(label, value, sub, hero) {
  return h('div', { class: `tile${hero ? ' hero' : ''}` }, h('div', { class: 'k' }, label), h('div', { class: 'v' }, value), sub ? h('div', { class: 's' }, sub) : null);
}

export function summaryTiles(s, extra = {}) {
  return h('div', { class: 'tiles' },
    tile('Net worth', fmt.compact(s.net_worth_paise), fmt.inr(s.net_worth_paise), true),
    tile('Gross assets', fmt.compact(s.gross_assets_paise)),
    tile('Liabilities', fmt.compact(s.liabilities_total_paise)),
    tile('Bank total', fmt.compact(s.bank_total_paise)),
    tile('Investments', fmt.compact(s.investments_total_paise)),
    tile('Earmarked', fmt.compact(s.earmarked_paise)),
    tile('Unallocated', fmt.compact(s.unallocated_paise)),
    tile('Monthly SIPs', fmt.inr(s.monthly_sip_paise)),
    tile('Annual commitments', fmt.compact(s.annual_commitments_paise), extra.sinkingMonthly != null ? `${fmt.inr(extra.sinkingMonthly)} a month` : null),
    extra.sinkingBalance != null ? tile('Sinking-fund balance', fmt.compact(extra.sinkingBalance)) : null,
    tile('Emergency fund', fmt.compact(s.emergency_earmarked_paise), `of ${fmt.compact(s.emergency_target_paise)} target`),
    tile('Term cover', fmt.compact(s.term_cover_paise)),
    tile('Health cover', fmt.compact(s.health_cover_paise), extra.nextDue ? `Next premium ${fmt.date(extra.nextDue)}` : null),
    tile('Equity share', fmt.pct(s.equity_pct)),
    tile('Stale values', fmt.compact(s.stale_value_paise), 'Older than 90 days'));
}

/** FR-19: same columns as the Excel Goals sheet. */
export function goalsTable(goals) {
  const headers = ['Goal', 'Status', { label: 'Years left', num: true }, { label: 'Cost today', num: true }, { label: 'Target', num: true }, { label: 'Earmarked', num: true },
    { label: 'Funded', num: true }, { label: 'Projected', num: true }, { label: 'Gap', num: true }, { label: 'SIP needed', num: true }, { label: 'Current SIP', num: true }, { label: 'Equity', num: true }];
  const num = (v) => h('td', { class: 'num' }, v);
  return table(headers, goals.map((g) => h('tr', {},
    h('td', {}, h('a', { href: `#/goals/${g.goal_id}` }, g.goal_name)), h('td', {}, statusBadge(g.status)),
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

/** FR-14: asks before replacing a snapshot that already exists for the date. */
export async function createSnapshotFlow(asOfDate, label) {
  try {
    await api('/snapshots', { method: 'POST', body: { asOfDate, label } });
  } catch (err) {
    if (err.code !== 'SNAPSHOT_EXISTS') throw err;
    const yes = await confirmDialog(`A snapshot already exists for ${fmt.date(asOfDate)}. Replace it with the current figures?`, { title: 'Replace snapshot?', confirm: 'Replace' });
    if (!yes) return false;
    await api('/snapshots', { method: 'POST', body: { asOfDate, label, replace: true } });
  }
  toast(`Snapshot saved for ${fmt.date(asOfDate)}`);
  return true;
}
