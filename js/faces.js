/* Finds faces so eyes and lips get finer shapes than a wall does. Runs on this device; the picture is not sent anywhere. */
let ready = null;
const url = p => new URL('../vendor/face/' + p, import.meta.url).href;
export const tasks = async () => [await import('../vendor/face/vision_bundle.mjs'), { wasmLoaderPath: url('vision_wasm_internal.js'), wasmBinaryPath: url('vision_wasm_internal.wasm') }];
function load() {
  return ready || (ready = (async () => {
    const [{ FaceLandmarker }, files] = await tasks();
    return FaceLandmarker.createFromOptions(files,
      { baseOptions: { modelAssetPath: url('face_landmarker.task'), delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 6, minFaceDetectionConfidence: 0.4 });
  })().catch(e => { ready = null; throw e; }));
}
export const warm = () => { load().catch(() => {}); };
// one face, close up: every landmark, in the canvas's own dots
export const faceIn = async cv => { const f = (await load()).detect(cv).faceLandmarks; if (!f.length) return null; const size = l => Math.hypot(l[10].x - l[152].x, l[10].y - l[152].y), mid = l => Math.hypot(l[4].x - 0.5, l[4].y - 0.5); const l = f.sort((a, b) => size(b) - mid(b) - (size(a) - mid(a)))[0]; return l.map(p => [p.x * cv.width, p.y * cv.height]); };
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const PARTS = [
  [[33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7], 0.3, 1.45],
  [[362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382], 0.3, 1.45],
  [[61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146], 0.4, 1.15],
  [[70, 63, 105, 66, 107, 55, 65, 52, 53, 46], 0.5, 1.15], [[300, 293, 334, 296, 336, 285, 295, 282, 283, 276], 0.5, 1.15],
  [[98, 97, 2, 326, 327, 278, 440, 4, 220, 48], 0.5, 1.1]];
export async function findFaces(canvas) {
  const f = await load();
  const look = (cv, dx, dy, s) => f.detect(cv).faceLandmarks.map(l => l.map(p => [(p.x * cv.width) / s + dx, (p.y * cv.height) / s + dy]));
  let out = look(canvas, 0, 0, 1);
  if (!out.length) { // a small face in a big scene: look again, closer
    const W = canvas.width, H = canvas.height, k = Math.round(Math.max(W, H) * 0.55), c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 640;
    for (const fy of [0, 0.5, 1]) for (const fx of [0, 0.5, 1]) { const x = Math.max(0, W - k) * fx, y = Math.max(0, H - k) * fy; g.fillStyle = '#888'; g.fillRect(0, 0, 640, 640); g.drawImage(canvas, x, y, k, k, 0, 0, 640, 640);
      for (const l of look(c, x, y, 640 / k)) { const [a, b] = l[1]; if (!out.some(o => Math.hypot(o[1][0] - a, o[1][1] - b) < k * 0.06)) out.push(l); } }
  }
  return out;
}
// a small grey map: 1 = ordinary, below 1 = finer shapes, above 1 = bolder shapes
export function fineMap(w, h, faces, strokes) {
  const fw = Math.ceil(w / 4), fh = Math.ceil(h / 4), c = document.createElement('canvas'); c.width = fw; c.height = fh; const g = c.getContext('2d', { willReadFrequently: true });
  const v = f => { const k = Math.round(128 + 60 * Math.log2(f)); return `rgb(${k},${k},${k})`; };
  g.fillStyle = v(faces.length ? 1.25 : 1); g.fillRect(0, 0, fw, fh);
  const poly = (l, idx, grow) => { let cx = 0, cy = 0; for (const i of idx) { cx += l[i][0]; cy += l[i][1]; } cx /= idx.length; cy /= idx.length; g.beginPath(); idx.forEach((i, k) => { const x = (cx + (l[i][0] - cx) * grow) / 4, y = (cy + (l[i][1] - cy) * grow) / 4; k ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); };
  g.lineJoin = 'round';
  for (const l of faces) { const size = Math.hypot(l[10][0] - l[152][0], l[10][1] - l[152][1]) / Math.max(w, h), k = Math.min(1, 0.55 + size); // smaller faces need even finer shapes
    g.filter = `blur(${Math.max(1, size * fw * 0.03)}px)`; g.fillStyle = v(0.62 * k); poly(l, OVAL, 1.12); g.fill(); g.filter = 'none';
    for (const [idx, f, grow] of PARTS) { g.fillStyle = g.strokeStyle = v(f * k); g.lineWidth = size * fw * 0.05; poly(l, idx, grow); g.fill(); g.stroke(); } }
  for (const s of strokes || []) { g.strokeStyle = g.fillStyle = v(s.f); g.lineCap = 'round'; g.lineWidth = s.r * 2 / 4; g.beginPath(); s.p.forEach((p, i) => i ? g.lineTo(p[0] / 4, p[1] / 4) : g.moveTo(p[0] / 4, p[1] / 4)); if (s.p.length === 1) g.lineTo(s.p[0][0] / 4 + 0.1, s.p[0][1] / 4); g.stroke(); }
  const d = g.getImageData(0, 0, fw, fh).data, F = new Float32Array(fw * fh); for (let i = 0; i < F.length; i++) F[i] = Math.pow(2, (d[4 * i] - 128) / 60);
  return F;
}
