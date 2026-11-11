// Journey: one point per month, built from monthly snapshots only (FR-15, FR-23).
import { api, confirmDialog, fmt, guard, h, table, toast } from '../lib.js';
import { rerender } from '../app.js';
import { MAX_SERIES, chartCard, lineChart, seriesColor, stackedBars } from './charts.js';

const ASSET_CLASS_ORDER = ['Equity', 'Hybrid', 'Debt', 'Gold', 'Cash', 'Real Estate', 'Other'];

function netWorthCard(j, labels, dates) {
  return chartCard('Net worth over time', (canvas) => {
    // A decision shows at the month it falls in.
    const decisionsAt = (i) => j.decisions.filter((x) => x.decision_date >= dates[i] && (i === dates.length - 1 || x.decision_date < dates[i + 1]));
    const titles = dates.map((_, i) => decisionsAt(i).map((x) => x.title).join('; '));
    const chart = lineChart(canvas, labels, [
      // A hollow point is a month with no new values of its own, so it carries the month before forward.
      { label: 'Net worth', data: j.points.map((p) => p.net_worth_paise), color: seriesColor(0), extra: { pointBackgroundColor: j.points.map((p) => (p.carried_forward ? 'transparent' : seriesColor(0))) } },
      { label: 'Gross assets', data: j.points.map((p) => p.gross_assets_paise), color: seriesColor(1) },
      { label: 'Liabilities', data: j.points.map((p) => p.liabilities_total_paise), color: seriesColor(2) },
      { label: 'Decision', data: dates.map((_, i) => (titles[i] ? j.points[i].net_worth_paise : null)), color: seriesColor(6), extra: { showLine: false, pointStyle: 'triangle', pointRadius: 8, pointHoverRadius: 10 } },
    ]);
    const base = chart.options.plugins.tooltip.callbacks.label;
    chart.options.plugins.tooltip.callbacks.label = (c) => (c.dataset.label === 'Decision' ? `Decision: ${titles[c.dataIndex]}` : base(c));
    chart.update();
  });
}

/** Stacked bars keyed by a fixed order, so a colour always means the same thing. */
function breakdownCard(title, data, dates, labels, order) {
  const keys = order ? order.filter((k) => data[k]) : Object.keys(data);
  return chartCard(title, (canvas) => stackedBars(canvas, labels,
    keys.slice(0, MAX_SERIES).map((k) => ({ label: k, data: dates.map((d) => data[k][d] ?? 0), color: seriesColor((order ?? keys).indexOf(k) % MAX_SERIES) }))));
}

function goalsCard(j, labels, dates) {
  const chips = h('div', { class: 'actions' });
  const slots = new Map(j.goals.slice(0, MAX_SERIES).map((g, i) => [g.goal_id, i]));
  let chart;
  const draw = () => {
    chart.data.datasets = j.goals.filter((g) => slots.has(g.goal_id)).map((g) => ({
      label: g.name, data: dates.map((d) => g.series[d] ?? null), borderColor: seriesColor(slots.get(g.goal_id)), backgroundColor: seriesColor(slots.get(g.goal_id)), borderWidth: 2, pointRadius: labels.length > 24 ? 0 : 3, spanGaps: true, tension: 0.15,
    }));
    chart.update();
  };
  const toggle = (g, button) => {
    if (slots.has(g.goal_id)) slots.delete(g.goal_id);
    else {
      const free = [...Array(MAX_SERIES).keys()].find((s) => ![...slots.values()].includes(s));
      if (free === undefined) { toast(`Show up to ${MAX_SERIES} goals at a time`); return; }
      slots.set(g.goal_id, free);
    }
    button.setAttribute('aria-pressed', String(slots.has(g.goal_id)));
    draw();
  };
  chips.append(...j.goals.map((g) => {
    const b = h('button', { class: 'chip', 'aria-pressed': String(slots.has(g.goal_id)), onclick: () => toggle(g, b) }, g.name);
    return b;
  }));
  const card = chartCard('Goals: % funded over time', (canvas) => {
    chart = lineChart(canvas, labels, [], (v) => fmt.pct(v, 0));
    draw();
  });
  card.querySelector('h2').after(chips);
  return card;
}

function statusBadges(t) {
  return [
    t.is_open ? h('span', { class: 'badge status-good' }, 'Open, updates itself') : h('span', { class: 'badge' }, 'Frozen'),
    t.is_out_of_date ? h('span', { class: 'badge status-warn' }, 'Out of date') : null,
    t.carried_forward ? h('span', { class: 'badge' }, 'No new values') : null,
  ];
}

