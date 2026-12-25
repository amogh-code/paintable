/* Turns a pencil map (dark where a line belongs) into a few clean, even lines you can draw over.
   No DOM in here, so it runs in a worker and in tests. */

/* ---------- small tools ---------- */
export function blur(src, w, h, s) { // three box passes are close enough to a Gaussian
  const a = Float32Array.from(src), b = new Float32Array(a.length); if (s < 0.4) return a;
  const n = 3, ideal = Math.sqrt(12 * s * s / n + 1); let lo = Math.floor(ideal); if (!(lo % 2)) lo--; const m = Math.round((12 * s * s - n * lo * lo - 4 * n * lo - 3 * n) / (-4 * lo - 4));
  for (let k = 0; k < n; k++) { const r = ((k < m ? lo : lo + 2) - 1) / 2, d = 1 / (2 * r + 1); if (!r) continue;
    for (let y = 0; y < h; y++) { const o = y * w; let t = 0; for (let i = -r; i <= r; i++) t += a[o + Math.min(w - 1, Math.max(0, i))]; for (let x = 0; x < w; x++) { b[o + x] = t * d; t += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)]; } }
    for (let x = 0; x < w; x++) { let t = 0; for (let i = -r; i <= r; i++) t += b[Math.min(h - 1, Math.max(0, i)) * w + x]; for (let y = 0; y < h; y++) { a[y * w + x] = t * d; t += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x]; } } }
  return a;
}
const len = p => { let l = 0; for (let i = 2; i < p.length; i += 2) l += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return l; };
function even(p, step) { // evenly spaced points, ends kept
  const L = len(p), n = Math.max(1, Math.round(L / step)), d = L / n, out = [p[0], p[1]]; let left = d;
  for (let i = 2; i < p.length; i += 2) { let x = p[i - 2], y = p[i - 1], l = Math.hypot(p[i] - x, p[i + 1] - y); while (l >= left && l > 0 && out.length < 2 * n) { const t = left / l; x += (p[i] - x) * t; y += (p[i + 1] - y) * t; out.push(x, y); l -= left; left = d; } left -= l; }
  out.push(p[p.length - 2], p[p.length - 1]); return out;
}
function soften(p, sigma, step) { // Gaussian along the line; the ends are mirrored so they stay put
  const n = p.length / 2; if (n < 4) return p; const s = Math.min(sigma / step, n / 5), r = Math.ceil(s * 2.6); if (r < 1) return p; const K = []; let t = 0; for (let i = -r; i <= r; i++) { const v = Math.exp(-i * i / (2 * s * s)); K.push(v); t += v; }
  const g = (i, c) => i < 0 ? 2 * p[c] - p[2 * Math.min(n - 1, -i) + c] : i >= n ? 2 * p[2 * n - 2 + c] - p[2 * Math.max(0, 2 * n - 2 - i) + c] : p[2 * i + c], out = new Array(2 * n);
  for (let i = 0; i < n; i++) { let x = 0, y = 0; for (let k = -r; k <= r; k++) { x += K[k + r] * g(i + k, 0); y += K[k + r] * g(i + k, 1); } out[2 * i] = x / t; out[2 * i + 1] = y / t; } return out;
}
const flip = p => { const q = []; for (let i = p.length - 2; i >= 0; i -= 2) q.push(p[i], p[i + 1]); return q; };
function curve(P, loop) { // a smooth line through a few points
  const n = P.length, at = i => loop ? P[(i % n + n) % n] : P[Math.max(0, Math.min(n - 1, i))], out = []; for (let i = 0; i < (loop ? n : n - 1); i++) { const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]; for (let k = 0; k < 6; k++) { const t = k / 6, u = t * t, v = u * t; for (const j of [0, 1]) out.push(0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * u + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * v)); } }
  const e = loop ? P[0] : P[n - 1]; out.push(e[0], e[1]); return out;
}
const cut = (p, keep, least = 6) => { const r = []; let c = []; for (let i = 0; i < p.length; i += 2) if (keep(p[i], p[i + 1])) c.push(p[i], p[i + 1]); else { if (c.length >= least) r.push(c); c = []; } if (c.length >= least) r.push(c); return r; };
const rand = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/* Walks along the crest of every dark mark, straight over crossings, and stops at real corners. */
export function follow(ink, w, h, s, hi, lo, gap = 7) {
  const B = blur(ink, w, h, s), n = w * h, A = new Float32Array(n), C = new Float32Array(n), D = new Float32Array(n), R = new Float32Array(n), k2 = s * s;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, xx = B[i - 1] - 2 * B[i] + B[i + 1], yy = B[i - w] - 2 * B[i] + B[i + w], xy = (B[i - w - 1] + B[i + w + 1] - B[i - w + 1] - B[i + w - 1]) / 4, l = (xx + yy) / 2 - Math.sqrt((xx - yy) ** 2 / 4 + xy * xy); A[i] = xx; C[i] = yy; D[i] = xy; if (l < 0) R[i] = -l * k2; }
  const at = (f, x, y) => { const i = x | 0, j = y | 0, a = x - i, b = y - j, o = j * w + i; return (f[o] * (1 - a) + f[o + 1] * a) * (1 - b) + (f[o + w] * (1 - a) + f[o + w + 1] * a) * b; };
  const tan = (x, y) => { const xx = at(A, x, y), yy = at(C, x, y), t = Math.atan2(2 * at(D, x, y), xx - yy) / 2; return [Math.cos(t), Math.sin(t)]; };
  const seen = new Int32Array(n), out = [], seeds = []; for (let i = 0; i < n; i++) if (R[i] > hi(i)) seeds.push(i); seeds.sort((a, b) => R[b] - R[a]);
  const inside = (x, y) => x > 2 && y > 2 && x < w - 3 && y < h - 3, rad = Math.max(2, Math.round(s * 1.5)), st = 1.5; let id = 0;
  for (const sd of seeds) { if (seen[sd]) continue; id++; const x0 = sd % w, y0 = (sd / w) | 0, half = [], [tx, ty] = tan(x0, y0);
    for (const sg of [1, -1]) { let x = x0, y = y0, dx = tx * sg, dy = ty * sg, miss = 0, over = 0; const p = [];
      for (let g = 0; g < 4000; g++) { let nx = x + dx * st, ny = y + dy * st; if (!inside(nx, ny)) break;
        const a = at(R, nx - dy, ny + dx), b = at(R, nx, ny), c = at(R, nx + dy, ny - dx), q = a - 2 * b + c, o = q < 0 ? Math.max(-0.7, Math.min(0.7, 0.5 * (c - a) / q)) : 0; nx -= dy * o; ny += dx * o; if (!inside(nx, ny)) break; // slide back onto the crest
        const r = at(R, nx, ny), j = (ny | 0) * w + (nx | 0); let [ux, uy] = tan(nx, ny); if (ux * dx + uy * dy < 0) { ux = -ux; uy = -uy; }
        if (r > lo(j) && ux * dx + uy * dy > 0.6) { dx = dx * 0.55 + ux * 0.45; dy = dy * 0.55 + uy * 0.45; const l = Math.hypot(dx, dy); dx /= l; dy /= l; miss = 0; } else if ((miss += st) > gap * s) break;
        if (seen[j] && seen[j] !== id) { if (++over > 5) break; } else over = 0; x = nx; y = ny; p.push(x, y, miss, over); }
      while (p.length && (p[p.length - 2] || p[p.length - 1])) p.length -= 4; const l = []; for (let i = 0; i < p.length; i += 4) l.push(p[i], p[i + 1]); half.push(l); }
    const p = [...flip(half[1]), x0, y0, ...half[0]]; let r = 0;
    for (let i = 0; i < p.length; i += 2) { const X = p[i] | 0, Y = p[i + 1] | 0; r += R[Y * w + X]; for (let v = -rad; v <= rad; v++) for (let u = -rad; u <= rad; u++) if (u * u + v * v <= rad * rad + 1) { const j = (Y + v) * w + X + u; if (j >= 0 && j < n && !seen[j]) seen[j] = id; } }
    if (p.length > 8) out.push({ p, r: r / (p.length / 2) }); }
  return out;
}
export function loops(f, w, h, t) { // closed curves where f crosses t
  const next = new Map(), E = (x, y, d) => (y * w + x) * 2 + d, pt = e => { const d = e & 1, i = e >> 1, x = i % w, y = (i / w) | 0, a = f[i], b = f[d ? i + w : i + 1], k = (t - a) / (b - a || 1e-6); return d ? [x, y + k] : [x + k, y]; };
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) { const i = y * w + x, c = (f[i] > t) | (f[i + 1] > t) << 1 | (f[i + w + 1] > t) << 2 | (f[i + w] > t) << 3; if (!c || c === 15) continue; const T = E(x, y, 0), R = E(x + 1, y, 1), B = E(x, y + 1, 0), L = E(x, y, 1);
    for (const [a, b] of [, [[T, L]], [[R, T]], [[R, L]], [[B, R]], [[T, L], [B, R]], [[B, T]], [[B, L]], [[L, B]], [[T, B]], [[R, T], [L, B]], [[R, B]], [[L, R]], [[T, R]], [[L, T]]][c]) next.set(a, b); }
  const out = []; for (const a of [...next.keys()]) { if (!next.has(a)) continue; const p = []; let e = a; while (next.has(e)) { const q = pt(e); p.push(q[0], q[1]); const n = next.get(e); next.delete(e); e = n; } if (p.length > 10) { p.push(p[0], p[1]); out.push(p); } }
  return out;
}
const areaOf = p => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return Math.abs(a / 2); };

