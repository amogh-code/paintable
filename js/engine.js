/* The tracing engine. Runs in a worker. A picture goes in, a sheet of numbered shapes comes out.
   Order of work: calm the picture, choose colours (from the paints, if given), give every dot a colour,
   remove shapes no brush could paint, walk the borders, smooth them, find room for every number. */
'use strict';
importScripts('../vendor/spectral.js');

const LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) { const c = i / 255; LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
const gam = c => Math.max(0, Math.min(255, Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055))));
// a and b are stretched so that a step in hue counts about as much as the eye says it does
const AB = 1.6;
function lin2lab(r, g, b) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    AB * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s),
    AB * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s)];
}
function lab2hex(L, A, B) {
  const a = A / AB, b = B / AB;
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const v = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return '#' + v.map(x => gam(x).toString(16).padStart(2, '0')).join('');
}
function hex2lab(h) { const n = parseInt(h.slice(1), 16); return lin2lab(LIN[n >> 16], LIN[(n >> 8) & 255], LIN[n & 255]); }
const d2 = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;

/* ---------- 1. calm the picture: eight windows around each dot, the calmest ones win ---------- */
function calm(L, A, B, w, h, radius) {
  const W = w + 1, n = W * (h + 1);
  const sL = new Float64Array(n), sA = new Float64Array(n), sB = new Float64Array(n), sQ = new Float64Array(n);
  for (let y = 0; y < h; y++) {
    let a = 0, b = 0, c = 0, q = 0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x, l = L[i], u = A[i], v = B[i];
      a += l; b += u; c += v; q += l * l + u * u + v * v;
      const k = (y + 1) * W + x + 1;
      sL[k] = sL[k - W] + a; sA[k] = sA[k - W] + b; sB[k] = sB[k - W] + c; sQ[k] = sQ[k - W] + q;
    }
  }
  const oL = new Float32Array(w * h), oA = new Float32Array(w * h), oB = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, r = radius(x, y);
    if (r < 1) { oL[i] = L[i]; oA[i] = A[i]; oB[i] = B[i]; continue; }
    const hf = r >> 1;
    let tw = 0, tl = 0, ta = 0, tb = 0;
    for (let k = 0; k < 8; k++) {
      let x0, x1, y0, y1;
      switch (k) {
        case 0: x0 = x - r; x1 = x; y0 = y - r; y1 = y; break;
        case 1: x0 = x; x1 = x + r; y0 = y - r; y1 = y; break;
        case 2: x0 = x - r; x1 = x; y0 = y; y1 = y + r; break;
        case 3: x0 = x; x1 = x + r; y0 = y; y1 = y + r; break;
        case 4: x0 = x - r; x1 = x; y0 = y - hf; y1 = y + hf; break;
        case 5: x0 = x; x1 = x + r; y0 = y - hf; y1 = y + hf; break;
        case 6: x0 = x - hf; x1 = x + hf; y0 = y - r; y1 = y; break;
        default: x0 = x - hf; x1 = x + hf; y0 = y; y1 = y + r;
      }
      if (x0 < 0) x0 = 0; if (y0 < 0) y0 = 0; if (x1 >= w) x1 = w - 1; if (y1 >= h) y1 = h - 1;
      const a = y0 * W + x0, b = y0 * W + x1 + 1, c = (y1 + 1) * W + x0, d = (y1 + 1) * W + x1 + 1, m = 1 / ((x1 - x0 + 1) * (y1 - y0 + 1));
      const ml = (sL[d] - sL[b] - sL[c] + sL[a]) * m, ma = (sA[d] - sA[b] - sA[c] + sA[a]) * m, mb = (sB[d] - sB[b] - sB[c] + sB[a]) * m;
      let v = (sQ[d] - sQ[b] - sQ[c] + sQ[a]) * m - ml * ml - ma * ma - mb * mb;
      v = v < 0 ? 0 : v; v = 1 / (v + 2e-5); v = v * v * v * v;
      tw += v; tl += ml * v; ta += ma * v; tb += mb * v;
    }
    oL[i] = tl / tw; oA[i] = ta / tw; oB[i] = tb / tw;
  }
  return [oL, oA, oB];
}

// Did calming wipe out something small that stands alone, like an earring? Mark the place so it is drawn finer.
function spare(raw, S, w, h, fw, fh, F, base) {
  const n = fw * fh, E = new Float32Array(n), c = new Float32Array(n), W = fw + 1, T = new Float64Array(W * (fh + 1)); let d = [0, 1, 2].map(() => new Float32Array(n));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, k = (y >> 2) * fw + (x >> 2); c[k]++; for (let j = 0; j < 3; j++) d[j][k] += raw[j][i] - S[j][i]; }
  for (let k = 0; k < n; k++) E[k] = Math.hypot(d[0][k], d[1][k], d[2][k]) / c[k];
  for (let y = 0; y < fh; y++) { let a = 0; for (let x = 0; x < fw; x++) { a += E[y * fw + x]; T[(y + 1) * W + x + 1] = T[y * W + x + 1] + a; } }
  const mean = (x, y, r) => { const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r), x1 = Math.min(fw - 1, x + r), y1 = Math.min(fh - 1, y + r); return (T[(y1 + 1) * W + x1 + 1] - T[y0 * W + x1 + 1] - T[(y1 + 1) * W + x0] + T[y0 * W + x0]) / ((x1 - x0 + 1) * (y1 - y0 + 1)); };
  const a = Math.max(1, Math.round(base * 0.16)), b = Math.round(base * 1.6), g = Math.max(2, Math.round(base * 0.42)), G = Float32Array.from(F); let any = 0;
  for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) { const m = mean(x, y, a); if (m < 0.09 || m < 5 * mean(x, y, b)) continue; any++;
    for (let v = Math.max(0, y - g); v <= Math.min(fh - 1, y + g); v++) for (let u = Math.max(0, x - g); u <= Math.min(fw - 1, x + g); u++) if ((u - x) ** 2 + (v - y) ** 2 <= g * g) { const k = v * fw + u; G[k] = Math.min(G[k], F[k] * 0.42); } }
  return any ? G : null;
}

