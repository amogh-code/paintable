/* Picture in, clean lines out. Finds the people, draws them, then draws each head again from close up. Nothing is uploaded. */
import { faceIn, tasks } from './faces.js';
import { svgPen } from './sheet.js'; import { linePen } from './pen.js';
const here = p => new URL('../vendor/line/' + p, import.meta.url).href;
/* big files are fetched once and kept on this device */
async function keep(name, on) {
  const u = here(name); let c = null; try { c = await caches.open('paintable-pencils-1'); const r = await c.match(u); if (r) return r.arrayBuffer(); } catch {}
  const r = await fetch(u); if (!r.ok) throw new Error('fetch ' + name); const total = SIZE[name] || 0, rd = r.body.getReader(), bits = []; let n = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; bits.push(value); n += value.length; on && on(name, Math.min(1, n / total)); }
  const b = new Blob(bits); try { c && await c.put(u, new Response(b, { headers: { 'content-type': 'application/octet-stream' } })); } catch {} return b.arrayBuffer();
}
const SIZE = { 'pencil.onnx': 8602686, 'people.tflite': 16371837, 'find.tflite': 7254339, 'thing.onnx': 4574861 };
let W = null, n = 0; const wait = new Map();
const ask = (m, pass = []) => new Promise((ok, no) => { const id = ++n; wait.set(id, [ok, no]); W.postMessage({ ...m, id }, pass); });
let ready = null, tools = {};
function load(say) {
  return ready || (ready = (async () => {
    const got = {}, big = ['pencil.onnx', 'people.tflite', 'find.tflite'], all = big.reduce((a, b) => a + SIZE[b], 0), on = (k, v) => { got[k] = v; say(`Fetching the pencils, first time only: ${Math.round(100 * big.reduce((a, b) => a + SIZE[b] * (got[b] || 0), 0) / all)}%`); };
    const [pencil, people, find] = await Promise.all(big.map(b => keep(b, on))); say('Sharpening the pencils');
    W = new Worker(new URL('stencil-worker.js', import.meta.url), { type: 'module' }); W.onmessage = e => { const m = e.data, w = wait.get(m.id); wait.delete(m.id); if (w) m.error ? w[0 + 1](new Error(m.error)) : w[0](m); }; W.onerror = e => { for (const w of wait.values()) w[1](new Error(e.message || 'worker')); wait.clear(); };
    const [{ ImageSegmenter, ObjectDetector }, files] = await tasks(), base = b => ({ modelAssetBuffer: new Uint8Array(b), delegate: 'CPU' });
    [tools.seg, tools.find] = await Promise.all([ImageSegmenter.createFromOptions(files, { baseOptions: base(people), runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false }), ObjectDetector.createFromOptions(files, { baseOptions: base(find), runningMode: 'IMAGE', scoreThreshold: 0.22, categoryAllowlist: ['person'] })]);
    const r = await ask({ do: 'start', model: pencil, slow: new URLSearchParams(location.search).has('slow') }, [pencil]); tools.gpu = r.gpu; return true;
  })().catch(e => { ready = null; throw e; }));
}
const box = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; };
const rest = () => new Promise(r => setTimeout(r));

/* the main thing in a part of the picture, 0..255 */
async function standsOut(c, x, y, w, h) { const [, g] = box(320, 320); g.imageSmoothingQuality = 'high'; g.drawImage(c, x, y, w, h, 0, 0, 320, 320); const px = g.getImageData(0, 0, 320, 320).data, model = tools.thing ? null : await keep('thing.onnx'); tools.thing = true; return (await ask({ do: 'main', rgba: px, model, W: w, H: h }, model ? [px.buffer, model] : [px.buffer])).map; }