/* Lines that carry on across a small gap become one. */
function join(L, gap, tight = 0.75) {
  const end = (p, e) => { const n = p.length / 2, k = Math.min(6, n - 1), a = e ? n - 1 : 0, b = e ? n - 1 - k : k, x = p[2 * a] - p[2 * b], y = p[2 * a + 1] - p[2 * b + 1], l = Math.hypot(x, y) || 1; return [p[2 * a], p[2 * a + 1], x / l, y / l]; };
  for (let round = 0; round < 8; round++) { const E = [], C = []; L.forEach((o, i) => { for (const e of [0, 1]) E.push([i, e, ...end(o.p, e)]); });
    for (let a = 0; a < E.length; a++) for (let b = a + 1; b < E.length; b++) { const A = E[a], B = E[b]; if (A[0] === B[0]) continue; const dx = B[2] - A[2], dy = B[3] - A[3]; if (Math.abs(dx) > gap || Math.abs(dy) > gap) continue; const g = Math.hypot(dx, dy); if (g > gap) continue; const f = -(A[4] * B[4] + A[5] * B[5]); if (f < tight) continue; if (g > gap * 0.2 && ((dx * A[4] + dy * A[5]) / g < tight || -(dx * B[4] + dy * B[5]) / g < tight)) continue; C.push([f - g / gap * 0.4, A, B]); }
    if (!C.length) break; C.sort((x, y) => y[0] - x[0]); const hit = new Set(), dead = new Set();
    for (const [, A, B] of C) { if (hit.has(A[0]) || hit.has(B[0])) continue; hit.add(A[0]); hit.add(B[0]); const u = L[A[0]], v = L[B[0]], lu = len(u.p), lv = len(v.p); u.p = [...(A[1] ? u.p : flip(u.p)), ...(B[1] ? flip(v.p) : v.p)]; u.r = (u.r * lu + v.r * lv) / (lu + lv); dead.add(B[0]); }
    L = L.filter((_, i) => !dead.has(i)); }
  return L;
}

