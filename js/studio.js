import { Viewer } from './viewer.js'; import { drawSheet, regionPath, toSVG, contours, INKS, NUM_INKS } from './sheet.js'; import { findFaces, fineMap, warm } from './faces.js'; import * as P from './paints.js'; import * as store from './store.js'; import { makePDF, layout } from './pdf.js';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
const phone = () => matchMedia('(max-width:860px)').matches, buzz = n => { try { navigator.vibrate && navigator.vibrate(n); } catch {} };
const BRUSH = [2, 2.5, 3, 4, 5.5, 7.5, 10], PAPER = { A5: [148, 210], A4: [210, 297], A3: [297, 420], A2: [420, 594], Letter: [215.9, 279.4] };
const SAMPLES = [['pearl', 'A face'], ['house', 'A simple drawing'], ['cat', 'A cat'], ['irises', 'Flowers']];
const S = { paper: 'A4', brush: 2, colours: 24, paints: [], mix: true, strokes: [], crop: null, rot: 0, view: 'numbers', ink: 'blue', printer: 'A4', floor: 0 };
const testing = new URLSearchParams(location.search).has('test');
let blob = null, bitmap = null, work = null, faces = [], sheet = null, done = new Set(), sel = -1, job = 0, need = null, fineTool = 0, live = null, busy = false, fresh = true;

const textOn = h => { const l = P.hexLab(h)[0]; return l > 0.66 ? '#17497a' : '#fff'; };
const pot = (hex, label = '') => { const b = el('button', { className: 'pot', type: 'button' }, el('b', { textContent: label })); b.style.setProperty('--c', hex); b.style.setProperty('--t', textOn(hex)); return b; };
const say = t => { const s = $('#status'); s.hidden = !t; s.textContent = t || ''; };
let hintT; const hint = (t, ms = 4200) => { const h = $('#hint'); clearTimeout(hintT); h.hidden = !t; h.textContent = t || ''; if (t) hintT = setTimeout(() => h.hidden = true, ms); };
const ask = (text, yes, no) => new Promise(ok => { $('#dct').textContent = text; $('#dcy').textContent = yes; $('#dcn').textContent = no; const d = $('#dc'); let r = false; $('#dcy').onclick = () => { r = true; d.close(); }; $('#dcn').onclick = () => d.close(); d.onclose = () => ok(r); d.showModal(); });
const save = () => { store.set('state', { ...S, done: [...done], cols: sheet && sheet.regions.col.length }); };

/* ---------- the sheet on screen ---------- */
const inks = () => ({ ink: INKS[S.ink], numInk: NUM_INKS[S.ink] });
const V = new Viewer($('#cv'), {
  pad: () => phone() ? [14, 12, 14, 12] : [26, 70, 26, 70],
  brush: () => fineTool,
  draw(c, s, view) {
    if (!sheet && work) { c.imageSmoothingQuality = 'high'; c.drawImage(work, 0, 0, V.w, V.h); return; }
    if (!sheet) return; const v = S.view, hex = r => sheet.pal[sheet.regions.col[r]].hex, o = { view, ...inks() };
    if (v === 'photo') drawSheet(c, sheet, 1, { photo: work });
    else if (v === 'outline') drawSheet(c, sheet, 1, { ...o, lines: true, floor: S.floor * 0.028, min: 0.7 / s, weight: 1.15 });
    else if (v === 'finished') drawSheet(c, sheet, 1, { ...o, fill: hex });
    else drawSheet2(c, s, o, hex);
  },
  over(c, s) { if (live) strokeOn(c, live); },
  tap(x, y) { if (busy || !sheet || S.view !== 'numbers' || x < 0 || y < 0 || x >= sheet.w || y >= sheet.h) return; const r = sheet.map[(y | 0) * sheet.w + (x | 0)], k = sheet.regions.col[r]; lastTap = [r, done.has(r)];
    if (done.has(r)) { done.delete(r); V.redraw(); } else { done.add(r); V.flood(regionPath(sheet, r), x, y, sheet.regions.box.subarray(4 * r, 4 * r + 4), sheet.pal[k].hex); buzz(8); if (left(k) === 0) hint(`Number ${k + 1} is finished.`); } keyState(); save(); },
  untap() { if (!lastTap) return; const [r, was] = lastTap; was ? done.add(r) : done.delete(r); V.floods = []; keyState(); save(); lastTap = null; },
  strokeStart(x, y, s) { live = { f: fineTool, r: Math.max(8, 20 / s), p: [[x, y]] }; V.paint(); }, strokeMove(x, y) { live.p.push([x, y]); V.paint(); },
  strokeEnd(cancel) { const l = live; live = null; if (cancel || !l) { V.paint(); return; } S.strokes.push(l); setTool(0); change(true); },
});
let lastTap = null;
function drawSheet2(c, s, o, hex) { // numbers view: the drawing scale is folded in so thin lines stay visible at any zoom
  const col = sheet.regions.col, dim = sel >= 0;
  drawSheet(c, sheet, 1, { ...o, lines: true, cover: Math.max(0.27 * sheet.mm, 1.3 / s), min: 0.62 / s, zoom: s, numbers: r => !done.has(r) && (!dim || col[r] === sel), fill: r => done.has(r) || (dim && col[r] === sel) ? hex(r) : null }); c.restore();
}
function strokeOn(c, l) { c.save(); c.lineCap = c.lineJoin = 'round'; c.lineWidth = l.r * 2; c.strokeStyle = l.f < 1 ? 'rgba(23,73,122,.4)' : 'rgba(91,155,209,.4)'; c.beginPath(); l.p.forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p)); if (l.p.length === 1) c.lineTo(l.p[0][0] + 0.1, l.p[0][1]); c.stroke(); c.restore(); }

