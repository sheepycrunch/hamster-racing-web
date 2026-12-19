// Boot: fetch the real HPAK with progress, wire input/audio, run the 60 Hz loop.
import { parseHpk, TOTAL_ASSETS } from './hpk.js';
import { Raster, W, H } from './renderer.js';
import { AudioEngine } from './audio.js';
import { Game } from './game.js';

const $ = (id) => document.getElementById(id);
const canvas = $('screen'), ctx2d = canvas.getContext('2d', { alpha: false });
const overlay = $('overlay'), status = $('status'), hint = $('hint');
const barWrap = $('barWrap'), barFill = $('barFill');
const image = ctx2d.createImageData(W, H);
const fb8 = new Uint8ClampedArray(image.data.buffer);

const CANDIDATES = [
  new URLSearchParams(location.search).get('hpk'),
  './hamster.hpk',
  '../assets/export/hamster.hpk',
].filter(Boolean);

async function readWithProgress(res) {
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !res.body.getReader) {
    const buf = await res.arrayBuffer();
    if (barFill) barFill.style.width = '100%';
    return buf;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    if (total > 0) {
      const pct = Math.min(100, Math.round((loaded / total) * 100));
      if (barFill) barFill.style.width = `${pct}%`;
      status.textContent = `LOADING… ${pct}%`;
    }
  }
  const out = new Uint8Array(loaded);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out.buffer;
}

async function fetchPack() {
  for (const url of CANDIDATES) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      return { buf: await readWithProgress(res), url };
    } catch { /* try next */ }
  }
  return null;
}

function showPicker(msg) {
  status.textContent = msg;
  if (barWrap) barWrap.hidden = true;
  hint.textContent = 'Drop hamster.hpk here or open it below.';
  $('fileBtn').hidden = false;
}

let started = false;
function start(buf, label) {
  if (started) return;
  let pack;
  try { pack = parseHpk(buf); } catch (e) { showPicker('HPAK ERROR: ' + e.message); return; }
  if (pack.errors.length) console.warn('HPAK record errors', pack.errors);
  started = true;
  console.info(`HPAK ${label}: ${pack.loaded}/${TOTAL_ASSETS} assets`);
  const raster = new Raster();
  const audio = new AudioEngine(pack);
  const game = new Game(pack, raster, audio);
  globalThis.__hamster = { game, raster, audio, pack };
  if (barWrap) barWrap.hidden = true;
  status.textContent = 'THE HAMSTER DUMPSTER';
  hint.textContent = 'CLICK OR PRESS ANY KEY TO PLAY';
  $('fileBtn').hidden = true;
  wireInput(game, audio);
  const q = new URLSearchParams(location.search);
  if (q.has('autostart') || q.has('scene')) overlay.hidden = true;
  if (q.get('scene')) game.debugEnter(q.get('scene'));
  loop(game, raster);
}

const KEYMAP = { KeyD: 'D', ArrowRight: 'D', KeyA: 'A', ArrowLeft: 'A', KeyW: 'W', ArrowUp: 'W', KeyS: 'S',
  ArrowDown: 'S', Space: 'SPACE', Enter: 'SPACE', KeyR: 'R', KeyC: 'C', Escape: 'ESC', KeyT: 'T' };

function wireInput(game, audio) {
  const unlock = () => { audio.unlock(); overlay.hidden = true; canvas.focus(); };
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    unlock();
    const k = KEYMAP[e.code];
    if (k) { e.preventDefault(); if (!e.repeat) game.input.down(k); }
    else game.input.any();
  });
  window.addEventListener('keyup', (e) => { const k = KEYMAP[e.code]; if (k) game.input.up(k); });
  window.addEventListener('blur', () => game.input.clear());
  canvas.addEventListener('pointerdown', (e) => { if (e.button === 0) { unlock(); game.input.click(); } });
  overlay.addEventListener('pointerdown', unlock);
  const mute = $('mute'), vol = $('vol');
  mute.addEventListener('click', () => {
    audio.unlock();
    const m = mute.getAttribute('aria-pressed') !== 'true';
    mute.setAttribute('aria-pressed', String(m));
    mute.textContent = m ? 'MUTE' : 'SND';
    audio.setMuted(m);
  });
  vol.addEventListener('input', () => audio.setVolume(vol.value / 100));
  audio.setVolume(vol.value / 100);
  $('fsBtn')?.addEventListener('click', () => {
    const wrap = $('drop');
    if (document.fullscreenElement) document.exitFullscreen();
    else wrap?.requestFullscreen?.();
  });
}

function loop(game, raster) {
  const STEP = 1 / 60;
  let last = performance.now(), acc = 0, frames = 0, fpsT = last;
  const fps = $('fps');
  function frame(now) {
    acc += Math.min(0.25, (now - last) / 1000);
    last = now;
    let steps = 0;
    while (acc >= STEP && steps < 5) { game.tick(STEP); acc -= STEP; steps++; }
    if (steps === 5) acc = 0;
    game.render();
    fb8.set(new Uint8ClampedArray(raster.fb.buffer));
    ctx2d.putImageData(image, 0, 0);
    frames++;
    if (now - fpsT > 1000) { fps.textContent = `${frames} FPS`; frames = 0; fpsT = now; }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

const drop = $('drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); });
drop.addEventListener('drop', async (e) => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (f) start(await f.arrayBuffer(), f.name);
});
$('file').addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) start(await f.arrayBuffer(), f.name); });

const got = await fetchPack();
if (got) start(got.buf, got.url);
else showPicker('HAMSTER.HPK NOT FOUND');
