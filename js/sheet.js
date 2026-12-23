/* Turns the engine's borders into paths that can be drawn, printed or saved. */
// Curves pass midway between points, so the same line is drawn from either side.
export function trace(P, a, b, back, pen, start) {
  const n = (b - a) / 2, X = k => P[a + 2 * (back ? n - 1 - k : k)], Y = k => P[a + 2 * (back ? n - 1 - k : k) + 1];
  if (start) pen.moveTo(X(0), Y(0));
  if (n < 3) { for (let k = 1; k < n; k++) pen.lineTo(X(k), Y(k)); return; }
  pen.lineTo((X(0) + X(1)) / 2, (Y(0) + Y(1)) / 2);
  for (let k = 1; k < n - 1; k++) pen.quadraticCurveTo(X(k), Y(k), (X(k) + X(k + 1)) / 2, (Y(k) + Y(k + 1)) / 2);
  pen.lineTo(X(n - 1), Y(n - 1));
}
function loopTrace(P, a, b, back, pen) {
  const n = (b - a) / 2 - 1, X = k => P[a + 2 * (((back ? n - k : k) % n + n) % n)], Y = k => P[a + 2 * (((back ? n - k : k) % n + n) % n) + 1];
  pen.moveTo((X(0) + X(1)) / 2, (Y(0) + Y(1)) / 2);
  for (let k = 1; k <= n; k++) pen.quadraticCurveTo(X(k), Y(k), (X(k) + X(k + 1)) / 2, (Y(k) + Y(k + 1)) / 2);
}
export function arcTo(sheet, i, pen) { const { pts, off, knots } = sheet.arcs; if (knots[2 * i] < 0) loopTrace(pts, off[i], off[i + 1], false, pen); else trace(pts, off[i], off[i + 1], false, pen, true); }

export function regionArcs(sheet) {
  if (sheet._ra) return sheet._ra;
  const n = sheet.regions.col.length, list = Array.from({ length: n }, () => []), s = sheet.arcs.side;
  for (let i = 0; i < s.length / 2; i++) { if (s[2 * i] >= 0) list[s[2 * i]].push(i, 0); if (s[2 * i + 1] >= 0) list[s[2 * i + 1]].push(i, 1); }
  return sheet._ra = list;
}
export function regionTo(sheet, r, pen) {
  const L = regionArcs(sheet)[r], { pts, off, knots } = sheet.arcs, from = new Map();
  for (let i = 0; i < L.length; i += 2) { const a = L[i], back = L[i + 1]; if (knots[2 * a] < 0) { loopTrace(pts, off[a], off[a + 1], !!back, pen); continue; } const k = knots[2 * a + (back ? 1 : 0)]; if (!from.has(k)) from.set(k, []); from.get(k).push([a, back]); }
  for (const [k0, l0] of from) while (l0.length) { let k = k0, first = true; for (;;) { const l = from.get(k); if (!l || !l.length) break; const [a, back] = l.pop(); trace(pts, off[a], off[a + 1], !!back, pen, first); first = false; k = knots[2 * a + (back ? 0 : 1)]; if (k === k0) break; } if (pen.closePath) pen.closePath(); }
}
export const regionPath = (sheet, r) => { const c = sheet._rp || (sheet._rp = []); if (!c[r]) { c[r] = new Path2D(); regionTo(sheet, r, c[r]); } return c[r]; };

// Lines in three weights: where two colours differ a lot, the line is a contour; where they barely differ, it is a whisper.
export const WEIGHTS = [[0.24, 1.9], [0.11, 1.25], [0, 0.8]];
export function linePaths(sheet, floor = 0) {
  const k = 'l' + floor; if (sheet[k]) return sheet[k]; const out = WEIGHTS.map(() => new Path2D()), f = sheet.arcs.force;
  for (let i = 0; i < f.length; i++) { if (f[i] < floor) continue; arcTo(sheet, i, out[f[i] >= WEIGHTS[0][0] ? 0 : f[i] >= WEIGHTS[1][0] ? 1 : 2]); }
  return sheet[k] = out;
}
export const INKS = { blue: '#5b9bd1', grey: '#8d9299', black: '#1c1d20' };
export const NUM_INKS = { blue: '#3f7fb8', grey: '#8b9097', black: '#1c1d20' };