/* ---------- making the sheet ---------- */
const worker = new Worker('js/engine.js'); let wait = null, sent = null;
worker.onmessage = e => { const m = e.data; if (m.id !== job) return; if (m.step) { say({ calm: 'Looking closely', colours: 'Choosing colours', shapes: 'Cutting shapes', lines: 'Drawing the lines', numbers: 'Placing numbers' }[m.step]); return; }
  if ('need' in m) { need = m.need; needs(); return; } if (m.error) { console.error(m.error); busy = false; say(''); hint('That picture could not be traced. Try another one.', 7000); return; } arrived(m); };
worker.onerror = () => { busy = false; say(''); hint('This browser could not run the tracer. Try the latest Chrome, Safari or Firefox.', 9000); };
function longSide() { const [a, b] = PAPER[S.paper], m = S.paper === 'A5' ? 6 : 10, s = [a - 2 * m, b - 2 * m], w = work.width, h = work.height, L = Math.max(w, h), T = Math.min(w, h); return L * Math.min(s[1] / L, s[0] / T); }
function trace(newPicture) {
  if (!work) return; busy = true; need = null; needs(); job++; say('Looking closely'); const mapF = fineMap(work.width, work.height, faces, S.strokes);
  const m = { id: job, w: work.width, h: work.height, fine: mapF, fineSig: faces.length + '|' + S.strokes.length + '|' + picId, o: { colours: S.colours, paper: longSide(), brush: BRUSH[S.brush], paints: S.paints.map(p => ({ name: p.name, hex: p.hex })), mix: S.mix } };
  if (sent !== picId || newPicture) { m.rgba = work.getContext('2d').getImageData(0, 0, work.width, work.height).data.buffer; sent = picId; }
  worker.postMessage(m, m.rgba ? [m.rgba, mapF.buffer] : [mapF.buffer]);
}
function arrived(m) {
  busy = false; say(''); sheet = m; sel = -1; if (keepDone && keepDone.cols === m.regions.col.length) done = new Set(keepDone.done); else done = new Set(); keepDone = null;
  if (V.w !== m.w || V.h !== m.h) V.setSize(m.w, m.h); if (fresh) { fresh = false; if (S.view === 'photo') setView('numbers'); wipe(); hint(phone() ? 'Tap a shape to paint it in.' : 'Click a shape to paint it in.', 5200); } V.redraw(); keys(); save();
}
function wipe() { if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; const o = $('#cv').cloneNode(); o.removeAttribute('id'); o.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'; o.width = V.cv.width; o.height = V.cv.height; o.getContext('2d').drawImage(V.cv, 0, 0); V.cv.after(o); o.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 0 0 100%)' }], { duration: 1300, easing: 'cubic-bezier(.6,0,.2,1)', fill: 'forwards' }).onfinish = () => o.remove(); }
let keepDone = null, T;
async function change(now) { // any setting that redraws the sheet passes through here
  if (done.size > 2 && !(await ask(`This makes a new sheet. Your ${done.size} painted shapes will be cleared.`, 'Make a new sheet', 'Keep painting'))) { controls(); return false; }
  done = new Set(); clearTimeout(T); T = setTimeout(() => trace(), now ? 0 : 160); controls(); save(); return true;
}
// remembers what a slider was, so "Keep painting" really keeps everything
async function set(k, v, now) { const was = S[k]; if (was === v) return; S[k] = v; if (!(await change(now))) { S[k] = was; controls(); } }

