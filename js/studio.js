import { Viewer } from './viewer.js'; import { drawSheet, regionPath, toSVG, contours, svgPen, INKS, NUM_INKS } from './sheet.js'; import { findFaces, fineMap, warm } from './faces.js'; import * as P from './paints.js'; import * as store from './store.js'; import { makePDF, layout } from './pdf.js'; import * as ST from './stencil.js';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
const phone = () => matchMedia('(max-width:860px)').matches, buzz = n => { try { navigator.vibrate && navigator.vibrate(n); } catch {} };
const BRUSH = [2, 2.5, 3, 4, 5.5, 7.5, 10], PAPER = { A5: [148, 210], A4: [210, 297], A3: [297, 420], A2: [420, 594], Letter: [215.9, 279.4] };
const SAMPLES = [['pearl', 'A face'], ['house', 'A simple drawing'], ['cat', 'A cat'], ['irises', 'Flowers']];
const S = { paper: 'A4', brush: 2, colours: 24, paints: [], mix: true, strokes: [], crop: null, rot: 0, view: 'numbers', ink: 'blue', printer: 'A4', floor: 0, few: 5, thick: 3, around: 'held', edits: [], sink: 'black', goal: 'numbers' };
const THICK = [0.2, 0.3, 0.42, 0.55, 0.75, 1, 1.4, 2, 2.8]; // millimetres on paper
const testing = new URLSearchParams(location.search).has('test');
let stencil = null, page = null, drawingIt = 0, showGone = false;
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
    if (S.view === 'stencil') { if (page) { if (showGone) { c.save(); c.strokeStyle = '#cfe2f2'; c.lineWidth = Math.max(1.1 / s, 0.8); const g = page.ghost || (page.ghost = (() => { const p = new Path2D(); for (const l of ST.hidden(stencil, S)) ST.linePen(l.p, p, page.x, page.y); return p; })()); c.fillStyle = '#fff'; c.fillRect(0, 0, page.w, page.h); c.stroke(g); c.restore(); } ST.drawStencil(c, page, { min: 0.9 / s, ink: STINK[S.sink], white: !showGone }); } else if (work) { c.imageSmoothingQuality = 'high'; c.globalAlpha = 0.35; c.drawImage(work, 0, 0, V.w, V.h); c.globalAlpha = 1; } return; }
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
  strokeStart(x, y, s) { live = { f: fineTool, r: Math.max(S.view === 'stencil' ? 3 : 8, (S.view === 'stencil' ? 13 : 20) / s), p: [[x, y]] }; V.paint(); }, strokeMove(x, y) { live.p.push([x, y]); V.paint(); },
  strokeEnd(cancel) { const l = live; live = null; if (cancel || !l) { V.paint(); return; } if (S.view === 'stencil') { S.edits.push({ t: l.f < 1 ? 'rub' : 'back', r: +l.r.toFixed(1), p: l.p.map(([x, y]) => [+(x + page.x).toFixed(1), +(y + page.y).toFixed(1)]) }); repage(true); controls(); save(); return; } S.strokes.push(l); setTool(0); change(true); },
});
let lastTap = null;
function drawSheet2(c, s, o, hex) { // numbers view: the drawing scale is folded in so thin lines stay visible at any zoom
  const col = sheet.regions.col, dim = sel >= 0;
  drawSheet(c, sheet, 1, { ...o, lines: true, cover: Math.max(0.27 * sheet.mm, 1.3 / s), min: 0.62 / s, zoom: s, numbers: r => !done.has(r) && (!dim || col[r] === sel), fill: r => done.has(r) || (dim && col[r] === sel) ? hex(r) : null }); c.restore();
}
function strokeOn(c, l) { c.save(); c.lineCap = c.lineJoin = 'round'; c.lineWidth = l.r * 2; c.strokeStyle = l.f < 1 ? 'rgba(23,73,122,.4)' : 'rgba(91,155,209,.4)'; c.beginPath(); l.p.forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p)); if (l.p.length === 1) c.lineTo(l.p[0][0] + 0.1, l.p[0][1]); c.stroke(); c.restore(); }

