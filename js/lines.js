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

/* Takes the edge of a mask and pulls it onto the pencil line running beside it, all the way round, so an outline has no holes. */
function snug(p, ink, w, h, reach, step, hold = 0.12, stiff = 0.05) {
  const q = even(p, step), n = q.length / 2 - 1; if (n < 8) return p; const K = 2 * reach + 1, ov = Math.min(n, 40), N = n + ov, C = new Float32Array(N * K), from = new Int8Array(N * K), nx = [], ny = [], at = i => (i % n + n) % n;
  for (let i = 0; i < n; i++) { const a = at(i - 3), b = at(i + 3), x = q[2 * b] - q[2 * a], y = q[2 * b + 1] - q[2 * a + 1], l = Math.hypot(x, y) || 1; nx.push(-y / l); ny.push(x / l); }
  for (let t = 0; t < N; t++) { const i = at(t); for (let d = -reach; d <= reach; d++) { const x = Math.round(q[2 * i] + nx[i] * d), y = Math.round(q[2 * i + 1] + ny[i] * d), v = x < 0 || y < 0 || x >= w || y >= h ? 0 : ink[y * w + x]; let best = 1e9, bf = 0; if (t) for (let e = -2; e <= 2; e++) { const c = d + e; if (c < -reach || c > reach) continue; const u = C[(t - 1) * K + c + reach] + stiff * e * e; if (u < best) { best = u; bf = e; } } else best = 0;
      C[t * K + d + reach] = best - Math.min(0.5, v * 1.7) + hold * (d / reach) ** 2; from[t * K + d + reach] = bf; } }
  let b = 0; for (let d = 1; d < K; d++) if (C[(N - 1) * K + d] < C[(N - 1) * K + b]) b = d; const D = new Float32Array(N); for (let t = N - 1; t >= 0; t--) { D[t] = b - reach; b += from[t * K + b]; }
  const out = []; for (let i = 0; i < n; i++) { const d = D[i < ov ? i + n : i]; out.push(q[2 * i] + nx[i] * d, q[2 * i + 1] + ny[i] * d); } out.push(out[0], out[1]); return out;
}
/* a steady hand: small wobbles go, real bends stay */
function steady(q, fine, broad, room, step) { const a = soften(q, fine, step), b = soften(q, broad, step), n = q.length / 2; if (n < 8) return a; const w = []; for (let i = 0; i < n; i++) { const d = Math.hypot(a[2 * i] - b[2 * i], a[2 * i + 1] - b[2 * i + 1]) / room; w.push(d < 0.6 ? 1 : d > 1.6 ? 0 : (1.6 - d)); }
  const r = Math.max(1, Math.round(broad / step * 0.7)), v = w.map((_, i) => { let t = 0, m = 1; for (let j = -r; j <= r; j++) { const x = w[Math.max(0, Math.min(n - 1, i + j))]; t += x; m = Math.min(m, x); } return Math.min(t / (2 * r + 1), 0.35 + 0.65 * m); }); return a.map((x, i) => x + (b[i] - x) * v[i >> 1]); }
/* a closed line, softened all the way round */
function round(p, sigma, step, broad, room) { const q = even(p, step), n = q.length / 2 - 1, o = Math.min(n, Math.ceil((broad || sigma) / step * 4) + 2), a = []; if (n < 12) return p; for (let i = -o; i <= n + o; i++) { const j = (i % n + n) % n; a.push(q[2 * j], q[2 * j + 1]); } const z = broad ? steady(a, sigma, broad, room, step) : soften(a, sigma, step), out = z.slice(2 * o, 2 * (o + n)); out.push(out[0], out[1]); return out; }
/* the parts of a closed line that pass a test, joined up over the seam */
function arcs(p, ok, least = 6) { const n = p.length / 2 - 1; let s = 0; while (s < n && ok(p[2 * s], p[2 * s + 1])) s++; if (s >= n) return [p]; const q = []; for (let i = 0; i <= n; i++) { const j = (s + i) % n; q.push(p[2 * j], p[2 * j + 1]); } return cut(q, ok, least); }