/* what every spot is: 0 nothing, 1 hair, 2 skin, 3 face, 4 clothes, 5 things worn */
function whatIsWhat(work, w, h, found, whole) {
  const none = new Float32Array(w * h).fill(1), cls = new Uint8Array(w * h);
  const pass = (x0, y0, x1, y1) => { const k = Math.min(1, 512 / Math.max(x1 - x0, y1 - y0)), [c, g] = box(Math.max(8, Math.round((x1 - x0) * k)), Math.max(8, Math.round((y1 - y0) * k))); g.imageSmoothingQuality = 'high'; g.drawImage(work, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
    const r = tools.seg.segment(c), M = r.confidenceMasks.map(m => m.getAsFloat32Array()), mw = r.confidenceMasks[0].width, mh = r.confidenceMasks[0].height, v = new Float32Array(6);
    for (let y = y0; y < y1; y++) { const b = Math.max(0, Math.min(mh - 1.001, (y - y0 + 0.5) * mh / (y1 - y0) - 0.5)), j = b | 0, fb = b - j; for (let x = x0; x < x1; x++) { const a = Math.max(0, Math.min(mw - 1.001, (x - x0 + 0.5) * mw / (x1 - x0) - 0.5)), i = a | 0, fa = a - i, o = j * mw + i, at = m => (m[o] * (1 - fa) + m[o + 1] * fa) * (1 - fb) + (m[o + mw] * (1 - fa) + m[o + mw + 1] * fa) * fb, p = y * w + x, z = at(M[0]); if (z >= none[p]) continue; none[p] = z; let best = 0, bv = z; if (z < 0.5) for (let c2 = 1; c2 < 6; c2++) { v[c2] = at(M[c2]); if (v[c2] > bv) { bv = v[c2]; best = c2; } } cls[p] = best; } }
    r.close(); };
  if (whole || found.some(b => b.height > h * 0.45)) pass(0, 0, w, h);
  for (const b of found) { const p = Math.round(0.14 * Math.max(b.width, b.height)); pass(Math.max(0, Math.round(b.originX - p)), Math.max(0, Math.round(b.originY - p)), Math.min(w, Math.round(b.originX + b.width + p)), Math.min(h, Math.round(b.originY + b.height + p))); }
  return cls;
}
function closeUp(c, D) { // hair, neck, face and worn things of one head, 0..255
  const r = tools.seg.segment(c), M = r.confidenceMasks, w = M[0].width, h = M[0].height, up = k => { const m = M[k].getAsFloat32Array(), o = new Uint8Array(D * D); for (let y = 0; y < D; y++) { const b = Math.max(0, Math.min(h - 1.001, (y + 0.5) * h / D - 0.5)), j = b | 0, fb = b - j; for (let x = 0; x < D; x++) { const a = Math.max(0, Math.min(w - 1.001, (x + 0.5) * w / D - 0.5)), i = a | 0, fa = a - i, q = j * w + i; o[y * D + x] = 255 * ((m[q] * (1 - fa) + m[q + 1] * fa) * (1 - fb) + (m[q + w] * (1 - fa) + m[q + w + 1] * fa) * fb); } } return o; };
  const o = { hair: up(1), neck: up(2), skin: up(3), worn: up(5) }; r.close(); return o;
}
/* a hat sits right on the face, with hardly any hair between; a shirt behind the head does not */
function onTop(face, hat, w) { const top = new Map(), low = new Map(); let a = 1e9, b = 0, c = 1e9, d = 0; for (const j of face) { const x = j % w, y = (j / w) | 0; if (!(top.get(x) <= y)) top.set(x, y); if (x < a) a = x; if (x > b) b = x; if (y < c) c = y; if (y > d) d = y; } for (const j of hat) { const x = j % w, y = (j / w) | 0; if (y <= (top.get(x) ?? -1) && !(low.get(x) >= y)) low.set(x, y); }
  const gaps = []; for (let x = Math.round(a + (b - a) * 0.2); x <= a + (b - a) * 0.8; x++) if (top.has(x)) gaps.push(low.has(x) ? top.get(x) - low.get(x) : 1e9); gaps.sort((p, q) => p - q); return gaps.length > 0 && gaps[gaps.length >> 1] < (d - c) * 0.14; }
function headsIn(cls, w, h) { // islands of hair and face, with the hat or turban on top
  const s = 4, W2 = Math.ceil(w / s), H2 = Math.ceil(h / s), g = new Uint8Array(W2 * H2), id = new Int16Array(W2 * H2), all = []; for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) { const c = cls[Math.min(h - 1, y * s + 1) * w + Math.min(w - 1, x * s + 1)]; g[y * W2 + x] = c === 1 || c === 3 || c === 5 ? c : 0; }
  const next = j => { const x = j % W2, r = []; if (x) r.push(j - 1); if (x < W2 - 1) r.push(j + 1); if (j >= W2) r.push(j - W2); if (j < W2 * (H2 - 1)) r.push(j + W2); return r; }, bound = o => { let a = W2, b = 0, c = H2, d = 0; for (const j of o) { const x = j % W2, y = (j / W2) | 0; if (x < a) a = x; if (x > b) b = x; if (y < c) c = y; if (y > d) d = y; } return [a, c, b + 1, d + 1]; };
  for (let i = 0; i < g.length; i++) { if ((g[i] !== 1 && g[i] !== 3) || id[i]) continue; const n = all.length + 1, px = [i]; id[i] = n; let f = 0; for (let k = 0; k < px.length; k++) { if (g[px[k]] === 3) f++; for (const q of next(px[k])) if ((g[q] === 1 || g[q] === 3) && !id[q]) { id[q] = n; px.push(q); } } all.push({ px, f }); }
  const out = []; for (const o of all) { if (o.px.length * s * s < w * h * 0.0003) continue; const B = bound(o.px), bw = B[2] - B[0], bh = B[3] - B[1], hat = [], seen = new Set(), st = []; for (const j of o.px) for (const q of next(j)) if (g[q] === 5 && !seen.has(q)) { seen.add(q); st.push(q); }
    while (st.length) { const j = st.pop(), x = j % W2, y = (j / W2) | 0; if (x < B[0] - bw * 0.7 || x > B[2] + bw * 0.7 || y < B[1] - bh * 1.1 || y > B[1] + bh * 0.8) continue; hat.push(j); for (const q of next(j)) if (g[q] === 5 && !seen.has(q)) { seen.add(q); st.push(q); } }
    const Z = hat.length > o.px.length * 0.12 && o.f && onTop(o.px.filter(j => g[j] === 3), hat, W2) ? bound(o.px.concat(hat)) : B; out.push({ box: [Z[0] * s, Z[1] * s, (Z[2] - Z[0]) * s, (Z[3] - Z[1]) * s], n: o.px.length, face: o.f / o.px.length }); }
  return out.sort((a, b) => b.n - a.n).slice(0, 8);
}
/* hands and feet: the ends of every bare arm and leg, as squares [x, y, side] */
function endsOf(cls, w, h, heads, least, most) { // least: a closer look than this only shows blur
  const s = 4, W2 = Math.ceil(w / s), H2 = Math.ceil(h / s), U = Math.max(w, h) / 1400, g = new Uint8Array(W2 * H2), out = []; for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) { const c = cls[Math.min(h - 1, y * s + 1) * w + Math.min(w - 1, x * s + 1)]; g[y * W2 + x] = c === 2 ? 1 : c === 1 || c === 3 ? 3 : 0; }
  for (let i = 0; i < g.length; i++) { if (g[i] !== 1) continue; const px = [i]; let rim = 0, head = 0; g[i] = 2; for (let k = 0; k < px.length; k++) { const j = px[k], x = j % W2; for (const q of [x ? j - 1 : -1, x < W2 - 1 ? j + 1 : -1, j - W2, j + W2]) if (q >= 0 && q < g.length) { if (g[q] === 1) { g[q] = 2; px.push(q); } else if (g[q] !== 2) { rim++; if (g[q] === 3) head++; } } } if (px.length * s * s < 500 * U * U || head > rim * 0.22) continue; // a neck
    let mx = 0, my = 0, a = 0, b = 0, c = 0; for (const j of px) { mx += j % W2; my += (j / W2) | 0; } mx /= px.length; my /= px.length; for (const j of px) { const x = j % W2 - mx, y = ((j / W2) | 0) - my; a += x * x; b += x * y; c += y * y; }
    const t = Math.atan2(2 * b, a - c) / 2, dx = Math.cos(t), dy = Math.sin(t), wide = 4 * Math.sqrt((a * dy * dy - 2 * b * dx * dy + c * dx * dx) / px.length) * s; let lo = 1e9, hi = -1e9; for (const j of px) { const v = (j % W2 - mx) * dx + (((j / W2) | 0) - my) * dy; if (v < lo) lo = v; if (v > hi) hi = v; } const L = (hi - lo) * s, X = mx * s, Y = my * s;
    if (L < Math.max(wide * 1.7, 150 * U)) { const z = Math.max(least, L * 1.3); out.push([X + (lo + hi) / 2 * s * dx, Y + (lo + hi) / 2 * s * dy, z, px.length]); } else { const z = Math.max(least, Math.min(L, wide * 2)); for (const [v, e] of [[lo * s + z * 0.36, lo * s - 22 * U], [hi * s - z * 0.36, hi * s + 22 * U]]) { const x = Math.round(X + e * dx), y = Math.round(Y + e * dy); if (x > 0 && y > 0 && x < w && y < h && cls[y * w + x] !== 4) out.push([X + v * dx, Y + v * dy, z, px.length * Math.min(1, z / L)]); } } } // a long arm that runs into a sleeve has no hand there
  return out.filter(([x, y, z]) => !heads.some(H => { const m = H.side * 0.16, near = (a, b) => a > H.x + m && a < H.x + H.side - m && b > H.y + m && b < H.y + H.side - m; return near(x, y) && H.side < z * 1.6; })).sort((a, b) => b[3] - a[3]).slice(0, most).map(([x, y, z]) => { z = Math.min(z, w, h); return [Math.max(0, Math.min(w - z, x - z / 2)), Math.max(0, Math.min(h - z, y - z / 2)), z]; });
}
/* work: the picture on a canvas; part(g, x, y, k) paints the original so that work spot x,y lands at 0,0 at k times the size.
   all: draw the whole picture; otherwise only the people and what is close to them, from nearer by. Lines come back in work's own dots. */