export function drawSheet(c, sheet, scale, o) { // c is already moved to the sheet's corner; scale = screen dots per sheet dot
  c.save(); c.scale(scale, scale);
  const px = 1 / scale, mm = sheet.mm;
  if (o.photo) { c.imageSmoothingQuality = 'high'; c.drawImage(o.photo, 0, 0, sheet.w, sheet.h); }
  if (o.white !== false && !o.photo) { c.fillStyle = '#fff'; c.fillRect(0, 0, sheet.w, sheet.h); }
  const fills = () => { c.lineWidth = o.cover || 0.8; c.lineJoin = 'round'; const n = sheet.regions.col.length, v = o.view, B = sheet.regions.box;
    for (let r = 0; r < n; r++) { if (v && (B[4 * r] > v[2] || B[4 * r + 2] < v[0] || B[4 * r + 1] > v[3] || B[4 * r + 3] < v[1])) continue; const f = o.fill(r); if (!f) continue; const p = regionPath(sheet, r); c.fillStyle = c.strokeStyle = f; c.fill(p, 'evenodd'); c.stroke(p); } };
  if (o.fill && !o.cover) fills();
  if (o.lines) { c.strokeStyle = o.ink || INKS.blue; c.lineCap = c.lineJoin = 'round'; linePaths(sheet, o.floor || 0).forEach((p, i) => { c.lineWidth = Math.max(px * (o.min || 0.55) * WEIGHTS[i][1], 0.13 * mm * WEIGHTS[i][1] * (o.weight || 1)); c.stroke(p); }); }
  if (o.fill && o.cover) fills(); // wet paint goes over the printed lines
  if (o.numbers) { c.fillStyle = o.numInk || NUM_INKS.blue; c.strokeStyle = o.numInk || NUM_INKS.blue; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; const v = o.view;
    for (const m of sheet.marks) { if (v && (m.x < v[0] - 30 || m.x > v[2] + 30 || m.y < v[1] - 30 || m.y > v[3] + 30)) continue; if (m.s * scale * (o.zoom || 1) < 5) continue; const k = sheet.regions.col[m.r]; if (o.numbers !== true && !o.numbers(m.r)) continue;
      if (m.to) { c.lineWidth = Math.max(px * 0.5 / (o.zoom || 1), 0.1 * mm); const dx = m.to[0] - m.x, dy = m.to[1] - m.y, d = Math.hypot(dx, dy); c.beginPath(); c.moveTo(m.x + dx / d * m.s * 0.62, m.y + dy / d * m.s * 0.62); c.lineTo(m.to[0], m.to[1]); c.stroke(); }
      c.font = `500 ${m.s}px "Anek Latin", sans-serif`; c.fillText(k + 1, m.x, m.y + m.s * 0.33); } }
  c.restore();
}

// the main contours, one SVG path per line, for little drawings of the sheet
export function contours(sheet, floor = 0.14, size = 100) {
  const k = size / Math.max(sheet.w, sheet.h), out = [], f = sheet.arcs.force;
  for (let i = 0; i < f.length; i++) {
    if (f[i] < floor || sheet.arcs.side[2 * i] < 0 || sheet.arcs.side[2 * i + 1] < 0) continue;
    const p = svgPen(1), q = { moveTo: (x, y) => p.moveTo(x * k, y * k), lineTo: (x, y) => p.lineTo(x * k, y * k), quadraticCurveTo: (a, b, x, y) => p.quadraticCurveTo(a * k, b * k, x * k, y * k) };
    arcTo(sheet, i, q); out.push(p.d);
  }
  return out;
}

// a pen that writes text, for SVG and PDF
export function svgPen(f = 2) { let s = ''; const n = v => +v.toFixed(f); return { moveTo(x, y) { s += `M${n(x)} ${n(y)}`; }, lineTo(x, y) { s += `L${n(x)} ${n(y)}`; }, quadraticCurveTo(a, b, x, y) { s += `Q${n(a)} ${n(b)} ${n(x)} ${n(y)}`; }, closePath() { s += 'Z'; }, get d() { return s; } }; }
export function toSVG(sheet, o) {
  const W = sheet.w, H = sheet.h, mm = sheet.mm, line = WEIGHTS.map(() => svgPen());
  const f = sheet.arcs.force; for (let i = 0; i < f.length; i++) { if (f[i] < (o.floor || 0)) continue; arcTo(sheet, i, line[f[i] >= WEIGHTS[0][0] ? 0 : f[i] >= WEIGHTS[1][0] ? 1 : 2]); }
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${(W / mm).toFixed(1)}mm" height="${(H / mm).toFixed(1)}mm" viewBox="0 0 ${W} ${H}">`;
  if (o.fill) for (let r = 0; r < sheet.regions.col.length; r++) { const p = svgPen(); regionTo(sheet, r, p); const c = sheet.pal[sheet.regions.col[r]].hex; s += `<path fill="${c}" stroke="${c}" stroke-width=".8" fill-rule="evenodd" d="${p.d}"/>`; }
  if (o.lines) s += `<g fill="none" stroke="${o.ink}" stroke-linecap="round" stroke-linejoin="round">` + line.map((p, i) => `<path stroke-width="${(0.13 * mm * WEIGHTS[i][1]).toFixed(2)}" d="${p.d}"/>`).join('') + '</g>';
  if (o.numbers) s += `<g fill="${o.numInk}" font-family="Helvetica,Arial,sans-serif" text-anchor="middle">` + sheet.marks.map(m => (m.to ? `<path stroke="${o.numInk}" stroke-width="${(0.1 * mm).toFixed(2)}" d="M${m.x.toFixed(1)} ${m.y.toFixed(1)}L${m.to[0]} ${m.to[1]}"/>` : '') + `<text x="${m.x.toFixed(1)}" y="${(m.y + m.s * 0.33).toFixed(1)}" font-size="${m.s.toFixed(1)}">${sheet.regions.col[m.r] + 1}</text>`).join('') + '</g>';
  return s + '</svg>';
}
