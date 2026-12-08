// Update Values: the bulk monthly and quarterly entry grid (FR-7 to FR-10).
import { api, emptyState, fmt, guard, h, state, table, toast } from '../lib.js';
import { rerender } from '../app.js';

const numberInput = (label, col, oninput) => h('input', { type: 'number', step: 'any', min: 0, inputmode: 'decimal', 'aria-label': label, 'data-col': col, oninput });
const isStale = (date) => date && (Date.parse(state.asOf) - Date.parse(date)) / 86400000 > 90;

function enterMovesDown(grid) {
  grid.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || ev.target.tagName !== 'INPUT') return;
    ev.preventDefault();
    const inputs = [...grid.querySelectorAll(`input[data-col="${ev.target.dataset.col}"]`)];
    inputs[inputs.indexOf(ev.target) + 1]?.focus();
  });
}

function buildRow(kind, row, rows) {
  const entry = { kind, row, read: () => null };
  const computed = h('td', { class: 'num', 'data-label': 'New value' }, '—');
  const change = h('td', { class: 'num', 'data-label': 'Change' }, '—');
  const show = (paise) => {
    computed.textContent = paise == null ? '—' : fmt.inr(paise);
    change.textContent = paise == null || row.last_paise == null ? '—' : fmt.signed(paise - row.last_paise);
  };
  let cells;
  if (kind === 'holdings' && row.valuation_mode === 'units_price') {
    const calc = () => {
      if (units.value === '' && price.value === '') { entry.read = () => null; show(null); return; }
      const u = units.value === '' ? row.last_units : Number(units.value);
      const p = price.value === '' ? row.last_price : Number(price.value);
      if (u == null || p == null) { entry.read = () => null; show(null); return; }
      entry.read = () => ({ id: row.id, units: u, price: p });
      show(Math.round(u * p * 100));
    };
    const units = numberInput(`${row.name} units`, 'a', calc);
    const price = numberInput(`${row.name} price`, 'b', calc);
    if (row.last_units != null) units.placeholder = String(row.last_units);
    if (row.last_price != null) price.placeholder = String(row.last_price);
    cells = [h('td', { 'data-label': 'Units' }, units), h('td', { 'data-label': 'Price / NAV' }, price)];
  } else {
    const value = numberInput(`${row.name} new value in rupees`, 'b', () => {
      if (value.value === '') { entry.read = () => null; show(null); return; }
      const paise = Math.round(Number(value.value) * 100);
      entry.read = () => {
        if (kind === 'bank' || kind === 'cash') return { id: row.id, balance: paise };
        if (kind === 'liabilities') return { id: row.id, outstanding: paise };
        return { id: row.id, value: paise };
      };
      show(paise);
    });
    cells = [h('td', { class: 'empty-cell' }), h('td', { 'data-label': 'New value (₹)' }, value)];
  }
  rows.push(entry);
  // Cash follows its own reminder (FR-40a) rather than the 90-day staleness of other values.
  const stale = kind === 'cash' ? row.due : isStale(row.last_date);
  const badge = { liabilities: 'Loan', cash: 'Cash' }[kind];
  return h('tr', { class: stale ? 'stale' : undefined },
    h('td', {}, h('strong', {}, row.name), badge ? h('span', { class: 'badge', style: 'margin-left:.4rem' }, badge) : null),
    h('td', { class: 'num', 'data-label': 'Last value' }, fmt.inr(row.last_paise), h('div', { class: 'muted' }, fmt.date(row.last_date),
      stale ? (kind === 'cash' ? ' · count due' : ' · stale') : '')),
    cells, computed, change);
}

export async function renderUpdate(el) {
  const date = state.asOf;
  const grid = await api(`/observations/grid?asOf=${date}`);
  const rows = [];
  const owners = [...new Set([...grid.bank, ...grid.cash, ...grid.holdings, ...grid.liabilities].map((r) => r.owner))];
  const body = [];
  for (const owner of owners) {
    body.push(h('tr', { class: 'group' }, h('td', { colspan: 6 }, owner)));
    for (const [kind, list] of [['bank', grid.bank], ['cash', grid.cash], ['holdings', grid.holdings], ['liabilities', grid.liabilities]]) {
      for (const r of list.filter((x) => x.owner === owner)) body.push(buildRow(kind, r, rows));
    }
  }

  const save = () => guard(async () => {
    const payload = { asOfDate: date, bank: [], cash: [], holdings: [], liabilities: [] };
    for (const r of rows) {
      const value = r.read();
      if (value) payload[r.kind].push(value);
    }
    const count = payload.bank.length + payload.cash.length + payload.holdings.length + payload.liabilities.length;
    if (!count) { toast('Nothing to save. Enter at least one new value.'); return; }
    await api('/observations/bulk', { method: 'POST', body: payload });
    toast(`Saved ${count} value${count > 1 ? 's' : ''}. Journey updated.`);
    rerender();
  });

  const tableEl = table(['Name', { label: 'Last value', num: true }, 'Units', 'New price or value', { label: 'New value', num: true }, { label: 'Change', num: true }], body, { class: 'cards' });
  enterMovesDown(tableEl);
  // Passbooks and statements are not always dated at month-end, so values keep an exact date.
  const dateInput = h('input', { type: 'date', value: date, 'aria-label': 'Date of these values', onchange: (e) => {
    if (e.target.value) { state.asOf = e.target.value; rerender(); }
  } });
  el.append(h('h1', {}, `Update Values, as of ${fmt.date(date)}`),
    h('label', { class: 'field', style: 'max-width:16rem' }, h('span', { class: 'label' }, 'Values are dated'), dateInput),
    h('p', { class: 'muted' }, 'Fill in only what changed. Tab moves across, Enter moves down. The Journey for this month updates itself when you save.'),
    body.length ? tableEl : emptyState('accounts', 'Nothing to update yet. Add bank accounts, cash, holdings or loans first.', { href: '#/accounts', label: 'Go to Accounts' }),
    h('div', { class: 'actions' }, h('button', { class: 'primary', onclick: save }, 'Save all')));
}