/* ---------- a face, from its landmarks ---------- */
const EYES = [{ up: [33, 246, 161, 160, 159, 158, 157, 173, 133], down: [33, 7, 163, 144, 145, 153, 154, 155, 133], brow: [[70, 63, 105, 66, 107], [46, 53, 52, 65, 55]] }, { up: [263, 466, 388, 387, 386, 385, 384, 398, 362], down: [263, 249, 390, 373, 374, 380, 381, 382, 362], brow: [[300, 293, 334, 296, 336], [276, 283, 282, 295, 285]] }];
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const LIPS = { top: [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291], bottom: [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291], in1: [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308], in2: [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308] };
function faceLines(H, ink, hair) { // all in the head picture's own pixels
  const F = H.face, w = H.w, h = H.h, k = H.k, P = i => F[i], out = [], add = (pts, need, loop) => out.push({ p: curve(pts, loop), need, loop }), D = (a, b) => Math.hypot(F[a][0] - F[b][0], F[a][1] - F[b][1]), tall = D(10, 152), mid = (a, b, t = 0.5) => [F[a][0] * (1 - t) + F[b][0] * t, F[a][1] * (1 - t) + F[b][1] * t];
  const lum = (x, y) => { const i = 4 * (Math.max(0, Math.min(h - 1, Math.round(y))) * w + Math.max(0, Math.min(w - 1, Math.round(x)))); return (H.rgba[i] * 0.3 + H.rgba[i + 1] * 0.59 + H.rgba[i + 2] * 0.11) / 255; };
  const skin = [50, 280, 205, 425, 151, 101, 330, 36, 266].map(i => lum(...P(i))).sort((a, b) => a - b)[4], big = tall * k; // size of the face in the finished drawing
  // glasses: things worn in front of the eyes
  const W = new Float32Array(w * h); let gl = 0, ga = 0; if (H.worn) { const up = Math.min(P(105)[1], P(334)[1], P(70)[1], P(300)[1]) - tall * 0.06, dn = Math.max(P(205)[1], P(425)[1]), le = Math.min(P(127)[0], P(33)[0], P(356)[0]) - tall * 0.12, ri = Math.max(P(356)[0], P(263)[0], P(127)[0]) + tall * 0.12; for (let y = Math.max(0, up | 0); y < Math.min(h, dn); y++) for (let x = Math.max(0, le | 0); x < Math.min(w, ri); x++) { const v = H.worn[y * w + x] / 255; W[y * w + x] = v; ga++; gl += v > 0.35 ? 1 : 0; } }
  const glasses = gl > ga * 0.025, dim = [468, 473].map(i => F[i] ? H.worn && H.worn[Math.max(0, Math.min(h - 1, Math.round(F[i][1]))) * w + Math.max(0, Math.min(w - 1, Math.round(F[i][0])))] > 140 : false); H.why = [gl / (ga || 1), +dim[0], +dim[1]];
  if (glasses) { const S = blur(W, w, h, 1.2), Z = blur(W, w, h, 4), G = new Float32Array(w * h); for (let i = 0; i < G.length; i++) G[i] = 0.45 * W[i] + ink[i] * Math.min(1, 5 * Z[i]); if (dim[0] || dim[1]) { for (const l of loops(S, w, h, 0.45)) if (areaOf(l) > tall * tall * 0.004) out.push({ p: round(l, tall * 0.012, 2), need: 1, loop: true, kind: 'glasses' }); }
    else for (const o of join(follow(G, w, h, Math.max(2, tall * 0.016), () => 0.06, () => 0.02, 6), tall * 0.12, 0.6)) if (len(o.p) > tall * 0.09) out.push({ p: soften(even(o.p, 2), tall * 0.012, 2), need: 1, kind: 'glasses' }); }
  { const G = out.filter(o => o.kind === 'glasses'), c = mid(133, 362), v = [F[362][0] - F[133][0], F[362][1] - F[133][1]], l = Math.hypot(...v) || 1, side = [null, null]; let near0 = 1e9, near1 = -1e9; if (G.length > 1) { for (const o of G) for (let i = 0; i < o.p.length; i += 2) { const x = o.p[i] - c[0], y = o.p[i + 1] - c[1], a = (x * v[0] + y * v[1]) / l, b = (-x * v[1] + y * v[0]) / l; if (Math.abs(b) > tall * 0.09 || Math.abs(a) > tall * 0.2) continue; if (a >= 0 && a < near0) { near0 = a; side[1] = [o.p[i], o.p[i + 1]]; } if (a < 0 && a > near1) { near1 = a; side[0] = [o.p[i], o.p[i + 1]]; } }
    if (side[0] && side[1] && near0 - near1 > tall * 0.03 && near0 - near1 < tall * 0.2) { const [a, b] = side; out.push({ p: curve([a, [(a[0] + b[0]) / 2 + v[1] / l * tall * 0.015, (a[1] + b[1]) / 2 - v[0] / l * tall * 0.015], b]), need: 1, kind: 'glasses' }); } } }
  const cover = []; // where the pencil is no longer needed
  EYES.forEach((e, n) => { const up = e.up.map(P), down = e.down.map(P), wide = Math.hypot(up[0][0] - up[8][0], up[0][1] - up[8][1]), open = Math.hypot(up[4][0] - down[4][0], up[4][1] - down[4][1]) / (wide || 1), turned = wide / tall; if (turned < 0.06) return;
    const worn = q => W[Math.max(0, Math.min(h - 1, Math.round(q[1]))) * w + Math.max(0, Math.min(w - 1, Math.round(q[0])))] > 0.3, [t, b] = e.brow.map(l => l.map(P)), bh = Math.hypot(t[2][0] - b[2][0], t[2][1] - b[2][1]); if (glasses && (dim[0] || dim[1]) && b.filter(worn).length > 1) ; else if (bh * k > 7) add([...t, ...b.slice().reverse()], 0.95, true); else add(t.map((q, i) => [(q[0] + b[i][0]) / 2, (q[1] + b[i][1]) / 2]), 0.95);
    cover.push({ c: [(up[4][0] + down[4][0]) / 2, (up[4][1] + down[4][1]) / 2], rx: wide * 0.95, ry: tall * 0.13, a: Math.atan2(up[8][1] - up[0][1], up[8][0] - up[0][0]), eye: true }); if (glasses && dim[n]) return;
    add(up, 1); if (big * wide / tall > 17 && !glasses) add(down.slice(big > 170 ? 0 : 1, big > 170 ? 9 : 8), 0.75);
    const irises = [468, 473].filter(i => F[i]).map(i => [F[i], (Math.hypot(F[i][0] - F[i + 1][0], F[i][1] - F[i + 1][1]) + Math.hypot(F[i][0] - F[i + 2][0], F[i][1] - F[i + 2][1])) / 2]), c = irises.sort((a, b) => Math.hypot(a[0][0] - up[4][0], a[0][1] - up[4][1]) - Math.hypot(b[0][0] - up[4][0], b[0][1] - up[4][1]))[0];
    if (c && open > 0.13) { const [o, r] = c, U = curve(up), L = curve(down), yAt = (C, x) => { let b = 0, d = 1e9; for (let i = 0; i < C.length; i += 2) { const q = Math.abs(C[i] - x); if (q < d) { d = q; b = C[i + 1]; } } return b; };
      const ring = (R, need, clip) => { let run = [], first = null; const push = () => { if (run.length > 5) out.push({ p: run, need }); run = []; }; const pts = []; for (let a = 0; a < 48; a++) { const t = a / 48 * 6.2832 - 1.5708, x = o[0] + Math.cos(t) * R, y = o[1] + Math.sin(t) * R; pts.push([x, y, y > yAt(U, x) + (clip ? 0.3 / k : 0) && y < yAt(L, x) - (clip ? 0.3 / k : 0)]); } const s = pts.findIndex(q => !q[2]); if (s < 0) { out.push({ p: [...pts, pts[0]].flatMap(q => [q[0], q[1]]), need }); return; } for (let i = 1; i <= 48; i++) { const q = pts[(s + i) % 48]; if (q[2]) run.push(q[0], q[1]); else push(); } push(); };
      if (r * k > 6) { ring(r, 0.95, true); ring(r * 0.42, 0.8, true); } else ring(r * 0.62, 0.95, true); }
  });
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
  const oval = OVAL.map(P), lip = [...LIPS.top, ...LIPS.bottom.slice().reverse()].map(P), within = (g, x, y) => { let c = false; for (let i = 0, j = g.length - 1; i < g.length; j = i++) if ((g[i][1] > y) !== (g[j][1] > y) && x < (g[j][0] - g[i][0]) * (y - g[i][1]) / (g[j][1] - g[i][1] || 1e-6) + g[i][0]) c = !c; return c; };
  const ax = [(F[291][0] - F[61][0]) / mw, (F[291][1] - F[61][1]) / mw], c0 = mid(61, 291), nose = F[2], M = new Float32Array(w * h), beard = new Float32Array(w * h); let bn = 0, bd = 0;
  for (let y = Math.max(1, Math.floor(nose[1] - tall * 0.12)); y < Math.min(h - 1, F[152][1] + tall * 0.1); y++) for (let x = Math.max(1, Math.floor(c0[0] - mw * 1.4)); x < Math.min(w - 1, c0[0] + mw * 1.4); x++) {
    const u = (x - c0[0]) * ax[0] + (y - c0[1]) * ax[1], v = -(x - c0[0]) * ax[1] + (y - c0[1]) * ax[0]; if (within(lip, x, y) || !within(oval, x, y)) continue; const d = Math.max(0, Math.min(1, (deep - lum(x, y)) / 0.08 + 0.5));
    if (Math.abs(u) < mw * 0.78 && v < tall * (0.015 + 0.05 * Math.min(1, Math.abs(u) / (mw * 0.5))) && y > nose[1] - tall * 0.01 + Math.abs(u) * 0.12) M[y * w + x] = d; else if (v > 0) { beard[y * w + x] = d; bn++; bd += d; } }
  let hairy = false; { const n = 61, reach = mw * 0.8, top = [], T = [], C = [], sat = (x, y) => { const i = Math.max(0, Math.min(h - 1, Math.round(y))) * w + Math.max(0, Math.min(w - 1, Math.round(x))); return M[i]; }, e = tall * 0.004;
    for (let i = 0; i < n; i++) { const u = (i / (n - 1) * 2 - 1) * reach; let t = 0, c = 0; for (let v = -tall * 0.2; v < tall * 0.09; v += e) { const d = sat(c0[0] + ax[0] * u - ax[1] * v, c0[1] + ax[1] * u + ax[0] * v); t += d * e; c += d * e * v; } T.push(t); C.push(t > 0 ? c / t : 0); }
    const sm = (a, wt) => a.map((_, i) => { let s = 0, q = 0; for (let j = 0; j < n; j++) { const g = Math.exp(-((i - j) ** 2) / 12) * (wt ? wt[j] + 1e-6 : 1); s += g * a[j]; q += g; } return s / q; }), t = sm(T), c = sm(C, T), mid0 = (n - 1) / 2, thin = tall * 0.022; let a = mid0, b = mid0; while (a > 0 && t[a - 1] > thin) a--; while (b < n - 1 && t[b + 1] > thin) b++;
    H.why.push(t[mid0] / tall, (b - a) / (n - 1)); if (t[mid0] > tall * 0.02 && (b - a) * 2 * reach / (n - 1) > mw * 0.7 && Math.min(b - mid0, mid0 - a) > 0.45 * Math.max(b - mid0, mid0 - a)) { const at = (i, d) => { const u = (i / (n - 1) * 2 - 1) * reach, v = c[i] + d; return [c0[0] + ax[0] * u - ax[1] * v, c0[1] + ax[1] * u + ax[0] * v]; }, up = [], dn = [], k = Math.max(1, Math.round((b - a) / 10)); for (let i = a; i <= b; i += k) { const taper = Math.min(1, Math.sqrt(Math.min(i - a, b - i) / (k * 1.6))); up.push(at(i, -t[i] / 2 * taper)); if (i > a && i + k <= b) dn.push(at(i, t[i] / 2 * taper)); }
      out.push({ p: curve([...up, ...dn.reverse()], true), need: 0.97, loop: true }); hairy = true; for (let j = 1; j < 10; j++) { if (j === 5) continue; const i = Math.round(a + (b - a) * j / 10), lean = (j - 5) * mw * 0.022; const p = at(i, -t[i] * 0.3), q = at(i, t[i] * 0.3); out.push({ p: curve([[p[0] - ax[0] * lean * 0.3, p[1] - ax[1] * lean * 0.3], [q[0] + ax[0] * lean, q[1] + ax[1] * lean]]), need: 0.6 }); } } }
    H.why.push(bd / (bn || 1)); const full = bn && bd / bn > 0.72 ? blur(beard, w, h, tall * 0.012) : null; if (hairy) cover.push({ c: mid(61, 291), rx: mw * 0.95, ry: tall * 0.2, a: 0 });
  return { lines: out, cover, glasses, tall, beard: full, oval: F };
}

