// Allocations: which goal each asset's value belongs to (FR-11 to FR-13).
import { api, fmt, guard, h, loadChoices, openDialog, state, table, todayIso, toast } from '../lib.js';
import { rerender } from '../app.js';

function editDialog(asset, goals) {
  openDialog((dialog, close) => {
    const list = h('div', {});
    const splits = asset.splits.map((s) => ({ goalId: s.goal_id, pct: Math.round(s.pct * 10000) / 100 }));
    const date = h('input', { type: 'date', value: todayIso() });
    const error = h('div', { class: 'notice bad hidden', role: 'alert' });
    const total = h('p', { class: 'muted' });
    const updateTotal = () => {
      const sum = splits.reduce((s, x) => s + (Number(x.pct) || 0), 0);
      total.textContent = `Allocated ${sum.toFixed(1)}%, unallocated ${Math.max(0, 100 - sum).toFixed(1)}%`;
    };
    const paint = () => {
      list.replaceChildren(...splits.map((s, i) => h('div', { class: 'member-row' },
        h('select', { 'aria-label': 'Goal', onchange: (e) => { s.goalId = Number(e.target.value); } }, goals.map((g) => h('option', { value: g.value, selected: g.value === s.goalId }, g.label))),
        h('input', { type: 'number', min: 0, max: 100, step: 'any', 'aria-label': 'Percent', value: s.pct, oninput: (e) => { s.pct = e.target.value; updateTotal(); } }),
        h('button', { type: 'button', 'aria-label': 'Remove', onclick: () => { splits.splice(i, 1); paint(); } }, '×'))));
      updateTotal();
    };
    paint();
    const save = async () => {
      error.classList.add('hidden');
      try {
        await api(`/allocations/${asset.asset_kind}/${asset.asset_id}`, { method: 'PUT', body: { effectiveFrom: date.value, splits: splits.map((s) => ({ goalId: s.goalId, pct: Number(s.pct) / 100 })) } });
        toast('Allocation saved');
        close();
        rerender();
      } catch (err) {
        error.textContent = err.message;
        error.classList.remove('hidden');
      }
    };
    dialog.append(h('h2', {}, asset.name), h('p', { class: 'muted' }, `Current value ${fmt.inr(asset.value_paise)}. Earlier history keeps the old split.`), error,
      h('label', { class: 'field' }, h('span', { class: 'label' }, 'Effective from'), date), h('h3', {}, 'Goals'), list, total,
      h('div', { class: 'actions' }, h('button', { type: 'button', disabled: !goals.length, onclick: () => { splits.push({ goalId: goals[0].value, pct: 0 }); paint(); } }, 'Add goal'), h('button', { class: 'primary', onclick: () => guard(save) }, 'Save'), h('button', { onclick: close }, 'Cancel')));
  });
}

export async function renderAllocations(el) {
  const [data, c] = await Promise.all([api(`/allocations?asOf=${state.asOf}`), loadChoices()]);
  const owner = h('select', {}, h('option', { value: '' }, 'All owners'), [...new Set(data.assets.map((a) => a.owner))].map((o) => h('option', { value: o }, o)));
  const goal = h('select', {}, h('option', { value: '' }, 'All goals'), c.goals.map((g) => h('option', { value: g.value }, g.label)));
  const onlyOpen = h('input', { type: 'checkbox' });
  const holder = h('div', {});

  const draw = () => {
    const rows = data.assets.filter((a) => (!owner.value || a.owner === owner.value)
      && (!goal.value || a.splits.some((s) => s.goal_id === Number(goal.value)))
      && (!onlyOpen.checked || a.unallocated_pct > 0.0001));
    holder.replaceChildren(table(['Asset', 'Owner', { label: 'Value', num: true }, 'Goals', { label: 'Unallocated', num: true }, ''], rows.map((a) => h('tr', {},
      h('td', {}, a.name), h('td', {}, a.owner), h('td', { class: 'num' }, fmt.inr(a.value_paise)),
      h('td', {}, h('div', { class: 'alloc-chips' }, a.splits.map((s) => h('span', { class: 'badge' }, `${s.goal_name} ${fmt.pct(s.pct, 0)}`)))),
      h('td', { class: 'num' }, fmt.pct(a.unallocated_pct, 0)), h('td', {}, h('button', { onclick: () => editDialog(a, c.goals) }, 'Edit'))))));
  };
  [owner, goal, onlyOpen].forEach((x) => x.addEventListener('change', draw));
  draw();
  el.append(h('h1', {}, 'Allocations'), h('div', { class: 'filters' },
    h('label', {}, 'Owner', owner), h('label', {}, 'Goal', goal), h('label', { class: 'field check' }, onlyOpen, h('span', {}, 'Unallocated only'))), holder);
}
