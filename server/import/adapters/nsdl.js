// NSDL consolidated statement: accounts are identified by DP ID + Client ID.
import { parseDemat } from './dematCommon.js';

export const format = 'NSDL_CAS';
export const layoutVersion = 'nsdl-1';

export function detect(text) {
  if (!/NSDL/.test(text) || !/Consolidated Account Statement/i.test(text)) return 0;
  return /DP\s*ID\s*:/i.test(text) && /Client\s*ID\s*:/i.test(text) ? 0.95 : 0.3;
}

export const parse = (pages) => parseDemat(pages, {
  format, layoutVersion, accountIdRegex: /DP\s*ID\s*:\s*(IN\d{6})\s+Client\s*ID\s*:\s*(\d{8})/i,
});
