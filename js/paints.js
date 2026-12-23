/* The paints a person owns: a list to pick from, words they can type, and a reader that finds them in a photo. */
// Typical look of each paint straight from the tube. Brands differ, so the photo reader is the better guide.
export const LIST = [
  ['Titanium white', '#f7f6f0', 'white zinc'], ['Ivory black', '#1b1a1c', 'black mars carbon lamp'], ['Payne’s grey', '#39424e', 'paynes payne gray'], ['Grey', '#8b8d8f', 'gray neutral'], ['Silver', '#b4b7ba', 'metallic'],
  ['Lemon yellow', '#f6e51f', 'light yellow'], ['Cadmium yellow', '#fbbf0f', 'yellow medium chrome golden mid'], ['Yellow ochre', '#c98f2b', 'ochre'], ['Naples yellow', '#f0d597', 'cream'], ['Gold', '#b98a2e', 'metallic golden'],
  ['Orange', '#ee6d14', 'cadmium'], ['Peach', '#f5c09a', 'flesh skin tint'], ['Coral', '#ee6f5b', 'salmon'],
  ['Vermilion', '#e23d1f', 'scarlet light red'], ['Cadmium red', '#cf2a1e', 'red primary'], ['Crimson', '#8e1230', 'alizarin crimson lake maroon deep red'], ['Magenta', '#b4156b', 'quinacridone primary'], ['Rose', '#e0527f', 'pink rose hot pink'], ['Light pink', '#f3b6c2', 'baby pink pastel'],
  ['Violet', '#4f2674', 'purple dioxazine'], ['Lavender', '#a995cf', 'lilac light purple'],
  ['Ultramarine blue', '#23308f', 'blue ultramarine royal'], ['Cobalt blue', '#1f51a8', 'cobalt'], ['Prussian blue', '#14294a', 'navy indigo prussian dark blue'], ['Phthalo blue', '#0d3b7c', 'primary cyan-blue thalo'], ['Cerulean blue', '#1f86bd', 'cerulean cyan'], ['Sky blue', '#8cc7e6', 'light blue'], ['Turquoise', '#109a9b', 'teal aqua'],
  ['Viridian', '#0e6b55', 'emerald deep green'], ['Phthalo green', '#06594a', 'thalo dark green'], ['Sap green', '#4d6b22', 'sap'], ['Green', '#2b8a3e', 'permanent green medium'], ['Light green', '#8cc34a', 'leaf lime green yellow'], ['Olive', '#6b6a2a', 'olive green'],
  ['Raw sienna', '#b0742f', 'sienna'], ['Burnt sienna', '#8a3d1d', 'rust brown red'], ['Burnt umber', '#4d3122', 'brown dark brown umber'], ['Raw umber', '#6a5337', 'umber'], ['Tan', '#c9a27a', 'beige sand'],
].map(([name, hex, also]) => ({ name, hex, also }));
const by = n => { const p = LIST.find(p => p.name === n); return { name: p.name, hex: p.hex }; };
export const SETS = {
  'Basic 6': ['Titanium white', 'Ivory black', 'Cadmium yellow', 'Cadmium red', 'Ultramarine blue', 'Burnt umber'].map(by),
  'Student 12': ['Titanium white', 'Ivory black', 'Lemon yellow', 'Cadmium yellow', 'Yellow ochre', 'Vermilion', 'Crimson', 'Ultramarine blue', 'Cerulean blue', 'Viridian', 'Sap green', 'Burnt umber'].map(by),
  'Big 24': ['Titanium white', 'Ivory black', 'Grey', 'Lemon yellow', 'Cadmium yellow', 'Yellow ochre', 'Orange', 'Peach', 'Vermilion', 'Cadmium red', 'Crimson', 'Magenta', 'Rose', 'Violet', 'Lavender', 'Ultramarine blue', 'Cobalt blue', 'Cerulean blue', 'Turquoise', 'Viridian', 'Sap green', 'Light green', 'Burnt sienna', 'Burnt umber'].map(by),
};
const FIRST = { red: 'Cadmium red', blue: 'Ultramarine blue', yellow: 'Cadmium yellow', white: 'Titanium white', black: 'Ivory black', green: 'Green', brown: 'Burnt umber', purple: 'Violet', pink: 'Rose', grey: 'Grey', gray: 'Grey', 'light blue': 'Sky blue', 'dark blue': 'Prussian blue', 'dark green': 'Phthalo green', 'light green': 'Light green', skin: 'Peach' };
export function search(q) {
  q = q.trim().toLowerCase(); if (!q) return [];
  const score = p => { const n = p.name.toLowerCase(), a = n + ' ' + p.also; if (FIRST[q] === p.name) return 5; if (n === q) return 5; if (n.startsWith(q)) return 4; if (n.includes(q)) return 3; if (a.includes(q)) return 2; return q.split(/\s+/).every(w => a.includes(w)) ? 1 : 0; };
  return LIST.map(p => [score(p), p]).filter(x => x[0]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
}
export const parse = text => text.split(/[,;\n]| and /i).map(t => search(t)[0]).filter(Boolean).map(p => ({ name: p.name, hex: p.hex }));

const L1 = v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4, G1 = v => Math.max(0, Math.min(255, Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))));
export function lab(r, g, b) { const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0514 * b), m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b), s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b); return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s]; }
export const hexLab = h => { const n = parseInt(h.slice(1), 16); return lab(L1((n >> 16) / 255), L1(((n >> 8) & 255) / 255), L1((n & 255) / 255)); };
const hx = (r, g, b) => '#' + [r, g, b].map(v => G1(v).toString(16).padStart(2, '0')).join('');
const dist = (a, b) => Math.hypot(a[0] - b[0], 1.6 * (a[1] - b[1]), 1.6 * (a[2] - b[2]));
export function nameFor(hex) { const c = hexLab(hex), C = Math.hypot(c[1], c[2]); let best = null, bd = 9; for (const p of LIST) { if (/metallic/.test(p.also)) continue; const q = hexLab(p.hex), d = Math.hypot((c[0] - q[0]) * 0.7, 3.4 * (c[1] - q[1]), 3.4 * (c[2] - q[2])) + (C > 0.05 && Math.hypot(q[1], q[2]) < 0.03 ? 0.2 : 0); if (d < bd) { bd = d; best = p.name; } } return best; }

