// Format detection and adapter dispatch (steps 3 and 4), used inside the worker and by tests.
import * as detailed from './adapters/camsKfinDetailed.js';
import * as summary from './adapters/camsKfinSummary.js';
import * as nsdl from './adapters/nsdl.js';
import * as cdsl from './adapters/cdsl.js';

const ADAPTERS = [detailed, summary, nsdl, cdsl];
const MIN_CONFIDENCE = 0.8;
export const SUPPORTED_FORMATS = ADAPTERS.map((a) => a.format);

export class UnrecognisedFormat extends Error {}

const unrecognised = () => new UnrecognisedFormat(`Unrecognised statement format. Supported formats: ${SUPPORTED_FORMATS.join(', ')}`);

export function parseStatement(pages) {
  const text = pages.flat().join('\n');
  const best = ADAPTERS.map((adapter) => ({ adapter, confidence: adapter.detect(text) }))
    .sort((a, b) => b.confidence - a.confidence)[0];
  if (best.confidence < MIN_CONFIDENCE) throw unrecognised();
  try {
    return best.adapter.parse(pages);
  } catch {
    // Fail safe (§12.2): a changed layout is an error, never partial data.
    throw unrecognised();
  }
}

export const pagesFromText = (text) => text.split('\f').map((page) => page.split('\n'));
