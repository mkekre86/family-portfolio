// PDF text extraction with pdf.js, in memory only. The PDF and password never touch disk.
import path from 'node:path';
import { createRequire } from 'node:module';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

// Glyph metrics and character maps that statements may rely on, shipped inside pdfjs-dist.
const PDFJS_ROOT = path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));

export const MAX_PAGES = 300;
const SAME_LINE_TOLERANCE = 2;

export class ExtractError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** Turns positioned text fragments into reading-order lines. */
function toLines(items) {
  const fragments = items.filter((i) => i.str.trim()).map((i) => ({ x: i.transform[4], y: i.transform[5], str: i.str }));
  fragments.sort((a, b) => b.y - a.y || a.x - b.x);
  const rows = [];
  for (const f of fragments) {
    const row = rows.at(-1);
    if (row && Math.abs(row.y - f.y) <= SAME_LINE_TOLERANCE) row.parts.push(f);
    else rows.push({ y: f.y, parts: [f] });
  }
  return rows.map((r) => r.parts.sort((a, b) => a.x - b.x).map((p) => p.str.trim()).join(' ').replace(/\s+/g, ' '));
}

/** Returns pages as arrays of text lines. */
export async function extractPages(buffer, password) {
  let doc;
  try {
    doc = await getDocument({
      data: new Uint8Array(buffer), password: password ?? '', isEvalSupported: false,
      disableFontFace: true, useSystemFonts: false, verbosity: 0,
      standardFontDataUrl: `${PDFJS_ROOT}/standard_fonts/`, cMapUrl: `${PDFJS_ROOT}/cmaps/`, cMapPacked: true,
    }).promise;
  } catch (err) {
    if (err.name === 'PasswordException') throw new ExtractError('BAD_PASSWORD', 'Incorrect password');
    throw new ExtractError('BAD_PDF', 'This PDF could not be read');
  }
  try {
    if (doc.numPages > MAX_PAGES) throw new ExtractError('TOO_MANY_PAGES', `The PDF has more than ${MAX_PAGES} pages`);
    const pages = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      pages.push(toLines(content.items));
      page.cleanup();
    }
    return pages;
  } finally {
    await doc.destroy();
  }
}