/* ---------- pictures ---------- */
let picId = 0;
async function decode(b) { try { return await createImageBitmap(b, { imageOrientation: 'from-image' }); } catch { const u = URL.createObjectURL(b), i = new Image(); i.src = u; await i.decode(); return i; } }
async function openPicture(b, restore) {
  let bm; try { bm = await decode(b); } catch { hint('That file did not open as a picture. JPG, PNG and WebP work.', 7000); return; }
  blob = b; bitmap = bm; document.body.classList.remove('empty'); if (!restore) { S.crop = null; S.rot = 0; S.strokes = []; done = new Set(); store.set('picture', b); } await frame();
}
async function frame() { // crop and turn, then trace
  const r = S.rot % 4, w = bitmap.width, h = bitmap.height, rw = r % 2 ? h : w, rh = r % 2 ? w : h, k = S.crop || [0, 0, 1, 1], cw = (k[2] - k[0]) * rw, ch = (k[3] - k[1]) * rh, most = (navigator.deviceMemory && navigator.deviceMemory <= 4) || (phone() && Math.min(screen.width, screen.height) < 500) ? 1150 : 1400, s = most / Math.max(cw, ch);
  let src = bitmap; if (s < 0.5) { const t = document.createElement('canvas'); t.width = Math.round(w * s * 2); t.height = Math.round(h * s * 2); const g = t.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bitmap, 0, 0, t.width, t.height); src = t; }
  const c = document.createElement('canvas'); c.width = Math.max(24, Math.round(cw * s)); c.height = Math.max(24, Math.round(ch * s)); const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.translate(-k[0] * rw * s, -k[1] * rh * s); g.scale(s, s); g.translate(rw / 2, rh / 2); g.rotate(r * Math.PI / 2); g.drawImage(src, -w / 2, -h / 2, w, h);
  work = c; picId++; sheet = null; fresh = true; faces = []; V.setSize(c.width, c.height); V.fit(); $('#key').replaceChildren(); $('#prog').textContent = ''; job++; busy = true; say('Looking for faces'); const me = picId;
  try { faces = await Promise.race([findFaces(c), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 25000))]); } catch (e) { console.warn('No face finder:', e.message); } if (me !== picId) return; trace(true);
}
$('#file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) openPicture(f); };
$('#change').onclick = async () => { if (done.size > 2 && !(await ask(`Start again with another picture? Your ${done.size} painted shapes will be cleared.`, 'New picture', 'Keep painting'))) return; document.body.classList.add('empty'); };
for (const t of ['dragenter', 'dragover']) addEventListener(t, e => { e.preventDefault(); if (!$('#dp').open) document.body.classList.add('over-drop'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('over-drop'); });
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('over-drop'); const f = [...e.dataTransfer.files].find(f => f.type.startsWith('image/')); if (!f) return; $('#dp').open ? paintPhoto(f) : openPicture(f); });
addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/')); if (f) $('#dp').open ? paintPhoto(f) : openPicture(f); });
for (const [n, t] of SAMPLES) { const b = el('button', { ariaLabel: t, title: t, onclick: () => sample(n) }); b.style.backgroundImage = `url(samples/${n}-s.jpg)`; $('#samples').append(b); }
const sample = async n => openPicture(await (await fetch(`samples/${n}.jpg`)).blob());

