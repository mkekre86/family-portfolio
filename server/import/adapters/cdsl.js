// CDSL consolidated statement: accounts are identified by a 16-digit BO ID.
import { parseDemat } from './dematCommon.js';

export const format = 'CDSL_CAS';
export const layoutVersion = 'cdsl-1';

export function detect(text) {
  if (!/CDSL/.test(text) || !/Consolidated Account Statement/i.test(text)) return 0;
  return /BO\s*ID\s*:/i.test(text) ? 0.95 : 0.3;
}

export const parse = (pages) => parseDemat(pages, { format, layoutVersion, accountIdRegex: /BO\s*ID\s*:\s*(\d{16})/i });
