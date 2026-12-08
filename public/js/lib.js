// Shared front-end helpers: safe DOM building, API calls, formatters, dialogs and forms.
// All text goes through textContent, so user data never reaches innerHTML (NFR-12).

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected') el[k] = Boolean(v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/**
 * A brand feature icon (brand/feature-icons, copied to public/icons/feature), drawn in the text colour.
 * Decorative only: the words beside it always carry the meaning.
 */
export const icon = (name, cls) => h('span', { class: `icon icon-${name}${cls ? ` ${cls}` : ''}`, 'aria-hidden': 'true' });

/** An empty screen or list: a large icon, one sentence and an optional link to fix it. */
export const emptyState = (name, text, link) => h('div', { class: 'empty-state' }, icon(name, 'icon-lg'), h('p', {}, text),
  link ? h('a', { class: 'btn', href: link.href }, link.label) : null);

/** The brand's promise, under the menu and the setup and PIN screens. */
export const proofLine = () => h('p', { class: 'proof' }, h('span', {}, icon('offline'), 'Runs on your computer'), h('span', {}, icon('private'), 'No cloud, no sign-up'));

// The logo and product name, shown in the side menu and above the setup and PIN screens.
export const brand = () => h('div', { class: 'brand' }, h('img', { src: 'icons/mark.svg', alt: '', width: 28, height: 28 }), 'Family Portfolio');

export class ApiFailure extends Error {
  constructor(status, body) {
    super(body?.error?.message ?? `Request failed (${status})`);
    this.status = status;
    this.code = body?.error?.code;
    this.fields = body?.error?.fields ?? {};
  }
}

export async function api(path, { method = 'GET', body, form } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) window.dispatchEvent(new Event('auth-required'));
    throw new ApiFailure(res.status, data);
  }
  return data;
}

// Dates and formatting
const pad = (n) => String(n).padStart(2, '0');
export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const inrFull = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const LAKH = 1e5;
const CRORE = 1e7;

/** The last day of a YYYY-MM month. */
export const monthEndIso = (month) => {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${pad(new Date(y, m, 0).getDate())}`;
};

export const fmt = {
  month: (iso) => (iso ? `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : '—'),
  date: (iso) => (iso ? `${iso.slice(8, 10)}-${MONTHS[Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}` : '—'),
  inr: (paise) => (paise == null ? '—' : `${paise < 0 ? '−' : ''}₹${inrFull.format(Math.abs(Math.round(paise / 100)))}`),
  compact(paise) {
    if (paise == null) return '—';
    const r = Math.abs(paise) / 100;
    const sign = paise < 0 ? '−' : '';
    if (r >= CRORE) return `${sign}₹${(r / CRORE).toFixed(2)} Cr`;
    if (r >= LAKH) return `${sign}₹${(r / LAKH).toFixed(2)} L`;
    return fmt.inr(paise);
  },
  pct: (x, digits = 1) => (x == null ? '—' : `${(x * 100).toFixed(digits)}%`),
  signed: (paise) => (paise == null ? '—' : `${paise > 0 ? '+' : ''}${fmt.inr(paise)}`),
};

export const state = { asOf: todayIso(), household: null, demo: false };

export function toast(message) {
  const el = h('div', {}, message);
  document.getElementById('toast').append(el);
  setTimeout(() => el.remove(), 3500);
}

/** Runs an async action, surfacing any failure as a toast. */
export async function guard(fn) {
  try {
    return await fn();
  } catch (err) {
    toast(err.message);
    return undefined;
  }
}

export function table(headers, rows, opts = {}) {
  return h('div', { class: 'table-wrap' }, h('table', { class: opts.class },
    h('thead', {}, h('tr', {}, headers.map((c) => h('th', { class: c.num ? 'num' : undefined, scope: 'col', ...tipProps(c.tip) }, c.label ?? c)))),
    h('tbody', {}, rows)));
}

// Plain-language explanations that appear on hover, keyboard focus or tap. One floating box serves the whole page,
// so it is never clipped by a scrolling table. Give any element tipProps(text).
export const tipProps = (text) => (text ? { 'data-tip': text, tabindex: 0 } : {});

