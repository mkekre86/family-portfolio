// Reviews: streak, checklists and the decision journal (FR-21 to FR-23).
import { api, confirmDialog, crudSection, fmt, formDialog, guard, h, loadChoices, table, tabs, todayIso, toast } from '../lib.js';
import { rerender } from '../app.js';

const STREAK_MONTHS = 12;
const STREAK_QUARTERS = 8;
const STREAK_YEARS = 5;

function defaultPeriod(type, date) {
  if (type === 'monthly') return date.slice(0, 7);
  if (type === 'quarterly') return `${date.slice(0, 4)}-Q${Math.ceil(Number(date.slice(5, 7)) / 3)}`;
  return type === 'annual' ? date.slice(0, 4) : null;
}

function lastPeriods(type, count) {
  const out = [];
  const d = new Date();
  for (let i = 0; i < count; i++) {
    const copy = new Date(d.getFullYear(), d.getMonth(), 1);
    if (type === 'monthly') copy.setMonth(copy.getMonth() - i);
    else if (type === 'quarterly') copy.setMonth(copy.getMonth() - i * 3);
    else copy.setFullYear(copy.getFullYear() - i);
    out.push(defaultPeriod(type, `${copy.getFullYear()}-${String(copy.getMonth() + 1).padStart(2, '0')}-01`));
  }
  return out.reverse();
}

/** FR-22: a tick for each period with a fully completed review, like the desk poster. */
function streak(title, type, count, reviews) {
  const done = new Set(reviews.filter((r) => r.review_type === type && r.total_items > 0 && r.done_items === r.total_items).map((r) => r.period_label));
  return h('div', {}, h('h3', {}, title), h('div', { class: 'streak' }, lastPeriods(type, count).map((p) => h('span', { class: done.has(p) ? 'done' : undefined }, `${done.has(p) ? '✓ ' : ''}${p}`))));
}

async function startReview() {
  const templates = await api('/checklist-templates');
  const events = [...new Set(templates.filter((t) => t.review_type === 'event' && t.is_active).map((t) => t.event_name))];
  formDialog({
    title: 'Start a review',
    fields: [
      { name: 'review_type', label: 'Type', type: 'select', required: true, defaultValue: 'monthly', options: ['monthly', 'quarterly', 'annual', 'event'].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) })) },
      { name: 'event_name', label: 'Event', type: 'select', options: events.map((e) => ({ value: e, label: e })), showIf: (v) => v.review_type === 'event' },
      { name: 'review_date', label: 'Date', type: 'date', required: true, defaultValue: todayIso() },
      { name: 'done_by', label: 'Done by', hint: 'e.g. Both' },
    ],
    submit: async (v) => {
      const review = await api('/reviews', { method: 'POST', body: { ...v, event_name: v.review_type === 'event' ? v.event_name : null, period_label: defaultPeriod(v.review_type, v.review_date) } });
      location.hash = `#/reviews/${review.id}`;
    },
  });
}

async function history(panel) {
  const reviews = await api('/reviews');
  panel.replaceChildren(
    h('div', { class: 'actions' }, h('button', { class: 'primary', onclick: () => guard(startReview) }, 'Start review')),
    streak('Monthly', 'monthly', STREAK_MONTHS, reviews), streak('Quarterly', 'quarterly', STREAK_QUARTERS, reviews), streak('Annual', 'annual', STREAK_YEARS, reviews),
    h('h2', {}, 'All reviews'),
    table(['Date', 'Type', 'Period', 'Done by', { label: 'Completed', num: true }], reviews.map((r) => h('tr', {}, h('td', {}, h('a', { href: `#/reviews/${r.id}` }, fmt.date(r.review_date))), h('td', {}, r.event_name ?? r.review_type), h('td', {}, r.period_label ?? ''), h('td', {}, r.done_by ?? ''), h('td', { class: 'num' }, `${r.done_items} of ${r.total_items}`)))));
}

