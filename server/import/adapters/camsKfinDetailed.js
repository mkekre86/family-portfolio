// CAMS / KFintech detailed mutual-fund CAS: folios, schemes, transactions, closing valuation.
import {
  DATE, NUM, PAN, DEMERGER_TEXT, accountFor, allLines, checkTotal, checkValue, classifyTransaction,
  investorsFrom, last4, panLast4, parseDate, parseNum,
} from '../common.js';

export const format = 'CAMS_KFIN_DETAILED';
export const layoutVersion = 'cams-kfin-detailed-1';

const RE = {
  period: new RegExp(`(${DATE})\\s+To\\s+(${DATE})`, 'i'),
  amc: /^(.*Mutual Fund)\s*$/i,
  folio: new RegExp(`Folio No\\s*:\\s*([\\w/ ]+?)\\s+PAN\\s*:\\s*(${PAN})?`, 'i'),
  folioNoPan: /Folio No\s*:\s*([\w/ ]+?)\s*$/i,
  joint: new RegExp(`^Joint(?: Holder)?\\s*\\d*\\s*:\\s*(.*?)\\s*(?:PAN\\s*:\\s*(${PAN}))?$`, 'i'),
  guardian: new RegExp(`^Guardian\\s*:\\s*(.*?)\\s*(?:PAN\\s*:\\s*(${PAN}))?$`, 'i'),
  scheme: /^(?:([A-Z0-9]+)-)?(.+?)\s*-?\s*ISIN\s*:\s*(IN[A-Z0-9]{10})/,
  opening: new RegExp(`Opening Unit Balance\\s*:?\\s*(${NUM})`, 'i'),
  closing: new RegExp(`Closing Unit Balance\\s*:?\\s*(${NUM}).*?NAV on (${DATE})\\s*:\\s*(?:INR\\s*)?(${NUM}).*?Valuation on (${DATE})\\s*:\\s*(?:INR\\s*)?(${NUM})`, 'i'),
  txn: new RegExp(`^(${DATE})\\s+(.*?)\\s+(${NUM})\\s+(${NUM})\\s+(${NUM})\\s+(${NUM})$`),
  charge: new RegExp(`^(${DATE})\\s+\\*+\\s*(.*?)\\s*\\*+\\s+(${NUM})$`),
  total: new RegExp(`Total Valuation\\s*:?\\s*(?:INR\\s*)?(${NUM})`, 'i'),
};

export function detect(text) {
  if (!/Consolidated Account Statement/i.test(text)) return 0;
  if (/DP\s*ID|BO\s*ID/i.test(text)) return 0.1;
  return /Folio No/i.test(text) && /Opening Unit Balance/i.test(text) ? 0.95 : 0.2;
}

export function parse(pages) {
  const warnings = [];
  const accounts = [];
  let periodFrom = null;
  let periodTo = null;
  let valuationDate = null;
  let printedTotal = null;
  let amc = null;
  let account = null;
  let holding = null;
  let opening = null;
  let expectHolder = false;

  for (const line of allLines(pages)) {
    let m;
    if (!periodFrom && (m = RE.period.exec(line))) {
      periodFrom = parseDate(m[1]);
      periodTo = parseDate(m[2]);
    } else if ((m = RE.total.exec(line))) {
      printedTotal = parseNum(m[1]);
    } else if ((m = RE.folio.exec(line)) || (m = RE.folioNoPan.exec(line))) {
      const identifier = m[1].trim();
      const pan = m[2] ?? null;
      const before = accounts.length;
      account = accountFor(accounts, identifier, () => ({
        kind: 'folio', identifier, last4: last4(identifier), provider: amc,
        holders: [{ name: null, panLast4: panLast4(pan), role: 'first' }], isMinor: false, holdings: [],
      }));
      expectHolder = accounts.length > before; // A repeated folio has already named its holder.
      holding = null;
    } else if (account && (m = RE.joint.exec(line))) {
      account.holders.push({ name: m[1], panLast4: panLast4(m[2]), role: account.holders.length === 1 ? 'second' : 'third' });
    } else if (account && (m = RE.guardian.exec(line))) {
      account.holders.push({ name: m[1], panLast4: panLast4(m[2]), role: 'guardian' });
      account.isMinor = true;
    } else if (account && (m = RE.scheme.exec(line))) {
      expectHolder = false;
      holding = { isin: m[3], schemeCode: m[1] ?? null, name: m[2].trim(), instrumentHint: null, units: 0, price: 0, value: 0, transactions: [] };
      account.holdings.push(holding);
      opening = 0;
    } else if (expectHolder && account) {
      account.holders[0].name = line;
      expectHolder = false;
    } else if (holding && (m = RE.opening.exec(line))) {
      opening = parseNum(m[1]);
    } else if (holding && (m = RE.closing.exec(line))) {
      holding.units = parseNum(m[1]);
      holding.price = parseNum(m[3]);
      holding.value = parseNum(m[5]);
      valuationDate = parseDate(m[4]);
      checkValue(holding, warnings);
      const moved = holding.transactions.reduce((s, t) => s + (t.units ?? 0), 0);
      if (Math.abs(opening + moved - holding.units) > 0.001) {
        warnings.push(`${holding.name}: opening units plus transactions does not equal closing units`);
      }
      holding = null;
    } else if (holding && (m = RE.txn.exec(line))) {
      const description = m[2];
      const type = classifyTransaction(description);
      if (type === 'OTHER' && !DEMERGER_TEXT.test(description)) warnings.push(`${holding.name}: unknown transaction "${description}"`);
      holding.transactions.push({
        date: parseDate(m[1]), type, amount: parseNum(m[3]), units: parseNum(m[4]),
        price: parseNum(m[5]), balanceUnits: parseNum(m[6]), description,
      });
    } else if (holding && (m = RE.charge.exec(line))) {
      const description = m[2];
      holding.transactions.push({ date: parseDate(m[1]), type: classifyTransaction(description), amount: parseNum(m[3]), units: 0, price: null, balanceUnits: null, description });
    } else if ((m = RE.amc.exec(line))) {
      amc = m[1].trim();
    }
  }

  if (!accounts.length || !periodTo) throw new Error('No folios found');
  checkTotal(printedTotal, accounts.flatMap((a) => a.holdings), warnings);
  return {
    format, layoutVersion, statementDate: valuationDate ?? periodTo, periodFrom, periodTo,
    investors: investorsFrom(accounts), accounts, warnings,
  };
}