/* crop and turn */
$('#turn').onclick = async () => { S.rot = (S.rot + 1) % 4; S.crop = null; S.strokes = []; done = new Set(); await frame(); setView('photo'); fresh = false; };
let C = null; $('#crop').onclick = () => { const k = S.crop; if (k) { S.crop = null; S.strokes = []; frame().then(() => {}); setView('photo'); fresh = false; } V.fit(); C = k ? k.slice() : [0.05, 0.05, 0.95, 0.95]; $('#cropper').hidden = false; $('#photobar').hidden = true; place(); };
const place = () => { const b = $('#cropper .box').style, W = V.w * V.s, H = V.h * V.s; b.left = V.x + C[0] * W + 'px'; b.top = V.y + C[1] * H + 'px'; b.width = (C[2] - C[0]) * W + 'px'; b.height = (C[3] - C[1]) * H + 'px'; };
$('#cropper').onpointerdown = e => { const box = $('#cropper .box'), i = [...box.children].indexOf(e.target); if (i < 0 && e.target !== box) return; e.target.setPointerCapture(e.pointerId); const x0 = e.clientX, y0 = e.clientY, c0 = C.slice(), W = V.w * V.s, H = V.h * V.s, cl = (v, a, b) => Math.max(a, Math.min(b, v));
  const mv = e => { const dx = (e.clientX - x0) / W, dy = (e.clientY - y0) / H; if (i < 0) { const w = c0[2] - c0[0], h = c0[3] - c0[1]; C[0] = cl(c0[0] + dx, 0, 1 - w); C[1] = cl(c0[1] + dy, 0, 1 - h); C[2] = C[0] + w; C[3] = C[1] + h; } else { if (i % 2) C[2] = cl(c0[2] + dx, C[0] + 0.1, 1); else C[0] = cl(c0[0] + dx, 0, C[2] - 0.1); if (i > 1) C[3] = cl(c0[3] + dy, C[1] + 0.1, 1); else C[1] = cl(c0[1] + dy, 0, C[3] - 0.1); } place(); };
  const t = e.target, up = () => { t.removeEventListener('pointermove', mv); t.removeEventListener('pointerup', up); t.removeEventListener('pointercancel', up); }; t.addEventListener('pointermove', mv); t.addEventListener('pointerup', up); t.addEventListener('pointercancel', up); };
$('#cropno').onclick = () => { $('#cropper').hidden = true; setView(S.view); };
$('#cropyes').onclick = () => { S.crop = C.slice(); S.strokes = []; done = new Set(); $('#cropper').hidden = true; frame(); };