async function decisions(panel) {
  const c = await loadChoices();
  await crudSection(panel, {
    title: 'Decision', endpoint: '/decisions',
    columns: [{ label: 'Date', value: (r) => fmt.date(r.decision_date) }, { label: 'Decision', value: (r) => r.title }, { label: 'Why', value: (r) => r.rationale ?? '' }, { label: 'Rule followed', value: (r) => r.rule_followed ?? '' }, { label: 'Goal', value: (r) => r.goal_name ?? '' }],
    defaults: { decision_date: todayIso() },
    fields: () => [
      { name: 'decision_date', label: 'Date', type: 'date', required: true }, { name: 'title', label: 'Decision', required: true, wide: true, hint: 'e.g. Raised retirement SIP by ₹5,000' },
      { name: 'rationale', label: 'Why', type: 'textarea' }, { name: 'rule_followed', label: 'Rule followed', hint: 'e.g. Bonus split 50/30/20' }, { name: 'goal_id', label: 'Goal', type: 'select', numeric: true, options: c.goals },
    ],
  });
}

export async function renderReviews(el) {
  const panel = h('div', {});
  const bar = tabs([{ id: 'history', label: 'Reviews' }, { id: 'decisions', label: 'Decision journal' }], (id) => guard(() => ({ history, decisions })[id](panel)));
  el.append(h('h1', {}, 'Reviews'), bar.el, panel);
  bar.select('history');
}

export async function renderReview(el, id) {
  const [review, snapshots] = await Promise.all([api(`/reviews/${id}`), api('/snapshots')]);
  const items = review.items.map((item) => {
    const check = h('input', { type: 'checkbox', checked: Boolean(item.is_done) });
    const comment = h('input', { type: 'text', 'aria-label': `Comment for ${item.label}`, placeholder: 'Comment', value: item.comment ?? '', autocomplete: 'off' });
    return { item, check, comment, el: h('li', {}, h('label', {}, check, h('span', {}, item.label)), comment) };
  });
  const notes = h('textarea', { rows: 4 }, review.notes ?? '');
  const doneBy = h('input', { type: 'text', value: review.done_by ?? '', autocomplete: 'off' });
  const snap = h('select', {}, h('option', { value: '' }, 'None'), snapshots.map((s) => h('option', { value: s.id, selected: s.id === review.snapshot_id }, fmt.date(s.as_of_date))));

  const save = () => guard(async () => {
    await api(`/reviews/${id}`, { method: 'PUT', body: {
      notes: notes.value || null, done_by: doneBy.value || null, snapshot_id: snap.value ? Number(snap.value) : null,
      items: items.map((i) => ({ id: i.item.id, is_done: i.check.checked, comment: i.comment.value || null })),
    } });
    toast('Review saved');
    location.hash = '#/reviews';
  });
  const remove = () => guard(async () => {
    if (await confirmDialog('Delete this review?', { confirm: 'Delete', danger: true })) {
      await api(`/reviews/${id}`, { method: 'DELETE' });
      location.hash = '#/reviews';
      rerender();
    }
  });

  el.append(h('h1', {}, `${review.event_name ?? review.review_type[0].toUpperCase() + review.review_type.slice(1)} review, ${fmt.date(review.review_date)}`),
    h('ul', { class: 'checklist' }, items.map((i) => i.el)),
    h('div', { class: 'form-grid', style: 'margin-top:1rem' },
      h('label', { class: 'field wide' }, h('span', { class: 'label' }, 'What we discussed'), notes, h('div', { class: 'hint' }, "Don't store full account numbers or passwords.")),
      h('label', { class: 'field' }, h('span', { class: 'label' }, 'Done by'), doneBy),
      h('label', { class: 'field' }, h('span', { class: 'label' }, 'Linked snapshot'), snap)),
    h('div', { class: 'actions' }, h('button', { class: 'primary', onclick: save }, 'Save review'), h('button', { onclick: remove }, 'Delete')));
}