/* ---------- a face, from its landmarks ---------- */
const EYES = [{ up: [33, 246, 161, 160, 159, 158, 157, 173, 133], down: [33, 7, 163, 144, 145, 153, 154, 155, 133], brow: [[70, 63, 105, 66, 107], [46, 53, 52, 65, 55]] }, { up: [263, 466, 388, 387, 386, 385, 384, 398, 362], down: [263, 249, 390, 373, 374, 380, 381, 382, 362], brow: [[300, 293, 334, 296, 336], [276, 283, 282, 295, 285]] }];
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const LIPS = { top: [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291], bottom: [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291], in1: [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308], in2: [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308] };
function faceLines(H, ink, hair) { // all in the head picture's own pixels
  const F = H.face, w = H.w, h = H.h, k = H.k, P = i => F[i], out = [], add = (pts, need, loop) => out.push({ p: curve(pts, loop), need, loop }), D = (a, b) => Math.hypot(F[a][0] - F[b][0], F[a][1] - F[b][1]), tall = D(10, 152), mid = (a, b, t = 0.5) => [F[a][0] * (1 - t) + F[b][0] * t, F[a][1] * (1 - t) + F[b][1] * t];
  const lum = (x, y) => { const i = 4 * (Math.max(0, Math.min(h - 1, Math.round(y))) * w + Math.max(0, Math.min(w - 1, Math.round(x)))); return (H.rgba[i] * 0.3 + H.rgba[i + 1] * 0.59 + H.rgba[i + 2] * 0.11) / 255; };
  const skin = [50, 280, 205, 425, 151, 101, 330, 36, 266].map(i => lum(...P(i))).sort((a, b) => a - b)[4], big = tall * k; // size of the face in the finished drawing
  // glasses: something dark crosses the bridge of the nose, and runs under the eyes
  const pen = (x, y) => ink[Math.max(0, Math.min(h - 1, Math.round(y))) * w + Math.max(0, Math.min(w - 1, Math.round(x)))]; let bridge = 0, under = 0;
  for (const t of [-0.3, 0, 0.3]) { let m = 0; const a = mid(133, 362, 0.5 + t * 0.5), up = [P(168)[0] - P(4)[0], P(168)[1] - P(4)[1]], l = Math.hypot(...up); for (let d = -0.1; d <= 0.13; d += 0.006) m = Math.max(m, pen(a[0] + up[0] / l * d * tall, a[1] + up[1] / l * d * tall)); bridge += m / 3; }
  for (const [a, b] of [[145, 50], [374, 280]]) { let m = 0; for (let t = 0.15; t < 0.75; t += 0.02) m = Math.max(m, pen(...mid(a, b, t))); under += m / 2; }
  const glasses = bridge > 0.3 && under > 0.3;
  const cover = []; // where the pencil is no longer needed
  EYES.forEach((e, n) => { const up = e.up.map(P), down = e.down.map(P), wide = Math.hypot(up[0][0] - up[8][0], up[0][1] - up[8][1]), open = Math.hypot(up[4][0] - down[4][0], up[4][1] - down[4][1]) / (wide || 1), turned = wide / tall; if (turned < 0.06) return;
    add(up, 1); if (big * wide / tall > 17) add(down.slice(big > 170 ? 0 : 1, big > 170 ? 9 : 8), 0.75);
    const irises = [468, 473].filter(i => F[i]).map(i => [F[i], (Math.hypot(F[i][0] - F[i + 1][0], F[i][1] - F[i + 1][1]) + Math.hypot(F[i][0] - F[i + 2][0], F[i][1] - F[i + 2][1])) / 2]), c = irises.sort((a, b) => Math.hypot(a[0][0] - up[4][0], a[0][1] - up[4][1]) - Math.hypot(b[0][0] - up[4][0], b[0][1] - up[4][1]))[0];
    if (c && open > 0.13) { const [o, r] = c, U = curve(up), L = curve(down), yAt = (C, x) => { let b = 0, d = 1e9; for (let i = 0; i < C.length; i += 2) { const q = Math.abs(C[i] - x); if (q < d) { d = q; b = C[i + 1]; } } return b; };
      const ring = (R, need, clip) => { let run = [], first = null; const push = () => { if (run.length > 5) out.push({ p: run, need }); run = []; }; const pts = []; for (let a = 0; a < 48; a++) { const t = a / 48 * 6.2832 - 1.5708, x = o[0] + Math.cos(t) * R, y = o[1] + Math.sin(t) * R; pts.push([x, y, y > yAt(U, x) + (clip ? 0.3 / k : 0) && y < yAt(L, x) - (clip ? 0.3 / k : 0)]); } const s = pts.findIndex(q => !q[2]); if (s < 0) { out.push({ p: [...pts, pts[0]].flatMap(q => [q[0], q[1]]), need }); return; } for (let i = 1; i <= 48; i++) { const q = pts[(s + i) % 48]; if (q[2]) run.push(q[0], q[1]); else push(); } push(); };
      ring(r, 0.95, true); if (r * k > 2.6) ring(r * 0.42, 0.7, true); }
    const [t, b] = e.brow.map(l => l.map(P)), bh = Math.hypot(t[2][0] - b[2][0], t[2][1] - b[2][1]); if (bh * k > 4.2) add([...t, ...b.slice().reverse()], 0.95, true); else add(t.map((q, i) => [(q[0] + b[i][0]) / 2, (q[1] + b[i][1]) / 2]), 0.95);
    cover.push({ c: [(up[4][0] + down[4][0]) / 2, (up[4][1] + down[4][1]) / 2], rx: wide * 0.95, ry: tall * 0.13, a: Math.atan2(up[8][1] - up[0][1], up[8][0] - up[0][0]), eye: true }); });
  // mouth
  const mw = D(61, 291), gap = D(13, 14) / mw, turn = mw / tall; if (turn > 0.12) {
    if (gap > 0.07) { add([P(61), ...LIPS.in1.map(P), P(291)], 1); add([...LIPS.in2.map(P)], 0.95); } else add([P(61), ...LIPS.in1.map((a, i) => mid(a, LIPS.in2[i])), P(291)], 1);
    if (mw * k > 60) { add(LIPS.top.map(P), 0.7); add(LIPS.bottom.slice(1, 10).map(P), 0.75); } else if (gap <= 0.07) add([84, 17, 314].map(P), 0.6);
    cover.push({ c: mid(61, 291), rx: mw * 0.62, ry: Math.max(D(0, 17) * 0.72, mw * 0.3), a: Math.atan2(F[291][1] - F[61][1], F[291][0] - F[61][0]) }); }
  // nose
  add([48, 64, 98].map(P), 0.85); add([278, 294, 327].map(P), 0.85); add([97, 2, 326].map(P), 0.7);
  cover.push({ c: mid(4, 2), rx: D(48, 278) * 0.75, ry: tall * 0.11, a: 0 });
  // a moustache or beard: a dark patch below the nose
  let hl = 0, hn = 0; for (let i = 0; i < hair.length; i += 7) if (hair[i] > 0.95) { hl += lum(i % w, (i / w) | 0); hn++; } hl = hn > 50 ? hl / hn : skin * 0.4; const deep = Math.min(skin * 0.6, hl + (skin - hl) * 0.36);
  const M = new Float32Array(w * h), y0 = Math.max(1, Math.floor(Math.min(F[2][1], F[98][1]) - 2)), y1 = Math.min(h - 2, Math.ceil(F[152][1] + tall * 0.12)), x0 = Math.max(1, Math.floor(Math.min(F[172][0], F[61][0]))), x1 = Math.min(w - 2, Math.ceil(Math.max(F[397][0], F[291][0]))), lip = [...LIPS.top, ...LIPS.bottom.slice().reverse()].map(P), oval = OVAL.map(P), within = (g, x, y) => { let c = false; for (let i = 0, j = g.length - 1; i < g.length; j = i++) if ((g[i][1] > y) !== (g[j][1] > y) && x < (g[j][0] - g[i][0]) * (y - g[i][1]) / (g[j][1] - g[i][1] || 1e-6) + g[i][0]) c = !c; return c; };
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (!within(lip, x, y) && within(oval, x, y)) M[y * w + x] = Math.max(0, Math.min(1, (deep - lum(x, y)) / 0.08 + 0.5));
  const dark = blur(M, w, h, Math.max(1.5, tall * 0.011)); let hairy = false;
  for (const l of loops(dark, w, h, 0.5)) { const a = areaOf(l) / (tall * tall); if (a < 0.006) continue; let cx = 0, cy = 0; for (let i = 0; i < l.length; i += 2) { cx += l[i]; cy += l[i + 1]; } cx /= l.length / 2; cy /= l.length / 2; const mc = mid(0, 2); if (Math.abs(cx - mc[0]) > mw * 0.22 || dark[Math.round(mc[1]) * w + Math.round(mc[0])] < 0.15) continue; out.push({ p: l, need: 0.9, loop: true }); hairy = true; }
  return { lines: out, cover, glasses, tall, hairy };
}