/* ---------- hair: its outline, and a few strands that go the way the hair goes ---------- */
function strands(H, hair, real, w, h, wide, rnd, down) {
  const L = new Float32Array(w * h); for (let i = 0; i < L.length; i++) L[i] = (H.rgba[4 * i] * 0.3 + H.rgba[4 * i + 1] * 0.59 + H.rgba[4 * i + 2] * 0.11) / 255;
  const S = blur(L, w, h, 1.6), a = new Float32Array(w * h), b = new Float32Array(w * h), e = new Float32Array(w * h); let n = 0, sx = 0, top = h, bot = 0, le = w, ri = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (hair[i] < 0.5) continue; n++; sx += x; if (y < top) top = y; if (y > bot) bot = y; if (x < le) le = x; if (x > ri) ri = x; if (hair[i] < 0.9) continue; const gx = S[i + 1] - S[i - 1], gy = S[i + w] - S[i - w]; a[i] = gx * gx - gy * gy; b[i] = 2 * gx * gy; e[i] = gx * gx + gy * gy; }
  if (n < 400) return []; const A = blur(a, w, h, wide * 0.035), B = blur(b, w, h, wide * 0.035), E = blur(e, w, h, wide * 0.035);
  const cx = sx / n, crown = down ? [cx, top - (bot - top) * 2] : H.face ? [cx + (ri - le) * 0.14, top - (ri - le) * 0.1] : [cx, top + Math.min(bot - top, ri - le) * 0.2], at = (f, x, y) => f[Math.max(0, Math.min(h - 1, y | 0)) * w + Math.max(0, Math.min(w - 1, x | 0))];
  const way = (x, y) => { let px = x - crown[0], py = y - crown[1]; const l = Math.hypot(px, py) || 1; px /= l; py /= l; const sw = 0.7 * Math.exp(-l / (wide * 0.35)), c0 = Math.cos(sw), s0 = Math.sin(sw); [px, py] = [px * c0 - py * s0, px * s0 + py * c0]; py += 0.5 * Math.min(1, l / (wide * 0.6)); // out from the crown, then down
    const t = Math.atan2(at(B, x, y), at(A, x, y)) / 2 + Math.PI / 2, co = Math.hypot(at(A, x, y), at(B, x, y)) / (at(E, x, y) + 1e-5), k = Math.max(0, co - 0.25) * 2.2; let tx = Math.cos(t), ty = Math.sin(t); if (tx * px + ty * py < 0) { tx = -tx; ty = -ty; } px += tx * k; py += ty * k; const m = Math.hypot(px, py) || 1; return [px / m, py / m]; };
  const gap = wide * 0.082, taken = [], free = (x, y, g) => { for (const q of taken) if (Math.abs(q[0] - x) < g && Math.abs(q[1] - y) < g && Math.hypot(q[0] - x, q[1] - y) < g) return false; return true; }, out = [];
  for (const p of real) for (const g of cut(p, (x, y) => free(x, y, gap * 0.8), 16)) { if (len(g) < wide * 0.12 || out.length > 40) continue; for (let i = 0; i < g.length; i += 6) taken.push([g[i], g[i + 1]]); out.push({ p: g, need: 0.75 }); }
  for (let t = 0; t < 900 && out.length < 60; t++) { const x0 = le + rnd() * (ri - le), y0 = top + rnd() * (bot - top); if (at(hair, x0, y0) < 0.97 || !free(x0, y0, gap)) continue; const want = wide * (0.26 + rnd() * 0.36), p = [];
    for (const sg of [-1, 1]) { let x = x0, y = y0, l = 0; const q = []; while (l < want / 2) { const [dx, dy] = way(x, y); x += dx * 2 * sg; y += dy * 2 * sg; l += 2; if (at(hair, x, y) < 0.8 || !free(x, y, gap * 0.62)) break; q.push(x, y); } p.push(q); }
    const l = [...flip(p[0]), x0, y0, ...p[1]]; if (len(l) < wide * 0.13) continue; for (let i = 0; i < l.length; i += 6) taken.push([l[i], l[i + 1]]); out.push({ p: l, need: 0.45 + rnd() * 0.35 }); }
  return out;
}