export async function renderJourney(el) {
  const j = await api('/journey');
  el.append(h('h1', {}, 'Journey'));
  const fill = () => guard(async () => {
    const r = await api('/snapshots/fill-missing', { method: 'POST' });
    toast(`Added ${r.added} month${r.added === 1 ? '' : 's'}`);
    rerender();
  });
  const missing = j.missing_months.length
    ? h('p', { class: 'notice' }, `${j.missing_months.map(fmt.month).join(', ')} ${j.missing_months.length === 1 ? 'is' : 'are'} missing from your Journey. Adding ${j.missing_months.length === 1 ? 'it' : 'them'} uses the values saved on or before each month-end. `,
      h('button', { onclick: fill }, 'Add missing months')) : null;
  if (!j.points.length) {
    el.append(h('p', { class: 'notice' }, 'Your Journey starts once you save some values. Each month then appears here by itself.'), missing);
    return;
  }

  const dates = j.points.map((p) => p.as_of_date);
  const labels = j.points.map((p) => fmt.month(p.month));
  const hasCash = j.points.some((p) => p.savings_rate != null);
  const monthOption = (t) => h('option', { value: t.id }, fmt.month(t.month));
  const compareA = h('select', { 'aria-label': 'First month' }, j.table.map(monthOption));
  const compareB = h('select', { 'aria-label': 'Second month' }, j.table.map(monthOption));
  if (j.table.length > 1) compareA.selectedIndex = 1;

  const refresh = (rows) => guard(async () => {
    const names = rows.map((t) => fmt.month(t.month)).join(', ');
    if (!(await confirmDialog(`Rebuild ${names} from the values saved now? Frozen figures are replaced. A backup is taken first.`, { title: 'Refresh frozen month?', confirm: 'Refresh' }))) return;
    for (const t of rows) await api(`/snapshots/${t.id}/refresh?confirm=1`, { method: 'POST' });
    toast(`Refreshed ${names}`);
    rerender();
  });
  const del = (t) => guard(async () => {
    if (await confirmDialog(`Delete ${fmt.month(t.month)} from your Journey? A backup is taken first. You can add it back with "Add missing months".`, { title: 'Delete month?', confirm: 'Delete', danger: true })) {
      await api(`/snapshots/${t.id}?confirm=1`, { method: 'DELETE' });
      rerender();
    }
  });
  const outOfDate = j.table.filter((t) => t.is_out_of_date);

  el.append(
    h('p', { class: 'muted' }, 'One point per month. The current month updates itself as you save values or import statements. Earlier months are frozen, so changing a goal or assumption today never rewrites them.'),
    missing,
    outOfDate.length ? h('p', { class: 'notice warn' }, `Values dated in ${outOfDate.map((t) => fmt.month(t.month)).join(', ')} were saved after ${outOfDate.length === 1 ? 'that month was' : 'those months were'} frozen. `,
      h('button', { onclick: () => refresh(outOfDate) }, 'Refresh out-of-date months')) : null,
    netWorthCard(j, labels, dates),
    breakdownCard('Asset-class mix over time', j.breakdowns.asset_class, dates, labels, ASSET_CLASS_ORDER),
    goalsCard(j, labels, dates),
    breakdownCard('Owner split over time', j.breakdowns.owner, dates, labels),
    chartCard('Earmarked vs unallocated', (canvas) => stackedBars(canvas, labels, [
      { label: 'Earmarked', data: j.points.map((p) => p.earmarked_paise), color: seriesColor(0) },
      { label: 'Unallocated', data: j.points.map((p) => p.unallocated_paise), color: seriesColor(1) },
    ])),
    hasCash ? chartCard('Savings rate', (canvas) => lineChart(canvas, labels, [{ label: 'Savings rate', data: j.points.map((p) => p.savings_rate), color: seriesColor(0) }], (v) => fmt.pct(v, 0))) : null,
    h('h2', {}, 'Compare two months'),
    h('div', { class: 'filters' }, compareA, compareB, h('button', { onclick: () => { location.hash = `#/compare/${compareA.value}/${compareB.value}`; } }, 'Compare')),
    h('h2', {}, 'All months'),
    table(['Month', 'Status', { label: 'Net worth', num: true }, { label: 'Change', num: true }, { label: 'Change %', num: true }, { label: 'Goals on track', num: true }, ''],
      j.table.map((t) => h('tr', {}, h('td', {}, h('a', { href: `#/snapshot/${t.id}` }, fmt.month(t.month)), t.label ? h('div', { class: 'muted' }, t.label) : null),
        h('td', {}, statusBadges(t)),
        h('td', { class: 'num' }, fmt.inr(t.net_worth_paise)), h('td', { class: 'num' }, fmt.signed(t.change_paise)), h('td', { class: 'num' }, fmt.pct(t.change_pct)), h('td', { class: 'num' }, t.goals_on_track),
        h('td', {}, t.is_open ? null : h('div', { class: 'row-actions' }, h('button', { onclick: () => refresh([t]) }, 'Refresh'), h('button', { onclick: () => del(t) }, 'Delete')))))));
}
