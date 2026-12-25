/* Runs the pencil on this device, then turns what it drew into lines. */
import { draw } from './lines.js';
const url = p => new URL('../vendor/line/' + p, import.meta.url).href;
let ort = null, gpu = null, pencil = null, thing = null, buf = null;
async function engine(onGpu) {
  gpu = onGpu; ort = await import(url(onGpu ? 'ort.webgpu.min.mjs' : 'ort.wasm.min.mjs')); const f = onGpu ? 'ort-wasm-simd-threaded.asyncify' : 'ort-wasm-simd-threaded';
  ort.env.wasm.wasmPaths = { mjs: url(f + '.mjs'), wasm: url(f + '.wasm') }; ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1; ort.env.logLevel = 'error';
  pencil = await ort.InferenceSession.create(new Uint8Array(buf), { executionProviders: [onGpu ? 'webgpu' : 'wasm'], graphOptimizationLevel: 'all' });
}
async function start(b, no) { buf = b; let ok = false; if (!no) try { const a = navigator.gpu && await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); ok = !!a && a.features.has('shader-f16') && !(a.info && a.info.isFallbackAdapter); } catch {} if (ok) try { await engine(true); return; } catch (e) { console.warn('No graphics chip:', e.message); } await engine(false); }
const tensor = (rgba, w, h, mean = [0, 0, 0], sd = [1, 1, 1]) => { const n = w * h, f = new Float32Array(3 * n); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) f[c * n + i] = (rgba[4 * i + c] / 255 - mean[c]) / sd[c]; return new ort.Tensor('float32', f, [1, 3, h, w]); };
function resize(f, w, h, W, H) { const o = new Uint8Array(W * H); for (let y = 0; y < H; y++) { const v = Math.max(0, Math.min(h - 1.001, (y + 0.5) * h / H - 0.5)), j = v | 0, b = v - j; for (let x = 0; x < W; x++) { const u = Math.max(0, Math.min(w - 1.001, (x + 0.5) * w / W - 0.5)), i = u | 0, a = u - i, k = j * w + i, t = (f[k] * (1 - a) + f[k + 1] * a) * (1 - b) + (f[k + w] * (1 - a) + f[k + w + 1] * a) * b; o[y * W + x] = t < 0 ? 0 : t > 1 ? 255 : t * 255; } } return o; }
async function look(rgba, w, h, W, H) {
  const go = async () => { const r = await pencil.run({ image: tensor(rgba, w, h) }), t = r.lines || Object.values(r)[0], d = await t.getData(); return resize(d, w, h, W, H); };
  try { return await go(); } catch (e) { if (!gpu) throw e; console.warn('Graphics chip gave up:', e.message); await engine(false); return go(); }
}
async function main(rgba, model) { if (!thing) thing = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] }); const r = await thing.run({ [thing.inputNames[0]]: tensor(rgba, 320, 320, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]) }); return (await r[thing.outputNames[0]].getData()); }
const DO = {
  start: m => start(m.model, m.slow).then(() => ({ gpu })),
  look: async m => { const map = await look(m.rgba, m.w, m.h, m.W, m.H); return { map, pass: [map.buffer] }; },
  main: async m => { const f = await main(m.rgba, m.model), map = resize(f, 320, 320, m.W, m.H); return { map, pass: [map.buffer] }; },
  draw: m => { const r = draw(m.q), lines = r.lines.map(l => ({ p: Float32Array.from(l.p), need: l.need, kind: l.kind, small: !!l.small })); return { lines, people: r.people, pass: lines.map(l => l.p.buffer) }; },
};
let line = Promise.resolve(); onmessage = e => { const m = e.data; line = line.then(async () => { try { const { pass, ...r } = await DO[m.do](m); postMessage({ id: m.id, ...r }, pass || []); } catch (x) { postMessage({ id: m.id, error: String(x && x.message || x) }); } }); };