/* ---------- hair: its outline, and a few strands that go the way the hair goes ---------- */
function strands(H, hair, mask, w, h, wide, rnd) {
  const L = new Float32Array(w * h); for (let i = 0; i < L.length; i++) L[i] = (H.rgba[4 * i] * 0.3 + H.rgba[4 * i + 1] * 0.59 + H.rgba[4 * i + 2] * 0.11) / 255;
  const S = blur(L, w, h, 1.6), a = new Float32Array(w * h), b = new Float32Array(w * h), e = new Float32Array(w * h); let n = 0, sx = 0, top = h, bot = 0, le = w, ri = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (hair[i] < 0.5) continue; n++; sx += x; if (y < top) top = y; if (y > bot) bot = y; if (x < le) le = x; if (x > ri) ri = x; if (hair[i] < 0.9) continue; const gx = S[i + 1] - S[i - 1], gy = S[i + w] - S[i - w]; a[i] = gx * gx - gy * gy; b[i] = 2 * gx * gy; e[i] = gx * gx + gy * gy; }
  if (n < 400) return []; const A = blur(a, w, h, wide * 0.035), B = blur(b, w, h, wide * 0.035), E = blur(e, w, h, wide * 0.035);
  const cx = sx / n, crown = H.face ? [cx + (ri - le) * 0.14, top - (ri - le) * 0.1] : [cx, top + Math.min(bot - top, ri - le) * 0.2], at = (f, x, y) => f[Math.max(0, Math.min(h - 1, y | 0)) * w + Math.max(0, Math.min(w - 1, x | 0))];
  const way = (x, y) => { let px = x - crown[0], py = y - crown[1]; const l = Math.hypot(px, py) || 1; px /= l; py /= l; const sw = 0.7 * Math.exp(-l / (wide * 0.35)), c0 = Math.cos(sw), s0 = Math.sin(sw); [px, py] = [px * c0 - py * s0, px * s0 + py * c0]; py += 0.5 * Math.min(1, l / (wide * 0.6)); // out from the crown, then down
    const t = Math.atan2(at(B, x, y), at(A, x, y)) / 2 + Math.PI / 2, co = Math.hypot(at(A, x, y), at(B, x, y)) / (at(E, x, y) + 1e-5), k = Math.max(0, co - 0.25) * 2.2; let tx = Math.cos(t), ty = Math.sin(t); if (tx * px + ty * py < 0) { tx = -tx; ty = -ty; } px += tx * k; py += ty * k; const m = Math.hypot(px, py) || 1; return [px / m, py / m]; };
  const gap = wide * 0.075, taken = [], free = (x, y, g) => { for (const q of taken) if (Math.abs(q[0] - x) < g && Math.abs(q[1] - y) < g && Math.hypot(q[0] - x, q[1] - y) < g) return false; return true; }, out = [];
  for (let t = 0; t < 900 && out.length < 60; t++) { const x0 = le + rnd() * (ri - le), y0 = top + rnd() * (bot - top); if (at(hair, x0, y0) < 0.97 || !free(x0, y0, gap)) continue; const want = wide * (0.16 + rnd() * 0.3), p = [];
    for (const sg of [-1, 1]) { let x = x0, y = y0, l = 0; const q = []; while (l < want / 2) { const [dx, dy] = way(x, y); x += dx * 2 * sg; y += dy * 2 * sg; l += 2; if (at(hair, x, y) < 0.8 || !free(x, y, gap * 0.62)) break; q.push(x, y); } p.push(q); }
    const l = [...flip(p[0]), x0, y0, ...p[1]]; if (len(l) < wide * 0.1) continue; for (let i = 0; i < l.length; i += 6) taken.push([l[i], l[i + 1]]); out.push({ p: l, need: 0.45 + rnd() * 0.35 }); }
  return out;
}

