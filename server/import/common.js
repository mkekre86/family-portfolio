// Helpers shared by the CAS adapters and the pipeline.
import crypto from 'node:crypto';

export const NUM = '\\(?-?[\\d,]+(?:\\.\\d+)?\\)?';
export const DATE = '\\d{2}-[A-Za-z]{3}-\\d{4}';
export const PAN = '[A-Z]{5}\\d{4}[A-Z]';

const MONTHS = { JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06', JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12' };

/** "(1,234.50)" means negative in statements. */
export function parseNum(s) {
  const negative = s.includes('(') || s.startsWith('-');
  const n = Number(s.replace(/[(),-]/g, ''));
  return negative ? -n : n;
}

export function parseDate(s) {
  const [d, m, y] = s.split('-');
  return `${y}-${MONTHS[m.toUpperCase()]}-${d}`;
}

export const allLines = (pages) => pages.flat().map((l) => l.trim()).filter(Boolean);
export const last4 = (s) => (s ? s.replace(/[\s/]/g, '').slice(-4) : null);
export const panLast4 = (pan) => (pan ? pan.slice(-4) : null);

/** Upper case, single spaces, without titles such as MR or MRS (§12.4). */
export function normaliseName(name) {
  return (name ?? '').toUpperCase().replace(/\./g, ' ').replace(/\b(MR|MRS|MS|MISS|DR|SHRI|SMT)\b/g, ' ').replace(/\s+/g, ' ').trim();
}

export const normaliseId = (id) => id.toUpperCase().replace(/\s+/g, '');
export const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');
export const accountHash = (salt, identifier) => sha256(salt + normaliseId(identifier));
export const holdingKey = (salt, identifier, code) => sha256(`${salt}${normaliseId(identifier)}|${code}`);

const TXN_RULES = [
  [/stamp duty/i, 'STAMP_DUTY'],
  [/\bstt\b|securities transaction tax/i, 'STT'],
  [/(?<!de)merger\b.*\bout\b|\bout\b.*(?<!de)merger|scheme closure/i, 'MERGER_OUT'],
  [/(?<!de)merger\b.*\bin\b|\bin\b.*(?<!de)merger/i, 'MERGER_IN'],
  [/switch[\s-]*in\b/i, 'SWITCH_IN'],
  [/switch[\s-]*out\b/i, 'SWITCH_OUT'],
  [/(dividend|idcw).*reinvest/i, 'DIVIDEND_REINVEST'],
  [/dividend|idcw/i, 'DIVIDEND_PAYOUT'],
  [/redemption|redeem/i, 'REDEMPTION'],
  [/\bsip\b|systematic/i, 'SIP'],
  [/purchase/i, 'PURCHASE'],
  [/bonus/i, 'BONUS'],
  [/\bsplit\b/i, 'SPLIT'],
  [/(transfer|lateral shift)[\s-]*in\b/i, 'TRANSFER_IN'],
  [/(transfer|lateral shift)[\s-]*out\b/i, 'TRANSFER_OUT'],
];
export const DEMERGER_TEXT = /demerger|segregat/i;

export function classifyTransaction(description) {
  for (const [re, type] of TXN_RULES) if (re.test(description)) return type;
  return 'OTHER';
}

/** Adapter cross-check: units × price should equal the printed value (§12.5). */
export function checkValue(h, warnings) {
  const computed = h.units * h.price;
  if (Math.abs(computed - h.value) > Math.max(1, h.value * 0.001)) {
    warnings.push(`${h.name}: units × NAV (${computed.toFixed(2)}) does not match the printed value (${h.value.toFixed(2)})`);
  }
}

export function checkTotal(printed, holdings, warnings) {
  if (printed == null) return;
  const sum = holdings.reduce((s, h) => s + h.value, 0);
  if (Math.abs(sum - printed) > 1) warnings.push(`Statement total (${printed.toFixed(2)}) does not match the sum of holdings (${sum.toFixed(2)})`);
}

/** Adds a holding to the account with this identifier, creating the account the first time. */
export function accountFor(accounts, identifier, make) {
  const id = normaliseId(identifier);
  let account = accounts.find((a) => normaliseId(a.identifier) === id);
  if (!account) {
    account = make();
    accounts.push(account);
  }
  return account;
}

/** Statement-level investors, derived from each account's first holder. */
export function investorsFrom(accounts) {
  const seen = new Map();
  for (const a of accounts) {
    const h = a.holders[0];
    if (h) seen.set(`${h.panLast4}|${normaliseName(h.name)}`, { name: h.name, panLast4: h.panLast4 });
  }
  return [...seen.values()];
}