/* ---------- 2. colours ---------- */
function gather(S, w, h, fine, stretch) {
  const G = 26, m = new Map();
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    const i = y * w + x, L = stretch(S[0][i]), a = S[1][i], b = S[2][i];
    const k = ((L * G) | 0) * 10000 + (((a + 0.8) * G) | 0) * 100 + (((b + 0.8) * G) | 0);
    const f = fine(x, y), wt = f < 1 ? 1 / f : 1;
    let c = m.get(k); if (!c) m.set(k, c = [0, 0, 0, 0]);
    c[0] += L * wt; c[1] += a * wt; c[2] += b * wt; c[3] += wt; c[4] = (c[4] || 0) + 1;
  }
  const out = []; let all = 0;
  for (const c of m.values()) all += c[4];
  for (const c of m.values()) { const z = c[3]; out.push({ p: [c[0] / z, c[1] / z, c[2] / z], w: Math.pow(c[4] / all, 0.62) * Math.pow(z / c[4], 1.6) }); }
  return out;
}
function kmeans(bins, k, rounds = 24) {
  k = Math.min(k, bins.length);
  const C = [], D = bins.map(() => 1e9);
  let best = bins.reduce((a, b) => b.w > a.w ? b : a);
  while (C.length < k) { // start from the colours furthest from any already chosen
    C.push(best.p.slice()); let top = -1;
    bins.forEach((b, i) => { D[i] = Math.min(D[i], d2(b.p, C[C.length - 1])); const s = D[i] * b.w; if (s > top) { top = s; best = b; } });
    if (top <= 1e-7) break;
  }
  let W;
  for (let r = 0; r < rounds; r++) {
    const S = C.map(() => [0, 0, 0, 0]);
    for (const b of bins) { let bi = 0, bd = 1e9; for (let j = 0; j < C.length; j++) { const d = d2(b.p, C[j]); if (d < bd) { bd = d; bi = j; } } const s = S[bi]; s[0] += b.p[0] * b.w; s[1] += b.p[1] * b.w; s[2] += b.p[2] * b.w; s[3] += b.w; }
    S.forEach((s, j) => { if (s[3]) C[j] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
    W = S.map(s => s[3]);
  }
  return C.map((p, i) => ({ p, w: W[i] })).filter(c => c.w > 0);
}

/* Paint is not light. Mixing follows Kubelka and Munk: every pigment soaks up and scatters each wavelength.
   parts is counted in brush-loads; white and other pale paints scatter more, hence the square root of brightness. */
function pigment(hex) {
  const c = new spectral.Color(hex);
  return { KS: Array.from(c.KS), s: Math.sqrt(Math.max(0.012, c.luminance)) };
}
function blend(list) {
  const n = list[0][0].KS.length, R = new Array(n);
  let t = 0; for (const [p, f] of list) t += p.s * f;
  for (let i = 0; i < n; i++) { let k = 0; for (const [p, f] of list) k += p.KS[i] * p.s * f; k /= t; R[i] = 1 + k - Math.sqrt(k * k + 2 * k); }
  const s = new spectral.Color(R).lRGB.map(v => Math.max(0, Math.min(1, v)));
  return lin2lab(s[0], s[1], s[2]);
}
function mixes(paints, allow) {
  const P = paints.map(p => pigment(p.hex)), lab = paints.map(p => hex2lab(p.hex));
  const out = paints.map((p, i) => ({ p: lab[i], parts: [[i, 1]], cost: 0 }));
  if (!allow) return out;
  const pairs = [[1, 1], [2, 1], [1, 2], [3, 1], [1, 3], [6, 1], [1, 6], [12, 1], [1, 12]];
  for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) for (const [a, b] of pairs)
    out.push({ p: blend([[P[i], a], [P[j], b]]), parts: [[i, a], [j, b]], cost: a + b > 4 ? 0.00025 : 0.00012 });
  let light = 0, dark = 0; lab.forEach((c, i) => { if (c[0] > lab[light][0]) light = i; if (c[0] < lab[dark][0]) dark = i; });
  const few = P.length <= 9;
  for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) for (let k = j + 1; k < P.length; k++) {
    if (!few && ![i, j, k].includes(light) && ![i, j, k].includes(dark)) continue;
    for (const [a, b, c] of [[1, 1, 1], [2, 1, 1], [1, 2, 1], [1, 1, 2], [4, 1, 1], [1, 4, 1], [1, 1, 4], [8, 1, 1], [1, 8, 1], [1, 1, 8], [8, 2, 1], [8, 1, 2]])
      out.push({ p: blend([[P[i], a], [P[j], b], [P[k], c]]), parts: [[i, a], [j, b], [k, c]], cost: 0.0006 });
  }
  const seen = new Set(), few2 = []; // many recipes land on the same colour; keep the simplest one
  for (const c of out.sort((a, b) => a.cost - b.cost)) { const k = Math.round(c.p[0] * 45) * 40000 + Math.round((c.p[1] + 1) * 45) * 200 + Math.round((c.p[2] + 1) * 45); if (c.parts.length > 1 && seen.has(k)) continue; seen.add(k); few2.push(c); }
  return few2;
}
function choose(bins, cand, n) {
  const cl = kmeans(bins, 90, 10), K = cl.length, M = cand.length;
  const T = new Float32Array(K * M);
  for (let j = 0; j < M; j++) for (let i = 0; i < K; i++) T[j * K + i] = d2(cl[i].p, cand[j].p) + cand[j].cost;
  const near = new Float32Array(K).fill(4), pick = [];
  const gain = j => { let s = 0; for (let i = 0; i < K; i++) { const d = near[i] - T[j * K + i]; if (d > 0) s += d * cl[i].w; } return s; };
  const refresh = () => { near.fill(4); for (const j of pick) for (let i = 0; i < K; i++) if (T[j * K + i] < near[i]) near[i] = T[j * K + i]; };
  const next = () => { let b = -1, bg = 1e-7; for (let j = 0; j < M; j++) { const g = gain(j); if (g > bg) { bg = g; b = j; } } return b; };
  while (pick.length < n) { const j = next(); if (j < 0) break; pick.push(j); refresh(); }
  for (let r = 0; r < 3; r++) for (let q = 0; q < pick.length; q++) { // give up each colour once and see if a better one exists
    const old = pick.splice(q, 1)[0]; refresh(); const j = next(); pick.splice(q, 0, j < 0 ? old : j); refresh();
  }
  let err = 0, tw = 0; for (let i = 0; i < K; i++) { err += Math.sqrt(near[i]) * cl[i].w; tw += cl[i].w; }
  return { list: [...new Set(pick)].map(j => cand[j]), err: err / tw };
}
const SHOP = [['Titanium white', '#f7f6f0'], ['Black', '#1b1a1c'], ['Lemon yellow', '#f6e51f'], ['Yellow ochre', '#c98f2b'], ['Cadmium red', '#d9291c'], ['Crimson', '#8e1230'], ['Magenta', '#b4156b'], ['Ultramarine blue', '#23308f'], ['Cerulean blue', '#1f86bd'], ['Phthalo green', '#06594a'], ['Sap green', '#4d6b22'], ['Burnt sienna', '#8a3d1d'], ['Burnt umber', '#4d3122'], ['Orange', '#ee6d14'], ['Violet', '#4f2674'], ['Turquoise', '#109a9b']];