/* ---------- controls ---------- */
function setView(v) { S.view = v; document.body.classList.toggle('v-outline', v === 'outline'); $$('.views button').forEach(b => b.setAttribute('aria-selected', b.dataset.view === v)); $('#photobar').hidden = v !== 'photo'; $('#cropper').hidden = true; if (v !== 'numbers' && sel >= 0) { sel = -1; keyState(); } V.redraw(); }
$$('.views button').forEach(b => b.onclick = () => { setView(b.dataset.view); save(); });
const press = (id, v) => $$(id + ' button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === String(v)));
function controls() { press('#paper', S.paper); press('#ink', S.ink); press('#printer', S.printer); $('#brush').value = S.brush; $('#colours').value = S.colours; $('#cout').textContent = S.colours; $('#floor').value = S.floor; $('#mix').checked = S.mix; $('#mixl').hidden = !S.paints.length; $('#untouch').hidden = !S.strokes.length; $('#addp').textContent = S.paints.length ? 'Change paints' : 'Add my paints'; $('#addp').className = S.paints.length ? 'line' : 'go';
  $('#mine').replaceChildren(...S.paints.map(p => { const b = pot(p.hex); b.title = p.name; b.ariaLabel = p.name; b.onclick = openPaints; return b; })); }
$$('#paper button').forEach(b => b.onclick = () => set('paper', b.dataset.v, true));
$('#brush').onchange = e => set('brush', +e.target.value, true);
$('#colours').oninput = e => $('#cout').textContent = e.target.value; $('#colours').onchange = e => set('colours', +e.target.value, true);
$('#floor').oninput = e => { S.floor = +e.target.value; V.redraw(); save(); };
$('#mix').onchange = e => set('mix', e.target.checked, true);
function setTool(f) { fineTool = f; $('#cv').classList.toggle('brush', !!f); $$('#touch button').forEach(b => b.setAttribute('aria-pressed', !!f && +b.dataset.f === f)); if (f) { if (S.view === 'finished') setView('numbers'); hint(f < 1 ? 'Rub over the part that needs more detail.' : 'Rub over the part that should be simpler.', 6000); } }
$$('#touch button').forEach(b => b.onclick = () => { const f = +b.dataset.f; if (!f) { S.strokes = []; setTool(0); change(true); } else setTool(fineTool === f ? 0 : f); });
$('#zin').onclick = () => V.fly(1.7, V.vw / 2, V.vh / 2); $('#zout').onclick = () => V.s * 0.59 <= V.fitScale() ? V.fly(0) : V.fly(0.59, V.vw / 2, V.vh / 2); $('#zfit').onclick = () => V.fly(0);
addEventListener('keydown', e => { if (e.target.matches('input[type=text]') || document.querySelector('dialog[open]')) return; const v = { 1: 'photo', 2: 'outline', 3: 'numbers', 4: 'finished' }[e.key]; if (v && sheet) setView(v); if (e.key === '+' || e.key === '=') $('#zin').click(); if (e.key === '-') $('#zout').click(); if (e.key === '0') V.fly(0); if (e.key === 'Escape') { setTool(0); pick(-1); } });
const tab = n => { const cur = $('.pane.on')?.dataset.pane; $$('.pane').forEach(p => p.classList.toggle('on', p.dataset.pane === n && cur !== n)); $$('.tabs [data-tab]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === n && cur !== n)); };
$$('.tabs [data-tab]').forEach(b => b.onclick = () => tab(b.dataset.tab)); tab('shapes');

/* ---------- key ---------- */
let count = []; const left = k => { let n = 0; const c = sheet.regions.col; for (let r = 0; r < c.length; r++) if (c[r] === k && !done.has(r)) n++; return n; };
const recipe = p => { if (!p.parts) return [P.describe(p.hex)]; if (p.parts.length === 1) return [`${S.paints[p.parts[0][0]].name}, straight`]; return [...p.parts].sort((a, b) => b[1] - a[1]).map(([i, n]) => `${n} ${S.paints[i].name}`); };
function keys() {
  $('#key').replaceChildren(...sheet.pal.map((p, k) => { const b = el('button', { type: 'button', onclick: () => pick(sel === k ? -1 : k) }), r = el('span', { className: 'r' }), t = recipe(p);
    const s = el('span', { className: 'pot' }, el('b', { textContent: k + 1 })); s.style.setProperty('--c', p.hex); s.style.setProperty('--t', textOn(p.hex));
    if (p.parts && p.parts.length > 1) [...p.parts].sort((a, b) => b[1] - a[1]).forEach(([i, n], j) => { const l = el('span', { className: 'd' }), c = el('i'); c.style.background = S.paints[i].hex; l.append(c); const w = el('span', { textContent: `${n} ${n === 1 ? 'part' : 'parts'} ${S.paints[i].name}`, style: 'display:block' }); w.prepend(l); r.append(w); }); else r.textContent = t[0];
    b.append(s, r, el('span', { className: 'n' })); return b; })); keyState(); }
function keyState() { if (!sheet) return; const n = sheet.regions.col.length; $('#prog').textContent = done.size ? (done.size === n ? 'All painted. Go and hang it up.' : `${done.size} of ${n} shapes painted`) : `${n} ${n === 1 ? "shape" : "shapes"}, ${sheet.pal.length} ${sheet.pal.length === 1 ? "colour" : "colours"}`; [...$('#key').children].forEach((b, k) => { const l = left(k); b.setAttribute('aria-pressed', sel === k); b.classList.toggle('fin', !l); b.lastChild.textContent = l || '✓'; b.ariaLabel = `Number ${k + 1}. ${b.querySelector('.r').textContent}. ${l} shapes left`; }); }
function pick(k) { sel = k; if (k >= 0 && S.view !== 'numbers') setView('numbers'); sel = k; keyState(); V.redraw(); }
function needs() { const n = $('#need'); n.hidden = !need; if (!need) return; const b = el('button', { textContent: 'Add it', onclick: () => { const h = need; set('paints', [...S.paints, { name: h.name, hex: h.hex }], true); } }), i = el('i'); i.style.background = need.hex; n.replaceChildren('One more tube would help most: ', i, el('b', { textContent: need.name + '. ' }), b); }

/* ---------- paints ---------- */
let D = [], reader = null, rings = [], whiteTap = false, shot = null; const dp = $('#dp');
function openPaints() { D = S.paints.map(p => ({ ...p })); drawD(); dp.showModal(); }
$('#addp').onclick = openPaints;
function drawD() { $('#pcount').textContent = D.length ? `${D.length} ${D.length === 1 ? 'paint' : 'paints'}. Tap one to remove it.` : 'No paints yet'; $('#pmine').replaceChildren(...D.map((p, i) => { const b = pot(p.hex, '×'); b.title = b.ariaLabel = `Remove ${p.name}`; b.onclick = () => { D.splice(i, 1); rings = rings.filter(r => r !== p.ring); drawD(); }; return b; })); $('#pclear').hidden = !D.length; $('#pdone').textContent = D.length ? 'Use these paints' : 'Choose colours for me'; drawShot(); }
const addD = p => { if (D.length >= 36) { return; } if (D.some(q => q.hex === p.hex)) return; let n = p.name, k = 2; while (D.some(q => q.name === n)) n = `${p.name} ${k++}`; D.push({ ...p, name: n }); };
async function paintPhoto(f) { let b; try { b = await decode(f); } catch { $('#phelp').textContent = 'That file did not open as a picture.'; return; } const s = 1000 / Math.max(b.width, b.height), c = document.createElement('canvas'); c.width = b.width * s; c.height = b.height * s; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(b, 0, 0, c.width, c.height); shot = c; reader = P.readPhoto(c); $('#pdrop').hidden = true; $('#pshot').hidden = false; D = D.filter(p => !p.ring); found(); }
function found() { rings = reader.find(); rings.forEach(r => addD({ name: r.name, hex: r.hex, ring: r })); $('#phelp').textContent = rings.length ? `Found ${rings.length}. Tap any paint it missed.` : 'Tap each paint in the photo.'; whiteTap = false; $('#pwhite').textContent = 'Colours look off?'; drawD(); }
function drawShot() { if (!shot) return; const c = $('#pcv'), g = c.getContext('2d'); c.width = shot.width; c.height = shot.height; g.drawImage(shot, 0, 0); for (const r of rings) { g.beginPath(); g.arc(r.x * c.width, r.y * c.height, 21, 0, 7); g.fillStyle = r.hex; g.fill(); g.lineWidth = 7; g.strokeStyle = '#fff'; g.stroke(); g.lineWidth = 2; g.strokeStyle = '#17497a'; g.beginPath(); g.arc(r.x * c.width, r.y * c.height, 25, 0, 7); g.stroke(); } }
$('#pcv').onclick = e => { const b = e.target.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height; if (whiteTap) { reader.white(x, y); D = D.filter(p => !p.ring); found(); return; }
  const near = rings.findIndex(r => Math.hypot((r.x - x) * b.width, (r.y - y) * b.height) < 16); if (near >= 0) { const r = rings.splice(near, 1)[0]; D = D.filter(p => p.ring !== r); } else { const hex = reader.at(x, y), r = { hex, name: P.nameFor(hex), x, y }; rings.push(r); addD({ name: r.name, hex, ring: r }); buzz(6); } drawD(); };
$('#pwhite').onclick = () => { whiteTap = !whiteTap; $('#phelp').textContent = whiteTap ? 'Now tap something white in the photo, like paper.' : 'Tap a paint to add it.'; $('#pwhite').textContent = whiteTap ? 'Never mind' : 'Colours look off?'; };
for (const i of ['#pfile', '#pfile2']) $(i).onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) paintPhoto(f); };
const chips = () => { const v = $('#pq').value, last = v.split(',').pop(), l = v.trim() ? P.search(last).slice(0, 6) : P.LIST.filter(p => ['Titanium white', 'Ivory black', 'Cadmium red', 'Cadmium yellow', 'Ultramarine blue', 'Burnt umber'].includes(p.name)); $('#psug').replaceChildren(...l.map(p => { const i = el('i'); i.style.background = p.hex; return el('button', { type: 'button', onclick: () => { addD({ name: p.name, hex: p.hex }); $('#pq').value = v.includes(',') ? v.slice(0, v.lastIndexOf(',') + 1) + ' ' : ''; drawD(); chips(); } }, i, p.name); })); }; chips();
const typed = () => { const v = $('#pq').value; P.parse(v).forEach(addD); $('#pq').value = ''; drawD(); chips(); };
$('#pq').oninput = e => { const v = e.target.value; if (/,\s*$/.test(v) && P.parse(v).length) typed(); else chips(); }; $('#pq').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); typed(); } };
for (const [n, l] of Object.entries(P.SETS)) $('#psets').append(el('button', { className: 'line', type: 'button', textContent: n, onclick: () => { D = D.filter(p => p.ring); l.forEach(addD); drawD(); } }));
$('#pclear').onclick = () => { D = []; rings = []; drawD(); };
$('#pdone').onclick = () => { if ($('#pq').value.trim()) typed(); dp.close(); const n = D.map(p => ({ name: p.name, hex: p.hex })); if (JSON.stringify(n) !== JSON.stringify(S.paints)) set('paints', n, true); };

