// Goals: list with metrics, add/edit form, detail with history, retirement helper (FR-33).
import { api, confirmDialog, fmt, formDialog, guard, h, loadChoices, state, statusBadge, table, toast } from '../lib.js';
import { rerender } from '../app.js';
import { chartCard, lineChart, seriesColor } from './charts.js';

const goalFields = (c) => [
  { name: 'name', label: 'Goal name', required: true, wide: true },
  { name: 'tier', label: 'Tier', type: 'select', required: true, options: c.lookup('goal_tier') },
  { name: 'priority', label: 'Priority', type: 'select', required: true, options: c.lookup('goal_priority') },
  { name: 'for_member_id', label: 'For member', type: 'select', numeric: true, options: c.members },
  { name: 'cost_mode', label: 'How is the cost set?', type: 'select', required: true, defaultValue: 'manual', options: [{ value: 'manual', label: 'Enter a cost' }, { value: 'annual_commitments', label: 'From annual commitments' }, { value: 'emergency_months', label: 'Months of essential expenses' }] },
  { name: 'cost_today_paise', label: "Cost in today's ₹", type: 'money', showIf: (v) => v.cost_mode === 'manual' },
  { name: 'monthly_essential_expense_paise', label: 'Monthly essential expense (₹)', type: 'money', showIf: (v) => v.cost_mode === 'emergency_months' },
  { name: 'target_year', label: 'Target year', type: 'number', hint: 'Leave empty for rolling goals' },
  { name: 'inflation_rate', label: 'Inflation %', type: 'pct', defaultValue: 0.06 },
  { name: 'expected_return', label: 'Expected return %', type: 'pct', defaultValue: 0.1 },
  { name: 'target_equity_pct', label: 'Target equity %', type: 'pct' },
  { name: 'status', label: 'Status', type: 'select', required: true, defaultValue: 'active', options: ['active', 'achieved', 'abandoned'].map((v) => ({ value: v, label: v })) },
  { name: 'sort_order', label: 'Sort order', type: 'number', defaultValue: 0 },
  { name: 'notes', label: 'Notes', type: 'textarea' },
];

function retirementHelper() {
  formDialog({
    title: 'Calculate retirement corpus',
    intro: "Works out the corpus in today's rupees. You can copy the result into your Retirement goal's cost.",
    fields: [
      { name: 'monthlyExpensePaise', label: 'Monthly expense today (₹)', type: 'money', required: true },
      { name: 'yearsToRetirement', label: 'Years to retirement', type: 'number', required: true },
      { name: 'yearsInRetirement', label: 'Years in retirement', type: 'number', required: true, defaultValue: 25 },
      { name: 'inflation', label: 'Inflation %', type: 'pct', required: true, defaultValue: 0.06 },
      { name: 'postReturn', label: 'Post-retirement return %', type: 'pct', required: true, defaultValue: 0.08 },
    ],
    submit: async (values) => {
      const r = await api('/tools/retirement', { method: 'POST', body: values });
      await confirmDialog(`Corpus in today's rupees: ${fmt.inr(r.corpus_today_paise)}. At retirement, that is ${fmt.inr(r.corpus_at_retirement_paise)}.`, { title: 'Result', confirm: 'OK' });
    },
  });
}