export async function makeStencil(work, part, say, small, all) {
  await load(say); const [c00, g00] = box(work.width, work.height); g00.drawImage(work, 0, 0); say('Finding the people'); await rest();
  let found = tools.find.detect(c00).detections.map(d => ({ ...d.boundingBox, sure: d.categories[0].score })); const tall = Math.max(0, ...found.map(b => b.height)); found = found.filter(b => b.height > tall * 0.22);
  let R = [0, 0, work.width, work.height]; if (found.length && !all) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; const z = 420 / Math.max(work.width, work.height), [cs, gs] = box(Math.round(work.width * z), Math.round(work.height * z)); gs.imageSmoothingQuality = 'high'; gs.drawImage(work, 0, 0, cs.width, cs.height);
    const rough = whatIsWhat(cs, cs.width, cs.height, found.map(b => ({ originX: b.originX * z, originY: b.originY * z, width: b.width * z, height: b.height * z })), true), full = f => { let n = 0, m = 0; for (let y = Math.max(0, f.originY * z | 0); y < Math.min(cs.height, (f.originY + f.height) * z); y++) for (let x = Math.max(0, f.originX * z | 0); x < Math.min(cs.width, (f.originX + f.width) * z); x++) { m++; if (rough[y * cs.width + x]) n++; } return n / (m || 1); }, best = Math.max(...found.map(f => f.sure));
    found = found.filter(f => f.sure > best * 0.5 || full(f) > 0.15); for (const f of found) { a = Math.min(a, f.originX); b = Math.min(b, f.originY); c = Math.max(c, f.originX + f.width); d = Math.max(d, f.originY + f.height); }
    for (const f of found) for (let y = 0; y < cs.height; y++) for (let x = 0; x < cs.width; x++) if (rough[y * cs.width + x]) { const X = x / z, Y = y / z; if (X < f.originX - f.width * 0.3 || X > f.originX + f.width * 1.3 || Y < f.originY - f.height * 0.35 || Y > f.originY + f.height * 1.3) continue; if (X < a) a = X; if (X > c) c = X; if (Y < b) b = Y; if (Y > d) d = Y; } const mx = Math.max((c - a) * 0.16, (d - b) * 0.1), my = Math.max((d - b) * 0.09, (c - a) * 0.05); R = [Math.max(0, a - mx), Math.max(0, b - my), Math.min(work.width, c + mx), Math.min(work.height, d + my)]; }
  const S = (small ? 1150 : 1400) / Math.max(R[2] - R[0], R[3] - R[1]), w = Math.round((R[2] - R[0]) * S), h = Math.round((R[3] - R[1]) * S), [c0, g0] = box(w, h); g0.save(); part(g0, R[0], R[1], S); g0.restore();
  found = found.map(b => ({ originX: (b.originX - R[0]) * S, originY: (b.originY - R[1]) * S, width: b.width * S, height: b.height * S })); await rest();
  const cls = found.length ? whatIsWhat(c0, w, h, found) : new Uint8Array(w * h); await rest();
  for (const b of found) { // odd clothes, like a space suit or a costume, hide a person: then take what stands out in that spot
    const m = 0.08 * Math.max(b.width, b.height), x0 = Math.max(0, Math.round(b.originX - m)), y0 = Math.max(0, Math.round(b.originY - m)), bw = Math.min(w, Math.round(b.originX + b.width + m)) - x0, bh = Math.min(h, Math.round(b.originY + b.height + m)) - y0; let mine = 0, its = 0, both = 0; for (let y = 0; y < bh; y += 2) for (let x = 0; x < bw; x += 2) if (cls[(y0 + y) * w + x0 + x]) mine++;
    if (bw < 60 || bh < 60 || mine * 4 > 0.36 * b.width * b.height) continue; const o = await standsOut(c0, x0, y0, bw, bh); for (let y = 0; y < bh; y += 2) for (let x = 0; x < bw; x += 2) if (o[y * bw + x] > 128) { its++; if (cls[(y0 + y) * w + x0 + x]) both++; }
    if (its > 1.4 * mine && both > 0.55 * mine) for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const i = (y0 + y) * w + x0 + x; if (o[y * bw + x] > 128 && !cls[i]) cls[i] = 4; }
  }
  let some = 0; for (let i = 0; i < cls.length; i += 7) if (cls[i]) some++; const people = some * 7 > w * h * 0.004;
  say('Drawing'); const long = small ? 768 : 1024, k = long / Math.max(w, h), lw = Math.max(64, Math.round(w * k / 8) * 8), lh = Math.max(64, Math.round(h * k / 8) * 8), [, g1] = box(lw, lh); g1.imageSmoothingQuality = 'high'; g1.drawImage(c0, 0, 0, lw, lh);
  const px = g1.getImageData(0, 0, lw, lh).data, { map: line } = await ask({ do: 'look', rgba: px, w: lw, h: lh, W: w, H: h }, [px.buffer]); let sal = null;
  if (!people) sal = await standsOut(c0, 0, 0, w, h);
  const heads = []; if (people) { const list = headsIn(cls, w, h); let i = 0; for (const H of list) { i++; say(list.length > 1 ? `Drawing face ${i} of ${list.length}` : 'Drawing the face'); await rest();
    const [x, y, bw, bh] = H.box, side = Math.min(Math.max(bw, bh) * 1.36, w, h), x0 = Math.max(0, Math.min(w - side, x + bw / 2 - side / 2)), y0 = Math.max(0, Math.min(h - side, y + bh / 2 - side / 2)), D = small ? 448 : 512, [c3, g3] = box(D, D); g3.save(); part(g3, R[0] + x0 / S, R[1] + y0 / S, S * D / side); g3.restore();
    let face = null; if (H.face > 0.1) try { face = await faceIn(c3); } catch {} const parts = closeUp(c3, D), rgba = g3.getImageData(0, 0, D, D).data, copy = rgba.slice(), { map } = await ask({ do: 'look', rgba: copy, w: D, h: D, W: D, H: D }, [copy.buffer]);
    heads.push({ box: H.box, x: x0, y: y0, k: side / D, w: D, h: D, line: map, rgba, face, ...parts }); } }
  const ends = []; if (people) { const D = small ? 192 : 224, list = endsOf(cls, w, h, heads.map(H => ({ x: H.x, y: H.y, side: H.k * H.w })), D / Math.max(1.25, Math.min(2.6, 1.9 / ((part.size || 1) * S))), small ? 6 : 9); if (list.length) { say('Drawing hands and feet'); await rest(); const N = Math.ceil(Math.sqrt(list.length)), M = Math.ceil(list.length / N), [, g4] = box(N * D, M * D); // all of them side by side, drawn in one go
    list.forEach(([x, y, z], i) => { g4.save(); g4.translate(i % N * D, ((i / N) | 0) * D); g4.beginPath(); g4.rect(0, 0, D, D); g4.clip(); part(g4, R[0] + x / S, R[1] + y / S, S * D / z); g4.restore(); }); const px4 = g4.getImageData(0, 0, N * D, M * D).data, { map } = await ask({ do: 'look', rgba: px4, w: N * D, h: M * D, W: N * D, H: M * D }, [px4.buffer]);
    list.forEach(([x, y, z], i) => { const m = new Uint8Array(D * D), a = i % N * D, b = ((i / N) | 0) * D; for (let v = 0; v < D; v++) m.set(map.subarray((b + v) * N * D + a, (b + v) * N * D + a + D), v * D); ends.push({ x, y, k: z / D, w: D, h: D, line: m }); }); } }
  say('Cleaning up the lines'); const q = { w, h, line, cls, sal, heads, ends }; if (window.T) window.T.q = q; const r = await ask({ do: 'draw', q });
  for (const l of r.lines) for (let i = 0; i < l.p.length; i += 2) { l.p[i] = R[0] + l.p[i] / S; l.p[i + 1] = R[1] + l.p[i + 1] / S; }
  return { w: work.width, h: work.height, lines: r.lines, people, gpu: tools.gpu, all: !!all || !people };
}