/* ---------- trace and paint ---------- */
const dm = $('#dm'), openMake = () => { if (!sheet || busy) return; const w = Math.round(sheet.w / sheet.mm) / 10, h = Math.round(sheet.h / sheet.mm) / 10; sizeText(w, h); icons(); dm.showModal(); };
function icons() { const a = Math.min(1, sheet.w / sheet.h), b = Math.min(1, sheet.h / sheet.w), d = contours(sheet).join(''); $$('.ways .me').forEach(g => { const k = Math.min(g.dataset.w / 100 / a, g.dataset.h / 100 / b); g.innerHTML = `<g transform="scale(${k}) translate(${-50 * a} ${-50 * b})"><path style="stroke-width:${1.1 / k}" d="${d}"/></g>`; }); }
function sizeText(w, h) { const l = layout(w * 10, h * 10, PAPER[S.printer]), n = l.cols * l.rows; $('#psize').textContent = `Real size, ${w} by ${h} cm${n > 1 ? `, on ${n} pages you tape together` : ''}. The paint key comes with it.`; }
$('#make').onclick = $('#make2').onclick = openMake;
$$('#printer button').forEach(b => b.onclick = () => { S.printer = b.dataset.v; controls(); sizeText(Math.round(sheet.w / sheet.mm) / 10, Math.round(sheet.h / sheet.mm) / 10); save(); });
$$('#ink button').forEach(b => b.onclick = () => { S.ink = b.dataset.v; controls(); V.redraw(); save(); });
async function give(b, name) { const f = new File([b], name, { type: b.type }); if (matchMedia('(pointer:coarse)').matches && navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; } } const a = el('a', { href: URL.createObjectURL(b), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
$('#dopdf').onclick = async e => { const b = e.target; b.textContent = 'Making it'; try { const r = await makePDF(sheet, { page: PAPER[S.printer], ...inks(), numbers: $('#onum').checked, floor: $('#onum').checked ? 0 : S.floor * 0.028, mirror: $('#omir').checked, grid: $('#ogrid').checked, colour: true, title: 'Paint key', key: sheet.pal.map((p, k) => ({ num: k + 1, hex: p.hex, lines: p.parts && p.parts.length > 1 ? recipe(p).map(t => t.replace(/^(\d+) /, (m, n) => `${n} ${n === '1' ? 'part' : 'parts'} `)) : recipe(p) })) }); await give(r.blob, 'paintable.pdf'); } finally { b.textContent = 'Get the PDF'; } };
const png = async (o, name, k = 2) => { const s = Math.min(k, 4000 / Math.max(sheet.w, sheet.h)), c = document.createElement('canvas'); c.width = sheet.w * s; c.height = sheet.h * s; drawSheet(c.getContext('2d'), sheet, s, o); give(await new Promise(r => c.toBlob(r, 'image/png')), name); };
$('#dopng').onclick = () => png({ lines: true, numbers: true, ...inks() }, 'paintable-numbers.png', 3); $('#dofin').onclick = () => png({ fill: r => sheet.pal[sheet.regions.col[r]].hex }, 'paintable-finished.png'); $('#dosvg').onclick = () => give(new Blob([toSVG(sheet, { lines: true, numbers: true, ...inks() })], { type: 'image/svg+xml' }), 'paintable.svg');

let wake = null; const awake = async on => { try { if (on) wake = await navigator.wakeLock.request('screen'); else { await wake?.release(); wake = null; } } catch {} }; document.addEventListener('visibilitychange', () => { if (!document.hidden && (!$('#light').hidden || !$('#cam').hidden)) awake(true); });
const full = on => { try { on ? document.documentElement.requestFullscreen?.().catch(() => {}) : document.fullscreenElement && document.exitFullscreen(); } catch {} };
function holdToUnlock(b, fn) { let t0 = 0, id; const step = () => { const p = Math.min(1, (performance.now() - t0) / 900); b.style.setProperty('--p', p * 100 + '%'); b.classList.toggle('on', p > 0.5); if (p >= 1) { stop(); fn(); buzz(12); } else id = requestAnimationFrame(step); }, stop = () => { cancelAnimationFrame(id); b.style.setProperty('--p', '0%'); b.classList.remove('on'); }; b.onpointerdown = () => { t0 = performance.now(); step(); }; b.onpointerup = b.onpointerleave = b.onpointercancel = stop; b.onkeydown = e => { if (e.key === 'Enter') { fn(); } }; b.oncontextmenu = e => e.preventDefault(); }
const L = { num: true, flip: false }, lv = new Viewer($('#lcv'), { dbl: false, pad: () => [12, 12, lv && lv.locked ? 12 : 84, 12], draw(c, s) { if (!sheet) return; if (L.flip) { c.translate(sheet.w, 0); c.scale(-1, 1); } drawSheet(c, sheet, 1, { white: false, lines: true, zoom: s, numbers: L.num, ink: '#111', numInk: '#444', min: 1 / s, weight: 1.6 }); } });
$('#dolight').onclick = () => { dm.close(); $('#light').hidden = false; lv.size(); lv.w = sheet.w; lv.h = sheet.h; lv.fit(); awake(true); full(true); };
$('#lx').onclick = () => { $('#light').hidden = true; awake(false); full(false); }; $('#lfit').onclick = () => lv.fly(0);
const flag = (b, v) => b.setAttribute('aria-pressed', v); flag($('#lnum'), true); flag($('#lflip'), false);
$('#lnum').onclick = e => { L.num = !L.num; flag(e.target, L.num); lv.redraw(); }; $('#lflip').onclick = e => { L.flip = !L.flip; flag(e.target, L.flip); lv.redraw(); };
const lock = (v, root, btn, on) => { v.locked = on; $(root + ' .obar').hidden = on; $(btn).hidden = !on; };
$('#llock').onclick = () => lock(lv, '#light', '#lun', true); holdToUnlock($('#lun'), () => lock(lv, '#light', '#lun', false));

const K = { num: false, white: false, turn: 0, op: 0.85 }, cvv = new Viewer($('#ccv'), { dbl: false, pad: () => [30, 24, 150, 24], draw(c, s) { if (!sheet) return; if (K.turn % 4) { const q = K.turn % 4; c.translate(q === 1 ? sheet.h : q === 2 ? sheet.w : 0, q === 2 ? sheet.h : q === 3 ? sheet.w : 0); c.rotate(q * Math.PI / 2); } c.globalAlpha = K.op; drawSheet(c, sheet, 1, { white: false, lines: true, zoom: s, numbers: K.num, ink: K.white ? '#fff' : '#111', numInk: K.white ? '#fff' : '#111', min: 1.1 / s, weight: 1.5, floor: K.num ? 0 : S.floor * 0.028 }); } });
let stream = null; const camSize = () => { const f = K.turn % 2; cvv.w = f ? sheet.h : sheet.w; cvv.h = f ? sheet.w : sheet.h; cvv.fit(); };
$('#docam').onclick = async () => { dm.close(); $('#cam').hidden = false; $('#cmsg').hidden = true; cvv.size(); camSize(); awake(true); try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }); $('#vid').srcObject = stream; await $('#vid').play(); } catch (e) { $('#cmsg').hidden = false; $('#cmsg').textContent = e.name === 'NotAllowedError' ? 'The camera is blocked. Allow it for this site in your browser settings, then open this again.' : 'No camera was found on this device. A phone works best for this one.'; } };
$('#cx').onclick = () => { $('#cam').hidden = true; stream?.getTracks().forEach(t => t.stop()); stream = null; awake(false); };
flag($('#cnum'), false); flag($('#cink'), false); $('#cnum').onclick = e => { K.num = !K.num; flag(e.target, K.num); cvv.redraw(); }; $('#cink').onclick = e => { K.white = !K.white; flag(e.target, K.white); cvv.redraw(); }; $('#ctn').onclick = () => { K.turn++; camSize(); }; $('#cop').oninput = e => { K.op = e.target.value / 100; cvv.redraw(); };
$('#clock').onclick = () => lock(cvv, '#cam', '#cun', true); holdToUnlock($('#cun'), () => lock(cvv, '#cam', '#cun', false));
$$('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d && e.clientX) { const b = d.getBoundingClientRect(); if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) d.close(); } }));

/* ---------- begin ---------- */
setTimeout(warm, 600);
(async () => {
  document.fonts?.load('500 20px "Anek Latin"').then(() => V.redraw()); const q = new URLSearchParams(location.search), st = await store.get('state'), pic = await store.get('picture'); history.replaceState(null, '', location.pathname);
  if (st) for (const k in S) if (k in st && st[k] !== undefined) S[k] = st[k]; if (S.view === 'photo') S.view = 'numbers'; controls(); setView(S.view);
  if (q.has('sample') && SAMPLES.some(s => s[0] === q.get('sample'))) return sample(q.get('sample'));
  if (q.has('new') && pic) { S.crop = null; S.rot = 0; S.strokes = []; return openPicture(pic, true); }
  if (pic && !q.has('pick')) { keepDone = st && st.done ? { done: st.done, cols: st.cols } : null; openPicture(pic, true); }
})();
if (testing) window.T = { S, V, get sheet() { return sheet; }, get busy() { return busy; } };