export async function renderGoals(el) {
  const [goals, dash, c] = await Promise.all([api('/goals'), api(`/dashboard?asOf=${state.asOf}`), loadChoices()]);
  const metrics = new Map(dash.goals.map((g) => [g.goal_id, g]));

  const edit = (goal) => formDialog({
    title: goal ? 'Edit goal' : 'Add goal', fields: goalFields(c), values: goal ?? undefined,
    submit: async (values) => {
      await api(goal ? `/goals/${goal.id}` : '/goals', { method: goal ? 'PUT' : 'POST', body: values });
      toast('Saved');
      rerender();
    },
  });
  const remove = (goal) => guard(async () => {
    if (!(await confirmDialog(`Delete "${goal.name}"?`, { confirm: 'Delete', danger: true }))) return;
    try {
      await api(`/goals/${goal.id}`, { method: 'DELETE' });
    } catch (err) {
      if (err.code !== 'IN_USE') throw err;
      if (!(await confirmDialog(err.message, { title: 'Abandon instead?', confirm: 'Mark abandoned' }))) return;
      await api(`/goals/${goal.id}`, { method: 'PUT', body: { status: 'abandoned' } });
    }
    rerender();
  });

  el.append(h('h1', {}, 'Goals'),
    h('div', { class: 'actions' }, h('button', { class: 'primary', onclick: () => edit(null) }, 'Add goal'), h('button', { onclick: retirementHelper }, 'Calculate retirement corpus'), h('button', { onclick: () => window.print() }, 'Print')),
    table(['Goal', 'Tier', 'Status', { label: 'Target year', num: true }, { label: 'Target', num: true }, { label: 'Earmarked', num: true }, { label: 'Funded', num: true }, { label: 'SIP needed', num: true }, ''],
      goals.map((g) => {
        const m = metrics.get(g.id);
        return h('tr', {}, h('td', {}, h('a', { href: `#/goals/${g.id}` }, g.name), g.status !== 'active' ? h('span', { class: 'badge', style: 'margin-left:.4rem' }, g.status) : null), h('td', {}, g.tier), h('td', {}, statusBadge(m.status)),
          h('td', { class: 'num' }, g.target_year ?? 'Rolling'), h('td', { class: 'num' }, fmt.inr(m.inflated_target_paise)), h('td', { class: 'num' }, fmt.inr(m.earmarked_paise)), h('td', { class: 'num' }, fmt.pct(m.funded_pct)), h('td', { class: 'num' }, fmt.inr(m.sip_needed_paise)),
          h('td', {}, h('div', { class: 'row-actions' }, h('button', { onclick: () => edit(g) }, 'Edit'), h('button', { onclick: () => remove(g) }, 'Delete'))));
      })));
}

export async function renderGoalDetail(el, id) {
  const [dash, journey, alloc] = await Promise.all([api(`/dashboard?asOf=${state.asOf}`), api('/journey'), api(`/allocations?asOf=${state.asOf}`)]);
  const m = dash.goals.find((g) => g.goal_id === Number(id));
  if (!m) { el.append(h('p', {}, 'Goal not found.')); return; }
  const history = journey.goals.find((g) => g.goal_id === Number(id));
  const assets = alloc.assets.flatMap((a) => a.splits.filter((s) => s.goal_id === Number(id)).map((s) => ({ ...a, pct: s.pct })));
  const dates = journey.points.map((p) => p.as_of_date);

  el.append(h('h1', {}, m.goal_name), h('p', {}, statusBadge(m.status), m.drift_flag ? h('span', { class: 'badge status-warn' }, 'Rebalance due') : null),
    h('div', { class: 'tiles' }, [['Target', fmt.compact(m.inflated_target_paise)], ['Earmarked', fmt.compact(m.earmarked_paise)], ['Funded', fmt.pct(m.funded_pct)], ['Projected', fmt.compact(m.projected_paise)], ['Gap', fmt.compact(m.gap_paise)], ['SIP needed', fmt.inr(m.sip_needed_paise)], ['Current SIP', fmt.inr(m.current_sip_paise)], ['Equity', `${fmt.pct(m.actual_equity_pct, 0)}${m.target_equity_pct != null ? ` of ${fmt.pct(m.target_equity_pct, 0)} target` : ''}`]].map(([k, v]) => h('div', { class: 'tile' }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, v)))),
    history ? chartCard('% funded over time', (canvas) => lineChart(canvas, journey.points.map((p) => fmt.month(p.month)), [{ label: m.goal_name, data: dates.map((d) => history.series[d] ?? null), color: seriesColor(0) }], (v) => fmt.pct(v, 0))) : h('p', { class: 'muted' }, 'History appears once snapshots exist.'),
    h('h2', {}, 'Assets earmarked to this goal'),
    assets.length ? table(['Asset', 'Owner', { label: 'Share', num: true }, { label: 'Value', num: true }], assets.map((a) => h('tr', {}, h('td', {}, a.name), h('td', {}, a.owner), h('td', { class: 'num' }, fmt.pct(a.pct, 0)), h('td', { class: 'num' }, fmt.inr(a.value_paise * a.pct))))) : h('p', { class: 'muted' }, 'Nothing is allocated yet.'));
}
