// Live dashboard (FR-18 to FR-20).
import { api, emptyState, fmt, h, state } from '../lib.js';
import { equityDebtCard } from './equity.js';
import { annualCommitmentsTable, breakdown, goalsTable, summaryTiles } from './parts.js';

export async function renderDashboard(el) {
  const d = await api(`/dashboard?asOf=${state.asOf}`);
  // Yearly bills have their own table below, so the goal that tracks them is left out of Goals.
  const active = d.goals.filter((g) => g.lifecycle === 'active' && g.cost_mode !== 'annual_commitments');
  const statusCounts = {};
  for (const g of active) statusCounts[g.status] = (statusCounts[g.status] ?? 0) + 1;
  const counts = Object.entries(statusCounts).map(([k, v]) => `${v} ${k}`).join(' · ');
  const s = d.summary;
  const valuesText = d.last_value_date ? `Values last updated ${fmt.date(d.last_value_date)} (${d.days_since_values} days ago)` : 'No values yet';

  el.append(
    h('h1', {}, `Dashboard, as of ${fmt.date(d.asOf)}`),
    h('div', { class: 'actions' },
      h('button', { onclick: () => window.print() }, 'Print'),
      h('span', { class: 'muted' }, valuesText)),
    summaryTiles(d.summary, { sinkingMonthly: d.summary.monthly_sinking_fund_paise, sinkingBalance: d.summary.sinking_fund_balance_paise, annualFunded: d.summary.annual_commitments_goal_funded_pct, nextDue: d.summary.next_insurance_due }),
    d.alerts.length ? h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, `Alerts (${d.alerts.length})`),
      h('ul', { class: 'alert-list' }, d.alerts.map((a) => h('li', {}, a.message)))) : null,
    h('h2', {}, 'Goals'),
    counts ? h('p', { class: 'muted' }, counts) : null,
    active.length ? goalsTable(active) : emptyState('goals', 'No active goals yet. A goal gives your money a job, such as retirement or school fees.', { href: '#/goals', label: 'Add a goal' }),
    h('h2', {}, 'Annual commitments'),
    d.annual_commitments.length ? h('div', {},
      h('p', { class: 'muted' }, `${fmt.inr(s.annual_commitments_paise)} a year · set aside ${fmt.inr(s.monthly_sinking_fund_paise)} a month · ${fmt.inr(s.sinking_fund_balance_paise)} saved${s.sinking_fund_basis === 'allocation' ? ' (allocated to the goal)' : ' in Annual Commitments accounts'}`),
      annualCommitmentsTable(d.annual_commitments, d.asOf))
      : emptyState('commitments', 'No yearly bills yet, such as school fees, property tax or premiums.', { href: '#/commitments', label: 'Add yearly bills' }),
    h('div', { style: 'margin-top:1rem' }, equityDebtCard(d.equity_debt)),
    h('div', { class: 'two-col', style: 'margin-top:1rem' }, breakdown('By owner', d.breakdowns.owner), breakdown('By asset class', d.breakdowns.asset_class)));
}
