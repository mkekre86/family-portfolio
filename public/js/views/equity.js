// FR-19e: what counts as equity, said the same way everywhere, and the Dashboard's equity vs debt card.
import { fmt, h, table, tipProps } from '../lib.js';

export const EQUITY_MEANS = 'Equity is shares, equity mutual funds and index funds, plus the equity part of hybrid funds and NPS. Everything else counts as debt here: EPF, PPF, bonds, debt funds, bank balances, cash, gold and property.';
const HOLDINGS_TAB = '#/accounts/holdings';

/** What a blank "Equity share %" means for this asset class, in words. The figures themselves come from calc.js. */
export function assumedText(assetClass, hybridWeight) {
  if (!assetClass) return 'Left blank: Equity counts as 100% equity, Hybrid as your Settings figure, anything else as 0%.';
  if (assetClass === 'Hybrid') return `Left blank: counted as ${fmt.pct(hybridWeight, 0)} equity, your Settings figure for hybrid funds.`;
  return `Left blank: counted as ${assetClass === 'Equity' ? '100%' : '0%'} equity, because the asset class is ${assetClass}.`;
}

/** The holding form's fields that decide its equity share; the note follows the asset class as it is picked. */
export function equityFields(c, hybridWeight) {
  const explain = (v, { note }) => note('equity_pct', v.equity_pct != null ? ''
    : `${assumedText(v.asset_class, hybridWeight)}${v.instrument === 'NPS' ? ' For NPS, enter the share in Scheme E from your NPS statement.' : ''}`);
  return [
    { name: 'instrument', label: 'Instrument', type: 'select', required: true, options: c.lookup('instrument'), onChange: explain },
    { name: 'asset_class', label: 'Asset class', type: 'select', required: true, options: c.lookup('asset_class'), onChange: explain },
    { name: 'equity_pct', label: 'Equity share %', type: 'pct', note: true, onChange: explain, hint: 'Optional. For holdings that mix equity and debt, such as NPS or a hybrid fund.' },
  ];
}

export function equityShareCell(r) {
  if (r.equity_share_assumed) {
    return h('span', { class: 'badge status-warn', ...tipProps('Assumed from the asset class. Click Edit and fill in Equity share % with the real figure from the statement.') }, `${fmt.pct(r.equity_share, 0)} assumed`);
  }
  return fmt.pct(r.equity_share, 0);
}

export function equityDebtCard(split) {
  const total = split.equity_paise + split.debt_paise;
  if (total <= 0) return null;
  const equity = Math.round((split.equity_paise / total) * 100);
  const part = (name, cls, value, pct) => h('span', {}, h('i', { class: `swatch ${cls}` }), `${name} ${pct}% · ${fmt.inr(value)}`);
  const fill = h('i', { class: 'equity' });
  fill.style.width = `${(split.equity_paise / total) * 100}%`;
  const amount = (v) => h('td', { class: 'num' }, v ? fmt.inr(v) : '–');
  return h('div', { class: 'card', id: 'equity-debt' },
    h('h2', { style: 'margin-top:0', ...tipProps(EQUITY_MEANS) }, `Equity vs debt: ${equity} : ${100 - equity}`),
    h('div', { class: 'split-bar', 'aria-hidden': 'true' }, fill, h('i', { class: 'debt' })),
    h('p', { class: 'split-legend' }, part('Equity', 'equity', split.equity_paise, equity), part('Debt', 'debt', split.debt_paise, 100 - equity)),
    h('p', { class: 'muted' }, EQUITY_MEANS),
    table([{ label: 'Where it is' }, { label: 'Equity', num: true }, { label: 'Debt', num: true }],
      split.rows.map((r) => h('tr', {}, h('td', {}, r.key), amount(r.equity_paise), amount(r.debt_paise)))),
    split.assumed.length ? h('div', { class: 'notice', style: 'margin-top:1rem' },
      h('p', {}, h('strong', {}, 'Some equity shares are assumed. '), 'NPS and hybrid funds mix equity and debt, and these have no Equity share % yet, so the app goes by their asset class:'),
      h('ul', {}, split.assumed.map((a) => h('li', {}, `${a.name} (${a.owner_name}), ${fmt.inr(a.value_paise)}: counted as ${fmt.pct(a.equity_share, 0)} equity (asset class ${a.asset_class})`))),
      h('p', {}, 'To use the real figure, open ', h('a', { href: HOLDINGS_TAB }, 'Accounts → Holdings'), ', click Edit and fill in Equity share %.')) : null);
}
