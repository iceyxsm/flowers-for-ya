import { FLOWERS, buildFlower } from './flowers.js';
import { buildGarden } from './garden.js';
import { Renderer } from './engine.js';

const N = FLOWERS.length;
const canvas = document.getElementById('gl');
const renderer = new Renderer(canvas);

const el = {
  species: document.getElementById('species'),
  no: document.getElementById('no'),
  name: document.getElementById('name'),
  latin: document.getElementById('latin'),
  family: document.getElementById('family'),
  index: document.getElementById('indexOverlay'),
  cards: document.getElementById('cards'),
  progress: document.getElementById('progressBar'),
  prev: document.getElementById('prevBtn'),
  next: document.getElementById('nextBtn'),
  play: document.getElementById('playBtn'),
  indexBtn: document.getElementById('indexBtn'),
  close: document.getElementById('closeBtn'),
  shuffle: document.getElementById('shuffleBtn'),
  gardenBtn: document.getElementById('gardenBtn'),
  shareBtn: document.getElementById('shareBtn'),
  selectBar: document.getElementById('selectBar'),
  selCount: document.getElementById('selCount'),
  selClear: document.getElementById('selClear'),
  selPlant: document.getElementById('selPlant'),
  gardenNote: document.getElementById('gardenNote'),
  gardenCount: document.getElementById('gardenCount'),
  gardenEdit: document.getElementById('gardenEdit'),
  gardenShare: document.getElementById('gardenShare'),
  gardenBack: document.getElementById('gardenBack'),
  shareBar: document.getElementById('shareBar'),
  shareEndpoint: document.getElementById('shareEndpoint'),
  shareUrl: document.getElementById('shareUrl'),
  shareCopy: document.getElementById('shareCopy'),
  shareClose: document.getElementById('shareClose'),
  sign: document.getElementById('gardenSign'),
  signText: document.getElementById('gardenSignText'),
  signInput: document.getElementById('signText'),
};

const MAX_PICK = 12;

const state = {
  idx: 0,
  t: 0,
  mx: 0, my: 0, tx: 0, ty: 0,
  yaw: 0, pitch: 0, yawVel: 0, pitchVel: 0,
  dragging: false,
  playing: false,
  growT: -1e9,
  cycleStart: 0,
  gridOpen: false,
  selecting: false,
  selection: new Set(),
  mode: 'single',
  gardenKey: '',
  autoShare: false,
};

const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);

const CYCLE = 9000;
const cache = new Map();

// ------------------------------------------------------------ thumbnails
const thumbCanvas = document.createElement('canvas');
thumbCanvas.width = 256;
thumbCanvas.height = 320;
let thumbRenderer = null;
let thumbBusy = false;
const thumbQueue = [];
const thumbCache = new Map();

function pumpThumbs() {
  if (thumbBusy || !state.gridOpen) return;
  const card = thumbQueue.shift();
  if (!card) return;
  thumbBusy = true;
  requestAnimationFrame(() => {
    try {
      if (!thumbRenderer) thumbRenderer = new Renderer(thumbCanvas, { fixed: true, antialias: false });
      const i = +card.dataset.i;
      let url = thumbCache.get(i);
      if (!url) {
        const g = buildFlower(FLOWERS[i], 0.17);
        thumbRenderer.upload(g);
        thumbRenderer.render(2.4 + i * 0.37, 0.06, 0.02);
        url = thumbCanvas.toDataURL('image/webp', 0.75);
        thumbCache.set(i, url);
      }
      card.querySelector('img').src = url;
      card.classList.add('ready');
    } catch (err) {
      console.error('thumbnail failed', err);
    }
    card.dataset.done = '1';
    thumbBusy = false;
    pumpThumbs();
  });
}