/* keeps only the biggest piece of a mask */
function alone(M, w, h, t) { const g = new Uint8Array(w * h); let best = null; for (let i = 0; i < g.length; i++) { if (g[i] || M[i] < t) continue; const st = [i], all = []; g[i] = 1; while (st.length) { const j = st.pop(), x = j % w; all.push(j); for (const q of [x ? j - 1 : -1, x < w - 1 ? j + 1 : -1, j - w, j + w]) if (q >= 0 && q < g.length && !g[q] && M[q] >= t) { g[q] = 1; st.push(q); } } if (!best || all.length > best.length) best = all; }
  if (!best) return; const o = new Uint8Array(w * h); for (const j of best) o[j] = 1; const near = blur(o, w, h, 2); for (let i = 0; i < M.length; i++) if (near[i] < 0.02) M[i] = 0; }
const firmly = (M, w, h) => blur(Float32Array.from(M, v => v > 0.5 ? 1 : 0), w, h, 3);
// drops bits of "person" that float on their own
function crumbs(cls, w, h) {
  const s = 4, W = Math.ceil(w / s), H = Math.ceil(h / s), g = new Int32Array(W * H), size = [0], at = (x, y) => cls[Math.min(h - 1, y * s + 1) * w + Math.min(w - 1, x * s + 1)];
  for (let i = 0; i < g.length; i++) { if (g[i] || !at(i % W, (i / W) | 0)) continue; const id = size.length, st = [i]; g[i] = id; let c = 0; while (st.length) { const j = st.pop(), x = j % W, y = (j / W) | 0; c++; for (const [a, b] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) if (a >= 0 && b >= 0 && a < W && b < H && !g[b * W + a] && at(a, b)) { g[b * W + a] = id; st.push(b * W + a); } } size.push(c); }
  const big = Math.max(...size); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (cls[i]) { const k = g[Math.min(H - 1, (y / s) | 0) * W + Math.min(W - 1, (x / s) | 0)]; if (k && size[k] < big * 0.05) cls[i] = 0; } }
}

/* ---------- the drawing ---------- */
/* in: w, h, line (255 = paper), cls (0 none, 1 hair, 2 skin, 3 face, 4 clothes, 5 worn things), sal (main thing 0..255), heads [{ x, y, k, w, h, line, rgba, face }]
   out: lines [{ p: [x, y, …], need: 0..1, kind }] with the most needed first */