/* ---------- what shows, after the sliders and the rubber ---------- */
export function visible(D, { few, around, edits }) { // few 0 (every line) .. 10 (hardly any)
  const cut = 0.25 * Math.pow(2, (few - 5) / 1.7), out = [], held = around !== 'none', all = around === 'all';
  const E = edits.map(e => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const [x, y] of e.p) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return { ...e, a: a - e.r, b: b - e.r, c: c + e.r, d: d + e.r }; });
  const hit = (e, x, y) => { if (x < e.a || y < e.b || x > e.c || y > e.d) return false; const P = e.p, r2 = e.r * e.r; for (let i = 0; i < P.length; i++) { const [ax, ay] = P[Math.max(0, i - 1)], [bx, by] = P[i], dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0; if ((ax + dx * t - x) ** 2 + (ay + dy * t - y) ** 2 < r2) return true; } return false; };
  for (const l of D.lines) { const k = l.p.length / 2, base = (l.kind === 'around' ? all && l.need >= cut * 0.8 : l.kind === 'held' ? held : l.need >= cut) ? 1 : 0; if (!base && !E.length) continue; const m = new Uint8Array(k).fill(base); let any = base;
    for (const e of E) { let n2 = 0; const h = []; for (let i = 0; i < k; i++) { const v = hit(e, l.p[2 * i], l.p[2 * i + 1]); h.push(v); if (v) n2++; } if (!n2) continue; if (e.t === 'rub') { for (let i = 0; i < k; i++) if (h[i]) m[i] = 0; } else if (any && m.some(v => v)) { for (let i = 0; i < k; i++) if (h[i]) m[i] = 1; } else if (n2 > k * 0.35) { m.fill(1); any = 1; } }
    let run = []; const push = () => { if (run.length > 4) out.push({ p: run, small: l.small, kind: l.kind }); run = []; }; for (let i = 0; i < k; i++) if (m[i]) run.push(l.p[2 * i], l.p[2 * i + 1]); else push(); push(); }
  return out;
}
export const hidden = (D, o) => D.lines.filter(l => l.need >= 0.05 && (l.kind !== 'around' || o.around === 'all' || l.need > 0.15));
export { linePen };
/* the page: the drawing with a little air around it */
export function pageOf(D, runs, whole) { if (whole || !runs.length) return { x: 0, y: 0, w: D.w, h: D.h }; let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const r of runs) for (let i = 0; i < r.p.length; i += 2) { const x = r.p[i], y = r.p[i + 1]; if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; } const m = Math.max(c - a, d - b) * 0.03 + 6; a = Math.floor(a - m); b = Math.floor(b - m); return { x: a, y: b, w: Math.ceil(c + m) - a, h: Math.ceil(d + m) - b }; }
export const THIN = 0.66; // lines of a face are finer than the rest
export function paths(P) { if (P.paths) return P.paths; const a = new Path2D(), b = new Path2D(); for (const r of P.runs) linePen(r.p, r.small ? b : a, P.x, P.y); return P.paths = [a, b]; }
export function drawStencil(c, P, o) { c.save(); if (o.white !== false) { c.fillStyle = '#fff'; c.fillRect(0, 0, P.w, P.h); } c.strokeStyle = o.ink || '#111'; c.lineCap = c.lineJoin = 'round'; const [a, b] = paths(P), t = P.thick * P.mm; c.lineWidth = Math.max(o.min || 0, t); c.stroke(a); c.lineWidth = Math.max((o.min || 0) * 0.8, t * THIN); c.stroke(b); c.restore(); }
export function stencilSVG(P, ink = '#111') { const a = svgPen(1), b = svgPen(1); for (const r of P.runs) linePen(r.p, r.small ? b : a, P.x, P.y); const t = P.thick * P.mm; return `<svg xmlns="http://www.w3.org/2000/svg" width="${(P.w / P.mm).toFixed(1)}mm" height="${(P.h / P.mm).toFixed(1)}mm" viewBox="0 0 ${P.w} ${P.h}"><g fill="none" stroke="${ink}" stroke-linecap="round" stroke-linejoin="round"><path stroke-width="${t.toFixed(2)}" d="${a.d}"/><path stroke-width="${(t * THIN).toFixed(2)}" d="${b.d}"/></g></svg>`; }
