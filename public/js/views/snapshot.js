// One month's Journey figures (FR-16) and a side-by-side comparison of two months (FR-17).
import { api, confirmDialog, fmt, guard, h, statusBadge, table, toast } from '../lib.js';
import { rerender } from '../app.js';
import { breakdown, goalsTable, summaryTiles } from './parts.js';

export async function renderSnapshot(el, id) {
  const s = await api(`/snapshots/${id}`);
  const refresh = () => guard(async () => {
    if (!(await confirmDialog(`Rebuild ${fmt.month(s.snapshot.month)} from the values saved now? Frozen figures are replaced. A backup is taken first.`, { title: 'Refresh frozen month?', confirm: 'Refresh' }))) return;
    await api(`/snapshots/${id}/refresh?confirm=1`, { method: 'POST' });
    toast('Month refreshed');
    rerender();
  });
  const notice = s.status.is_open
    ? `Open month, figures as of ${fmt.date(s.snapshot.as_of_date)}. It updates itself until the month ends, then it is frozen.`
    : `Frozen at ${fmt.date(s.snapshot.as_of_date)}, on ${fmt.date(s.snapshot.created_at.slice(0, 10))}.${s.status.is_out_of_date ? ' Values for this month were saved after it was frozen.' : ''}`;
  el.append(h('h1', {}, `Journey: ${fmt.month(s.snapshot.month)}`),
    h('p', { class: `notice${s.status.is_out_of_date ? ' warn' : ''}` }, notice, s.snapshot.label ? ` ${s.snapshot.label}.` : '',
      s.status.carried_forward ? ' This month has no new values of its own.' : '',
      s.status.is_open ? '' : h('span', {}, ' ', h('button', { onclick: refresh }, 'Refresh this month'))),
    summaryTiles(s.summary),
    h('h2', {}, 'Goals'), goalsTable(s.goals),
    h('div', { class: 'two-col', style: 'margin-top:1rem' }, breakdown('By owner', s.breakdowns.owner), breakdown('By asset class', s.breakdowns.asset_class)),
    h('div', { class: 'actions' }, h('a', { class: 'btn', href: '#/journey' }, 'Back to Journey')));
}

const METRIC_LABELS = {
  bank_total_paise: 'Bank total', investments_total_paise: 'Investments', liabilities_total_paise: 'Liabilities', gross_assets_paise: 'Gross assets', net_worth_paise: 'Net worth',
  earmarked_paise: 'Earmarked', unallocated_paise: 'Unallocated', monthly_sip_paise: 'Monthly SIPs', annual_commitments_paise: 'Annual commitments', emergency_target_paise: 'Emergency target',
  emergency_earmarked_paise: 'Emergency earmarked', term_cover_paise: 'Term cover', health_cover_paise: 'Health cover', equity_pct: 'Equity share', stale_value_paise: 'Stale values', cash_in_hand_paise: 'Cash in hand',
  inflated_target_paise: 'Target', funded_pct: 'Funded', projected_paise: 'Projected', gap_paise: 'Gap', sip_needed_paise: 'SIP needed', current_sip_paise: 'Current SIP', actual_equity_pct: 'Equity',
};
const isPct = (metric) => metric.endsWith('_pct');
const show = (metric, v) => (isPct(metric) ? fmt.pct(v) : fmt.inr(v));
const showDiff = (metric, v) => (isPct(metric) ? `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)} pts` : fmt.signed(v));

const rows = (list) => list.map((m) => h('tr', {}, h('td', {}, METRIC_LABELS[m.metric]), h('td', { class: 'num' }, show(m.metric, m.a)), h('td', { class: 'num' }, show(m.metric, m.b)), h('td', { class: 'num' }, showDiff(m.metric, m.diff))));

export async function renderCompare(el, [a, b]) {
  const c = await api(`/compare?a=${a}&b=${b}`);
  const headers = ['Metric', { label: fmt.month(c.a.month), num: true }, { label: fmt.month(c.b.month), num: true }, { label: 'Difference', num: true }];
  el.append(h('h1', {}, 'Compare months'), table(headers, rows(c.summary)),
    c.goals.map((g) => h('div', {}, h('h2', {}, g.goal_name), h('p', {}, g.status_a ? statusBadge(g.status_a) : 'Not tracked', ' → ', g.status_b ? statusBadge(g.status_b) : 'Not tracked'), table(headers, rows(g.metrics)))),
    h('div', { class: 'actions' }, h('a', { class: 'btn', href: '#/journey' }, 'Back to Journey')));
}
