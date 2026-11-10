// CDSL consolidated statement: accounts are identified by a 16-digit BO ID.
import { parseDemat } from './dematCommon.js';
import { parseCdslStatement } from './cdslStatement.js';

export const format = 'CDSL_CAS';
export const layoutVersion = 'cdsl-1';

const isIssuedByCdsl = (text) => /Central Depository Services \(India\) Limited/.test(text) && /HOLDING STATEMENT AS ON|MUTUAL FUND UNITS/.test(text);

export function detect(text) {
  if (isIssuedByCdsl(text)) return 0.99;
  if (!/CDSL/.test(text) || !/Consolidated Account Statement/i.test(text)) return 0;
  return /BO\s*ID\s*:/i.test(text) ? 0.95 : 0.3;
}

export const parse = (pages) => (isIssuedByCdsl(pages.flat().join('\n'))
  ? parseCdslStatement(pages, { format, layoutVersion: 'cdsl-issued-1' })
  : parseDemat(pages, { format, layoutVersion, accountIdRegex: /BO\s*ID\s*:\s*(\d{16})/i }));