/* ---------- 3 & 4. every dot gets a colour, then shapes too small for a brush are absorbed ---------- */
function assign(S, w, h, pal, stretch) {
  const out = new Uint8Array(w * h), n = pal.length, memo = new Map();
  for (let i = 0; i < out.length; i++) {
    const L = stretch(S[0][i]), a = S[1][i], b = S[2][i];
    const k = ((L * 200) | 0) * 1048576 + (((a + 1) * 200) | 0) * 1024 + (((b + 1) * 200) | 0);
    let v = memo.get(k);
    if (v === undefined) { let bd = 1e9; v = 0; for (let j = 0; j < n; j++) { const p = pal[j].p, d = (L - p[0]) ** 2 + (a - p[1]) ** 2 + (b - p[2]) ** 2; if (d < bd) { bd = d; v = j; } } memo.set(k, v); }
    out[i] = v;
  }
  return out;
}
function vote(lab, w, h, n, radius) {
  const out = new Uint8Array(lab.length), cnt = new Uint16Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, me = lab[i], r = radius(x, y);
    if (r < 1 || (x > 0 && y > 0 && x < w - 1 && y < h - 1 && lab[i - 1] === me && lab[i + 1] === me && lab[i - w] === me && lab[i + w] === me)) { out[i] = me; continue; }
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r), x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
    cnt.fill(0); const rr = (r + 0.4) * (r + 0.4);
    for (let v = y0; v <= y1; v++) { const m = Math.sqrt(rr - (v - y) * (v - y)) | 0, a = Math.max(x0, x - m), b = Math.min(x1, x + m); for (let k = v * w + a, e = v * w + b; k <= e; k++) cnt[lab[k]]++; }
    let b = me; for (let j = 0; j < n; j++) if (cnt[j] > cnt[b]) b = j;
    out[i] = b;
  }
  return out;
}
// distance (in dots) from every dot to the nearest border of its own shape
function depth(id, w, h, edge) {
  const D = new Float32Array(w * h), E = edge ? 1 : 1e6, q = Math.SQRT2;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const m = id[i]; let d = 1e6;
    if (x) d = Math.min(d, id[i - 1] === m ? D[i - 1] + 1 : 1); else d = E;
    if (y) { d = Math.min(d, id[i - w] === m ? D[i - w] + 1 : 1); if (x) d = Math.min(d, id[i - w - 1] === m ? D[i - w - 1] + q : 1.2); if (x < w - 1) d = Math.min(d, id[i - w + 1] === m ? D[i - w + 1] + q : 1.2); } else d = Math.min(d, E);
    D[i] = d;
  }
  for (let y = h - 1, i = w * h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--, i--) {
    const m = id[i]; let d = D[i];
    if (x < w - 1) d = Math.min(d, id[i + 1] === m ? D[i + 1] + 1 : 1); else d = Math.min(d, E);
    if (y < h - 1) { d = Math.min(d, id[i + w] === m ? D[i + w] + 1 : 1); if (x < w - 1) d = Math.min(d, id[i + w + 1] === m ? D[i + w + 1] + q : 1.2); if (x) d = Math.min(d, id[i + w - 1] === m ? D[i + w - 1] + q : 1.2); } else d = Math.min(d, E);
    D[i] = d;
  }
  return D;
}
function shapes(lab, w, h) {
  const id = new Int32Array(w * h).fill(-1), st = new Int32Array(w * h), col = [];
  for (let s = 0; s < id.length; s++) {
    if (id[s] >= 0) continue;
    const k = col.length, c = lab[s]; col.push(c); let t = 0; st[t++] = s; id[s] = k;
    while (t) { const i = st[--t], x = i % w; 
      if (x && id[i - 1] < 0 && lab[i - 1] === c) { id[i - 1] = k; st[t++] = i - 1; }
      if (x < w - 1 && id[i + 1] < 0 && lab[i + 1] === c) { id[i + 1] = k; st[t++] = i + 1; }
      if (i >= w && id[i - w] < 0 && lab[i - w] === c) { id[i - w] = k; st[t++] = i - w; }
      if (i < id.length - w && id[i + w] < 0 && lab[i + w] === c) { id[i + w] = k; st[t++] = i + w; } }
  }
  return { id, col };
}
// cut off arms and necks thinner than the brush, unless they are strong lines (an eyelid, an ink outline)
function trim(lab, w, h, S, stretch, pal, rmin) {
  const D = depth(lab, w, h, false), N = w * h, G = new Float32Array(N), q = Math.SQRT2;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) G[i] = D[i] >= rmin(x, y) ? 0 : 1e6;
  for (let p = 0; p < 2; p++) {
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { let g = G[i]; if (!g) continue; const m = lab[i];
      if (x && lab[i - 1] === m) g = Math.min(g, G[i - 1] + 1); if (y) { if (lab[i - w] === m) g = Math.min(g, G[i - w] + 1); if (x && lab[i - w - 1] === m) g = Math.min(g, G[i - w - 1] + q); if (x < w - 1 && lab[i - w + 1] === m) g = Math.min(g, G[i - w + 1] + q); } G[i] = g; }
    for (let y = h - 1, i = N - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--, i--) { let g = G[i]; if (!g) continue; const m = lab[i];
      if (x < w - 1 && lab[i + 1] === m) g = Math.min(g, G[i + 1] + 1); if (y < h - 1) { if (lab[i + w] === m) g = Math.min(g, G[i + w] + 1); if (x < w - 1 && lab[i + w + 1] === m) g = Math.min(g, G[i + w + 1] + q); if (x && lab[i + w - 1] === m) g = Math.min(g, G[i + w - 1] + q); } G[i] = g; }
  }
  const out = Uint8Array.from(lab), Q = new Int32Array(N), loose = new Uint8Array(N); let t = 0, hd = 0;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (G[i] > rmin(x, y) * 1.25 + 0.6) loose[i] = 1;
  for (let i = 0; i < N; i++) if (!loose[i]) { const x = i % w; if ((x && loose[i - 1]) || (x < w - 1 && loose[i + 1]) || (i >= w && loose[i - w]) || (i < N - w && loose[i + w])) Q[t++] = i; }
  if (!t) return lab;
  const wait = Uint8Array.from(loose);
  while (hd < t) { const i = Q[hd++], x = i % w; const go = j => { if (wait[j]) { wait[j] = 0; out[j] = out[i]; Q[t++] = j; } };
    if (x) go(i - 1); if (x < w - 1) go(i + 1); if (i >= w) go(i - w); if (i < N - w) go(i + w); }
  // look at each loose piece as a whole: does losing it hurt the drawing?
  const seen = new Uint8Array(N), st = [];
  for (let s = 0; s < N; s++) { if (!loose[s] || seen[s]) continue;
    const m = lab[s], piece = []; st.push(s); seen[s] = 1; let md = 0, dl = 0;
    while (st.length) { const i = st.pop(), x = i % w; piece.push(i); if (D[i] > md) md = D[i]; dl += Math.sqrt(d2(pal[m].p, pal[out[i]].p));
      const go = j => { if (loose[j] && !seen[j] && lab[j] === m) { seen[j] = 1; st.push(j); } };
      if (x) go(i - 1); if (x < w - 1) go(i + 1); if (i >= w) go(i - w); if (i < N - w) go(i + w); }
    const r = rmin(s % w, (s / w) | 0);
    if (dl / piece.length > 0.2 && md >= Math.max(1.4, r * 0.42) && piece.length > r * r * 5) for (const i of piece) out[i] = m;
  }
  return out;
}
function absorb(lab, w, h, pal, rmin) {
  const { id, col } = shapes(lab, w, h), n = col.length, D = depth(id, w, h, false);
  const area = new Float64Array(n), deep = new Float32Array(n), need = new Float32Array(n), nb = Array.from({ length: n }, () => new Map());
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const a = id[i]; area[a]++; if (D[i] > deep[a]) { deep[a] = D[i]; } need[a] += rmin(x, y);
    if (x < w - 1 && id[i + 1] !== a) { const b = id[i + 1]; nb[a].set(b, (nb[a].get(b) || 0) + 1); nb[b].set(a, (nb[b].get(a) || 0) + 1); }
    if (y < h - 1 && id[i + w] !== a) { const b = id[i + w]; nb[a].set(b, (nb[a].get(b) || 0) + 1); nb[b].set(a, (nb[b].get(a) || 0) + 1); }
  }
  for (let a = 0; a < n; a++) need[a] /= area[a];
  const up = Int32Array.from({ length: n }, (_, i) => i), root = a => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; };
  const heap = Array.from({ length: n }, (_, i) => i).sort((a, b) => area[a] - area[b]);
  const join = (a, b) => { // a disappears into b
    up[a] = b; const z = area[a] + area[b]; need[b] = (need[a] * area[a] + need[b] * area[b]) / z; area[b] = z; deep[b] = Math.max(deep[a], deep[b]);
    nb[b].delete(a);
    for (const [c, l] of nb[a]) { if (c === b) continue; nb[c].delete(a); nb[c].set(b, (nb[c].get(b) || 0) + l); nb[b].set(c, (nb[b].get(c) || 0) + l); }
    nb[a].clear();
  };
  const settle = b => { for (;;) { let c = -1; for (const k of nb[b].keys()) if (col[k] === col[b]) { c = k; break; } if (c < 0) return b; if (area[c] > area[b]) { join(b, c); b = c; } else join(c, b); } };
  for (let pass = 0; pass < 2; pass++) for (const a of heap) {
    if (up[a] !== a || !nb[a].size) continue;
    const r = need[a]; if (deep[a] >= r && area[a] >= r * r * 11) continue;
    let tot = 0; for (const l of nb[a].values()) tot += l;
    let b = -1, bs = 1e9, bd = 0;
    for (const [c, l] of nb[a]) { const d = Math.sqrt(d2(pal[col[a]].p, pal[col[c]].p)), s = (d + 0.02) / Math.pow(l / tot, 0.5); if (s < bs) { bs = s; b = c; bd = d; } }
    // small but striking (the light in an eye) may stay at half the size
    if (bd > 0.2 && deep[a] >= Math.max(1.4, r * 0.5) && area[a] >= r * r * 2) continue;
    join(a, b); settle(b);
  }
  const out = new Uint8Array(lab.length); for (let i = 0; i < out.length; i++) out[i] = col[root(id[i])];
  return out;
}

