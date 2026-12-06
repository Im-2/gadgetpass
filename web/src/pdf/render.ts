// Draws the agreement with jsPDF (loaded only when a PDF is made). Uncompressed on purpose, so the text in the file can be
// read back and checked on the verify page. Built-in Helvetica, plain ASCII. Two passes: lay the operations out on pages,
// then draw. Layout never measures text, so the drawn strings are exactly the ones in `strings(ops)`.
import { buildAgreement, bulletLine, keywordsFor, type AgreementData, type Style } from './agreement.ts';
import { encodeTerms } from '../terms/terms.ts';
import qrcode from 'qrcode-generator';

type RGB = [number, number, number];
const M = 18;
const PAGE_W = 210;
const PAGE_H = 297;
const LABEL_W = 46; // width of the label column
const INK: RGB = [17, 17, 17];
const GREY: RGB = [107, 107, 107];
const CARD: RGB = [243, 243, 243];
const RULE: RGB = [221, 221, 221];

const STY: Record<Style, { bold: boolean; size: number; lead: number; color: RGB; before: number }> = {
  brand: { bold: true, size: 9, lead: 5, color: INK, before: 0 },
  title: { bold: true, size: 24, lead: 11, color: INK, before: 3 },
  sub: { bold: false, size: 13, lead: 7, color: GREY, before: 1 },
  h2: { bold: true, size: 9.5, lead: 5, color: INK, before: 3 },
  body: { bold: false, size: 9.5, lead: 4.8, color: INK, before: 0 },
  small: { bold: false, size: 8.5, lead: 4.4, color: GREY, before: 0 },
  mono: { bold: false, size: 7.5, lead: 4.2, color: INK, before: 0 },
  foot: { bold: false, size: 8, lead: 4, color: GREY, before: 0 },
};

type Cmd =
  | { t: 'text'; page: number; x: number; y: number; s: string; style: Style }
  | { t: 'rule'; page: number; y: number }
  | { t: 'rect'; page: number; x: number; y: number; w: number; h: number }
  | { t: 'qr'; page: number; x: number; y: number; size: number; url: string };

export async function renderAgreement(d: AgreementData): Promise<Blob> {
  const ops = buildAgreement(d);
  const cmds: Cmd[] = [];
  let page = 1;
  let y = M;
  let inBox: { idx: number; top: number; page: number } | null = null;
  const x0 = () => M + (inBox ? 4 : 0);
  const room = (mm: number) => { if (y + mm > PAGE_H - M - 10) { page++; y = M; } };

  for (const [oi, o] of ops.entries()) {
    if (o.k === 'text') {
      const st = STY[o.style];
      if (o.style === 'foot') { cmds.push({ t: 'text', page, x: M, y: PAGE_H - M + 4, s: o.s, style: 'foot' }); continue; }
      room(st.before + st.lead);
      y += st.before + st.lead;
      cmds.push({ t: 'text', page, x: x0(), y, s: o.s, style: o.style });
    } else if (o.k === 'section') {
      room(ops[oi + 1]?.k === 'box' ? 100 : 18);
      y += 8;
      cmds.push({ t: 'rule', page, y: y - 4.5 });
      y += 1;
      cmds.push({ t: 'text', page, x: M, y, s: o.s, style: 'h2' });
      y += 0.5;
    } else if (o.k === 'kv') {
      room(o.lines.length * 4.6 + 1.2);
      y += 4.8;
      cmds.push({ t: 'text', page, x: x0(), y, s: o.label, style: 'small' });
      o.lines.forEach((l, i) => {
        if (i) y += 4.4;
        cmds.push({ t: 'text', page, x: x0() + LABEL_W, y, s: l, style: /^(0x)?[0-9a-f]{16,}$/i.test(l) ? 'mono' : 'body' });
      });
      y += 0.6;
    } else if (o.k === 'bullet') {
      room(o.lines.length * 4.7);
      o.lines.forEach((l, i) => { y += 4.7; cmds.push({ t: 'text', page, x: x0() + 1.5, y, s: bulletLine(o.mark ?? '-', i, l), style: 'body' }); });
    } else if (o.k === 'gap') {
      y += o.mm;
    } else if (o.k === 'box') {
      if (o.on) {
        room(88);
        y += 2;
        cmds.push({ t: 'rect', page, x: M, y, w: PAGE_W - 2 * M, h: 0 });
        inBox = { idx: cmds.length - 1, top: y, page };
        y += 2;
      } else if (inBox) {
        const r = cmds[inBox.idx] as Extract<Cmd, { t: 'rect' }>;
        r.h = y - inBox.top + 5;
        y += 6;
        inBox = null;
      }
    } else if (o.k === 'qr') {
      const top = inBox ? inBox.top + 5 : y;
      cmds.push({ t: 'qr', page, x: PAGE_W - M - 4 - 40, y: top, size: 40, url: o.url });
    }
  }

  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: false });
  doc.setProperties({ title: `GadgetPass agreement - pass ${d.passId}`, subject: 'Record of agreed terms', author: 'GadgetPass', creator: 'GadgetPass', keywords: keywordsFor(d, await encodeTerms(d.terms)) });
  for (let p = 2; p <= page; p++) doc.addPage();
  for (const c of cmds) {
    doc.setPage(c.page);
    if (c.t === 'rect') { doc.setFillColor(...CARD); doc.roundedRect(c.x, c.y, c.w, c.h, 3, 3, 'F'); }
    else if (c.t === 'rule') { doc.setDrawColor(...RULE); doc.setLineWidth(0.25); doc.line(M, c.y, PAGE_W - M, c.y); }
    else if (c.t === 'qr') {
      const qr = qrcode(0, 'L'); qr.addData(c.url, 'Byte'); qr.make();
      const n = qr.getModuleCount(); const cell = c.size / n;
      doc.setFillColor(255, 255, 255); doc.rect(c.x - 2, c.y - 2, c.size + 4, c.size + 4, 'F');
      doc.setFillColor(...INK);
      for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) if (qr.isDark(r, q)) doc.rect(c.x + q * cell, c.y + r * cell, cell + 0.03, cell + 0.03, 'F');
    } else {
      const st = STY[c.style];
      doc.setFont('helvetica', st.bold ? 'bold' : 'normal'); doc.setFontSize(st.size); doc.setTextColor(...st.color);
      doc.text(c.s, c.x, c.y);
    }
  }
  return doc.output('blob');
}
