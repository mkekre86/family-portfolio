// First-run wizard (FR-1, FR-2): household, then members, then optional starter goals.
import { api, brand, guard, h, proofLine, toast } from '../lib.js';

const DEFAULTS = [
  { name: 'Self', kind: 'person', relation: 'Self', is_minor: 0 },
  { name: 'Spouse', kind: 'person', relation: 'Spouse', is_minor: 0 },
  { name: 'Child 1', kind: 'person', relation: 'Child', is_minor: 1 },
  { name: 'Joint', kind: 'joint', relation: null, is_minor: 0 },
  { name: 'Family', kind: 'family', relation: null, is_minor: 0 },
];

export function renderSetup(root, done) {
  const wizard = { step: 0, name: '', members: DEFAULTS.map((m) => ({ ...m })), starter: true };
  const box = h('div', { class: 'setup card' });
  root.replaceChildren(h('div', { class: 'setup-brand' }, brand(), proofLine()), box);

  function go(step) { wizard.step = step; draw(); }

  function drawHousehold() {
    const input = h('input', { id: 'hh-name', value: wizard.name, placeholder: 'e.g. Sharma Family', autocomplete: 'off' });
    const next = (ev) => {
      ev.preventDefault();
      wizard.name = input.value.trim();
      if (!wizard.name) { toast('Enter a household name'); return; }
      go(1);
    };
    box.replaceChildren(h('form', { onsubmit: next }, h('h1', {}, 'Welcome'),
      h('p', {}, 'Your data stays on this computer. Start by naming your household.'),
      h('label', { class: 'field' }, h('span', { class: 'label' }, 'Household name'), input),
      h('div', { class: 'actions' }, h('button', { class: 'primary', type: 'submit' }, 'Next'))));
    input.focus();
  }

  function drawMembers() {
    const list = h('div', {});
    const paint = () => list.replaceChildren(...wizard.members.map((m, i) => h('div', { class: 'member-row' },
      h('input', { 'aria-label': `Member ${i + 1} name`, value: m.name, oninput: (e) => { m.name = e.target.value; } }),
      h('select', { 'aria-label': `Member ${i + 1} type`, onchange: (e) => { m.kind = e.target.value; } },
        [['person', 'Person'], ['joint', 'Joint'], ['family', 'Family']].map(([v, l]) => h('option', { value: v, selected: m.kind === v }, l))),
      h('button', { type: 'button', 'aria-label': `Remove ${m.name}`, onclick: () => { wizard.members.splice(i, 1); paint(); } }, '×'))));
    paint();
    box.replaceChildren(h('h1', {}, 'Who is in the household?'),
      h('p', { class: 'muted' }, 'Rename these to suit you. Joint and Family are for shared accounts.'), list,
      h('div', { class: 'actions' },
        h('button', { type: 'button', onclick: () => { wizard.members.push({ name: '', kind: 'person', relation: null, is_minor: 0 }); paint(); } }, 'Add member'),
        h('button', { type: 'button', onclick: () => go(0) }, 'Back'),
        h('button', { class: 'primary', type: 'button', onclick: () => {
          wizard.members = wizard.members.filter((m) => m.name.trim());
          if (!wizard.members.length) { toast('Add at least one member'); paint(); return; }
          go(2);
        } }, 'Next')));
  }

  function drawGoals() {
    const check = h('input', { type: 'checkbox', checked: wizard.starter, onchange: (e) => { wizard.starter = e.target.checked; } });
    box.replaceChildren(h('h1', {}, 'Starter goals'),
      h('label', { class: 'field check' }, check, h('span', {}, 'Load starter goals')),
      h('p', { class: 'muted' }, 'Adds Emergency Fund, Annual Commitments, Child 1 Higher Education and Retirement. Their costs are placeholders that you can edit.'),
      h('div', { class: 'actions' },
        h('button', { type: 'button', onclick: () => go(1) }, 'Back'),
        h('button', { class: 'primary', type: 'button', onclick: () => guard(async () => {
          await api('/setup', { method: 'POST', body: { householdName: wizard.name, members: wizard.members, loadStarterGoals: wizard.starter } });
          await done();
        }) }, 'Finish')));
  }

  function draw() { [drawHousehold, drawMembers, drawGoals][wizard.step](); }
  draw();
}