/* ---------- the drawing ---------- */
/* in: w, h, line (255 = paper), cls (0 none, 1 hair, 2 skin, 3 face, 4 clothes, 5 worn things), sal (main thing 0..255), heads [{ x, y, k, w, h, line, rgba, face }]
   out: lines [{ p: [x, y, …], need: 0..1, kind }] with the most needed first */
export function draw(q) {
  const { w, h, line } = q, n = w * h, U = Math.max(w, h) / 1400, rnd = rand(11), cls = Uint8Array.from(q.cls); let some = 0; for (let i = 0; i < n; i++) if (cls[i]) some++; const people = some > n * 0.004;
  if (!people) { let s = 0; if (q.sal) for (let i = 0; i < n; i++) if (q.sal[i] > 110) s++; const ok = s > n * 0.03 && s < n * 0.8; for (let i = 0; i < n; i++) cls[i] = !ok || q.sal[i] > 80 ? 6 : 0; }
  const pen = new Float32Array(n), body = new Float32Array(n), hd = new Float32Array(n); for (let i = 0; i < n; i++) { pen[i] = 1 - line[i] / 255; body[i] = cls[i] ? 1 : 0; hd[i] = cls[i] === 1 || cls[i] === 3 ? 1 : 0; }
  const near = blur(body, w, h, 4 * U), far = blur(body, w, h, 26 * U), headed = blur(hd, w, h, 4 * U), guide = new Float32Array(n);
  if (people) for (const f of [c => c > 0, c => c === 1, c => c === 2 || c === 3, c => c === 4]) { const m = new Float32Array(n); for (let i = 0; i < n; i++) m[i] = f(cls[i]) ? 1 : 0; const b = blur(m, w, h, 2.6 * U); for (let i = 0; i < n; i++) guide[i] = Math.max(guide[i], 4 * b[i] * (1 - b[i])); }
  const dens = blur(pen, w, h, 5 * U), mix = new Float32Array(n); for (let i = 0; i < n; i++) { const g = guide[i] * Math.max(0, 1 - dens[i] * 8); mix[i] = pen[i] * (1 + guide[i]) + 0.4 * g * g; } // where the pencil was shy, the edge of the person helps
  const J = (x, y) => Math.max(0, Math.min(h - 1, y | 0)) * w + Math.max(0, Math.min(w - 1, x | 0)), edge = i => people && near[i] > 0.1 && near[i] < 0.9, heads = (q.heads || []).filter(H => H.line);
  const inHead = new Uint8Array(n); for (const H of heads) for (let y = Math.max(0, H.y | 0); y < Math.min(h, H.y + H.h * H.k); y++) for (let x = Math.max(0, H.x | 0); x < Math.min(w, H.x + H.w * H.k); x++) if (headed[y * w + x] > 0.12) inHead[y * w + x] = 1;
  let out = [];
  const S = follow(mix, w, h, 1.6 * U, i => edge(i) ? 0.03 : cls[i] === 2 ? 0.032 : cls[i] ? 0.045 : 0.06, i => edge(i) ? 0.012 : cls[i] === 2 ? 0.014 : cls[i] ? 0.02 : 0.03);
  for (const o of join(join(S, 13 * U), 34 * U, 0.93)) { const pts = o.p; let ins = 0; for (let i = 0; i < pts.length; i += 2) if (cls[J(pts[i], pts[i + 1])]) ins++; const inner = ins > pts.length / 4; // a line that belongs to the person stops at the person's edge
    for (const p0 of cut(pts, (x, y) => { const j = J(x, y); return !inHead[j] && (!people || (inner ? near[j] > 0.3 : near[j] < 0.75)); })) {
      let b = 0, e = 0, a = 0, sk = 0, al = 0; const k = p0.length / 2; for (let i = 0; i < k; i++) { const j = J(p0[2 * i], p0[2 * i + 1]); if (i && edge(j)) { const gx = near[j + 1] - near[j - 1], gy = near[j + w] - near[j - w], tx = p0[2 * i] - p0[2 * i - 2], ty = p0[2 * i + 1] - p0[2 * i - 1]; al += Math.abs(gx * ty - gy * tx) / (Math.hypot(gx, gy) * Math.hypot(tx, ty) + 1e-6); } if (!cls[j]) b++; if (edge(j)) e++; if (far[j] > 0.03) a++; if (cls[j] === 2) sk++; }
      const kind = b > k * 0.5 && e < k * 0.5 ? 'around' : e > k * 0.5 ? 'edge' : sk > k * 0.5 ? 'skin' : 'inside', p = soften(even(p0, 2 * U), (kind === 'skin' ? 3 : kind === 'around' ? 5 : 4.5) * U, 2 * U), l = len(p); if (l < 9 * U || (kind === 'edge' && l < 45 * U && al < e * 0.62)) continue; let turn = 0; for (let i = 8; i < p.length - 8; i += 8) { const a1 = Math.atan2(p[i + 1] - p[i - 7], p[i] - p[i - 8]), a2 = Math.atan2(p[i + 9] - p[i + 1], p[i + 8] - p[i]); turn += Math.abs(Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1))); }
      out.push({ p, len: l / U, r: o.r, kind, by: a / k, turn, straight: Math.hypot(p[p.length - 2] - p[0], p[p.length - 1] - p[1]) / l }); } }
  // stripes and weave: many lines side by side, going the same way
  const O = new Int32Array(n).fill(-1), dirOf = []; out.forEach((o, i) => { for (let k = 0; k < o.p.length; k += 2) O[J(o.p[k], o.p[k + 1])] = i; });
  out.forEach((o, me) => { const p = o.p; let c = 0, t = 0; for (let k = 4; k < p.length - 4; k += 6) { const dx = p[k + 2] - p[k - 2], dy = p[k + 3] - p[k - 1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l; t++; for (const s of [1, -1]) { const seen = new Set(); for (let d = 3; d < 40 * U; d++) { const X = p[k] + nx * d * s, Y = p[k + 1] + ny * d * s; if (X < 1 || Y < 1 || X >= w - 2 || Y >= h - 2) break; for (const j of [J(X, Y), J(X, Y) + 1]) { const u = O[j]; if (u < 0 || u === me || seen.has(u)) continue; const g = out[u].p; let bi = 0, bd = 1e9; for (let z = 0; z < g.length; z += 4) { const dd = (g[z] - X) ** 2 + (g[z + 1] - Y) ** 2; if (dd < bd) { bd = dd; bi = z; } } const a0 = Math.max(0, bi - 4), b0 = Math.min(g.length - 2, bi + 4), gx = g[b0] - g[a0], gy = g[b0 + 1] - g[a0 + 1]; if (Math.abs(gx * dx + gy * dy) > 0.88 * l * Math.hypot(gx, gy)) seen.add(u); } } c += seen.size; } } o.crowd = t ? c / t : 0; });
  for (const o of out) { const L = Math.sqrt(o.len / 45), c = 1 / (1 + Math.max(0, o.crowd - 0.8) * 1.5);
    if (o.kind === 'edge') o.need = o.r * 14 * Math.min(1.6, L) + 0.25; else if (o.kind === 'skin') o.need = o.r * 9 * Math.min(1.5, L); else if (o.kind === 'inside') o.need = o.r * (people ? 6.4 : 8) * Math.min(1.8, L) * c;
    else { o.held = o.len > 80 && o.straight > 0.965 && o.turn < 0.3 + o.len / 700 && o.r > 0.04; o.need = o.r * 5 * Math.min(2, L) * c; } }
  // lines that carry on from something the person is touching
  const held = out.filter(o => o.kind === 'around' && o.held), okd = new Set(held.filter(o => o.by > 0 )); for (let more = true; more;) { more = false; for (const o of held) if (!okd.has(o)) for (const g of okd) { const dx = g.p[g.p.length - 2] - g.p[0], dy = g.p[g.p.length - 1] - g.p[1], l = Math.hypot(dx, dy), ex = o.p[o.p.length - 2] - o.p[0], ey = o.p[o.p.length - 1] - o.p[1]; if (Math.abs(dx * ex + dy * ey) < 0.985 * l * Math.hypot(ex, ey)) continue; const off = Math.abs((o.p[0] - g.p[0]) * -dy + (o.p[1] - g.p[1]) * dx) / l; if (off < 30 * U) { okd.add(o); more = true; break; } } }
  for (const o of out) if (o.kind === 'around') { o.kind = okd.has(o) ? 'held' : 'around'; if (o.kind === 'held') o.need = Math.max(o.need, 0.6); }

  // heads are drawn from their own close-up
  const small = [];
  for (const H of heads) { const N = H.w * H.h, ink = new Float32Array(N), M = new Float32Array(N), Ha = new Float32Array(N); for (let y = 0; y < H.h; y++) for (let x = 0; x < H.w; x++) { const i = y * H.w + x, c = cls[J(H.x + x * H.k, H.y + y * H.k)]; ink[i] = 1 - H.line[i] / 255; M[i] = c === 1 || c === 3 ? 1 : 0; Ha[i] = c === 1 ? 1 : 0; }
    const m = blur(M, H.w, H.h, 6), ha = blur(Ha, H.w, H.h, 6), mixed = new Float32Array(N), dn = blur(ink, H.w, H.h, 9); for (let i = 0; i < N; i++) { const g = Math.max(4 * m[i] * (1 - m[i]), 4 * ha[i] * (1 - ha[i])); mixed[i] = ink[i] * (1 + 0.5 * g) + 0.5 * g * g * Math.max(0, 1 - dn[i] * 6); }
    const F = H.face ? faceLines(H, ink, ha) : null, put = (p, need, kind, sg) => { const z = p.map((v, i) => i % 2 ? H.y + v * H.k : H.x + v * H.k), l = len(z); if (l < 2) return; small.push({ p: sg ? soften(even(p, 2), sg, 2).map((v, i) => i % 2 ? H.y + v * H.k : H.x + v * H.k) : z, need, kind, len: l / U, small: true, keep: !sg }); };
    const covered = (x, y) => F && F.cover.some(c => { const dx = x - c.c[0], dy = y - c.c[1], a = Math.cos(c.a), b = Math.sin(c.a); return ((dx * a + dy * b) / c.rx) ** 2 + ((-dx * b + dy * a) / c.ry) ** 2 < 1; });
    const tall = F ? F.tall : Math.max(...H.box.slice(2)) / H.k * 0.8;
    for (const o of join(follow(mixed, H.w, H.h, 2.6, i => m[i] > 0.2 ? 0.045 : 9, () => 0.018, 5), 26)) for (const p of cut(o.p, (x, y) => m[(y | 0) * H.w + (x | 0)] > 0.3)) { const l = len(p); let e = 0, hr = 0, cv = 0; const k = p.length / 2; for (let i = 0; i < k; i++) { const j = (p[2 * i + 1] | 0) * H.w + (p[2 * i] | 0); if (m[j] < 0.85 || (ha[j] > 0.12 && ha[j] < 0.88)) e++; if (ha[j] > 0.8) hr++; if (covered(p[2 * i], p[2 * i + 1])) cv++; }
      if (l < tall * 0.045) continue; if (hr > k * 0.6 && e < k * 0.5) { if (l > tall * 0.12) put(p, 0.55 * Math.min(1.4, o.r * 12), 'hair', 5); continue; } // real strands the pencil saw
      if (cv > k * 0.45) { if (!F.glasses || l < tall * 0.16) continue; put(p, 0.8, 'glasses', 4); continue; }
      put(p, e > k * 0.5 ? 0.9 : o.r * 7 * Math.sqrt(l / (tall * 0.25)), e > k * 0.5 ? 'edge' : 'face', 5); }
    if (F) for (const o of F.lines) put(o.p, o.need, 'face', 0);
    for (const o of strands(H, ha, m, H.w, H.h, tall * 0.8, rnd)) put(o.p, o.need, 'hair', 4); }
  if (q.debug) return { out, small };
  out = tidy([...small, ...out], w, h, U); return { lines: out.sort((a, b) => b.need - a.need), people };
}