export function describe(hex) { const n = nameFor(hex), d = hexLab(hex)[0] - hexLab(LIST.find(p => p.name === n).hex)[0]; return Math.abs(d) < 0.035 ? `Close to ${n}` : `${n}, a ${Math.abs(d) > 0.1 ? 'lot' : 'little'} ${d > 0 ? 'lighter' : 'darker'}`; }

// Reads a photo of tubes, pans, bottles or dabs. Returns a reader that can also be asked "what colour is here?"
export function readPhoto(source) {
  const s = 380 / Math.max(source.width, source.height), w = Math.round(source.width * s), h = Math.round(source.height * s), N = w * h;
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.filter = 'blur(1px)'; g.drawImage(source, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data, R = new Float32Array(N), Gr = new Float32Array(N), B = new Float32Array(N); for (let i = 0; i < N; i++) { R[i] = L1(px[4 * i] / 255); Gr[i] = L1(px[4 * i + 1] / 255); B[i] = L1(px[4 * i + 2] / 255); }
  let gain = [1, 1, 1];
  const set = (r, gg, b) => { const t = 0.88; gain = [t / Math.max(r, 0.05), t / Math.max(gg, 0.05), t / Math.max(b, 0.05)].map(v => Math.max(0.6, Math.min(3, v))); };
  { // the brightest nearly-grey tenth of the photo is probably paper, a wall or a palette
    const pick = []; for (let i = 0; i < N; i += 3) { const m = Math.max(R[i], Gr[i], B[i]), n = Math.min(R[i], Gr[i], B[i]); if (n > 0.16 && n / m > 0.5) pick.push([R[i] + Gr[i] + B[i], i]); }
    if (pick.length > N / 3 * 0.04) { pick.sort((a, b) => b[0] - a[0]); const k = pick.slice(Math.floor(pick.length * 0.03), Math.max(20, Math.floor(pick.length * 0.2))); let r = 0, gg = 0, b = 0; for (const [, i] of k) { r += R[i]; gg += Gr[i]; b += B[i]; } set(r / k.length, gg / k.length, b / k.length); } }
  const col = i => [Math.min(1, R[i] * gain[0]), Math.min(1, Gr[i] * gain[1]), Math.min(1, B[i] * gain[2])];
  const middle = list => { // the honest colour of a patch: skip its shine and its shadow
    const a = list.map(i => { const c = col(i); return [c[0] * 0.3 + c[1] * 0.6 + c[2] * 0.1, c]; }).sort((p, q) => p[0] - q[0]), k = a.slice(Math.floor(a.length * 0.35), Math.max(1, Math.ceil(a.length * 0.8))), o = [0, 0, 0]; for (const [, c] of k) for (let j = 0; j < 3; j++) o[j] += c[j] / k.length; return hx(...o); };
  const at = (fx, fy, rad = 0.012) => { const x = fx * w, y = fy * h, r = Math.max(2, rad * Math.max(w, h)), l = []; for (let v = Math.max(0, y - r | 0); v <= Math.min(h - 1, y + r); v++) for (let u = Math.max(0, x - r | 0); u <= Math.min(w - 1, x + r); u++) if ((u - x) ** 2 + (v - y) ** 2 <= r * r) l.push(v * w + u); return middle(l); };
  const white = (fx, fy) => { const x = Math.round(fx * w), y = Math.round(fy * h); let r = 0, gg = 0, b = 0, n = 0; for (let v = Math.max(0, y - 3); v <= Math.min(h - 1, y + 3); v++) for (let u = Math.max(0, x - 3); u <= Math.min(w - 1, x + 3); u++) { const i = v * w + u; r += R[i]; gg += Gr[i]; b += B[i]; n++; } set(r / n, gg / n, b / n); };
  const find = () => {
    const P = Array.from({ length: N }, (_, i) => { const c = lab(...col(i)); return [c[0] * 0.55, c[1] * 1.7, c[2] * 1.7, c[0]]; });
    const K = 26, C = [P[(h >> 1) * w + (w >> 1)].slice()], D = new Float32Array(N).fill(9); while (C.length < K) { let b = 0, bi = 0; const q = C[C.length - 1]; for (let i = 0; i < N; i += 5) { const d = (P[i][0] - q[0]) ** 2 + (P[i][1] - q[1]) ** 2 + (P[i][2] - q[2]) ** 2; if (d < D[i]) D[i] = d; if (D[i] > b) { b = D[i]; bi = i; } } C.push(P[bi].slice()); }
    const id = new Uint8Array(N), near = i => { let b = 9, k = 0; for (let j = 0; j < K; j++) { const c = C[j], d = (P[i][0] - c[0]) ** 2 + (P[i][1] - c[1]) ** 2 + (P[i][2] - c[2]) ** 2; if (d < b) { b = d; k = j; } } return k; };
    for (let t = 0; t < 7; t++) { const S = C.map(() => [0, 0, 0, 0]); for (let i = 0; i < N; i += 3) { const s = S[near(i)]; s[0] += P[i][0]; s[1] += P[i][1]; s[2] += P[i][2]; s[3]++; } S.forEach((s, j) => { if (s[3]) C[j] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; }); }
    for (let i = 0; i < N; i++) id[i] = near(i);
    // same paint in light and shade counts as one
    const up = C.map((_, i) => i), top = i => { while (up[i] !== i) i = up[i]; return i; };
    for (let a = 0; a < K; a++) for (let b = a + 1; b < K; b++) { const ca = Math.hypot(C[a][1], C[a][2]), cb = Math.hypot(C[b][1], C[b][2]), dh = Math.abs(Math.atan2(C[a][1] * C[b][2] - C[a][2] * C[b][1], C[a][1] * C[b][1] + C[a][2] * C[b][2])), dl = Math.abs(C[a][0] - C[b][0]) / 0.55; if ((ca > 0.1 && cb > 0.1 && dh < 0.16 && dl < 0.24 && Math.abs(ca - cb) < 0.13) || (ca < 0.05 && cb < 0.05 && dl < 0.1)) up[top(b)] = top(a); }
    for (let i = 0; i < N; i++) id[i] = top(id[i]);
    const seen = new Uint8Array(N), out = [], st = [];
    for (let s0 = 0; s0 < N; s0++) { if (seen[s0]) continue; const m = id[s0], l = []; let rim = 0, x0 = w, x1 = 0, y0 = h, y1 = 0; st.push(s0); seen[s0] = 1;
      while (st.length) { const i = st.pop(), x = i % w, y = (i / w) | 0; l.push(i); if (!x || !y || x === w - 1 || y === h - 1) rim++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; for (const [j, ok] of [[i - 1, x], [i + 1, x < w - 1], [i - w, y], [i + w, y < h - 1]]) if (ok && !seen[j] && id[j] === m) { seen[j] = 1; st.push(j); } }
      const a = l.length / N; if (a < 0.0012 || a > 0.3 || rim > (w + h) * 0.22) continue;
      const box = (x1 - x0 + 1) * (y1 - y0 + 1), solid = l.length / box; if (solid < 0.3) continue;
      const hex = middle(l), c = hexLab(hex), ch = Math.hypot(c[1], c[2]); let cx = 0, cy = 0; for (const i of l) { cx += i % w; cy += (i / w) | 0; } cx /= l.length; cy /= l.length; let bi = l[0], bd = 1e9; for (const i of l) { const d = (i % w - cx) ** 2 + (((i / w) | 0) - cy) ** 2; if (d < bd) { bd = d; bi = i; } }
      let sc = Math.sqrt(a) * solid * (ch + 0.01); if (ch < 0.055 && ch > 0.02 && c[0] > 0.2 && c[0] < 0.5 && solid > 0.6 && a > 0.004) sc *= 0.6; else if (ch < 0.045) { if (!((c[0] > 0.93 || c[0] < 0.3) && solid > 0.6 && a > 0.004 && !rim)) continue; sc = Math.sqrt(a) * solid * 0.06; }
      out.push({ hex, x: (bi % w + 0.5) / w, y: (((bi / w) | 0) + 0.5) / h, sc, a }); }
    out.sort((p, q) => q.sc - p.sc); const keep = []; for (const p of out) { if (keep.length >= 24) break; if (p.sc < out[0].sc * 0.06) break; if (keep.some(k => dist(hexLab(k.hex), hexLab(p.hex)) < 0.075)) continue; keep.push(p); }
    return keep.map(p => ({ hex: p.hex, name: nameFor(p.hex), x: p.x, y: p.y }));
  };
  return { at, white, find };
}
