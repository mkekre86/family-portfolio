// Builders for SYNTHETIC statements: made-up names, PAN-like strings and folios only.
import PDFDocument from 'pdfkit';
import { pagesFromText, parseStatement } from '../../server/import/parse.js';
import { stageStatement } from '../../server/import/pipeline.js';
import { sha256 } from '../../server/import/common.js';

export const SELF = { name: 'ASHA VERMA', pan: 'ABCDE1234F' };
export const SPOUSE = { name: 'RAVI VERMA', pan: 'PQRSX5678K' };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const longDate = (iso) => `${iso.slice(8, 10)}-${MONTHS[Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}`;
const n = (v, d = 3) => {
  const s = Math.abs(v).toFixed(d);
  return v < 0 ? `(${s})` : s;
};

/** schemes: [{code,name,isin,opening,units,nav,value,txns:[[iso,desc,amount,units,price,balance]]}] */
export function detailedText({ date = '2026-10-31', from = '2026-10-01', folios }) {
  const lines = ['Consolidated Account Statement', `${longDate(from)} To ${longDate(date)}`];
  for (const f of folios) {
    lines.push(f.amc ?? 'Demo Mutual Fund', `Folio No: ${f.folio} PAN: ${f.guardian ? '' : f.holder.pan}`, f.holder.name);
    for (const j of f.joint ?? []) lines.push(`Joint Holder: ${j.name} PAN: ${j.pan}`);
    if (f.guardian) lines.push(`Guardian: ${f.guardian.name} PAN: ${f.guardian.pan}`);
    for (const s of f.schemes) {
      const value = s.value ?? s.units * s.nav;
      lines.push(`${s.code ?? 'X1'}-${s.name} - ISIN: ${s.isin}`, `Opening Unit Balance: ${n(s.opening ?? s.units)}`);
      for (const t of s.txns ?? []) lines.push(`${longDate(t[0])} ${t[1]} ${n(t[2], 2)} ${n(t[3])} ${n(t[4], 4)} ${n(t[5])}`);
      lines.push(`Closing Unit Balance: ${n(s.units)} NAV on ${longDate(date)}: INR ${n(s.nav, 4)} Valuation on ${longDate(date)}: INR ${n(value, 2)}`);
    }
  }
  return lines.join('\n');
}

export function summaryText({ date = '2026-10-31', investor = SELF, folios }) {
  const lines = ['Consolidated Account Summary', `As on ${longDate(date)}`, `Investor Name: ${investor.name} PAN: ${investor.pan}`];
  for (const f of folios) {
    lines.push(f.amc ?? 'Demo Mutual Fund');
    for (const s of f.schemes) lines.push(`${f.folio} ${s.code ?? 'X1'}-${s.name} - ISIN: ${s.isin} ${n(1000, 2)} ${n(s.units)} ${longDate(date)} ${n(s.nav, 4)} ${n(s.value ?? s.units * s.nav, 2)} CAMS`);
  }
  return lines.join('\n');
}

export function importText(app, text, fileName = 'statement.pdf') {
  return stageStatement(app.ctx, { statement: parseStatement(pagesFromText(text)), fileName, sha: sha256(text) });
}

export function pdfFromText(text, { password, linesPerPage = 45 } = {}) {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ userPassword: password, ownerPassword: password ? 'owner' : undefined, pdfVersion: '1.7', size: 'A3', margin: 20 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.font('Helvetica').fontSize(7);
    text.split('\n').forEach((line, i) => {
      if (i && i % linesPerPage === 0) doc.addPage();
      doc.text(line, 20, 20 + (i % linesPerPage) * 12, { lineBreak: false });
    });
    doc.end();
  });
}

export const items = (app, batchId, type) => app.db.prepare('SELECT * FROM import_review_item WHERE batch_id = ? AND item_type = ?').all(batchId, type);
