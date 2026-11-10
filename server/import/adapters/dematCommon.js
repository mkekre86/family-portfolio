// Shared parser for the NSDL and CDSL consolidated statements, which differ mainly in account IDs.
import { DATE, NUM, PAN, accountFor, allLines, checkTotal, checkValue, investorsFrom, last4, panLast4, parseDate, parseNum } from '../common.js';
import { BOND_NAME } from '../classify.js';

const RE = {
  period: new RegExp(`period from\\s+(${DATE})\\s+to\\s+(${DATE})`, 'i'),
  holdingsDate: new RegExp(`Holdings as on\\s+(${DATE})`, 'i'),
  dpName: /^DP Name\s*:\s*(.+)$/i,
  amc: /^AMC\s*:\s*(.+)$/i,
  folio: /^Folio No\s*:\s*([\w/ ]+)$/i,
  firstHolder: new RegExp(`^First Holder\\s*:\\s*(.*?)\\s*(?:PAN\\s*:\\s*(${PAN}))?$`, 'i'),
  secondHolder: new RegExp(`^(Second|Third) Holder\\s*:\\s*(.*?)\\s*(?:PAN\\s*:\\s*(${PAN}))?$`, 'i'),
  guardian: new RegExp(`^Guardian\\s*:\\s*(.*?)\\s*(?:PAN\\s*:\\s*(${PAN}))?$`, 'i'),
  security: new RegExp(`^(IN[A-Z0-9]{10})\\s+(.+?)\\s+(${NUM})\\s+(${NUM})\\s+(${NUM})$`),
  total: new RegExp(`^Total (?:Portfolio )?Value\\s*:?\\s*(?:INR\\s*)?(${NUM})\\s*$`, 'i'),
};

export function hintFor(isin, name) {
  if (/ETF|BEES/i.test(name)) return 'ETF';
  if (isin.startsWith('INF')) return null;
  return /^IN[0-8]/.test(isin) || BOND_NAME.test(name) ? 'Bonds' : 'Direct Equity';
}

/** `accountIdRegex` must capture the full demat identifier in group 1 (and 2 if split in two). */
export function parseDemat(pages, { format, layoutVersion, accountIdRegex }) {
  const warnings = [];
  const accounts = [];
  let periodFrom = null;
  let periodTo = null;
  let statementDate = null;
  let printedTotal = null;
  let dpName = null;
  let amc = null;
  let account = null;

  const open = (kind, identifier, provider) => accountFor(accounts, identifier, () => ({
    kind, identifier, last4: last4(identifier), provider, holders: [], isMinor: false, holdings: [],
  }));

  for (const line of allLines(pages)) {
    let m;
    if ((m = RE.period.exec(line))) {
      periodFrom = parseDate(m[1]);
      periodTo = parseDate(m[2]);
    } else if ((m = RE.holdingsDate.exec(line))) statementDate = parseDate(m[1]);
    else if ((m = RE.dpName.exec(line))) dpName = m[1].trim();
    else if ((m = RE.amc.exec(line))) amc = m[1].trim();
    else if ((m = accountIdRegex.exec(line))) account = open('demat', m[1] + (m[2] ?? ''), dpName);
    else if ((m = RE.folio.exec(line))) account = open('folio', m[1].trim(), amc);
    else if (account && (m = RE.firstHolder.exec(line))) account.holders[0] = { name: m[1], panLast4: panLast4(m[2]), role: 'first' };
    else if (account && (m = RE.secondHolder.exec(line))) account.holders.push({ name: m[2], panLast4: panLast4(m[3]), role: m[1].toLowerCase() });
    else if (account && (m = RE.guardian.exec(line))) {
      account.holders.push({ name: m[1], panLast4: panLast4(m[2]), role: 'guardian' });
      account.isMinor = true;
    } else if (account && (m = RE.security.exec(line))) {
      const holding = {
        isin: m[1], schemeCode: null, name: m[2].trim(), instrumentHint: hintFor(m[1], m[2]),
        units: parseNum(m[3]), price: parseNum(m[4]), value: parseNum(m[5]), transactions: [],
      };
      checkValue(holding, warnings);
      account.holdings.push(holding);
    } else if ((m = RE.total.exec(line))) printedTotal = parseNum(m[1]);
  }

  statementDate ??= periodTo;
  if (!accounts.length || !statementDate) throw new Error('No accounts found');
  checkTotal(printedTotal, accounts.flatMap((a) => a.holdings), warnings);
  return { format, layoutVersion, statementDate, periodFrom, periodTo, investors: investorsFrom(accounts), accounts, warnings };
}