/* ---------- 5. walk every border once, so two neighbours always share the same line ---------- */
function borders(id, w, h) {
  const at = (x, y) => x < 0 || y < 0 || x >= w || y >= h ? -1 : id[y * w + x];
  const W = w + 1, H = h + 1, hz = new Uint8Array(W * H), vt = new Uint8Array(W * H), deg = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = y * W + x;
    if (x < w && at(x, y - 1) !== at(x, y)) { hz[k] = 1; deg[k]++; deg[k + 1]++; }
    if (y < h && at(x - 1, y) !== at(x, y)) { vt[k] = 1; deg[k]++; deg[k + W]++; } }
  const knot = k => deg[k] > 2 || k === 0 || k === w || k === h * W || k === h * W + w;
  const arcs = [];
  const walk = (k, dir) => { // 0 right 1 down 2 left 3 up
    const pts = [k % W, (k / W) | 0], x0 = k % W, y0 = (k / W) | 0, first = k; let L, R;
    if (dir === 0) { L = at(x0, y0 - 1); R = at(x0, y0); } else if (dir === 1) { L = at(x0, y0); R = at(x0 - 1, y0); } else if (dir === 2) { L = at(x0 - 1, y0); R = at(x0 - 1, y0 - 1); } else { L = at(x0 - 1, y0 - 1); R = at(x0, y0 - 1); }
    for (;;) {
      if (dir === 0) { hz[k] = 2; k += 1; } else if (dir === 1) { vt[k] = 2; k += W; } else if (dir === 2) { k -= 1; hz[k] = 2; } else { k -= W; vt[k] = 2; }
      pts.push(k % W, (k / W) | 0);
      if (knot(k) || k === first) break;
      if (dir !== 2 && hz[k] === 1) dir = 0; else if (dir !== 3 && vt[k] === 1) dir = 1; else if (dir !== 0 && k % W && hz[k - 1] === 1) dir = 2; else if (k >= W && vt[k - W] === 1) dir = 3; else break;
    }
    arcs.push({ pts, L, R, a: first, b: k, loop: first === k && !knot(k) });
  };
  for (let k = 0; k < W * H; k++) if (deg[k] && knot(k)) { if (hz[k] === 1) walk(k, 0); if (vt[k] === 1) walk(k, 1); if (k % W && hz[k - 1] === 1) walk(k, 2); if (k >= W && vt[k - W] === 1) walk(k, 3); }
  for (let k = 0; k < W * H; k++) if (hz[k] === 1) walk(k, 0);
  return arcs;
}
function smooth(arcs, w, h, sigma) {
  const run = (P, loop, s) => { const n = P.length / 2, r = Math.ceil(s * 2.6), g = []; let t = 0; for (let k = -r; k <= r; k++) { const v = Math.exp(-k * k / (2 * s * s)); g.push(v); t += v; }
    const m = n - 1, O = new Float32Array(P.length);
    for (let i = 0; i < n; i++) { let x = 0, y = 0; for (let k = -r; k <= r; k++) { let j = i + k, px, py; const v = g[k + r];
        if (loop) { j = ((j % m) + m) % m; px = P[2 * j]; py = P[2 * j + 1]; }
        else if (j < 0) { j = Math.min(m, -j); px = 2 * P[0] - P[2 * j]; py = 2 * P[1] - P[2 * j + 1]; }
        else if (j > m) { j = Math.max(0, 2 * m - j); px = 2 * P[2 * m] - P[2 * j]; py = 2 * P[2 * m + 1] - P[2 * j + 1]; }
        else { px = P[2 * j]; py = P[2 * j + 1]; }
        x += px * v; y += py * v; } O[2 * i] = x / t; O[2 * i + 1] = y / t; }
    if (!loop) { O[0] = P[0]; O[1] = P[1]; O[2 * m] = P[2 * m]; O[2 * m + 1] = P[2 * m + 1]; } return O; };
  const ends = new Map();
  for (const a of arcs) { a.rim = a.L < 0 || a.R < 0; if (a.rim) { a.S = Float32Array.from(a.pts); continue; }
    const n = a.pts.length / 2, mx = a.pts[2 * (n >> 1)], my = a.pts[2 * (n >> 1) + 1]; a.s = Math.min(sigma(mx, my), Math.max(0.8, n / 5)); a.S = run(a.pts, a.loop, a.s); }
  // let meeting points drift to where the lines around them want to be
  for (const a of arcs) { if (a.loop) continue; const n = a.S.length / 2, t = Math.min(3, n - 1);
    for (const [k, i] of [[a.a, t], [a.b, n - 1 - t]]) { let e = ends.get(k); if (!e) ends.set(k, e = [0, 0, 0, 0]); if (a.rim) e[3] = 1; e[0] += a.S[2 * i]; e[1] += a.S[2 * i + 1]; e[2]++; } }
  for (const a of arcs) { if (a.loop || a.rim) continue; const P = Float32Array.from(a.pts), n = P.length / 2;
    const ea = ends.get(a.a), eb = ends.get(a.b);
    if (!ea[3]) { P[0] = ea[0] / ea[2]; P[1] = ea[1] / ea[2]; } if (!eb[3]) { P[2 * n - 2] = eb[0] / eb[2]; P[2 * n - 1] = eb[1] / eb[2]; }
    a.S = run(P, false, a.s); }
  for (const a of arcs) { // thin out the points
    const S = a.S, n = S.length / 2; if (a.rim) { a.P = [S[0], S[1], S[2 * n - 2], S[2 * n - 1]]; continue; }
    const step = Math.max(1, Math.min(4, Math.round(a.s * 1.3))), m = Math.max(a.loop ? 4 : 1, Math.round((n - 1) / step)), P = [];
    for (let k = 0; k <= m; k++) { const i = Math.round(k * (n - 1) / m); P.push(S[2 * i], S[2 * i + 1]); }
    a.P = P; }
}