function buildCards() {
  const frag = document.createDocumentFragment();
  FLOWERS.forEach((f, i) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'card';
    card.dataset.i = String(i);
    card.innerHTML =
      '<span class="shot"><span class="nn">' + String(i + 1).padStart(3, '0') + '</span><span class="pick" aria-hidden="true"></span><img alt="" loading="lazy" decoding="async"></span>' +
      '<span class="cap"><span class="nm"></span><span class="lat"></span></span>';
    card.querySelector('.nm').textContent = f.name;
    card.querySelector('.lat').textContent = f.latin;
    card.addEventListener('click', () => {
      if (state.selecting) { togglePick(i); return; }
      closeIndex();
      show(i);
    });
    frag.appendChild(card);
  });
  el.cards.appendChild(frag);
}

let thumbObserver = null;

function queueVisibleThumbs() {
  const box = el.index.getBoundingClientRect();
  for (const c of el.cards.children) {
    if (c.dataset.done || c.dataset.queued) continue;
    const r = c.getBoundingClientRect();
    if (r.top > box.bottom + 260 || r.bottom < box.top - 260) continue;
    c.dataset.queued = '1';
    thumbQueue.push(c);
  }
  pumpThumbs();
}

function setupThumbObserver() {
  if (!('IntersectionObserver' in window)) return;
  thumbObserver = new IntersectionObserver(entries => {
    if (!state.gridOpen) return;
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      const c = en.target;
      if (c.dataset.done || c.dataset.queued) continue;
      c.dataset.queued = '1';
      thumbQueue.push(c);
    }
    pumpThumbs();
  }, { root: el.index, rootMargin: '300px 0px', threshold: 0.01 });
  for (const c of el.cards.children) thumbObserver.observe(c);
}

// ------------------------------------------------------------ viewer

function updateInfo(i) {
  const f = FLOWERS[i];
  el.no.innerHTML = 'No. ' + String(i + 1).padStart(3, '0') + ' <span>/ ' + N + '</span>';
  el.name.textContent = f.name;
  el.latin.textContent = f.latin;
  el.family.textContent = f.family;
  document.title = f.name + ' — Flora';
  for (const c of el.cards.children) c.classList.toggle('active', +c.dataset.i === i);
}

function loadGeometry(i) {
  let g = cache.get(i);
  if (!g) {
    g = buildFlower(FLOWERS[i], 1);
    cache.set(i, g);
    if (cache.size > 5) {
      for (const k of cache.keys()) {
        if (k !== i) { cache.delete(k); break; }
      }
    }
  }
  renderer.upload(g);
  updateInfo(i);
}

let swapToken = 0;
function show(i, { push = true, delay = 120 } = {}) {
  if (state.mode === 'garden') {
    state.mode = 'single';
    document.body.classList.remove('garden');
    el.gardenNote.setAttribute('aria-hidden', 'true');
    showSign(false);
  }
  i = ((i % N) + N) % N;
  state.idx = i;
  if (push) {
    try { history.replaceState(null, '', '#' + (i + 1)); } catch { location.hash = String(i + 1); }
  }
  if (state.playing) state.cycleStart = performance.now();
  el.progress.style.width = '0%';
  const token = ++swapToken;
  el.species.classList.add('swap');
  setTimeout(() => {
    if (token !== swapToken) return;
    loadGeometry(i);
    state.yaw = 0;
    state.pitch = 0;
    state.yawVel = 0;
    state.pitchVel = 0;
    state.growT = state.t;
    el.species.classList.remove('swap');
  }, delay);
}

function next() { show(state.idx + 1); }
function prev() { show(state.idx - 1); }

function shuffle() {
  let j = state.idx;
  while (j === state.idx) j = Math.floor(Math.random() * N);
  show(j);
}

function setPlaying(on) {
  state.playing = on;
  el.play.classList.toggle('active', on);
  el.play.innerHTML = on ? '&#10074;&#10074;' : '&#9654;';
  el.play.title = on ? 'Pause autoplay (space)' : 'Autoplay (space)';
  state.cycleStart = performance.now();
  el.progress.style.width = on ? '0%' : '0%';
}

// ------------------------------------------------------------ index

function openIndex() {
  if (state.gridOpen) return;
  state.gridOpen = true;
  el.index.classList.add('open');
  el.index.setAttribute('aria-hidden', 'false');
  queueVisibleThumbs();
}

