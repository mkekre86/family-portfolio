// CAMS / KFintech summary mutual-fund CAS: one line per scheme, no transactions.
import { DATE, NUM, PAN, accountFor, allLines, checkTotal, checkValue, investorsFrom, last4, panLast4, parseDate, parseNum } from '../common.js';

export const format = 'CAMS_KFIN_SUMMARY';
export const layoutVersion = 'cams-kfin-summary-1';

const RE = {
  asOn: new RegExp(`As on\\s+(${DATE})`, 'i'),
  investor: new RegExp(`^Investor(?: Name)?\\s*:\\s*(.*?)\\s+PAN\\s*:\\s*(${PAN})`, 'i'),
  amc: /^(.*Mutual Fund)\s*$/i,
  row: new RegExp(`^(\\d+(?:\\s*/\\s*\\w+)?)\\s+(?:([A-Z0-9]+)-)?(.+?)\\s*-?\\s*ISIN\\s*:\\s*(IN[A-Z0-9]{10})\\s+(${NUM})\\s+(${NUM})\\s+(${DATE})\\s+(${NUM})\\s+(${NUM})\\s+\\w+$`),
  total: new RegExp(`^Total\\s+(?:INR\\s*)?(${NUM})\\s*$`, 'i'),
};

export function detect(text) {
  if (!/Consolidated Account Summary/i.test(text)) return 0;
  return /ISIN\s*:/i.test(text) ? 0.95 : 0.2;
}

export function parse(pages) {
  const warnings = [];
  const accounts = [];
  let statementDate = null;
  let investor = null;
  let amc = null;
  let printedTotal = null;

  for (const line of allLines(pages)) {
    let m;
    if ((m = RE.asOn.exec(line))) statementDate = parseDate(m[1]);
    else if ((m = RE.investor.exec(line))) investor = { name: m[1], panLast4: panLast4(m[2]) };
    else if ((m = RE.row.exec(line))) {
      const identifier = m[1].trim();
      const account = accountFor(accounts, identifier, () => ({
        kind: 'folio', identifier, last4: last4(identifier), provider: amc,
        holders: investor ? [{ ...investor, role: 'first' }] : [], isMinor: false, holdings: [],
      }));
      const holding = {
        isin: m[4], schemeCode: m[2] ?? null, name: m[3].trim(), instrumentHint: null,
        units: parseNum(m[6]), price: parseNum(m[8]), value: parseNum(m[9]), transactions: [],
      };
      checkValue(holding, warnings);
      account.holdings.push(holding);
    } else if ((m = RE.total.exec(line))) printedTotal = parseNum(m[1]);
    else if ((m = RE.amc.exec(line))) amc = m[1].trim();
  }

  if (!accounts.length || !statementDate) throw new Error('No folios found');
  checkTotal(printedTotal, accounts.flatMap((a) => a.holdings), warnings);
  return {
    format, layoutVersion, statementDate, periodFrom: null, periodTo: statementDate,
    investors: investorsFrom(accounts), accounts, warnings,
  };
}