export function installTips() {
  const box = h('div', { class: 'tip-box', role: 'tooltip', id: 'tip-box', hidden: true });
  document.body.append(box);
  let current = null;
  const hide = () => {
    current?.removeAttribute('aria-describedby');
    current = null;
    box.hidden = true;
  };
  const show = (el) => {
    if (current === el) return;
    hide();
    current = el;
    box.textContent = el.dataset.tip;
    box.hidden = false;
    el.setAttribute('aria-describedby', 'tip-box');
    const r = el.getBoundingClientRect();
    const width = box.offsetWidth;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - width / 2), window.innerWidth - width - 8);
    const below = r.bottom + 8 + box.offsetHeight < window.innerHeight;
    box.style.left = `${left}px`;
    box.style.top = `${below ? r.bottom + 8 : r.top - box.offsetHeight - 8}px`;
  };
  const onEnter = (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el) show(el);
  };
  document.addEventListener('mouseover', onEnter);
  document.addEventListener('focusin', onEnter);
  document.addEventListener('mouseout', (e) => {
    if (current && !current.contains(e.relatedTarget) && document.activeElement !== current) hide();
  });
  document.addEventListener('focusout', (e) => { if (e.target === current) hide(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  window.addEventListener('scroll', hide, true);
  window.addEventListener('hashchange', hide);
}

export function statusBadge(status) {
  const cls = { 'On track': 'status-good', 'On track with SIP': 'status-good', 'SIP shortfall': 'status-warn', 'Set target': 'status-warn', 'Shortfall – top up now': 'status-bad' }[status];
  return h('span', { class: `badge ${cls ?? ''}` }, status);
}

export function openDialog(build) {
  const dialog = h('dialog', {});
  const close = () => { dialog.close(); dialog.remove(); };
  build(dialog, close);
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, close };
}

export function confirmDialog(message, { title = 'Please confirm', confirm = 'Confirm', danger = false, requireText } = {}) {
  return new Promise((resolve) => {
    openDialog((dialog, close) => {
      const input = requireText ? h('input', { 'aria-label': `Type ${requireText} to confirm`, autocomplete: 'off' }) : null;
      const finish = (v) => { close(); resolve(v); };
      const ok = h('button', { class: danger ? 'danger' : 'primary', onclick: () => {
        if (requireText && input.value !== requireText) { toast(`Type ${requireText} to confirm`); return; }
        finish(true);
      } }, confirm);
      dialog.addEventListener('cancel', () => resolve(false));
      dialog.append(h('div', {}, h('h2', {}, title), h('p', {}, message),
        requireText ? h('p', { class: 'muted' }, `Type ${requireText} below:`) : null, input,
        h('div', { class: 'actions' }, ok, h('button', { onclick: () => finish(false) }, 'Cancel'))));
    });
  });
}

// Forms: fields map between the form's rupees and percentages and the API's paise and fractions.
const NOTES_HINT = "Don't store full account numbers or passwords.";

const toInput = {
  money: (v) => (v == null ? '' : v / 100),
  pct: (v) => (v == null ? '' : Number((v * 100).toFixed(4))),
};
const fromInput = {
  money: (s) => (s === '' ? null : Math.round(Number(s) * 100)),
  pct: (s) => (s === '' ? null : Number(s) / 100),
  number: (s) => (s === '' ? null : Number(s)),
  select: (s, f) => (s === '' ? null : f.numeric ? Number(s) : s),
  triState: (s) => (s === '' ? null : Number(s)),
};

function controlFor(f, value) {
  const common = { id: `f-${f.name}`, name: f.name };
  switch (f.type) {
    case 'select':
      return h('select', common, !f.required || value == null ? h('option', { value: '' }, f.placeholder ?? '—') : null,
        (f.options ?? []).map((o) => h('option', { value: o.value, selected: String(o.value) === String(value ?? '') }, o.label)));
    case 'triState':
      return h('select', common, [['', 'Unknown'], ['1', 'Yes'], ['0', 'No']].map(([v, l]) => h('option', { value: v, selected: String(value ?? '') === v }, l)));
    case 'textarea':
      return h('textarea', { ...common, rows: 3 }, value ?? '');
    case 'money': case 'pct': case 'number':
      return h('input', { ...common, type: 'number', step: 'any', min: f.type === 'number' ? undefined : 0, inputmode: 'decimal', value: f.type === 'number' ? value ?? '' : toInput[f.type](value) });
    case 'date':
      return h('input', { ...common, type: 'date', value: value ?? '' });
    default:
      return h('input', { ...common, type: 'text', maxlength: f.max, value: value ?? '', autocomplete: 'off' });
  }
}

/** Builds a form. Returns { el, read(), showErrors(fields) }. Field: {name,label,type,required,options,showIf,wide,hint,warnIf,note,onChange}. warnIf(values) returns a non-blocking note or null. note: true adds a live note line; onChange(values, {set, note}, {initial}) runs on load and on every edit of that field. */
export function buildForm(fields, values = {}) {
  const wraps = new Map();
  const grid = h('div', { class: 'form-grid' });

  const read = () => {
    const out = {};
    for (const f of fields) {
      const { input } = wraps.get(f.name);
      if (f.type === 'checkbox') out[f.name] = input.checked ? 1 : 0;
      else {
        const conv = fromInput[f.type];
        const s = input.value.trim();
        out[f.name] = conv ? conv(s, f) : s === '' ? null : s;
      }
    }
    return out;
  };

  const refresh = () => {
    const current = read();
    for (const f of fields) {
      const { wrap, warn } = wraps.get(f.name);
      wrap.classList.toggle('hidden', Boolean(f.showIf && !f.showIf(current)));
      if (warn) warn.textContent = f.warnIf(current) ?? '';
    }
  };

  for (const f of fields) {
    const label = `${f.label}${f.required ? ' *' : ''}`;
    let wrap;
    let input;
    let warn = null;
    let note = null;
    const error = h('div', { class: 'error', id: `e-${f.name}` });
    if (f.type === 'checkbox') {
      input = h('input', { type: 'checkbox', id: `f-${f.name}`, checked: Boolean(values?.[f.name]) });
      wrap = h('label', { class: 'field check' }, input, h('span', {}, label), error);
    } else {
      input = controlFor(f, values?.[f.name] ?? f.defaultValue);
      const hint = f.hint ?? (f.name === 'notes' ? NOTES_HINT : null);
      warn = f.warnIf ? h('div', { class: 'hint warn', role: 'status' }) : null;
      note = f.note ? h('div', { class: 'hint note', role: 'status', 'aria-live': 'polite' }) : null;
      wrap = h('label', { class: `field${f.wide || f.type === 'textarea' ? ' wide' : ''}` }, h('span', { class: 'label' }, label), input, hint ? h('div', { class: 'hint' }, hint) : null, note, warn, error);
    }
    input.addEventListener('change', refresh);
    if (warn) input.addEventListener('input', refresh);
    if (f.onChange) {
      const fire = () => f.onChange(read(), controls, { initial: false });
      input.addEventListener('input', fire);
      input.addEventListener('change', fire);
    }
    wraps.set(f.name, { wrap, input, error, warn, note });
    grid.append(wrap);
  }
  // What an onChange handler may do: change another field's value, or set a field's note.
  const controls = {
    set(name, value) {
      const { input } = wraps.get(name);
      const f = fields.find((x) => x.name === name);
      input.value = toInput[f.type] ? toInput[f.type](value) : (value ?? '');
    },
    note(name, text) { const n = wraps.get(name).note; if (n) n.textContent = text ?? ''; },
  };
  refresh();
  for (const f of fields) if (f.onChange) f.onChange(read(), controls, { initial: true });

  return {
    el: grid,
    read,
    showErrors(errors = {}) {
      for (const [name, { input, error }] of wraps) {
        error.textContent = errors[name] ?? '';
        if (errors[name]) input.setAttribute('aria-invalid', 'true');
        else input.removeAttribute('aria-invalid');
      }
    },
  };
}

/** A form in a dialog. `submit` receives the values; validation errors show beside the fields. */
export function formDialog({ title, fields, values, submit, intro }) {
  return openDialog((dialog, close) => {
    const form = buildForm(fields, values);
    const message = h('div', { class: 'notice bad hidden', role: 'alert' });
    const save = async (ev) => {
      ev.preventDefault();
      form.showErrors();
      message.classList.add('hidden');
      try {
        await submit(form.read());
        close();
      } catch (err) {
        form.showErrors(err.fields);
        message.textContent = err.message;
        message.classList.remove('hidden');
      }
    };
    dialog.append(h('form', { onsubmit: save, novalidate: true },
      h('h2', {}, title), intro ? h('p', { class: 'muted' }, intro) : null, message, form.el,
      h('div', { class: 'actions' }, h('button', { class: 'primary', type: 'submit' }, 'Save'), h('button', { type: 'button', onclick: close }, 'Cancel'))));
  });
}

// Lists used by dropdowns (FR-4)
export async function loadChoices() {
  const [lookups, members, goals] = await Promise.all([api('/lookups'), api('/members'), api('/goals')]);
  const lookup = (category) => lookups.filter((l) => l.category === category && l.is_active).map((l) => ({ value: l.value, label: l.value }));
  return {
    lookup,
    members: members.filter((m) => m.is_active).map((m) => ({ value: m.id, label: m.name })),
    goals: goals.filter((g) => g.status === 'active').map((g) => ({ value: g.id, label: g.name })),
    rawMembers: members,
  };
}

export function tabs(items, onSelect) {
  const bar = h('div', { class: 'tabs', role: 'tablist' });
  const buttons = items.map((item) => h('button', { role: 'tab', onclick: () => select(item.id) }, item.label));
  function select(id) {
    items.forEach((item, i) => buttons[i].setAttribute('aria-selected', String(item.id === id)));
    onSelect(id);
  }
  bar.append(...buttons);
  return { el: bar, select };
}

/**
 * Standard record list: table, add/edit dialog, and delete that offers deactivate when blocked (FR-6).
 * cfg: {title,endpoint,columns:[{label,value(row),num}],fields(row),rowClass,extra(row,reload),filter,deactivate,header(rows)}
 */
export async function crudSection(container, cfg) {
  const body = h('div', {});
  container.replaceChildren(body);

  async function reload() {
    let rows = await api(cfg.endpoint);
    if (cfg.filter) rows = rows.filter(cfg.filter);
    const edit = (row) => formDialog({
      title: `${row ? 'Edit' : 'Add'} ${cfg.title}`, fields: cfg.fields(row), values: row ?? cfg.defaults,
      submit: async (values) => {
        const saved = await api(row ? `${cfg.endpoint}/${row.id}` : cfg.endpoint, { method: row ? 'PUT' : 'POST', body: values });
        toast(saved?.notice ?? 'Saved');
        await reload();
      },
    });
    const remove = async (row) => {
      if (!(await confirmDialog(`Delete this ${cfg.title.toLowerCase()}?`, { confirm: 'Delete', danger: true }))) return;
      try {
        await api(`${cfg.endpoint}/${row.id}`, { method: 'DELETE' });
        toast('Deleted');
        await reload();
      } catch (err) {
        if (err.code !== 'IN_USE' || !cfg.deactivate) { toast(err.message); return; }
        if (await confirmDialog(err.message, { title: 'Deactivate instead?', confirm: 'Deactivate' })) {
          await api(`${cfg.endpoint}/${row.id}`, { method: 'PUT', body: cfg.deactivate });
          toast('Deactivated');
          await reload();
        }
      }
    };
    const rowEls = rows.map((row) => h('tr', { class: cfg.rowClass?.(row) },
      cfg.columns.map((c) => h('td', { class: c.num ? 'num' : undefined }, c.value(row))),
      h('td', {}, h('div', { class: 'row-actions' }, cfg.extra?.(row, reload),
        h('button', { onclick: () => edit(row) }, 'Edit'),
        h('button', { onclick: () => guard(() => remove(row)) }, 'Delete')))));
    const empty = h('tr', {}, h('td', { colspan: cfg.columns.length + 1, class: 'muted empty-row' }, cfg.icon ? icon(cfg.icon, 'icon-md') : null, 'Nothing here yet.'));
    // Native replaceChildren would print a missing header as the text "null", so only real nodes go in.
    const header = cfg.header ? await cfg.header(rows) : null;
    body.replaceChildren(...[
      h('div', { class: 'actions' }, h('button', { class: 'primary', onclick: () => edit(null) }, `Add ${cfg.title}`)),
      header,
      table([...cfg.columns, { label: '' }], rows.length ? rowEls : [empty]),
    ].filter(Boolean));
  }
  await reload();
}

export const yesNo = (v) => (v == null ? 'Unknown' : v ? 'Yes' : 'No');
export const activeBadge = (v) => (v ? null : h('span', { class: 'badge' }, 'Inactive'));