function closeIndex() {
  if (!state.gridOpen) return;
  state.gridOpen = false;
  setSelecting(false);
  el.index.classList.remove('open');
  el.index.setAttribute('aria-hidden', 'true');
  for (const c of el.cards.children) {
    if (c.dataset.queued && !c.dataset.done) c.dataset.queued = '';
  }
  thumbQueue.length = 0;
}

// ------------------------------------------------------------ garden

let gardenCache = { key: '', aspect: 0, geo: null };

function gardenGeometry(ids, aspect, clear) {
  const key = ids.join(',') + '|' + (clear ? clear.x.toFixed(2) + ':' + clear.y.toFixed(2) : '');
  if (gardenCache.key === key && gardenCache.geo && Math.abs(gardenCache.aspect - aspect) / aspect < 0.12) {
    return gardenCache.geo;
  }
  const geo = buildGarden(ids.map(i => FLOWERS[i]), aspect, clear ? { clear } : undefined);
  gardenCache = { key, aspect, geo };
  return geo;
}

// The signboard: the text sits on a plaque in the middle of the bed, and the
// bed leaves a clearing the size of that plaque, so the flowers stand around
// it instead of being hidden behind it.
function signClear() {
  const text = el.signInput.value.trim();
  el.signText.textContent = text;
  if (!text) return null;
  const r = el.sign.getBoundingClientRect();
  // a little more than the plaque itself, so the board stands in a glade with
  // the flowers crowding the edges of it rather than through it
  return {
    x: Math.min(1.5, ((r.width / 2) + 24) / window.innerWidth * 2 + 0.08),
    y: Math.min(1.5, ((r.height / 2) + 22) / window.innerHeight * 2 + 0.06),
  };
}

function showSign(on) {
  el.sign.classList.toggle('on', !!(on && el.signInput.value.trim()));
  el.sign.setAttribute('aria-hidden', String(!(on && el.signInput.value.trim())));
}

// A garden lives in its link: the picks and the signboard message sit in the
// hash, so the same URL plants the same garden wherever it is opened.
function gardenHash(ids, text) {
  return 'g=' + ids.join(',') + (text ? '&s=' + encodeURIComponent(text) : '');
}

function readGardenHash(h = location.hash) {
  const body = h.replace(/^#/, '');
  if (!body.startsWith('g=')) return null;
  const q = new URLSearchParams(body);
  const ids = [...new Set((q.get('g') || '').split(',')
    .map(n => parseInt(n, 10))
    .filter(n => Number.isInteger(n) && n >= 0 && n < N))]
    .slice(0, MAX_PICK)
    .sort((a, b) => a - b);
  if (!ids.length) return null;
  return { ids, text: (q.get('s') || '').slice(0, 60) };
}

function shareLink(ids, text) {
  return location.href.split('#')[0] + '#' + gardenHash(ids, text);
}

function currentShareUrl() {
  const ids = [...state.selection].sort((a, b) => a - b);
  if (!ids.length) return '';
  return shareLink(ids, el.signInput.value.trim());
}

// the panel exposes the link and its endpoint, so it can be copied by hand when
// the clipboard is not available
function syncShareBar(on, url = currentShareUrl()) {
  const show = !!(on && url);
  el.shareBar.classList.toggle('on', show);
  el.shareBar.setAttribute('aria-hidden', String(!show));
  if (!show) return;
  el.shareEndpoint.textContent = url.split('#')[0];
  el.shareUrl.value = url;
}

let shareTimer = 0;

function shareFlash(button, label, rest) {
  button.textContent = label;
  clearTimeout(shareTimer);
  shareTimer = setTimeout(() => { button.textContent = rest; }, 2600);
}

function copyGardenUrl(url, button, rest) {
  const copied = () => shareFlash(button, 'Copied', rest);
  const byHand = () => {
    el.shareUrl.focus({ preventScroll: true });
    el.shareUrl.select();
    shareFlash(button, 'Select it', rest);
  };
  const inPage = () => {
    try {
      const box = document.createElement('textarea');
      box.value = url;
      box.setAttribute('readonly', '');
      box.style.position = 'fixed';
      box.style.opacity = '0';
      document.body.appendChild(box);
      box.select();
      const ok = document.execCommand('copy');
      box.remove();
      if (ok) copied(); else byHand();
    } catch { byHand(); }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(copied, inPage);
  } else {
    inPage();
  }
}

// a first-time visitor has no garden yet, so Share grows one around the
// flower on screen and hands back its link in a single click
const AUTO_SPREAD = [0, 37, 74, 11, 58, 23];

function autoPicks(i) {
  return [...new Set(AUTO_SPREAD.map(step => (i + step) % N))]
    .slice(0, 6)
    .sort((a, b) => a - b);
}

function autoShare() {
  if (state.mode === 'garden') { shareGarden(); return; }
  if (state.autoShare) return;
  clearPicks();
  for (const i of autoPicks(state.idx)) togglePick(i);
  state.autoShare = true;
  plantGarden();
}

function shareGarden() {
  if (state.mode !== 'garden') return;
  const url = currentShareUrl();
  if (!url) return;
  syncShareBar(true, url);
  el.shareUrl.focus({ preventScroll: true });
  el.shareUrl.select();
  copyGardenUrl(url, el.gardenShare, 'Share link');
}

// the bed is composed for the frame's aspect, so a resize re-plants it
let resizeTimer = 0;
function onResize() {
  renderer.resize();
  if (state.mode !== 'garden') return;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => replant(), 240);
}