/* ---------- 6. numbers ---------- */
function places(id, col, w, h, mm, rminPx) {
  const D = depth(id, w, h, true), n = col.length, best = new Int32Array(n).fill(-1), area = new Float64Array(n), box = new Float32Array(n * 4);
  for (let a = 0; a < n; a++) { box[a * 4] = 1e9; box[a * 4 + 1] = 1e9; }
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const a = id[i]; area[a]++; if (best[a] < 0 || D[i] > D[best[a]]) best[a] = i; const o = a * 4; if (x < box[o]) box[o] = x; if (y < box[o + 1]) box[o + 1] = y; if (x > box[o + 2]) box[o + 2] = x; if (y > box[o + 3]) box[o + 3] = y; }
  const small = 1.55 * mm, big = 3.3 * mm, fit = 0.66, marks = [], lone = [];
  const size = d => Math.max(small, Math.min(big, d / fit * 0.8));
  const cell = 6 * mm, grid = new Map(), key = (x, y) => ((y / cell) | 0) * 4096 + ((x / cell) | 0);
  const add = m => { marks.push(m); const k = key(m.x, m.y); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(m); };
  const clear = (x, y, r) => { const cx = (x / cell) | 0, cy = (y / cell) | 0; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) for (const m of grid.get((cy + v) * 4096 + cx + u) || []) if ((m.x - x) ** 2 + (m.y - y) ** 2 < (r + m.s * 0.62) ** 2) return false; return true; };
  const spots = Array.from({ length: n }, () => null), far = 42 * mm;
  for (let y = 4; y < h; y += 4) for (let x = 4; x < w; x += 4) { const i = y * w + x, a = id[i]; if (area[a] > far * far * 0.55 && D[i] > small * 1.3) (spots[a] || (spots[a] = [])).push(i); }
  for (let a = 0; a < n; a++) { const i = best[a], d = D[i];
    if (d < small * fit) { lone.push(a); continue; }
    const mine = [[i % w + 0.5, ((i / w) | 0) + 0.5]]; add({ x: mine[0][0], y: mine[0][1], s: size(d), r: a });
    if (spots[a]) for (const j of spots[a].sort((p, q) => D[q] - D[p])) { const x = j % w, y = (j / w) | 0; if (mine.every(p => (p[0] - x) ** 2 + (p[1] - y) ** 2 > far * far)) { mine.push([x, y]); add({ x, y, s: size(Math.min(D[j], big)), r: a }); } } }
  // shapes too small to hold a number get one next door, with a short line back
  for (const a of lone) { const i = best[a], x = i % w + 0.5, y = ((i / w) | 0) + 0.5, r = small * 0.7; let ok = null;
    for (let ring = 1.6; ring < 7 && !ok; ring += 0.5) for (let t = 0; t < 16; t++) { const u = x + Math.cos(t * Math.PI / 8) * ring * mm, v = y + Math.sin(t * Math.PI / 8) * ring * mm; if (u < r || v < r || u > w - r || v > h - r) continue;
      const j = (v | 0) * w + (u | 0); if (D[j] > r * 0.8 && id[j] !== a && clear(u, v, r)) { ok = [u, v]; break; } }
    if (ok) add({ x: ok[0], y: ok[1], s: small, r: a, to: [x, y] }); else add({ x, y, s: Math.max(small * 0.62, D[i] / fit), r: a }); }
  return { marks, area, box, best };
}

