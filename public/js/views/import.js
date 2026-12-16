// Import: CAS statement upload and history (FR-35, FR-37), plus the one-time Excel import (FR-28).
import { api, confirmDialog, emptyState, fmt, guard, h, table, toast } from '../lib.js';
import { rerender } from '../app.js';

function uploadRow() {
  const file = h('input', { type: 'file', accept: 'application/pdf', 'aria-label': 'Statement PDF' });
  const password = h('input', { type: 'password', autocomplete: 'off', 'aria-label': 'PDF password', placeholder: 'PDF password, if any' });
  const status = h('span', { class: 'muted' });
  return { file, password, status, el: h('div', { class: 'card' }, file, h('div', { style: 'margin-top:.5rem' }, password), status) };
}

async function excelSection() {
  const file = h('input', { type: 'file', accept: '.xlsx', 'aria-label': 'Workbook file' });
  const output = h('div', {});
  const send = (path) => {
    const form = new FormData();
    form.append('file', file.files[0]);
    return api(path, { method: 'POST', form });
  };
  const preview = () => guard(async () => {
    if (!file.files[0]) { toast('Choose the workbook first'); return; }
    const p = await send('/import/xlsx/preview');
    output.replaceChildren(
      h('p', {}, Object.entries(p.counts).map(([k, v]) => `${v} ${k}`).join(' · ')),
      p.problems.length ? h('div', { class: 'notice bad' }, h('strong', {}, 'Fix these in the workbook first:'), h('ul', {}, p.problems.map((x) => h('li', {}, `${x.sheet} row ${x.row}: ${x.message}`))))
        : h('button', { class: 'primary', onclick: () => guard(async () => {
          await send('/import/xlsx/commit');
          toast('Workbook imported');
          location.hash = '#/dashboard';
        }) }, 'Import these rows'));
  });
  return h('section', {}, h('h2', {}, 'One-time Excel import'),
    h('p', { class: 'muted' }, 'Bring in your Family_Portfolio_Tracker_v2.xlsx. You see a preview before anything is saved.'),
    file, h('div', { class: 'actions' }, h('button', { onclick: preview }, 'Preview')), output);
}

export async function renderImport(el) {
  const batches = await api('/import/batches');
  const list = h('div', {});
  const rows = [uploadRow()];
  const paint = () => list.replaceChildren(...rows.map((r) => r.el));
  paint();

  const process = () => guard(async () => {
    let last = null;
    for (const r of rows) {
      if (!r.file.files[0]) continue;
      const form = new FormData();
      form.append('file', r.file.files[0]);
      form.append('password', r.password.value);
      r.status.textContent = 'Reading…';
      try {
        last = (await api('/import/cas', { method: 'POST', form })).batchId;
        r.status.textContent = 'Ready for review';
      } catch (err) {
        r.status.textContent = err.message;
      }
      r.password.value = '';
    }
    if (last) location.hash = `#/import/${last}`;
  });

  const discard = (b) => guard(async () => {
    if (await confirmDialog('Discard this staged import? Nothing has been changed yet.', { confirm: 'Discard' })) {
      await api(`/import/batches/${b.id}`, { method: 'DELETE' });
      rerender();
    }
  });
  const revert = (b) => guard(async () => {
    if (await confirmDialog("Undo this import? Its values and new holdings will be removed.", { title: 'Revert import', confirm: 'Revert', danger: true })) {
      await api(`/import/batches/${b.id}/revert`, { method: 'POST' });
      toast('Import reverted');
      rerender();
    }
  });

  el.append(h('h1', {}, 'Import statements'),
    h('p', { class: 'muted' }, 'Download a CAS from CAMS, KFintech or MF Central for mutual funds, or from CDSL for demat. Statements issued by NSDL are not supported yet. The PDF and its password are read in memory and never saved.'),
    h('p', { class: 'muted' }, 'New funds are counted as equity or debt by their asset class, which you confirm in the review. NPS is not read from these statements: add it under Accounts → Holdings and fill in its Equity share %, or the asset class decides there too.'),
    list,
    h('div', { class: 'actions' }, h('button', { onclick: () => { rows.push(uploadRow()); paint(); } }, 'Add another file'), h('button', { class: 'primary', onclick: process }, 'Read statements')),
    h('h2', {}, 'Import history'),
    batches.length ? table(['Imported', 'File', 'Format', 'Statement date', 'Status', 'Counts', ''], batches.map((b) => h('tr', {},
      h('td', {}, fmt.date(b.created_at.slice(0, 10))), h('td', {}, b.file_name), h('td', {}, b.format), h('td', {}, fmt.date(b.statement_date)), h('td', {}, h('span', { class: 'badge' }, b.status)),
      h('td', {}, `${b.counts.new ?? 0} new, ${b.counts.updated ?? 0} updated, ${b.counts.closed ?? 0} closed, ${b.counts.linked ?? 0} linked, ${b.counts.missing ?? 0} missing`),
      h('td', {}, h('div', { class: 'row-actions' }, h('a', { class: 'btn', href: `#/import/${b.id}` }, 'View'), b.status === 'staged' ? h('button', { onclick: () => discard(b) }, 'Discard') : null, b.status === 'committed' ? h('button', { onclick: () => revert(b) }, 'Revert') : null))))) : emptyState('import', 'No imports yet. Upload a CAS statement above to bring in your funds and shares.'),
    await excelSection());
}