/* No line twice, no crumbs, and ends that meet. */
function tidy(L, w, h, U) {
  L.sort((a, b) => (b.need * (b.small ? 1.3 : 1)) - (a.need * (a.small ? 1.3 : 1))); const own = new Int32Array(w * h), dx = new Float32Array(w * h), dy = new Float32Array(w * h), out = []; let id = 0;
  for (const o of L) { const r = Math.max(1, Math.round((o.small ? 1.6 : o.kind === 'held' || o.kind === 'around' ? 7 : 4.2) * U)), p = o.p, k = p.length / 2, near = i => { const a = Math.max(0, i - 2), b = Math.min(k - 1, i + 2); let tx = p[2 * b] - p[2 * a], ty = p[2 * b + 1] - p[2 * a + 1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l; const X = Math.round(p[2 * i]), Y = Math.round(p[2 * i + 1]); for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) { if (u * u + v * v > r * r + 1) continue; const x = X + u, y = Y + v; if (x < 0 || y < 0 || x >= w || y >= h) continue; const j = y * w + x; if (own[j] && Math.abs(dx[j] * tx + dy[j] * ty) > 0.8) return true; } return false; };
    const c = []; for (let i = 0; i < k; i++) c.push(!o.keep && near(i)); const parts = []; let run = []; for (let i = 0; i < k; i++) if (!c[i] || (i && i < k - 1 && !c[i - 1] && !c[i + 1])) run.push(p[2 * i], p[2 * i + 1]); else { if (run.length > 4) parts.push(run); run = []; } if (run.length > 4) parts.push(run);
    for (const g of parts) { const l = len(g); if (g.length < p.length && l < (o.small ? 4 : 12) * U) continue; id++; out.push({ ...o, p: g, len: l / U }); for (let i = 0; i < g.length; i += 2) { const a = Math.max(0, i - 4), b = Math.min(g.length - 2, i + 4), tx = g[b] - g[a], ty = g[b + 1] - g[a + 1], m = Math.hypot(tx, ty) || 1, j = Math.max(0, Math.min(h - 1, Math.round(g[i + 1]))) * w + Math.max(0, Math.min(w - 1, Math.round(g[i]))); own[j] = id; dx[j] = tx / m; dy[j] = ty / m; } } }
  return out;
}