/* ---------- making the sheet ---------- */
const worker = new Worker('js/engine.js'); let wait = null, sent = null;
worker.onmessage = e => { const m = e.data; if (m.id !== job) return; if (m.step) { if (S.view !== 'stencil') say({ calm: 'Looking closely', colours: 'Choosing colours', shapes: 'Cutting shapes', lines: 'Drawing the lines', numbers: 'Placing numbers' }[m.step]); return; }
  if ('need' in m) { need = m.need; needs(); return; } if (m.error) { console.error(m.error); busy = false; say(''); hint('That picture could not be traced. Try another one.', 7000); return; } arrived(m); };
worker.onerror = () => { busy = false; say(''); hint('This browser could not run the tracer. Try the latest Chrome, Safari or Firefox.', 9000); };
function longSide() { const [a, b] = PAPER[S.paper], m = S.paper === 'A5' ? 6 : 10, s = [a - 2 * m, b - 2 * m], w = work.width, h = work.height, L = Math.max(w, h), T = Math.min(w, h); return L * Math.min(s[1] / L, s[0] / T); }
function trace(newPicture) {
  if (!work) return; busy = true; need = null; needs(); job++; if (S.view !== 'stencil') say('Looking closely'); const mapF = fineMap(work.width, work.height, faces, S.strokes);
  const m = { id: job, w: work.width, h: work.height, fine: mapF, fineSig: faces.length + '|' + S.strokes.length + '|' + picId, o: { colours: S.colours, paper: longSide(), brush: BRUSH[S.brush], paints: S.paints.map(p => ({ name: p.name, hex: p.hex })), mix: S.mix } };
  if (sent !== picId || newPicture) { m.rgba = work.getContext('2d').getImageData(0, 0, work.width, work.height).data.buffer; sent = picId; }
  worker.postMessage(m, m.rgba ? [m.rgba, mapF.buffer] : [mapF.buffer]);
}
function arrived(m) {
  busy = false; if (S.view !== 'stencil') say(''); sheet = m; sel = -1; if (keepDone && keepDone.cols === m.regions.col.length) done = new Set(keepDone.done); else done = new Set(); keepDone = null;
  if (S.view === 'stencil') { keys(); save(); return; }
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

/* ---------- the stencil ---------- */
let stale = false, drawings = [];
function sketch() { // draws the picture as clean lines, once per picture
  const all = S.around === 'all'; if (drawings[+all] || (!all && drawings[1] && !drawings[1].people)) { stencil = drawings[+all] || drawings[1]; page = null; repage(); return; } if (!work || drawingIt) return; const me = picId, tell = t => { if (me === picId && S.view === 'stencil') say(t); };
  drawingIt = ST.makeStencil(work, part, tell, phone(), all).then(r => { if (me !== picId) return; drawingIt = 0; drawings[+r.all] = stencil = r; tell(''); if (r.people && r.all !== (S.around === 'all')) { sketch(); return; } page = null; repage(); if (S.view === 'stencil') { V.setSize(page.w, page.h); V.fit(); wipe(); if (!S.edits.length) hint('Too much or too little? Slide Detail, or rub lines out.', 6000); } }).catch(e => { console.error(e); if (me === picId) { drawingIt = 0; tell(''); if (S.view === 'stencil') hint(navigator.onLine === false ? 'The pencils could not be fetched. Check your connection, then tap Stencil again.' : 'This picture could not be drawn on this device. Try again, or a smaller picture.', 9000); } });
}
function repage(stay) { // what shows, and how it sits on the paper
  if (!stencil) return; const runs = ST.visible(stencil, S), b = stay && page ? page : ST.pageOf(stencil, runs, S.around === 'all'), [pa, pb] = PAPER[S.paper], m = S.paper === 'A5' ? 6 : 10, L = Math.max(b.w, b.h), T = Math.min(b.w, b.h), moved = !page || page.x !== b.x || page.y !== b.y || page.w !== b.w || page.h !== b.h;
  page = { x: b.x, y: b.y, w: b.w, h: b.h, runs, thick: THICK[S.thick], mm: 1 / Math.min((pb - 2 * m) / L, (pa - 2 * m) / T) }; if (S.view !== 'stencil') return; if (moved) { V.setSize(page.w, page.h); V.fit(); } V.redraw(); $('#stcount').textContent = `${runs.length} lines`;
}

/* ---------- pictures ---------- */
let picId = 0, part = null;
async function decode(b) { try { return await createImageBitmap(b, { imageOrientation: 'from-image' }); } catch { const u = URL.createObjectURL(b), i = new Image(); i.src = u; await i.decode(); return i; } }
async function openPicture(b, restore) { if (phone() && S.view === 'stencil') shut();
  let bm; try { bm = await decode(b); } catch { hint('That file did not open as a picture. JPG, PNG and WebP work.', 7000); return; }
  blob = b; bitmap = bm; document.body.classList.remove('empty'); if (!restore) { S.crop = null; S.rot = 0; S.strokes = []; S.edits = []; done = new Set(); store.set('picture', b); } await frame();
}
async function frame() { // crop and turn, then trace
  const r = S.rot % 4, w = bitmap.width, h = bitmap.height, rw = r % 2 ? h : w, rh = r % 2 ? w : h, k = S.crop || [0, 0, 1, 1], cw = (k[2] - k[0]) * rw, ch = (k[3] - k[1]) * rh, most = (navigator.deviceMemory && navigator.deviceMemory <= 4) || (phone() && Math.min(screen.width, screen.height) < 500) ? 1150 : 1400, s = most / Math.max(cw, ch);
  const put = (g, img) => { g.imageSmoothingQuality = 'high'; g.translate(-k[0] * rw * s, -k[1] * rh * s); g.scale(s, s); g.translate(rw / 2, rh / 2); g.rotate(r * Math.PI / 2); g.drawImage(img, -w / 2, -h / 2, w, h); }; part = (g, x, y, z) => { g.scale(z, z); g.translate(-x, -y); put(g, bitmap); }; part.size = s;
  let src = bitmap; if (s < 0.5) { const t = document.createElement('canvas'); t.width = Math.round(w * s * 2); t.height = Math.round(h * s * 2); const g = t.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bitmap, 0, 0, t.width, t.height); src = t; }
  const c = document.createElement('canvas'); c.width = Math.max(24, Math.round(cw * s)); c.height = Math.max(24, Math.round(ch * s)); const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.save(); put(g, src); g.restore();
  work = c; picId++; sheet = null; stencil = page = null; drawings = []; drawingIt = 0; fresh = true; faces = []; V.setSize(c.width, c.height); V.fit(); $('#key').replaceChildren(); $('#prog').textContent = ''; job++; busy = false; if (S.goal === 'stencil') { if (S.view === 'stencil') sketch(); } else await numbers();
}
async function numbers() { // faces first, then the numbered sheet
  const c = work, me = picId; busy = true; say('Looking for faces');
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
$('#turn').onclick = async () => { S.rot = (S.rot + 1) % 4; S.crop = null; S.strokes = []; S.edits = []; done = new Set(); await frame(); setView('photo'); fresh = false; };
let C = null; $('#crop').onclick = () => { const k = S.crop; if (k) { S.crop = null; S.strokes = []; frame().then(() => {}); setView('photo'); fresh = false; } V.fit(); C = k ? k.slice() : [0.05, 0.05, 0.95, 0.95]; $('#cropper').hidden = false; $('#photobar').hidden = true; place(); };
const place = () => { const b = $('#cropper .box').style, W = V.w * V.s, H = V.h * V.s; b.left = V.x + C[0] * W + 'px'; b.top = V.y + C[1] * H + 'px'; b.width = (C[2] - C[0]) * W + 'px'; b.height = (C[3] - C[1]) * H + 'px'; };
$('#cropper').onpointerdown = e => { const box = $('#cropper .box'), i = [...box.children].indexOf(e.target); if (i < 0 && e.target !== box) return; e.target.setPointerCapture(e.pointerId); const x0 = e.clientX, y0 = e.clientY, c0 = C.slice(), W = V.w * V.s, H = V.h * V.s, cl = (v, a, b) => Math.max(a, Math.min(b, v));
  const mv = e => { const dx = (e.clientX - x0) / W, dy = (e.clientY - y0) / H; if (i < 0) { const w = c0[2] - c0[0], h = c0[3] - c0[1]; C[0] = cl(c0[0] + dx, 0, 1 - w); C[1] = cl(c0[1] + dy, 0, 1 - h); C[2] = C[0] + w; C[3] = C[1] + h; } else { if (i % 2) C[2] = cl(c0[2] + dx, C[0] + 0.1, 1); else C[0] = cl(c0[0] + dx, 0, C[2] - 0.1); if (i > 1) C[3] = cl(c0[3] + dy, C[1] + 0.1, 1); else C[1] = cl(c0[1] + dy, 0, C[3] - 0.1); } place(); };
  const t = e.target, up = () => { t.removeEventListener('pointermove', mv); t.removeEventListener('pointerup', up); t.removeEventListener('pointercancel', up); }; t.addEventListener('pointermove', mv); t.addEventListener('pointerup', up); t.addEventListener('pointercancel', up); };
$('#cropno').onclick = () => { $('#cropper').hidden = true; setView(S.view); };
$('#cropyes').onclick = () => { S.crop = C.slice(); S.strokes = []; S.edits = []; done = new Set(); $('#cropper').hidden = true; frame(); };

/* ---------- controls ---------- */
function setView(v) { const was = S.view; S.view = v; if (was !== v) hint(''); if (v !== 'photo') S.goal = v === 'stencil' ? v : 'numbers'; document.body.classList.toggle('v-stencil', v === 'stencil'); if (fineTool && (was === 'stencil') !== (v === 'stencil')) setTool(0); if (work) { if (v === 'stencil') { if (stencil && page) { V.setSize(page.w, page.h); if (was !== v) V.fit(); } else sketch(); } else { if (was === 'stencil') { if (!busy) say(''); V.setSize(work.width, work.height); V.fit(); } if (v !== 'photo' && !sheet && !busy) numbers(); } } document.body.classList.toggle('v-outline', v === 'outline'); $$('.views button').forEach(b => b.setAttribute('aria-selected', b.dataset.view === v)); $('#photobar').hidden = v !== 'photo'; $('#cropper').hidden = true; if (v !== 'numbers' && sel >= 0) { sel = -1; keyState(); } V.redraw(); }
$$('.views button').forEach(b => b.onclick = () => { if (phone() && b.dataset.view !== S.view) { if (b.dataset.view === 'stencil') shut(); else if (S.view === 'stencil' && !$('.pane.on')) tab('shapes'); } setView(b.dataset.view); save(); if (stale && b.dataset.view !== 'stencil' && b.dataset.view !== 'photo') { stale = false; trace(); } });
const press = (id, v) => $$(id + ' button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === String(v)));
function controls() { press('#paper', S.paper); press('#ink', S.ink); press('#printer', S.printer); $('#brush').value = S.brush; $('#colours').value = S.colours; $('#cout').textContent = S.colours; $('#floor').value = S.floor; $('#mix').checked = S.mix; $('#few').value = 10 - S.few; $('#thick').value = S.thick; press('#around', S.around); press('#sink', S.sink); $('#undo').hidden = !S.edits.length; $('#mixl').hidden = !S.paints.length; $('#untouch').hidden = !S.strokes.length; $('#addp').textContent = S.paints.length ? 'Change paints' : 'Add my paints'; $('#addp').className = S.paints.length ? 'line' : 'go';
  $('#mine').replaceChildren(...S.paints.map(p => { const b = pot(p.hex); b.title = p.name; b.ariaLabel = p.name; b.onclick = openPaints; return b; })); }
$$('#paper button').forEach(b => b.onclick = () => { if (S.view !== 'stencil') return set('paper', b.dataset.v, true); if (S.paper === b.dataset.v) return; if (done.size > 2) { hint('Your painted sheet keeps its size. Change it in Numbers.', 5000); return; } S.paper = b.dataset.v; controls(); repage(true); save(); stale = true; });
$('#brush').onchange = e => set('brush', +e.target.value, true);
$('#colours').oninput = e => $('#cout').textContent = e.target.value; $('#colours').onchange = e => set('colours', +e.target.value, true);
$('#few').oninput = e => { S.few = 10 - e.target.value; repage(); }; $('#few').onchange = save; $('#thick').oninput = e => { S.thick = +e.target.value; if (page) page.thick = THICK[S.thick]; V.redraw(); }; $('#thick').onchange = save;
$$('#around button').forEach(b => b.onclick = () => { S.around = b.dataset.v; controls(); if (stencil && stencil.people && stencil.all !== (S.around === 'all')) sketch(); else repage(); save(); });
$$('#rub [data-f]').forEach(b => b.onclick = () => { if (page) setTool(fineTool === +b.dataset.f ? 0 : +b.dataset.f); }); $('#undo').onclick = () => { S.edits.pop(); controls(); repage(true); save(); };
$('#floor').oninput = e => { S.floor = +e.target.value; V.redraw(); save(); };
$('#mix').onchange = e => set('mix', e.target.checked, true);
const STINK = { black: '#111', blue: '#5b9bd1', grey: '#8d9299' };
function setTool(f) { fineTool = f; if (S.view === 'stencil' || showGone) { showGone = f > 1; $('#cv').classList.toggle('brush', !!f); $$('#rub [data-f]').forEach(b => b.setAttribute('aria-pressed', !!f && +b.dataset.f === f)); if (f) hint(f < 1 ? 'Rub over lines you don’t want.' : 'Rub over a pale line to bring it back.', 5000); V.redraw(); if (S.view === 'stencil') return; } $('#cv').classList.toggle('brush', !!f); $$('#touch button').forEach(b => b.setAttribute('aria-pressed', !!f && +b.dataset.f === f)); if (f) { if (S.view === 'finished') setView('numbers'); hint(f < 1 ? 'Rub over the part that needs more detail.' : 'Rub over the part that should be simpler.', 6000); } }
$$('#touch button').forEach(b => b.onclick = () => { const f = +b.dataset.f; if (!f) { S.strokes = []; setTool(0); change(true); } else setTool(fineTool === f ? 0 : f); });
$('#zin').onclick = () => V.fly(1.7, V.vw / 2, V.vh / 2); $('#zout').onclick = () => V.s * 0.59 <= V.fitScale() ? V.fly(0) : V.fly(0.59, V.vw / 2, V.vh / 2); $('#zfit').onclick = () => V.fly(0);
addEventListener('keydown', e => { if (e.target.matches('input[type=text]') || document.querySelector('dialog[open]')) return; const v = { 1: 'photo', 2: 'stencil', 3: 'outline', 4: 'numbers', 5: 'finished' }[e.key]; if (v && work && (sheet || v === 'stencil')) setView(v); if ((e.metaKey || e.ctrlKey) && e.key === 'z' && S.view === 'stencil') $('#undo').click(); if (e.key === '+' || e.key === '=') $('#zin').click(); if (e.key === '-') $('#zout').click(); if (e.key === '0') V.fly(0); if (e.key === 'Escape') { setTool(0); pick(-1); } });
const shut = () => { $$('.pane').forEach(p => p.classList.remove('on')); $$('.tabs [data-tab]').forEach(b => b.setAttribute('aria-pressed', false)); }; // on a phone the drawing gets the room first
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
const dm = $('#dm'), isST = () => S.view === 'stencil', now = () => isST() ? page : sheet, openMake = () => { if (isST() ? !page : !sheet || busy) return; setTool(0); sizes(); icons(); dm.showModal(); }, sizes = () => { const p = now(); sizeText(Math.round(p.w / p.mm) / 10, Math.round(p.h / p.mm) / 10); };
const paintOn = (c, o) => isST() ? ST.drawStencil(c, page, o) : drawSheet(c, sheet, 1, o);
function icons() { const p = now(), a = Math.min(1, p.w / p.h), b = Math.min(1, p.h / p.w), q = svgPen(1), z = 100 / Math.max(p.w, p.h); if (isST()) for (const r of p.runs) if (!r.small || r.p.length > 30) ST.linePen(r.p.map(v => v * z), q, p.x * z, p.y * z); const d = isST() ? q.d : contours(sheet).join(''); $$('.ways .me').forEach(g => { const k = Math.min(g.dataset.w / 100 / a, g.dataset.h / 100 / b); g.innerHTML = `<g transform="scale(${k}) translate(${-50 * a} ${-50 * b})"><path style="stroke-width:${1.1 / k}" d="${d}"/></g>`; }); }
function sizeText(w, h) { const l = layout(w * 10, h * 10, PAPER[S.printer]), n = l.cols * l.rows; $('#psize').textContent = `Real size, ${w} by ${h} cm${n > 1 ? `, on ${n} pages you tape together` : ''}.${isST() ? '' : ' The paint key comes with it.'}`; }
$('#make').onclick = $('#make2').onclick = openMake;
$$('#printer button').forEach(b => b.onclick = () => { S.printer = b.dataset.v; controls(); sizes(); save(); });
$$('#ink button').forEach(b => b.onclick = () => { S.ink = b.dataset.v; controls(); V.redraw(); save(); });
async function give(b, name) { const f = new File([b], name, { type: b.type }); if (matchMedia('(pointer:coarse)').matches && navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; } } const a = el('a', { href: URL.createObjectURL(b), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
$('#dopdf').onclick = async e => { const b = e.target; b.textContent = 'Making it'; try { if (isST()) { const r = await makePDF({ ...page, marks: [], pal: [], regions: { col: [] } }, { page: PAPER[S.printer], runs: page.runs, thick: page.thick, thin: ST.THIN, ink: STINK[S.sink], numInk: '#888888', mirror: $('#omir').checked, grid: $('#ogrid').checked }); await give(r.blob, 'stencil.pdf'); return; } const r = await makePDF(sheet, { page: PAPER[S.printer], ...inks(), numbers: $('#onum').checked, floor: $('#onum').checked ? 0 : S.floor * 0.028, mirror: $('#omir').checked, grid: $('#ogrid').checked, colour: true, title: 'Paint key', key: sheet.pal.map((p, k) => ({ num: k + 1, hex: p.hex, lines: p.parts && p.parts.length > 1 ? recipe(p).map(t => t.replace(/^(\d+) /, (m, n) => `${n} ${n === '1' ? 'part' : 'parts'} `)) : recipe(p) })) }); await give(r.blob, 'paintable.pdf'); } finally { b.textContent = 'Get the PDF'; } };
const png = async (o, name, k = 2) => { const s = Math.min(k, 4000 / Math.max(sheet.w, sheet.h)), c = document.createElement('canvas'); c.width = sheet.w * s; c.height = sheet.h * s; drawSheet(c.getContext('2d'), sheet, s, o); give(await new Promise(r => c.toBlob(r, 'image/png')), name); };
const stPng = async () => { const s = 4000 / Math.max(page.w, page.h), c = document.createElement('canvas'); c.width = page.w * s; c.height = page.h * s; const g = c.getContext('2d'); g.scale(s, s); ST.drawStencil(g, page, { ink: STINK[S.sink] }); give(await new Promise(r => c.toBlob(r, 'image/png')), 'stencil.png'); };
$('#dopng').onclick = () => isST() ? stPng() : png({ lines: true, numbers: true, ...inks() }, 'paintable-numbers.png', 3); $('#dofin').onclick = () => png({ fill: r => sheet.pal[sheet.regions.col[r]].hex }, 'paintable-finished.png'); $('#dosvg').onclick = () => isST() ? give(new Blob([ST.stencilSVG(page, STINK[S.sink])], { type: 'image/svg+xml' }), 'stencil.svg') : give(new Blob([toSVG(sheet, { lines: true, numbers: true, ...inks() })], { type: 'image/svg+xml' }), 'paintable.svg');

let wake = null; const awake = async on => { try { if (on) wake = await navigator.wakeLock.request('screen'); else { await wake?.release(); wake = null; } } catch {} }; document.addEventListener('visibilitychange', () => { if (!document.hidden && (!$('#light').hidden || !$('#cam').hidden)) awake(true); });
const full = on => { try { on ? document.documentElement.requestFullscreen?.().catch(() => {}) : document.fullscreenElement && document.exitFullscreen(); } catch {} };
function holdToUnlock(b, fn) { let t0 = 0, id; const step = () => { const p = Math.min(1, (performance.now() - t0) / 900); b.style.setProperty('--p', p * 100 + '%'); b.classList.toggle('on', p > 0.5); if (p >= 1) { stop(); fn(); buzz(12); } else id = requestAnimationFrame(step); }, stop = () => { cancelAnimationFrame(id); b.style.setProperty('--p', '0%'); b.classList.remove('on'); }; b.onpointerdown = () => { t0 = performance.now(); step(); }; b.onpointerup = b.onpointerleave = b.onpointercancel = stop; b.onkeydown = e => { if (e.key === 'Enter') { fn(); } }; b.oncontextmenu = e => e.preventDefault(); }
const L = { num: true, flip: false }, lv = new Viewer($('#lcv'), { dbl: false, pad: () => [12, 12, lv && lv.locked ? 12 : 84, 12], draw(c, s) { const p = now(); if (!p) return; if (L.flip) { c.translate(p.w, 0); c.scale(-1, 1); } paintOn(c, { white: false, lines: true, zoom: s, numbers: L.num, ink: '#111', numInk: '#444', min: 1 / s, weight: 1.6 }); } });
$('#dolight').onclick = () => { dm.close(); $('#light').hidden = false; lv.size(); lv.w = now().w; lv.h = now().h; lv.fit(); awake(true); full(true); };
$('#lx').onclick = () => { $('#light').hidden = true; awake(false); full(false); }; $('#lfit').onclick = () => lv.fly(0);
const flag = (b, v) => b.setAttribute('aria-pressed', v); flag($('#lnum'), true); flag($('#lflip'), false);
$('#lnum').onclick = e => { L.num = !L.num; flag(e.target, L.num); lv.redraw(); }; $('#lflip').onclick = e => { L.flip = !L.flip; flag(e.target, L.flip); lv.redraw(); };
const lock = (v, root, btn, on) => { v.locked = on; $(root + ' .obar').hidden = on; $(btn).hidden = !on; };
$('#llock').onclick = () => lock(lv, '#light', '#lun', true); holdToUnlock($('#lun'), () => lock(lv, '#light', '#lun', false));

const K = { num: false, white: false, turn: 0, op: 0.85 }, cvv = new Viewer($('#ccv'), { dbl: false, pad: () => [30, 24, 150, 24], draw(c, s) { const p = now(); if (!p) return; if (K.turn % 4) { const q = K.turn % 4; c.translate(q === 1 ? p.h : q === 2 ? p.w : 0, q === 2 ? p.h : q === 3 ? p.w : 0); c.rotate(q * Math.PI / 2); } c.globalAlpha = K.op; paintOn(c, { white: false, lines: true, zoom: s, numbers: K.num, ink: K.white ? '#fff' : '#111', numInk: K.white ? '#fff' : '#111', min: 1.1 / s, weight: 1.5, floor: K.num ? 0 : S.floor * 0.028 }); } });
let stream = null; const camSize = () => { const f = K.turn % 2; p = now(); cvv.w = f ? p.h : p.w; cvv.h = f ? p.w : p.h; cvv.fit(); };
$('#docam').onclick = async () => { dm.close(); $('#cam').hidden = false; $('#cmsg').hidden = true; cvv.size(); camSize(); awake(true); try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }); $('#vid').srcObject = stream; await $('#vid').play(); } catch (e) { $('#cmsg').hidden = false; $('#cmsg').textContent = e.name === 'NotAllowedError' ? 'The camera is blocked. Allow it for this site in your browser settings, then open this again.' : 'No camera was found on this device. A phone works best for this one.'; } };
$('#cx').onclick = () => { $('#cam').hidden = true; stream?.getTracks().forEach(t => t.stop()); stream = null; awake(false); };
flag($('#cnum'), false); flag($('#cink'), false); $('#cnum').onclick = e => { K.num = !K.num; flag(e.target, K.num); cvv.redraw(); }; $('#cink').onclick = e => { K.white = !K.white; flag(e.target, K.white); cvv.redraw(); }; $('#ctn').onclick = () => { K.turn++; camSize(); }; $('#cop').oninput = e => { K.op = e.target.value / 100; cvv.redraw(); };
$('#clock').onclick = () => lock(cvv, '#cam', '#cun', true); holdToUnlock($('#cun'), () => lock(cvv, '#cam', '#cun', false));
$$('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d && e.clientX) { const b = d.getBoundingClientRect(); if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) d.close(); } }));

/* ---------- begin ---------- */
setTimeout(warm, 600);
(async () => {
  document.fonts?.load('500 20px "Anek Latin"').then(() => V.redraw()); const q = new URLSearchParams(location.search), st = await store.get('state'), pic = await store.get('picture'); history.replaceState(null, '', location.pathname);
  if (st) for (const k in S) if (k in st && st[k] !== undefined) S[k] = st[k]; if (S.view === 'photo') S.view = 'numbers'; if (!Array.isArray(S.edits)) S.edits = []; if (q.get('make') === 'stencil') S.view = 'stencil'; if (q.get('make') === 'numbers' && S.view === 'stencil') S.view = 'numbers'; controls(); setView(S.view);
  if (q.has('sample') && SAMPLES.some(s => s[0] === q.get('sample'))) return sample(q.get('sample'));
  if (q.has('new') && pic) { S.crop = null; S.rot = 0; S.strokes = []; return openPicture(pic, true); }
  if (pic && !q.has('pick')) { keepDone = st && st.done ? { done: st.done, cols: st.cols } : null; openPicture(pic, true); }
})();
if (testing) window.T = { S, V, get sheet() { return sheet; }, get busy() { return busy; }, get page() { return page; }, get stencil() { return stencil; } };