export function draw(q) {
  const { w, h, line } = q, n = w * h, U = Math.max(w, h) / 1400, rnd = rand(11), cls = Uint8Array.from(q.cls); let some = 0; for (let i = 0; i < n; i++) if (cls[i]) some++; const people = some > n * 0.004;
  if (!people) { let s = 0; if (q.sal) for (let i = 0; i < n; i++) if (q.sal[i] > 110) s++; const ok = s > n * 0.03 && s < n * 0.8; for (let i = 0; i < n; i++) cls[i] = !ok || q.sal[i] > 80 ? 6 : 0; }
  if (people) crumbs(cls, w, h);
  const pen = new Float32Array(n), body = new Float32Array(n); for (let i = 0; i < n; i++) { pen[i] = 1 - line[i] / 255; body[i] = cls[i] ? 1 : 0; }
  const near = blur(body, w, h, 4 * U), far = blur(body, w, h, 26 * U), guide = new Float32Array(n);
  if (people) for (const f of [c => c > 0, c => c === 1, c => c === 2 || c === 3, c => c === 4]) { const m = new Float32Array(n); for (let i = 0; i < n; i++) m[i] = f(cls[i]) ? 1 : 0; const b = blur(m, w, h, 2.6 * U); for (let i = 0; i < n; i++) guide[i] = Math.max(guide[i], 4 * b[i] * (1 - b[i])); }
  const firm = new Float32Array(n); for (let i = 0; i < n; i++) firm[i] = pen[i] > 0.14 ? pen[i] : 0; const dens = blur(firm, w, h, 7 * U), mix = new Float32Array(n); for (let i = 0; i < n; i++) { const g = guide[i] * Math.max(0, 1 - dens[i] * 14); mix[i] = pen[i] * (1 + guide[i]) + 0.4 * g * g; } // a little help along the edge of the person
  const J = (x, y) => Math.max(0, Math.min(h - 1, y | 0)) * w + Math.max(0, Math.min(w - 1, x | 0)), edge = i => people && near[i] > 0.1 && near[i] < 0.9, heads = (q.heads || []).filter(H => H.line);
  const inHead = new Uint8Array(n), masks = []; for (const H of heads) { const N = H.w * H.h, w1 = H.w, h1 = H.h, ink = new Float32Array(N), M = new Float32Array(N), Ha = new Float32Array(N); let any = 0; for (let y = 0; y < h1; y++) for (let x = 0; x < w1; x++) { const i = y * w1 + x, c = cls[J(H.x + x * H.k, H.y + y * H.k)]; ink[i] = 1 - H.line[i] / 255; if (c === 1 || c === 3) any++; const worn = c === 1 || c === 3 || c === 5 ? H.worn[i] : 0; M[i] = Math.min(1, (H.hair[i] + H.skin[i] + worn) / 255); Ha[i] = H.hair[i] / 255; }
    if (any < N * 0.02) continue; // the people finder was wrong about this one
    alone(M, w1, h1, 0.5); for (let i = 0; i < N; i++) Ha[i] = Math.min(Ha[i], M[i]); const m = blur(M, w1, h1, 2.4), ha = blur(Ha, w1, h1, 2.4); let hn = 0, hs = 0, mn = 0; for (let i = 0; i < N; i++) { if (m[i] > 0.5) mn++; if (ha[i] > 0.5) { hn++; hs += Ha[i]; } }
    const wide = blur(M, w1, h1, 8); for (let y = Math.max(0, Math.ceil(H.y)); y < Math.min(h, H.y + (h1 - 1) * H.k); y++) for (let x = Math.max(0, Math.ceil(H.x)); x < Math.min(w, H.x + (w1 - 1) * H.k); x++) if (wide[Math.round((y - H.y) / H.k) * w1 + Math.round((x - H.x) / H.k)] > 0.12) inHead[y * w + x] = 1;
    H.see = { ink, m, ha, hairy: hn > mn * 0.06 && hs > hn * 0.8, w1, h1, N }; masks.push(H); }
  let out = []; const hem = new Uint8Array(n), hull = []; if (people) { const m = blur(body, w, h, 2.5 * U), k = blur(pen, w, h, 1.4 * U), rim = Math.round(7 * U), st = 2.5 * U; for (const l of loops(m, w, h, 0.5)) { if (areaOf(l) < 900 * U * U) continue; const z = round(snug(round(snug(l, k, w, h, Math.round(14 * U), st, 0.1), 5 * U, st), k, w, h, Math.round(6 * U), st, 0.02), 3 * U, st, 11 * U, 2.6 * U), c = z.length / 2 - 1; if (c < 12) continue;
    const ok = new Uint8Array(c), W1 = Math.round(26 * U / st); let bare = 0; for (let i = -W1; i <= W1; i++) { const j = (i % c + c) % c; bare += k[J(z[2 * j], z[2 * j + 1])] > 0.035 ? 1 : 0; } for (let i = 0; i < c; i++) { ok[i] = bare > (2 * W1 + 1) * 0.2 ? 1 : 0; const p = ((i - W1) % c + c) % c, q = (i + W1 + 1) % c; bare += (k[J(z[2 * q], z[2 * q + 1])] > 0.035 ? 1 : 0) - (k[J(z[2 * p], z[2 * p + 1])] > 0.035 ? 1 : 0); }
    let i0 = 0; const good = i => { const x = z[2 * i], y = z[2 * i + 1]; return ok[i] && x > 5 && y > 5 && x < w - 6 && y < h - 6 && !inHead[J(x, y)]; }; while (i0 < c && good(i0)) i0++; const runs = []; if (i0 >= c) runs.push(z); else { let run = []; for (let t = 1; t <= c; t++) { const i = (i0 + t) % c; if (good(i)) run.push(z[2 * i], z[2 * i + 1]); else { if (run.length > 8) runs.push(run); run = []; } } if (run.length > 8) runs.push(run); }
    for (const p of runs) { if (len(p) < 24 * U) continue; hull.push(p); for (let i = 0; i < p.length; i += 2) for (let v = -rim; v <= rim; v++) for (let u = -rim; u <= rim; u++) if (u * u + v * v <= rim * rim) hem[J(p[i] + u, p[i + 1] + v)] = 1; } } }
  const S = follow(mix, w, h, 1.6 * U, i => edge(i) ? 0.03 : cls[i] === 2 ? 0.032 : cls[i] ? 0.045 : 0.06, i => edge(i) ? 0.012 : cls[i] === 2 ? 0.014 : cls[i] ? 0.02 : 0.03);
  for (const o of join(join(S, 13 * U), 34 * U, 0.93)) { const pts = o.p; let ins = 0; for (let i = 0; i < pts.length; i += 2) if (cls[J(pts[i], pts[i + 1])]) ins++; const inner = ins > pts.length / 4; // a line that belongs to the person stops at the person's edge
    for (const p0 of cut(pts, (x, y) => { const j = J(x, y); return !inHead[j] && !hem[j] && (!people || (inner ? near[j] > 0.3 : near[j] < 0.75)); })) {
      let b = 0, e = 0, a = 0, sk = 0, al = 0; const k = p0.length / 2; for (let i = 0; i < k; i++) { const j = J(p0[2 * i], p0[2 * i + 1]); if (i && edge(j)) { const gx = near[j + 1] - near[j - 1], gy = near[j + w] - near[j - w], tx = p0[2 * i] - p0[2 * i - 2], ty = p0[2 * i + 1] - p0[2 * i - 1]; al += Math.abs(gx * ty - gy * tx) / (Math.hypot(gx, gy) * Math.hypot(tx, ty) + 1e-6); } if (!cls[j]) b++; if (edge(j)) e++; if (far[j] > 0.03) a++; if (cls[j] === 2) sk++; }
      const kind = b > k * 0.5 && e < k * 0.5 ? 'around' : e > k * 0.5 ? 'edge' : sk > k * 0.5 ? 'skin' : 'inside', p = kind === 'skin' ? soften(even(p0, 2 * U), 3 * U, 2 * U) : steady(even(p0, 2 * U), 4 * U, 12 * U, 2.6 * U, 2 * U), l = len(p); if (l < 9 * U || (kind === 'edge' && l < 45 * U && al < e * 0.62)) continue; let turn = 0; for (let i = 8; i < p.length - 8; i += 8) { const a1 = Math.atan2(p[i + 1] - p[i - 7], p[i] - p[i - 8]), a2 = Math.atan2(p[i + 9] - p[i + 1], p[i + 8] - p[i]); turn += Math.abs(Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1))); }
      out.push({ p, len: l / U, r: o.r, kind, by: a / k, turn, straight: Math.hypot(p[p.length - 2] - p[0], p[p.length - 1] - p[1]) / l }); } }
  for (const p of hull) out.push({ p, len: len(p) / U, r: 0.2, kind: 'edge', by: 1, turn: 0, straight: 0, hull: true });
  // stripes and weave: many lines side by side, going the same way
  const O = new Int32Array(n).fill(-1), dirOf = []; out.forEach((o, i) => { for (let k = 0; k < o.p.length; k += 2) O[J(o.p[k], o.p[k + 1])] = i; });
  out.forEach((o, me) => { const p = o.p; let c = 0, t = 0; for (let k = 4; k < p.length - 4; k += 6) { const dx = p[k + 2] - p[k - 2], dy = p[k + 3] - p[k - 1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l; t++; for (const s of [1, -1]) { const seen = new Set(); for (let d = 3; d < 40 * U; d++) { const X = p[k] + nx * d * s, Y = p[k + 1] + ny * d * s; if (X < 1 || Y < 1 || X >= w - 2 || Y >= h - 2) break; for (const j of [J(X, Y), J(X, Y) + 1]) { const u = O[j]; if (u < 0 || u === me || seen.has(u)) continue; const g = out[u].p; let bi = 0, bd = 1e9; for (let z = 0; z < g.length; z += 4) { const dd = (g[z] - X) ** 2 + (g[z + 1] - Y) ** 2; if (dd < bd) { bd = dd; bi = z; } } const a0 = Math.max(0, bi - 4), b0 = Math.min(g.length - 2, bi + 4), gx = g[b0] - g[a0], gy = g[b0 + 1] - g[a0 + 1]; if (Math.abs(gx * dx + gy * dy) > 0.88 * l * Math.hypot(gx, gy)) seen.add(u); } } c += seen.size; } } o.crowd = t ? c / t : 0; });
  for (const o of out) { const L = Math.sqrt(o.len / 45), c = 1 / (1 + Math.max(0, o.crowd - 0.8) * 1.5);
    if (o.hull) o.need = 0.9; else if (o.kind === 'edge') o.need = o.r * 14 * Math.min(1.6, L) + 0.25; else if (o.kind === 'skin') o.need = o.r * 9 * Math.min(1.5, L); else if (o.kind === 'inside') o.need = o.r * (people ? 6.4 : 8) * Math.min(1.8, L) * c * Math.min(1, o.len / 34);
    else { o.held = o.len > 80 && o.r > 0.04 && o.straight > 0.996 && o.turn < 0.35 + o.len / 700; o.need = o.r * 5 * Math.min(2, L) * c; } }
  // things held or leaned on: straight lines that meet a hand, or both sides of one object, and whatever carries on from them
  const skin = new Float32Array(n); for (let i = 0; i < n; i++) skin[i] = cls[i] === 2 ? 1 : 0; const bare = blur(skin, w, h, 14 * U), span = p => { const dx = p[p.length - 2] - p[0], dy = p[p.length - 1] - p[1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l, l]; };
  const held = out.filter(o => o.kind === 'around' && o.held); for (const o of held) { o.d = span(o.p); let t = 0; for (let i = 0; i < o.p.length; i += 4) if (bare[J(o.p[i], o.p[i + 1])] > 0.04) t++; o.hand = t; }
  const P = blur(pen, w, h, 1.4 * U), ridge = (x, y, nx, ny) => { let b = 0, bv = 0; for (let d = -3; d <= 3; d++) { const v = P[J(x + nx * d * U, y + ny * d * U)] - 0.5 * (P[J(x + nx * (d - 5) * U, y + ny * (d - 5) * U)] + P[J(x + nx * (d + 5) * U, y + ny * (d + 5) * U)]) - Math.abs(d) * 0.002; if (v > bv) { bv = v; b = d; } } return [b * U, bv]; };
  // a thing behind the person: their outline runs on past it, on both sides
  const behind = (x, y) => { const gx = near[J(x + 3, y)] - near[J(x - 3, y)], gy = near[J(x, y + 3)] - near[J(x, y - 3)], l = Math.hypot(gx, gy); if (l < 0.02) return false; const nx = gx / l, ny = gy / l, S = [0, 0]; for (const e of [0, 1]) for (let s = 6; s <= 18; s++) { const X = x + (e ? -ny : ny) * s * U, Y = y + (e ? nx : -nx) * s * U; let b = 0; for (let d = -7; d <= 7; d++) { const v = P[J(X + nx * d * U, Y + ny * d * U)] - 0.5 * (P[J(X + nx * (d - 5) * U, Y + ny * (d - 5) * U)] + P[J(X + nx * (d + 5) * U, Y + ny * (d + 5) * U)]); if (v > b) b = v; } S[e] += b / 13; } return Math.min(...S) > 0.05 && Math.min(...S) > 0.4 * Math.max(...S); };
  const side = (a, b) => { if (Math.abs(a.d[0] * b.d[0] + a.d[1] * b.d[1]) < 0.985) return [1e9, 0]; const f = (x, y) => [(x - a.p[0]) * a.d[0] + (y - a.p[1]) * a.d[1], (x - a.p[0]) * -a.d[1] + (y - a.p[1]) * a.d[0]], u = f(b.p[0], b.p[1]), v = f(b.p[b.p.length - 2], b.p[b.p.length - 1]), over = Math.min(a.d[2], Math.max(u[0], v[0])) - Math.max(0, Math.min(u[0], v[0])); return [Math.abs(u[1] + v[1]) / 2, over]; };
  const back = o => { if (o.back === undefined) { let m = 9, at = null; for (let i = 0; i < o.p.length; i += 2) { const v = Math.abs(near[J(o.p[i], o.p[i + 1])] - 0.5); if (v < m) { m = v; at = [o.p[i], o.p[i + 1]]; } } o.back = m < 0.45 ? behind(at[0], at[1]) : true; } return o.back; };
  const okd = new Set(held.filter(o => o.by > 0 && (o.hand > 1 || held.some(g => { if (g === o) return false; const s = side(o, g); return s[0] > 4 * U && s[0] < 45 * U && s[1] > 40 * U && (s[0] < 11 * U || !back(o)); })))); for (let more = true; more;) { more = false; for (const o of held) if (!okd.has(o)) for (const g of okd) { const s = side(g, o); if (s[0] < 30 * U) { okd.add(o); more = true; break; } } }
  for (const o of [...okd]) { let a = 0, b = 0; for (const g of okd) { if (g === o) continue; const s = side(g, o); if (s[0] > 32 * U || s[1] < o.d[2] * 0.6) continue; const z = (g.p[0] - o.p[0]) * -o.d[1] + (g.p[1] - o.p[1]) * o.d[0]; if (z > 3 * U) a++; if (z < -3 * U) b++; } if (a && b) o.shine = true; } for (const o of [...okd]) if (o.shine) okd.delete(o);
  for (const o of out) if (o.kind === 'around') { o.kind = okd.has(o) ? 'held' : 'around'; if (o.kind === 'held') o.need = 0.97; }
  // where the pencil saw such a thing pass in front of the person, it carries on; bare hands stay on top of it
  if (okd.size) {
    for (const o of okd) { o.p = steady(even(o.p, 2 * U), 8 * U, 40 * U, 8 * U, 2 * U); const m = o.p.length / 2; let own = 0; for (let i = 1; i < m; i++) own += ridge(o.p[2 * i], o.p[2 * i + 1], -o.d[1], o.d[0])[1] / (m - 1); o.own = own; o.over = []; o.more = []; }
    const runs = []; for (const o of okd) for (const e of [0, 1]) { const p = e ? o.p : flip(o.p), m = p.length / 2, back = Math.max(0, m - 90); if (m < 20) continue; const l0 = Math.hypot(p[2 * m - 2] - p[2 * back], p[2 * m - 1] - p[2 * back + 1]) || 1, ox = (p[2 * m - 2] - p[2 * back]) / l0, oy = (p[2 * m - 1] - p[2 * back + 1]) / l0, X0 = p[2 * m - 2], Y0 = p[2 * m - 1]; let off = 0, miss = 0, far0 = 0, last = 0, bare0 = 0; const pts = [];
      for (let t = 1; t < 700; t++) { const x = X0 + (ox * t * 2 - oy * off) * U, y = Y0 + (oy * t * 2 + ox * off) * U, j = J(x, y); if (x < 4 || y < 4 || x > w - 5 || y > h - 5 || inHead[j]) break; if (near[j] < 0.05) { if (++far0 > 12) break; } if (bare[j] > 0.42) { if (++bare0 > 70) break; pts.push([x, y, 2]); continue; } bare0 = 0; const [d, v] = ridge(x, y, -oy, ox), ok = v > Math.max(0.02, o.own * 0.4); if (ok) { off += Math.max(-0.3, Math.min(0.3, d / U * 0.4)); off = Math.max(-3 - t * 0.05, Math.min(3 + t * 0.05, off)); miss = 0; } else if (++miss > 26) break; pts.push([X0 + (ox * t * 2 - oy * off) * U, Y0 + (oy * t * 2 + ox * off) * U, ok ? 1 : 0]); }
      const door = pts.find(q => near[J(q[0], q[1])] > 0.5); runs.push({ o, e, pts, door, back: !!door && behind(door[0], door[1]) }); }
    for (const R of runs) { const { o, e, pts, door } = R; if (door && runs.every(q => q.back || !q.door || Math.hypot(q.door[0] - door[0], q.door[1] - door[1]) > 60 * U)) continue;
      let run = [], gap = 0, first = true; const push = () => { while (run.length && run[run.length - 1][2] !== 1) run.pop(); const good = run.filter(q => q[2] === 1).length, to = run.length ? run[run.length - 1][3] : 0, ends = pts.slice(to, to + 16).some(q => q[2] === 2 || near[J(q[0], q[1])] < 0.3); if (ends && run.length > 8 && good > run.length * 0.55) { const q = steady(even(run.flatMap(q => [q[0], q[1]]), 2 * U), 6 * U, 30 * U, 8 * U, 2 * U); o.over.push(q); if (first && run[0][3] < 10) { o.p = e ? [...o.p, ...q] : [...flip(q), ...o.p]; } else o.more.push(q); } run = []; gap = 0; first = false; };
      pts.forEach((q, t) => { if (q[2] === 2) return push(); if (q[2] === 0 && !run.length) return; if (q[2] === 0 && ++gap > 20) return push(); if (q[2] === 1) gap = 0; run.push([...q, t]); }); push(); }
    for (const o of [...okd]) for (const p of o.more) out.push({ ...o, p, len: len(p) / U, over: null, more: null });
    // between the two sides of it, nothing of the person shows
    for (const a of okd) for (const b of okd) { if (a === b) continue; for (const u of a.over) for (const v of b.over) { const A = span(u), B = span(v); if (Math.abs(A[0] * B[0] + A[1] * B[1]) < 0.98) continue; const f = (x, y) => [(x - u[0]) * A[0] + (y - u[1]) * A[1], (x - u[0]) * -A[1] + (y - u[1]) * A[0]], V0 = f(v[0], v[1]), V1 = f(v[v.length - 2], v[v.length - 1]), off = (V0[1] + V1[1]) / 2; if (off < 6 * U || off > 45 * U) continue; const lo = Math.max(0, Math.min(V0[0], V1[0])), hi = Math.min(A[2], Math.max(V0[0], V1[0])); if (hi - lo < 12 * U) continue;
      for (const o of out) { if (o.kind === 'held' || o.gone) continue; const parts = cut(o.p, (x, y) => { if (bare[J(x, y)] > 0.42) return true; const g = f(x, y), z = V0[1] + (V1[1] - V0[1]) * (g[0] - V0[0]) / ((V1[0] - V0[0]) || 1); return !(g[0] > lo - 3 * U && g[0] < hi + 3 * U && g[1] > -4 * U && g[1] < z + 4 * U); }, 8); if (parts.length === 1 && parts[0].length === o.p.length) continue; o.gone = true; for (const p of parts) if (len(p) > (o.kind === 'skin' ? 10 : 22) * U) out.push({ ...o, p, len: len(p) / U, gone: false }); } } }
    out = out.filter(o => !o.gone); }

  // heads are drawn from their own close-up
  const small = [];
  for (const H of masks) { const { ink, m, ha, hairy, w1, h1, N } = H.see;
    const F = H.face ? faceLines(H, ink, ha) : null, back = (p, sg) => (sg ? soften(even(p, 2), sg, 2) : p).map((v, i) => i % 2 ? H.y + v * H.k : H.x + v * H.k), put = (p, need, kind, sg) => { const z = back(p, sg), l = len(z); if (l < 2) return; small.push({ p: z, need, kind, len: l / U, small: true, keep: !sg }); };
    const covered = (x, y) => F && F.cover.some(c => { const dx = x - c.c[0], dy = y - c.c[1], a = Math.cos(c.a), b = Math.sin(c.a); return ((dx * a + dy * b) / c.rx) ** 2 + ((-dx * b + dy * a) / c.ry) ** 2 < 1; });
    const real = [], tall = F ? F.tall : Math.max(...H.box.slice(2)) / H.k * 0.8, soft = blur(ink, w1, h1, 1.3), had = new Uint8Array(N), rim = Math.max(3, Math.round(tall * 0.035)), inside = (x, y) => x > 3 && y > 3 && x < w1 - 4 && y < h1 - 4;
    const hug = (f, ok, need, least) => { for (const l of loops(f, w1, h1, 0.5)) { if (areaOf(l) < tall * tall * 0.02) continue; const z = round(snug(round(snug(l, soft, w1, h1, Math.round(tall * 0.04), 3), tall * 0.025, 2.5), soft, w1, h1, Math.max(3, Math.round(tall * 0.02)), 2.5, 0.02), tall * 0.014, 2.5, tall * 0.05, tall * 0.013); for (const p of arcs(z, (x, y) => inside(x, y) && ok(x, y), 8)) { if (len(p) < tall * least) continue; put(p, need, 'edge', 0); for (let i = 0; i < p.length; i += 2) for (let v = -rim; v <= rim; v++) for (let u = -rim; u <= rim; u++) if (u * u + v * v <= rim * rim) { const X = (p[i] | 0) + u, Y = (p[i + 1] | 0) + v; if (X >= 0 && Y >= 0 && X < w1 && Y < h1) had[Y * w1 + X] = 1; } } } };
    const at = (f, x, y) => f[Math.max(0, Math.min(h1 - 1, y | 0)) * w1 + Math.max(0, Math.min(w1 - 1, x | 0))]; const nk = blur(Float32Array.from(H.neck, (v, i) => Math.max(v / 255, cls[J(H.x + (i % w1) * H.k, H.y + ((i / w1) | 0) * H.k)] === 2 ? 1 : 0)), w1, h1, 5), mf = firmly(m, w1, h1), seenInk = blur(ink, w1, h1, 5), oval = F ? OVAL.map(i => H.face[i]) : []; hug(m, (x, y) => at(nk, x, y) < 0.2 || at(seenInk, x, y) > 0.13 || oval.some(q => Math.hypot(q[0] - x, q[1] - y) < tall * 0.12), 0.97, 0.08); if (hairy) hug(ha, (x, y) => at(mf, x, y) > 0.93 && !at(had, x, y), 0.93, 0.16);
    for (const o of join(follow(ink, w1, h1, 2.6, i => m[i] > 0.6 ? 0.045 : 9, () => 0.018, 5), 26)) for (const p of cut(o.p, (x, y) => at(m, x, y) > 0.5 && !at(had, x, y))) { const l = len(p); let hr = 0, cv = 0; const k = p.length / 2; for (let i = 0; i < k; i++) { if (at(ha, p[2 * i], p[2 * i + 1]) > 0.7) hr++; if (covered(p[2 * i], p[2 * i + 1])) cv++; }
      if (l < tall * 0.045) continue; if (hairy && hr > k * 0.6) { if (o.r > 0.05) for (const g of cut(p, (x, y) => at(ha, x, y) > 0.62)) if (len(g) > tall * 0.1) real.push([o.r * len(g), g]); continue; } // real strands the pencil saw
      if (cv > k * 0.45) continue; put(p, o.r * (F ? 1.7 : 4) * Math.min(F ? 1 : 2, Math.sqrt(l / (tall * 0.25))), 'face', 5); }
    if (F) for (const o of F.lines) put(o.soft ? soften(even(o.p, 2), o.soft, 2) : o.p, o.need, o.kind || 'face', 0);
    if (hairy) for (const o of strands(H, firmly(ha, w1, h1), real.sort((a, b) => b[0] - a[0]).map(q => q[1]), w1, h1, tall * 0.8, rnd)) put(o.p, o.need, 'hair', 4);
    if (F && F.beard) for (const o of strands(H, F.beard, [], w1, h1, tall * 0.55, rnd, true)) put(o.p, o.need, 'hair', 3); }
  if (q.debug) return { out, small };
  out = tidy([...small, ...out], w, h, U); return { lines: out.sort((a, b) => b.need - a.need), people };
}