function replant() {
  if (state.mode !== 'garden') return;
  const ids = [...state.selection].sort((a, b) => a - b);
  if (!ids.length) return;
  const aspect = renderer.h ? renderer.w / renderer.h : 1.6;
  const clear = el.signInput.value.trim() ? signClear() : null;
  const geo = gardenGeometry(ids, aspect, clear);
  if (renderer.geo === geo) return;
  renderer.upload(geo);
  const planted = geo.plants ?? ids.length;
  el.gardenCount.textContent = planted + ' planted \u00b7 ' + ids.length + (ids.length === 1 ? ' pick' : ' picks');
  state.growT = state.t;
}

function setSelecting(on) {
  state.selecting = on;
  el.index.classList.toggle('selecting', on);
  el.selectBar.setAttribute('aria-hidden', String(!on));
  el.gardenBtn.setAttribute('aria-current', on ? 'true' : 'false');
}

function updateSelectUI() {
  const n = state.selection.size;
  el.selCount.textContent = n === 0 ? 'No flowers yet' : n + (n === 1 ? ' flower' : ' flowers');
  el.selPlant.disabled = n === 0;
  el.selPlant.textContent = n ? 'Plant garden · ' + n : 'Plant garden';
}

function togglePick(i) {
  if (state.selection.has(i)) state.selection.delete(i);
  else if (state.selection.size < MAX_PICK) state.selection.add(i);
  else return;
  const card = el.cards.children[i];
  card.classList.toggle('selected', state.selection.has(i));
  card.setAttribute('aria-pressed', String(state.selection.has(i)));
  updateSelectUI();
}

function openGardenPicker() {
  if (!state.gridOpen) openIndex();
  setSelecting(true);
  updateSelectUI();
  if (state.mode === 'garden') el.index.scrollTop = 0;
}

function exitGarden() {
  if (state.mode !== 'garden') return;
  state.mode = 'single';
  document.body.classList.remove('garden');
  el.gardenNote.setAttribute('aria-hidden', 'true');
  showSign(false);
  syncShareBar(false);
  loadGeometry(state.idx);
  try { history.replaceState(null, '', '#' + (state.idx + 1)); } catch { /* noop */ }
}

