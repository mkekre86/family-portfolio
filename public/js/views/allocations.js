// Allocations: which goal each asset's value belongs to (FR-11 to FR-13).
import { api, fmt, guard, h, loadChoices, openDialog, state, table, todayIso, toast } from '../lib.js';
import { rerender } from '../app.js';

const keyOf = (a) => `${a.asset_kind}:${a.asset_id}`;

/** One asset edits its own split; several assets get the same split, replacing what each had. */
function editDialog(assets, goals) {
  const single = assets.length === 1 ? assets[0] : null;
  openDialog((dialog, close) => {
    const list = h('div', {});
    const splits = single ? single.splits.map((s) => ({ goalId: s.goal_id, pct: Math.round(s.pct * 10000) / 100 })) : [];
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
      const body = { effectiveFrom: date.value, splits: splits.map((s) => ({ goalId: s.goalId, pct: Number(s.pct) / 100 })) };
      try {
        if (single) {
          await api(`/allocations/${single.asset_kind}/${single.asset_id}`, { method: 'PUT', body });
          toast('Allocation saved');
        } else {
          const r = await api('/allocations/bulk', { method: 'PUT', body: { ...body, assets: assets.map((a) => ({ kind: a.asset_kind, id: a.asset_id })) } });
          toast(`Allocation saved for ${r.updated} assets`);
        }
        close();
        rerender();
      } catch (err) {
        error.textContent = err.message;
        error.classList.remove('hidden');
      }
    };
    const totalValue = assets.reduce((s, a) => s + a.value_paise, 0);
    const intro = single
      ? [h('h2', {}, single.name), h('p', { class: 'muted' }, `Current value ${fmt.inr(single.value_paise)}. Earlier history keeps the old split.`)]
      : [h('h2', {}, `Allocate ${assets.length} assets`),
        h('p', { class: 'muted' }, `Combined value ${fmt.inr(totalValue)}. Each asset gets these percentages of its own value.`),
        h('div', { class: 'notice' }, 'This replaces the current split of every selected asset from the effective date. Earlier history keeps the old splits.'),
        h('details', {}, h('summary', {}, 'Selected assets'), h('ul', {}, assets.map((a) => h('li', {}, `${a.name} (${a.owner}) ${fmt.inr(a.value_paise)}`))))];
    dialog.append(...intro, error,
      h('label', { class: 'field' }, h('span', { class: 'label' }, 'Effective from'), date), h('h3', {}, 'Goals'), list, total,
      h('div', { class: 'actions' }, h('button', { type: 'button', disabled: !goals.length, onclick: () => { splits.push({ goalId: goals[0].value, pct: 0 }); paint(); } }, 'Add goal'), h('button', { class: 'primary', onclick: () => guard(save) }, 'Save'), h('button', { onclick: close }, 'Cancel')));
  });
}

// Saving an allocation re-renders the page, so the filters live outside it and survive the redraw.
const filters = { owner: '', goal: '', onlyOpen: false };

export async function renderAllocations(el) {
  const [data, c] = await Promise.all([api(`/allocations?asOf=${state.asOf}`), loadChoices()]);
  const owner = h('select', {}, h('option', { value: '' }, 'All owners'), [...new Set(data.assets.map((a) => a.owner))].map((o) => h('option', { value: o }, o)));
  const goal = h('select', {}, h('option', { value: '' }, 'All goals'), c.goals.map((g) => h('option', { value: g.value }, g.label)));
  const onlyOpen = h('input', { type: 'checkbox' });
  owner.value = filters.owner;
  goal.value = filters.goal;
  onlyOpen.checked = filters.onlyOpen;
  const holder = h('div', {});
  const bar = h('div', { class: 'selection-bar hidden' });
  // A fresh page starts with nothing selected, so a save never leaves stale ticks behind.
  const selected = new Set();
  let rows = [];

  const paintBar = () => {
    const picked = data.assets.filter((a) => selected.has(keyOf(a)));
    bar.classList.toggle('hidden', !picked.length);
    bar.replaceChildren(h('span', {}, `${picked.length} selected · ${fmt.inr(picked.reduce((s, a) => s + a.value_paise, 0))}`),
      h('button', { class: 'primary', onclick: () => editDialog(picked, c.goals) }, 'Allocate selected'),
      h('button', { onclick: () => { selected.clear(); draw(); } }, 'Clear selection'));
  };
  const draw = () => {
    Object.assign(filters, { owner: owner.value, goal: goal.value, onlyOpen: onlyOpen.checked });
    rows = data.assets.filter((a) => (!owner.value || a.owner === owner.value)
      && (!goal.value || a.splits.some((s) => s.goal_id === Number(goal.value)))
      && (!onlyOpen.checked || a.unallocated_pct > 0.0001));
    // Rows hidden by a filter drop out of the selection, so "Allocate selected" only touches what you can see.
    const shown = new Set(rows.map(keyOf));
    for (const k of [...selected]) if (!shown.has(k)) selected.delete(k);
    const all = h('input', { type: 'checkbox', 'aria-label': 'Select all shown', checked: rows.length > 0 && rows.every((a) => selected.has(keyOf(a))),
      onchange: (e) => { rows.forEach((a) => (e.target.checked ? selected.add(keyOf(a)) : selected.delete(keyOf(a)))); draw(); } });
    holder.replaceChildren(table([all, 'Asset', 'Owner', { label: 'Value', num: true }, 'Goals', { label: 'Unallocated', num: true }, ''], rows.map((a) => h('tr', {},
      h('td', {}, h('input', { type: 'checkbox', 'aria-label': `Select ${a.name}`, checked: selected.has(keyOf(a)),
        onchange: (e) => { if (e.target.checked) selected.add(keyOf(a)); else selected.delete(keyOf(a)); all.checked = rows.every((r) => selected.has(keyOf(r))); paintBar(); } })),
      h('td', {}, a.name), h('td', {}, a.owner), h('td', { class: 'num' }, fmt.inr(a.value_paise)),
      h('td', {}, h('div', { class: 'alloc-chips' }, a.splits.map((s) => h('span', { class: 'badge' }, `${s.goal_name} ${fmt.pct(s.pct, 0)}`)))),
      h('td', { class: 'num' }, fmt.pct(a.unallocated_pct, 0)), h('td', {}, h('button', { onclick: () => editDialog([a], c.goals) }, 'Edit'))))));
    paintBar();
  };
  [owner, goal, onlyOpen].forEach((x) => x.addEventListener('change', draw));
  draw();
  el.append(h('h1', {}, 'Allocations'), h('div', { class: 'filters' },
    h('label', {}, 'Owner', owner), h('label', {}, 'Goal', goal), h('label', { class: 'field check' }, onlyOpen, h('span', {}, 'Unallocated only'))), bar, holder);
}
