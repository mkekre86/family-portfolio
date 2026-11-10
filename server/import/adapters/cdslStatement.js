// The statement CDSL itself issues: bilingual, with CDSL demat, NSDL demat and mutual fund sections in one file.
// Security names wrap above and below their row, so extraction marks each row's extent with an empty line.
import { DATE, NUM, PAN, accountFor, checkTotal, checkValue, investorsFrom, last4, normaliseId, panLast4, parseDate, parseNum } from '../common.js';
import { hintFor } from './dematCommon.js';

const CELL = `(?:${NUM}|--)`;
const ISIN = 'IN[A-Z0-9]{10}';
const NUMERIC_DATE = '\\d{2}-\\d{2}-\\d{4}';
const FOOTNOTE_ON_ISIN = '[!@$*#^~+]{0,2}';
const FOOTNOTE_ON_NAME = /(?:!!|@@|\$\$|\*\*|##|\^\^|~~|\+\+)(?=\s|$)/g;
const cells = (n) => Array(n).fill(`(${CELL})`).join('\\s+');

const RE = {
  period: new RegExp(`period from\\s+(${DATE})\\s+to\\s+(${DATE})`, 'i'),
  numericPeriod: new RegExp(`PERIOD\\s+FROM\\s+(${NUMERIC_DATE})[\\s\\S]*?\\bTO\\s+(${NUMERIC_DATE})`, 'i'),
  asOn: new RegExp(`AS ON\\s+(${NUMERIC_DATE})`, 'i'),
  holdingsDate: new RegExp(`HOLDING STATEMENT AS ON\\s+(${NUMERIC_DATE})`),
  section: /DEMAT ACCOUNTS\b.*\bWITH (CDSL|NSDL)\b/,
  transactions: /STATEMENT OF TRANSACTIONS/,
  mutualFunds: /MUTUAL FUND UNITS/,
  lockInHeader: /\bDate\b.*\bBalance\b.*\bDescription\b/,
  accountValue: new RegExp(`^Portfolio Value\\D*(${NUM})\\s+as on`),
  grandTotal: new RegExp(`^Grand Total\\s+(${NUM})(?:\\s+(${NUM}))?`),
  investor: new RegExp(`^(.+?)\\s+PAN\\s*:\\s*(${PAN})\\s*$`),
  jointHolders: /^Joint A\/C Holder\s*:\s*(.+)$/i,
  detailDemat: /^DP Name\s*:\s*(.+?)\s+DP ID\s*:\s*(\S+)\s+CLIENT ID\s*:\s*(\d+)/i,
  detailAmc: /^AMC Name\s*:\s*(.+)$/i,
  detailFolio: /\bFolio No\s*:\s*(\S+(?:\s*\/\s*\S+)?)/i,
  detailScheme: /^Scheme Name\s*:\s*(.+?)(?:\s+Scheme Code\s*:\s*(\S+))?$/i,
  detailSchemeCode: /^Scheme Code\s*:\s*(\S+)/i,
  detailIsin: /^ISIN\s*:\s*(\S+)/i,
  isin: new RegExp(`^${ISIN}$`),
  minor: /\bMinor\b/i,
  cdslHeader: /^DP Name\b.*\bBO\s*ID\s*:\D*(\d{16})/i,
  nsdlHeader: /^DP Name\b.*?\b(IN[A-Z0-9]{6})\s*(\d{8})\b/i,
  cdslRow: new RegExp(`^(${ISIN})${FOOTNOTE_ON_ISIN}\\s*(.*?)\\s*${cells(7)}$`),
  nsdlRow: new RegExp(`^(${ISIN})${FOOTNOTE_ON_ISIN}\\s*(.*?)\\s*${cells(3)}$`),
  nsdlBalances: new RegExp(`^(.*?)\\s*${cells(5)}$`),
  mfRow: new RegExp(`^(.*?)\\s*\\b(${ISIN})${FOOTNOTE_ON_ISIN}\\s+(\\S+(?:\\s*/\\s*\\S+)?)\\s+${cells(6)}$`),
  mfRowNoIsin: new RegExp(`^(.*?)\\s*(\\S*\\d\\S*)\\s+${cells(6)}$`),
};

const amount = (cell) => (cell === '--' ? 0 : parseNum(cell));
const numericDate = (s) => s.split('-').reverse().join('-');
const ascii = (s) => s.replace(/[^\x20-\x7E]/g, ' ');
const cleanName = (parts) => ascii(parts.join(' ')).replace(FOOTNOTE_ON_NAME, '').replace(/\s+/g, ' ').trim();

function parseRow(line, table) {
  let m;
  if (table === 'CDSL' && (m = RE.cdslRow.exec(line))) {
    return { isin: m[1], inline: m[2], units: amount(m[3]), price: amount(m[8]), value: amount(m[9]), valueBlank: m[9] === '--' };
  }
  if (table === 'NSDL' && (m = RE.nsdlRow.exec(line))) {
    return { isin: m[1], inline: m[2], units: amount(m[3]), price: amount(m[4]), value: amount(m[5]), valueBlank: m[5] === '--' };
  }
  if (table === 'MF' && (m = RE.mfRow.exec(line))) {
    return { isin: m[2], inline: m[1], folio: m[3].replace(/\s+/g, ''), units: amount(m[4]), price: amount(m[5]), value: amount(m[7]), valueBlank: m[7] === '--' };
  }
  if (table === 'MF' && (m = RE.mfRowNoIsin.exec(line))) {
    return { isin: null, inline: m[1], folio: m[2], units: amount(m[3]), price: amount(m[4]), value: amount(m[6]), valueBlank: m[6] === '--' };
  }
  return null;
}

/** One table row and its wrapped lines. NSDL prints the current balance on a line just above the row. */
function readBlock(lines, table) {
  const rows = [];
  let pending = [];
  let balance = null;
  for (const line of lines) {
    const row = parseRow(line, table);
    if (row) {
      if (balance !== null) row.units = balance;
      row.parts = [...pending, row.inline];
      rows.push(row);
      pending = [];
      balance = null;
      continue;
    }
    const m = table === 'NSDL' ? RE.nsdlBalances.exec(line) : null;
    if (m && !rows.length) balance = amount(m[2]);
    pending.push(m ? m[1] : line);
  }
  rows.at(-1)?.parts.push(...pending);
  return rows;
}

export function parseCdslStatement(pages, { format, layoutVersion }) {
  const warnings = [];
  const accounts = [];
  const details = new Map();
  let periodFrom = null;
  let periodTo = null;
  let statementDate = null;
  let printedTotal = null;
  let depository = null;
  let table = null;
  let account = null;
  let holders = [];
  let amc = null;
  let lastDetail = null;
  let scheme = null;
  let periodMatch = null;
  let mfHoldings = []; // Single-name and joint folios are printed in separate tables with separate totals.
  const accountsChecked = new Set();

  const open = (kind, identifier) => {
    const known = details.get(normaliseId(identifier));
    return accountFor(accounts, identifier, () => {
      if (!known) warnings.push(`${kind === 'folio' ? 'Folio' : 'Demat account'} ••${last4(identifier)} is not listed under Account Details, so its owner must be chosen by hand.`);
      return {
        kind, identifier, last4: last4(identifier), provider: known?.provider ?? null,
        holders: known?.holders ?? [], isMinor: known?.isMinor ?? false, holdings: [],
      };
    });
  };
  const remember = (identifier, provider) => {
    const key = normaliseId(identifier);
    lastDetail = details.get(key) ?? { provider, holders, isMinor: false, schemesWithoutIsin: [] };
    details.set(key, lastDetail);
  };

  function addRows(lines) {
    for (const row of readBlock(lines, table)) {
      // Some folios have no ISIN. Their wrapped cells are unreliable, so the Account Details page names them.
      const listed = row.isin ? null : details.get(normaliseId(row.folio))?.schemesWithoutIsin.shift();
      const name = listed?.name ?? (cleanName(row.parts) || row.isin);
      if (!row.units && !row.value) continue; // A zero-balance line is not a holding.
      if (row.valueBlank) {
        warnings.push(`${name}: the statement shows units but no value, so it was left out. Enter its value by hand.`);
        continue;
      }
      const target = table === 'MF' ? open('folio', row.folio) : account;
      if (!target) throw new Error('Holding outside an account');
      const holding = {
        isin: row.isin, schemeCode: row.isin ? null : (listed?.code ?? name), name, instrumentHint: table === 'MF' ? null : hintFor(row.isin, name),
        units: row.units, price: row.price, value: row.value, transactions: [],
      };
      checkValue(holding, warnings);
      target.holdings.push(holding);
      if (table === 'MF') mfHoldings.push(holding);
    }
  }

  function readHeaderLine(line) {
    let m;
    if ((m = RE.period.exec(line))) [periodFrom, periodTo] = [parseDate(m[1]), parseDate(m[2])];
    else if ((m = RE.investor.exec(line))) holders = [{ name: m[1].trim(), panLast4: panLast4(m[2]), role: 'first' }];
    else if ((m = RE.jointHolders.exec(line))) {
      const roles = ['second', 'third'];
      holders = [...holders, ...m[1].split('/').map((n, i) => ({ name: n.trim(), panLast4: null, role: roles[i] ?? 'joint' }))];
    } else if ((m = RE.detailDemat.exec(line))) remember(m[2] + m[3], m[1].trim());
    else if ((m = RE.detailAmc.exec(line))) amc = m[1].trim();
    else if ((m = RE.detailScheme.exec(line))) scheme = { name: cleanName([m[1]]), code: m[2] ?? null };
    else if ((m = RE.detailSchemeCode.exec(line))) scheme = { ...scheme, code: m[1] };
    else if ((m = RE.detailIsin.exec(line))) {
      if (!RE.isin.test(m[1].replace(/[^A-Z0-9]/g, '')) && lastDetail && scheme) lastDetail.schemesWithoutIsin.push(scheme);
    }
    else if ((m = RE.detailFolio.exec(line))) remember(m[1], amc);
    else if (RE.minor.test(line) && lastDetail) lastDetail.isMinor = true;
    else if ((m = RE.section.exec(line))) depository = m[1];
    else if ((m = RE.cdslHeader.exec(line))) account = open('demat', m[1]);
    else if (!RE.detailDemat.test(line) && (m = RE.nsdlHeader.exec(line))) account = open('demat', m[1] + m[2]);
    else return false;
    return true;
  }

  for (const page of pages) {
    let block = [];
    for (const raw of [...page, '']) {
      const line = raw.trim();
      let m;
      if (!line) {
        if (table) addRows(block);
        block = [];
      } else if (RE.transactions.test(line) || RE.lockInHeader.test(line)) {
        table = null;
      } else if ((m = RE.holdingsDate.exec(line))) {
        statementDate = numericDate(m[1]);
        table = depository;
      } else if (RE.mutualFunds.test(line)) {
        table = 'MF';
        if ((m = RE.asOn.exec(line))) statementDate ??= numericDate(m[1]);
      } else if ((m = RE.accountValue.exec(line))) {
        if (table) addRows(block);
        block = [];
        checkTotal(parseNum(m[1]), account?.holdings ?? [], warnings);
        accountsChecked.add(account);
        table = null;
      } else if ((m = RE.grandTotal.exec(line))) {
        if (table === 'MF') {
          addRows(block);
          block = [];
          checkTotal(parseNum(m[2] ?? m[1]), mfHoldings, warnings);
          mfHoldings = [];
          table = null;
        } else printedTotal ??= parseNum(m[1]);
      } else if (!readHeaderLine(line) && table) {
        block.push(line);
      }
    }
  }

  if (!periodTo && (periodMatch = RE.numericPeriod.exec(pages.slice(0, 2).flat().join('\n')))) {
    [periodFrom, periodTo] = [numericDate(periodMatch[1]), numericDate(periodMatch[2])];
  }
  statementDate ??= periodTo;
  const holdings = accounts.flatMap((a) => a.holdings);
  if (!holdings.length || !statementDate) throw new Error('No holdings found');
  for (const a of accounts) {
    if (a.kind === 'demat' && a.holdings.length && !accountsChecked.has(a)) warnings.push(`Demat account ••${a.last4}: its printed total was not found, so its holdings could not be cross-checked.`);
  }
  if (mfHoldings.length) warnings.push('Mutual funds: the printed total was not found, so these holdings could not be cross-checked.');
  if (printedTotal === null) warnings.push("The statement's grand total was not found, so the import could not be cross-checked against it.");
  checkTotal(printedTotal, holdings, warnings);
  return { format, layoutVersion, statementDate, periodFrom, periodTo, investors: investorsFrom(accounts), accounts, warnings };
}