let plantToken = 0;
function plantGarden() {
  const ids = [...state.selection].sort((a, b) => a - b);
  if (!ids.length) return;
  const key = ids.join(',');
  const token = ++plantToken;
  el.selPlant.disabled = true;
  el.selPlant.textContent = 'Planting\u2026';
  setTimeout(() => {
    if (token !== plantToken) return;
    try {
      const aspect = renderer.h ? renderer.w / renderer.h : 1.6;
      const clear = signClear();
      const geo = gardenGeometry(ids, aspect, clear);
      state.mode = 'garden';
      state.gardenKey = key;
      try { history.replaceState(null, '', '#' + gardenHash(ids, el.signInput.value.trim())); } catch { /* noop */ }
      if (el.shareBar.classList.contains('on')) syncShareBar(true);
      closeIndex();
      setPlaying(false);
      document.body.classList.add('garden');
      el.gardenNote.setAttribute('aria-hidden', 'false');
      showSign(true);
      if (state.autoShare) {
        state.autoShare = false;
        shareGarden();
      }
      const planted = geo.plants ?? ids.length;
      el.gardenCount.textContent = planted + ' planted \u00b7 ' + ids.length + (ids.length === 1 ? ' pick' : ' picks');
      document.title = 'Your garden \u2014 Flora';
      renderer.upload(geo);
      endDrag();
      state.yaw = 0;
      state.pitch = 0;
      state.yawVel = 0;
      state.pitchVel = 0;
      state.mx = 0;
      state.my = 0;
      state.tx = 0;
      state.ty = 0;
      state.growT = state.t;
    } catch (err) {
      console.error('garden failed', err);
      state.autoShare = false;
      if (token === plantToken) el.selPlant.textContent = 'Try again';
    }
  }, 40);
}

function clearPicks() {
  state.selection.clear();
  for (const c of el.cards.children) {
    c.classList.remove('selected');
    c.setAttribute('aria-pressed', 'false');
  }
  updateSelectUI();
}

// ------------------------------------------------------------ events

el.prev.addEventListener('click', prev);
el.next.addEventListener('click', next);
el.play.addEventListener('click', () => setPlaying(!state.playing));
el.shuffle.addEventListener('click', shuffle);
el.indexBtn.addEventListener('click', openIndex);
el.close.addEventListener('click', closeIndex);
el.index.addEventListener('click', e => { if (e.target === el.index) closeIndex(); });
el.gardenBtn.addEventListener('click', openGardenPicker);
el.shareBtn.addEventListener('click', autoShare);
el.gardenShare.addEventListener('click', shareGarden);
el.shareCopy.addEventListener('click', () => {
  const url = el.shareUrl.value || currentShareUrl();
  if (url) copyGardenUrl(url, el.shareCopy, 'Copy');
});
el.shareClose.addEventListener('click', () => syncShareBar(false));
el.selClear.addEventListener('click', clearPicks);
el.selPlant.addEventListener('click', plantGarden);
el.gardenEdit.addEventListener('click', openGardenPicker);
el.gardenBack.addEventListener('click', exitGarden);
el.signInput.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  if (state.selection.size) plantGarden();
});

// drag to orbit the flower; release with a little inertia
const drag = { on: false, x: 0, y: 0, id: null };

canvas.addEventListener('pointerdown', e => {
  if (e.button !== undefined && e.button > 0) return;
  // the garden is a fixed scene: no orbiting it
  if (state.mode === 'garden') return;
  drag.on = true;
  drag.x = e.clientX;
  drag.y = e.clientY;
  drag.id = e.pointerId;
  state.dragging = true;
  state.yawVel = 0;
  state.pitchVel = 0;
  try { canvas.setPointerCapture(e.pointerId); } catch { /* noop */ }
  canvas.classList.add('grabbing');
  e.preventDefault();
});

canvas.addEventListener('pointermove', e => {
  if (!drag.on) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.x = e.clientX;
  drag.y = e.clientY;
  state.yaw += dx * 0.0075;
  state.pitch = clamp(state.pitch + dy * 0.006, -0.85, 0.85);
  state.yawVel = clamp(dx * 0.0035, -0.09, 0.09);
  state.pitchVel = clamp(dy * 0.0025, -0.05, 0.05);
  e.preventDefault();
});

function endDrag(e) {
  if (!drag.on) return;
  drag.on = false;
  state.dragging = false;
  canvas.classList.remove('grabbing');
  if (e && drag.id !== null) {
    try { canvas.releasePointerCapture(drag.id); } catch { /* noop */ }
  }
  drag.id = null;
}

canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
window.addEventListener('blur', () => endDrag());

window.addEventListener('pointermove', e => {
  if (drag.on) return;
  state.tx = (e.clientX / window.innerWidth) * 2 - 1;
  state.ty = (e.clientY / window.innerHeight) * 2 - 1;
});

window.addEventListener('keydown', e => {
  if (e.key === 'Escape' && state.gridOpen) { e.preventDefault(); closeIndex(); return; }
  if (state.gridOpen) return;
  if (state.mode === 'garden') {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (el.shareBar.classList.contains('on')) syncShareBar(false);
      else exitGarden();
    } else if (e.key === 'g' || e.key === 'G') { e.preventDefault(); openGardenPicker(); }
    return;
  }
  if (e.key === 'ArrowRight') { e.preventDefault(); next(); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); prev(); }
  else if (e.key === ' ') { e.preventDefault(); setPlaying(!state.playing); }
  else if (e.key === 'g' || e.key === 'G') { e.preventDefault(); openIndex(); }
  else if (e.key === 'r' || e.key === 'R') shuffle();
});

window.addEventListener('resize', onResize);
window.addEventListener('hashchange', () => {
  const linked = readGardenHash();
  if (linked) {
    el.signInput.value = linked.text;
    el.signText.textContent = linked.text;
    clearPicks();
    for (const i of linked.ids) togglePick(i);
    if (state.mode !== 'garden' || state.gardenKey !== linked.ids.join(',')) plantGarden();
    return;
  }
  const n = parseInt(location.hash.replace('#', ''), 10);
  if (Number.isFinite(n) && n >= 1 && n <= N && n - 1 !== state.idx) show(n - 1);
});

// ------------------------------------------------------------ loop

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  state.t += dt;
  if (state.mode === 'garden') {
    // the garden doesn't tilt or turn with the pointer either
    state.mx += (0 - state.mx) * 0.18;
    state.my += (0 - state.my) * 0.18;
  } else {
    state.mx += (state.tx - state.mx) * 0.05;
    state.my += (state.ty - state.my) * 0.05;
  }

  if (!drag.on) {
    state.yaw += state.yawVel;
    state.yawVel *= 0.92;
    state.pitch = clamp(state.pitch + state.pitchVel, -0.85, 0.85);
    state.pitchVel *= 0.92;
    if (Math.abs(state.yawVel) < 0.00002) state.yawVel = 0;
    if (Math.abs(state.pitchVel) < 0.00002) state.pitchVel = 0;
  }

  const g = clamp((state.t - state.growT) / 2.1);
  const grow = 1 - Math.pow(Math.max(0, 1 - g), 2.2);
  renderer.render(state.t, state.mx, state.my, state.yaw, state.pitch, grow, state.mode === 'garden' ? 0 : 1);

  if (state.playing && !state.gridOpen && state.mode === 'single') {
    const p = Math.min(1, (now - state.cycleStart) / CYCLE);
    el.progress.style.width = (p * 100).toFixed(2) + '%';
    if (p >= 1) next();
  }
  requestAnimationFrame(loop);
}

// ------------------------------------------------------------ boot

window.__flora = {
  state,
  show,
  renderer,
  buildGarden,
  plantGarden,
  shareGarden,
  exitGarden,
  get points() { return renderer.geo ? renderer.geo.PTS.n : 0; },
};

buildCards();
setupThumbObserver();

const linked = readGardenHash();
const hash = parseInt(location.hash.replace('#', ''), 10);
const start = Number.isFinite(hash) && hash >= 1 && hash <= N ? hash - 1 : 0;
loadGeometry(start);
state.idx = start;
state.growT = 0;
if (linked) {
  el.signInput.value = linked.text;
  el.signText.textContent = linked.text;
  clearPicks();
  for (const i of linked.ids) togglePick(i);
  plantGarden();
} else {
  try { history.replaceState(null, '', '#' + (start + 1)); } catch { /* noop */ }
}
requestAnimationFrame(loop);
