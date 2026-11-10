// Runs extraction and parsing off the main thread, so the 60-second limit can stop even a stuck adapter.
import { parentPort, workerData } from 'node:worker_threads';
import { ExtractError, extractPages } from './extract.js';
import { parseStatement, UnrecognisedFormat } from './parse.js';

try {
  if (workerData.simulateHang) for (;;); // Test-only: stands in for an adapter stuck in a loop.
  const pages = await extractPages(workerData.buffer, workerData.password);
  parentPort.postMessage({ statement: parseStatement(pages) });
} catch (err) {
  const known = err instanceof ExtractError || err instanceof UnrecognisedFormat;
  parentPort.postMessage({
    error: known ? { code: err.code ?? 'UNRECOGNISED_FORMAT', message: err.message } : { code: 'BAD_PDF', message: 'This PDF could not be read' },
  });
}
