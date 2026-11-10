// Live dashboard (FR-18 to FR-20).
import { api, fmt, guard, h, state } from '../lib.js';
import { rerender } from '../app.js';
import { breakdown, createSnapshotFlow, goalsTable, summaryTiles } from './parts.js';

export async function renderDashboard(el) {
  const d = await api(`/dashboard?asOf=${state.asOf}`);
  const active = d.goals.filter((g) => g.lifecycle === 'active');
  const counts = Object.entries(d.status_counts).map(([k, v]) => `${v} ${k}`).join(' · ');
  const snapText = d.last_snapshot ? `Last snapshot: ${fmt.date(d.last_snapshot)} (${d.days_since_snapshot} days ago)` : 'No snapshots yet';

  el.append(
    h('h1', {}, `Dashboard, as of ${fmt.date(d.asOf)}`),
    h('div', { class: 'actions' },
      h('button', { class: 'primary', onclick: () => guard(async () => { if (await createSnapshotFlow(state.asOf)) rerender(); }) }, 'Create snapshot'),
      h('button', { onclick: () => window.print() }, 'Print'),
      h('span', { class: 'muted' }, snapText)),
    d.days_since_snapshot != null && d.days_since_snapshot > 100
      ? h('p', { class: 'notice warn' }, 'It has been a while. Update your values and create a snapshot to keep your journey going.') : null,
    summaryTiles(d.summary, { sinkingMonthly: d.summary.monthly_sinking_fund_paise, sinkingBalance: d.summary.sinking_fund_balance_paise, nextDue: d.summary.next_insurance_due }),
    d.alerts.length ? h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, `Alerts (${d.alerts.length})`),
      h('ul', { class: 'alert-list' }, d.alerts.map((a) => h('li', {}, a.message)))) : null,
    h('h2', {}, 'Goals'),
    counts ? h('p', { class: 'muted' }, counts) : null,
    active.length ? goalsTable(active) : h('p', { class: 'muted' }, 'No active goals yet.'),
    h('div', { class: 'two-col', style: 'margin-top:1rem' }, breakdown('By owner', d.breakdowns.owner), breakdown('By asset class', d.breakdowns.asset_class)));
}