/* No line twice, no crumbs, and ends that meet. */
function tidy(L, w, h, U) {
  L.sort((a, b) => (b.need * (b.small ? 1.3 : 1)) - (a.need * (a.small ? 1.3 : 1))); const own = new Int32Array(w * h), thick = new Uint8Array(w * h), dx = new Float32Array(w * h), dy = new Float32Array(w * h), out = []; let id = 0;
  for (const o of L) { const r = Math.max(1, Math.round((o.small ? 1.6 : o.kind === 'held' || o.kind === 'around' ? 7 : 4.2) * U)), p = o.p, k = p.length / 2, near = i => { const a = Math.max(0, i - 2), b = Math.min(k - 1, i + 2); let tx = p[2 * b] - p[2 * a], ty = p[2 * b + 1] - p[2 * a + 1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l; const X = Math.round(p[2 * i]), Y = Math.round(p[2 * i + 1]); for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) { if (u * u + v * v > r * r + 1) continue; const x = X + u, y = Y + v; if (x < 0 || y < 0 || x >= w || y >= h) continue; const j = y * w + x; if (own[j] && Math.abs(dx[j] * tx + dy[j] * ty) > 0.8) return true; } return false; };
    const c = []; for (let i = 0; i < k; i++) c.push(!o.keep && near(i)); const parts = [];
    if (!o.keep && o.kind !== 'edge' && o.kind !== 'held' && o.kind !== 'hair') { const cr = []; for (let i = 2; i < k - 2; i++) { let x = 0; for (let s = 0; s <= 1; s += 0.25) { const X = p[2 * i] + (p[2 * i + 2] - p[2 * i]) * s, Y = p[2 * i + 1] + (p[2 * i + 3] - p[2 * i + 1]) * s, j = Math.max(0, Math.min(h - 1, Math.round(Y))) * w + Math.max(0, Math.min(w - 1, Math.round(X))); if (thick[j]) x = 1; } if (x && (!cr.length || i - cr[cr.length - 1] > 2)) cr.push(i); else if (x) cr[cr.length - 1] = i; }
      let last = 0; const segs = []; for (const q of [...cr, k]) { segs.push([last, q]); last = q; } if (cr.length) { const L2 = segs.map(([a, b]) => len(p.slice(2 * a, 2 * b))), top = Math.max(...L2), all = L2.reduce((a, b) => a + b, 0); segs.forEach(([a, b], i) => { if (L2[i] < top && L2[i] < (o.small ? 10 : 34) * U || L2[i] < all * 0.2) for (let z = a; z < b; z++) c[z] = true; }); } } let run = []; for (let i = 0; i < k; i++) if (!c[i] || (i && i < k - 1 && !c[i - 1] && !c[i + 1])) run.push(p[2 * i], p[2 * i + 1]); else { if (run.length > 4) parts.push(run); run = []; } if (run.length > 4) parts.push(run);
    for (const g of parts) { const l = len(g); if (g.length < p.length && l < (o.small ? 4 : 12) * U) continue; id++; out.push({ ...o, p: g, len: l / U }); for (let i = 0; i < g.length; i += 2) { const a = Math.max(0, i - 4), b = Math.min(g.length - 2, i + 4), tx = g[b] - g[a], ty = g[b + 1] - g[a + 1], m = Math.hypot(tx, ty) || 1, j = Math.max(0, Math.min(h - 1, Math.round(g[i + 1]))) * w + Math.max(0, Math.min(w - 1, Math.round(g[i]))); own[j] = id; dx[j] = tx / m; dy[j] = ty / m; if (i + 2 < g.length) { const n = Math.ceil(Math.max(Math.abs(g[i + 2] - g[i]), Math.abs(g[i + 3] - g[i + 1])) * 1.5) || 1; for (let s = 0; s <= n; s++) { const X = Math.round(g[i] + (g[i + 2] - g[i]) * s / n), Y = Math.round(g[i + 1] + (g[i + 3] - g[i + 1]) * s / n); if (X >= 0 && Y >= 0 && X < w - 1 && Y < h) thick[Y * w + X] = thick[Y * w + X + 1] = 1; } } } } }
  return meet(out, w, h, U);
}
function meet(L, w, h, U) { // a line that stops just short of another one reaches it
  const at = new Int32Array(w * h).fill(-1); L.forEach((o, k) => { if (o.kind === 'hair' || (o.keep && o.kind !== 'edge')) return; for (let i = 0; i + 2 < o.p.length; i += 2) { const n = Math.ceil(Math.hypot(o.p[i + 2] - o.p[i], o.p[i + 3] - o.p[i + 1])) || 1; for (let s = 0; s < n; s++) { const x = Math.round(o.p[i] + (o.p[i + 2] - o.p[i]) * s / n), y = Math.round(o.p[i + 1] + (o.p[i + 3] - o.p[i + 1]) * s / n); if (x >= 0 && y >= 0 && x < w && y < h) at[y * w + x] = k; } } });
  L.forEach((o, k) => { if (o.kind === 'hair' || o.keep || o.kind === 'around' || o.len < 16) return; const p = o.p, n = p.length / 2; if (n < 4) return; for (const e of [0, 1]) { const a = e ? n - 1 : 0, b = e ? Math.max(0, n - 5) : Math.min(n - 1, 4); let dx = p[2 * a] - p[2 * b], dy = p[2 * a + 1] - p[2 * b + 1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l; const reach = (o.small ? 5 : 15) * U; let best = null, bd = 1e9; const X = p[2 * a], Y = p[2 * a + 1];
      for (let t = -6; t <= 6; t++) { const f = t * 0.09, cx = dx * Math.cos(f) - dy * Math.sin(f), cy = dx * Math.sin(f) + dy * Math.cos(f); for (let d = 0.5; d <= reach; d += 0.7) { const x = Math.round(X + cx * d), y = Math.round(Y + cy * d); if (x < 0 || y < 0 || x >= w || y >= h) break; const q = at[y * w + x]; if (q < 0 || q === k || L[q].kind === 'around' || (L[q].need < 0.85 && L[q].need < o.need)) continue; if (o.kind === 'held' && L[q].kind === 'held') break; const z = d * (1 + Math.abs(f)); if (z < bd) { bd = z; best = [x, y]; } break; } }
      if (best && bd > 1.2) { if (e) p.push(...best); else p.unshift(...best); } } });
  return L;
}
