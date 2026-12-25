/* Writes a PDF with real curves at real size, so a print measures what it says. */
import { arcTo, regionTo, WEIGHTS } from './sheet.js'; import { linePen } from './stencil.js';
const n = v => (Math.round(v * 100) / 100).toString(), PT = 72 / 25.4;
const rgb = h => { const v = parseInt(h.slice(1), 16); return `${n((v >> 16) / 255)} ${n(((v >> 8) & 255) / 255)} ${n((v & 255) / 255)}`; };
const esc = s => s.replace(/’/g, '\\222').replace(/[^\x20-\x7e]/g, '').replace(/([()])/g, '\\$1').replace(/\\\\222/g, '\\222');
class Pen { // y is flipped by the page transform, quadratics become cubics
  constructor() { this.s = []; this.x = this.y = 0; }
  moveTo(x, y) { this.s.push(`${n(x)} ${n(y)} m`); this.x = x; this.y = y; } lineTo(x, y) { this.s.push(`${n(x)} ${n(y)} l`); this.x = x; this.y = y; }
  quadraticCurveTo(a, b, x, y) { this.s.push(`${n(this.x + 2 / 3 * (a - this.x))} ${n(this.y + 2 / 3 * (b - this.y))} ${n(x + 2 / 3 * (a - x))} ${n(y + 2 / 3 * (b - y))} ${n(x)} ${n(y)} c`); this.x = x; this.y = y; }
  closePath() { this.s.push('h'); }
}
// upright or sideways, whichever needs fewer pages
export function layout(W, H, [a, b]) {
  const go = (pw, ph) => { const uw = pw - 20, uh = ph - 20, one = W <= uw + 0.5 && H <= uh + 0.5; return { pw, ph, one, cols: one ? 1 : Math.max(1, Math.ceil((W - 10.5) / (uw - 10))), rows: one ? 1 : Math.max(1, Math.ceil((H - 10.5) / (uh - 10))) }; };
  const p = go(a, b), l = go(b, a), n = q => q.cols * q.rows; return n(l) < n(p) || (n(l) === n(p) && W > H) ? l : p;
}
const digits = s => s.length * 0.556;
export async function makePDF(sheet, o) { // o: page [w,h] mm, ink, numInk, numbers, mirror, grid, floor, key [{hex,num,text}], title, colour
  const mm = 1 / sheet.mm, W = sheet.w * mm, H = sheet.h * mm, M = 10, lap = 10, { pw, ph, cols, rows, one } = layout(W, H, o.page), uw = pw - 2 * M, uh = ph - 2 * M;
  // the drawing itself, once, in sheet units
  const L = WEIGHTS.map(() => new Pen()), f = o.runs ? [] : sheet.arcs.force; for (let i = 0; i < f.length; i++) { if (f[i] < (o.floor || 0)) continue; arcTo(sheet, i, L[f[i] >= WEIGHTS[0][0] ? 0 : f[i] >= WEIGHTS[1][0] ? 1 : 2]); }
  let art = `1 J 1 j ${rgb(o.ink)} RG\n`; if (o.runs) for (const small of [false, true]) { const p = new Pen(); for (const r of o.runs) if (!!r.small === small) linePen(r.p, p, sheet.x, sheet.y); if (p.s.length) art += `${n(o.thick * sheet.mm * (small ? o.thin : 1))} w\n${p.s.join('\n')}\nS\n`; }
  else art += L.map((p, i) => p.s.length ? `${n(0.14 * sheet.mm * WEIGHTS[i][1])} w\n${p.s.join('\n')}\nS\n` : '').join('');
  if (o.grid) { const g = Math.max(W, H) / 8 * sheet.mm; art += `${n(0.1 * sheet.mm)} w [${n(sheet.mm)} ${n(sheet.mm)}] 0 d 0.6 0.6 0.6 RG\n`; for (let x = g; x < sheet.w - 1; x += g) art += `${n(x)} 0 m ${n(x)} ${sheet.h} l S\n`; for (let y = g; y < sheet.h - 1; y += g) art += `0 ${n(y)} m ${sheet.w} ${n(y)} l S\n`; art += '[] 0 d\n'; }
  if (o.numbers) { art += `${rgb(o.numInk)} rg ${rgb(o.numInk)} RG ${n(0.1 * sheet.mm)} w\n`; for (const m of sheet.marks) { const t = String(sheet.regions.col[m.r] + 1); if (m.to) { const dx = m.to[0] - m.x, dy = m.to[1] - m.y, d = Math.hypot(dx, dy); art += `${n(m.x + dx / d * m.s * 0.62)} ${n(m.y + dy / d * m.s * 0.62)} m ${n(m.to[0])} ${n(m.to[1])} l S\n`; } art += `BT /F1 ${n(m.s)} Tf ${o.mirror ? -1 : 1} 0 0 -1 ${n(m.x - (o.mirror ? -1 : 1) * digits(t) * m.s / 2)} ${n(m.y + m.s * 0.35)} Tm (${t}) Tj ET\n`; } }
  const objs = [], add = s => { objs.push(s); return objs.length; }, enc = new TextEncoder();
  const pack = async (s, extra = '') => { const raw = enc.encode(s); if (typeof CompressionStream === 'undefined') return { d: `<<${extra}/Length ${raw.length}>>`, b: raw }; const b = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()); return { d: `<<${extra}/Filter/FlateDecode/Length ${b.length}>>`, b }; };
  const font = add('<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>'), bold = add('<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>');
  const formOf = async s => add(await pack(s, `/Type/XObject/Subtype/Form/BBox[-20 -20 ${sheet.w + 20} ${sheet.h + 20}]/Resources<</Font<</F1 ${font} 0 R>>>>`));
  const form = await formOf(art); let paint = 0; if (o.colour) { let s = '1 j\n'; for (let r = 0; r < sheet.regions.col.length; r++) { const p = new Pen(); regionTo(sheet, r, p); const c = rgb(sheet.pal[sheet.regions.col[r]].hex); s += `${c} rg ${c} RG 0.8 w\n${p.s.join('\n')}\nB*\n`; } paint = await formOf(s); }
  const pages = [], root = objs.push(null), page = async (w, h, s) => { const c = add(await pack(s)); pages.push(add(`<</Type/Page/Parent ${root} 0 R/MediaBox[0 0 ${n(w * PT)} ${n(h * PT)}]/Resources<</Font<</F1 ${font} 0 R/F2 ${bold} 0 R>>/XObject<</A ${form} 0 R${paint ? `/B ${paint} 0 R` : ''}>>>>/Contents ${c} 0 R>>`)); };
  const put = (name, k, x, y, flip) => `q ${n(flip ? -k * PT : k * PT)} 0 0 ${n(-k * PT)} ${n((x + (flip ? sheet.w * k : 0)) * PT)} ${n(y * PT)} cm /${name} Do Q\n`; // x,y = where the drawing's top left lands, mm from bottom left
  const txt = (s, x, y, size, f = 'F1', c = '0.2 0.3 0.4') => `BT ${c} rg /${f} ${n(size)} Tf ${n(x * PT)} ${n(y * PT)} Td (${esc(s)}) Tj ET\n`;
  if (one) await page(pw, ph, put('A', mm, (pw - W) / 2, ph - (ph - H) / 2, o.mirror));
  else for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { // tiles overlap by 1 cm; ticks show where the next page lies
    const ox = c * (uw - lap), oy = r * (uh - lap), cw = Math.min(uw, W - ox), ch = Math.min(uh, H - oy); let s = `q ${n(M * PT)} ${n((ph - M - ch) * PT)} ${n(cw * PT)} ${n(ch * PT)} re W n\n${put('A', mm, M - ox, ph - M + oy, o.mirror)}Q\n0.5 w 0.55 0.6 0.66 RG\n`;
    const tick = (x1, y1, x2, y2) => `${n(x1 * PT)} ${n(y1 * PT)} m ${n(x2 * PT)} ${n(y2 * PT)} l S\n`, right = M + uw - lap, low = ph - M - uh + lap; if (c < cols - 1) s += tick(right, ph - M + 1, right, ph - M + 5) + tick(right, ph - M - ch - 1, right, ph - M - ch - 5); if (r < rows - 1) s += tick(M - 1, low, M - 5, low) + tick(M + cw + 1, low, M + cw + 5, low);
    await page(pw, ph, s + txt(`${String.fromCharCode(65 + r)}${c + 1}  of ${rows} x ${cols}. Lay the next page on the ticks.`, M, 4, 7)); }
  if (o.key) { const [kw, kh] = o.page, per = Math.ceil(o.key.length / 2) > 14 ? 3 : 2, cwid = (kw - 2 * M) / per, rh = 14; let s = txt(o.title || 'Paint key', M, kh - M - 7, 18, 'F2'), top = kh - M - 18; const max = Math.floor((top - M - (paint ? 95 : 0)) / rh), rows2 = Math.max(1, Math.min(max, Math.ceil(o.key.length / per)));
    const lay = Math.ceil(o.key.length / rows2) > per ? Math.ceil(o.key.length / per) : rows2; o.key.forEach((k, i) => { const x = M + ((i / lay) | 0) * cwid, y = top - (i % lay) * rh; s += `${rgb(k.hex)} rg 0.6 0.65 0.7 RG 0.4 w ${n(x * PT)} ${n((y - 10) * PT)} ${n(11 * PT)} ${n(11 * PT)} re B\n` + txt(String(k.num), x + 13, y - 3.2, 12, 'F2'); k.lines.slice(0, 3).forEach((t, j) => { s += txt(t, x + 20, y - 2.2 - j * 3.4, 7.5); }); });
    if (paint) { const y = top - lay * rh - 4, k = Math.min((kw - 2 * M) / sheet.w, (y - M) / sheet.h); if (k * sheet.w > 25) s += put('B', k, M, y, false); } await page(kw, kh, s); }
  objs[root - 1] = `<</Type/Pages/Kids[${pages.map(p => p + ' 0 R').join(' ')}]/Count ${pages.length}>>`; const cat = add(`<</Type/Catalog/Pages ${root} 0 R/ViewerPreferences<</PrintScaling/None>>>>`);
  const out = [], pos = []; let len = 0; const w = b => { b = typeof b === 'string' ? enc.encode(b) : b; out.push(b); len += b.length; }; w('%PDF-1.5\n%\u00e2\u00e3\n');
  objs.forEach((x, i) => { pos.push(len); w(`${i + 1} 0 obj\n`); if (typeof x === 'string') w(x); else { w(x.d + '\nstream\n'); w(x.b); w('\nendstream'); } w('\nendobj\n'); }); const at = len; w(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${pos.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${objs.length + 1}/Root ${cat} 0 R>>\nstartxref\n${at}\n%%EOF`);
  return { blob: new Blob(out, { type: 'application/pdf' }), pages: pages.length, tiles: rows * cols, cols, rows };
}
