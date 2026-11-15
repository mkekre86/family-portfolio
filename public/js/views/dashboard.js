// Live dashboard (FR-18 to FR-20).
import { api, fmt, h, state } from '../lib.js';
import { breakdown, goalsTable, summaryTiles } from './parts.js';

export async function renderDashboard(el) {
  const d = await api(`/dashboard?asOf=${state.asOf}`);
  const active = d.goals.filter((g) => g.lifecycle === 'active');
  const counts = Object.entries(d.status_counts).map(([k, v]) => `${v} ${k}`).join(' · ');
  const valuesText = d.last_value_date ? `Values last updated ${fmt.date(d.last_value_date)} (${d.days_since_values} days ago)` : 'No values yet';

  el.append(
    h('h1', {}, `Dashboard, as of ${fmt.date(d.asOf)}`),
    h('div', { class: 'actions' },
      h('a', { class: 'btn primary', href: '#/update' }, 'Update values'),
      h('button', { onclick: () => window.print() }, 'Print'),
      h('span', { class: 'muted' }, valuesText)),
    summaryTiles(d.summary, { sinkingMonthly: d.summary.monthly_sinking_fund_paise, sinkingBalance: d.summary.sinking_fund_balance_paise, annualFunded: d.summary.annual_commitments_goal_funded_pct, nextDue: d.summary.next_insurance_due }),
    d.alerts.length ? h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, `Alerts (${d.alerts.length})`),
      h('ul', { class: 'alert-list' }, d.alerts.map((a) => h('li', {}, a.message)))) : null,
    h('h2', {}, 'Goals'),
    counts ? h('p', { class: 'muted' }, counts) : null,
    active.length ? goalsTable(active) : h('p', { class: 'muted' }, 'No active goals yet.'),
    h('div', { class: 'two-col', style: 'margin-top:1rem' }, breakdown('By owner', d.breakdowns.owner), breakdown('By asset class', d.breakdowns.asset_class)));
}