let keep = null; // the last calmed picture, so moving a slider is quick
function run(job) {
  const t0 = performance.now(), { w, h, o } = job, N = w * h, say = p => postMessage({ step: p, id: job.id });
  if (job.rgba) { const px = new Uint8ClampedArray(job.rgba), L = new Float32Array(N), A = new Float32Array(N), B = new Float32Array(N);
    for (let i = 0; i < N; i++) { const c = lin2lab(LIN[px[4 * i]], LIN[px[4 * i + 1]], LIN[px[4 * i + 2]]); L[i] = c[0]; A[i] = c[1]; B[i] = c[2]; }
    keep = { raw: [L, A, B], sig: '' }; }
  const fw = Math.ceil(w / 4), fh = Math.ceil(h / 4); let F = job.fine || new Float32Array(fw * fh).fill(1); const fine = (x, y) => F[(y >> 2) * fw + (x >> 2)];
  const mm = Math.max(w, h) / o.paper;                       // dots per millimetre on paper
  const base = Math.max(1.6, o.brush / 2 * mm);              // smallest half-width a shape may have
  const rmin = (x, y) => Math.max(1.35, base * fine(x, y));
  say('calm');
  const sig = base.toFixed(2) + '|' + (job.fineSig || '');
  if (keep.sig !== sig) {
    const rad = k => (x, y) => { const r = Math.round(base * fine(x, y) * k); return r > 11 ? 11 : r < 1 ? 1 : r; };
    const go = () => { let S = calm(...keep.raw, w, h, rad(1.1)); S = calm(...S, w, h, rad(1)); return calm(...S, w, h, rad(0.8)); };
    keep.S = go(); keep.F = F; const G = spare(keep.raw, keep.S, w, h, fw, fh, F, base); if (G) { F = keep.F = G; keep.S = go(); }
    keep.sig = sig;
  } else F = keep.F;
  const S = keep.S;
  say('colours');
  const hist = new Uint32Array(1001); for (let i = 0; i < N; i += 3) hist[Math.max(0, Math.min(1000, Math.round(S[0][i] * 1000)))]++;
  const pct = p => { let s = 0; const t = p * N / 3; for (let i = 0; i <= 1000; i++) { s += hist[i]; if (s >= t) return i / 1000; } return 1; };
  let lo = pct(0.015), hi = pct(0.985), tl = lo, th = hi;
  if (hi - lo > 0.15 && hi - lo < 0.62) { const g = Math.min(1.35, 0.62 / (hi - lo)), m = (lo + hi) / 2; tl = Math.max(0.08, m - (hi - lo) * g / 2); th = Math.min(0.97, m + (hi - lo) * g / 2); } // a dull photo gets a little more contrast
  let cand = null, need = null;
  if (o.paints && o.paints.length) { cand = mixes(o.paints, o.mix); let a = 1, b = 0; for (const c of cand) { a = Math.min(a, c.p[0]); b = Math.max(b, c.p[0]); } if (b - a > 0.08) { tl = Math.max(tl, a); th = Math.min(th, b); if (th - tl < 0.1) { tl = a; th = b; } } }
  const sc = hi > lo ? (th - tl) / (hi - lo) : 1, stretch = Math.abs(sc - 1) < 0.01 && Math.abs(tl - lo) < 0.01 ? v => v : v => Math.max(0, Math.min(1, tl + (v - lo) * sc));
  const bins = gather(S, w, h, fine, stretch);
  let pal, err = 0;
  if (cand) {
    const c = choose(bins, cand, o.colours); pal = c.list; err = c.err;
  } else pal = kmeans(bins, o.colours).map(c => ({ p: c.p, parts: null }));
  { // two colours nobody could tell apart on the canvas become one
    const kept = []; for (const c of pal) if (!kept.some(k => Math.sqrt(d2(k.p, c.p)) < (Math.min(k.p[0], c.p[0]) < 0.28 ? 0.085 : 0.042))) kept.push(c); pal = kept; }
  if (!pal.length) pal = [{ p: [0.5, 0, 0], parts: null }];
  say('shapes');
  let lab = assign(S, w, h, pal, stretch); const vr = (x, y) => Math.max(1, Math.min(7, Math.round(base * fine(x, y) * 0.85)));
  lab = vote(lab, w, h, pal.length, vr); lab = vote(lab, w, h, pal.length, vr);
  lab = absorb(lab, w, h, pal, (x, y) => rmin(x, y) * 0.45);
  lab = trim(lab, w, h, S, stretch, pal, rmin); lab = absorb(lab, w, h, pal, rmin); lab = trim(lab, w, h, S, stretch, pal, rmin); lab = absorb(lab, w, h, pal, rmin);
  // number the colours that survived, light to dark
  const used = new Uint32Array(pal.length); for (const v of lab) used[v]++;
  const ord = pal.map((_, i) => i).filter(i => used[i]).sort((a, b) => pal[b].p[0] - pal[a].p[0]), num = new Uint8Array(pal.length); ord.forEach((v, i) => num[v] = i);
  for (let i = 0; i < N; i++) lab[i] = num[lab[i]]; pal = ord.map(i => ({ ...pal[i], share: used[i] / N }));
  say('lines');
  const { id, col } = shapes(lab, w, h), arcs = borders(id, w, h);
  smooth(arcs, w, h, (x, y) => Math.max(1.3, Math.min(7, 1.3 * base * fine(Math.min(w - 1, x), Math.min(h - 1, y)))));
  say('numbers');
  const pl = places(id, col, w, h, mm, base);
  // pack
  let np = 0; for (const a of arcs) np += a.P.length; const pts = new Float32Array(np), off = new Uint32Array(arcs.length + 1), side = new Int32Array(arcs.length * 2), knots = new Int32Array(arcs.length * 2), force = new Float32Array(arcs.length);
  let q = 0; arcs.forEach((a, i) => { off[i] = q; pts.set(a.P, q); q += a.P.length; side[2 * i] = a.L; side[2 * i + 1] = a.R; knots[2 * i] = a.loop ? -1 : a.a; knots[2 * i + 1] = a.loop ? -1 : a.b; force[i] = a.rim ? 1 : Math.sqrt(d2(pal[col[a.L]].p, pal[col[a.R]].p)); }); off[arcs.length] = q;
  const res = { id: job.id, w, h, mm, pal: pal.map(p => ({ hex: lab2hex(...p.p), parts: p.parts, share: p.share })), regions: { col: Uint8Array.from(col), area: Float32Array.from(pl.area), box: pl.box }, map: id, arcs: { pts, off, side, knots, force }, marks: pl.marks, err, ms: Math.round(performance.now() - t0) };
  postMessage(res, [pts.buffer, off.buffer, side.buffer, knots.buffer, force.buffer, id.buffer, pl.box.buffer]);
  // the sheet is on its way; now see whether one more tube would make a real difference
  if (cand) { let top = 0; if (err > 0.035) for (const [name, hex] of SHOP) { const l = hex2lab(hex); if (o.paints.some(p => d2(hex2lab(p.hex), l) < 0.012)) continue; // which one extra tube would help most?
      const e = choose(bins, o.mix && o.paints.length <= 12 ? mixes([...o.paints, { hex }], true) : cand.concat([{ p: l, parts: [], cost: 0 }]), o.colours).err; if (err - e > top) { top = err - e; need = { name, hex, gain: (err - e) / err }; } }
    if (need && need.gain < 0.12) need = null;
    postMessage({ id: job.id, need }); }
}
onmessage = e => { try { if (e.data.mixOnly) { const P = e.data.mixOnly; postMessage({ id: e.data.id, hex: lab2hex(...blend(P.map(([h, n]) => [pigment(h), n]))) }); } else run(e.data); } catch (x) { postMessage({ id: e.data.id, error: String(x && x.stack || x) }); } };
