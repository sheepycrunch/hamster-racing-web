// Boot: fetch the real HPAK with progress, wire input/audio, run the 60 Hz loop.
import { parseHpk, TOTAL_ASSETS } from './hpk.js';
import { abi } from './core.js';
import { AudioEngine } from './audio.js';
import { createGame } from './runtime.js';

const $ = (id) => document.getElementById(id);
const canvas = $('screen'), ctx2d = canvas.getContext('2d', { alpha: false });
const overlay = $('overlay'), status = $('status'), hint = $('hint');
const barWrap = $('barWrap'), barFill = $('barFill');
const image = ctx2d.createImageData(abi.FB_WIDTH, abi.FB_HEIGHT);
const pixels = new Uint32Array(image.data.buffer);

// The repository server serves /web/ and /assets/. Static builds place the
// pack next to index.html. Avoid a failed request on either standard route.
const packs = ['./hamster.hpk', '../assets/export/hamster.hpk'];
if (/^\/web\/(?:index\.html)?$/.test(location.pathname)) packs.reverse();
const CANDIDATES = [new URLSearchParams(location.search).get('hpk'), ...packs].filter(Boolean);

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
async function start(buf, label) {
  if (started) return;
  started = true;
  let pack, game, audio;
  try {
    pack = parseHpk(buf);
    if (pack.loaded !== TOTAL_ASSETS) throw new Error(pack.errors[0] || 'Expected 162 assets');
    audio = new AudioEngine(pack);
    game = await createGame(pack, audio);
  } catch (e) {
    started = false;
    if (!globalThis.WebAssembly || e instanceof WebAssembly.CompileError) {
      status.textContent = 'WEBASSEMBLY SIMD REQUIRED';
      hint.textContent = 'Open this page in a browser with WebAssembly SIMD enabled.';
    } else showPicker('LOAD ERROR: ' + e.message);
    return;
  }
  console.info(`HPAK ${label}: ${pack.loaded}/${TOTAL_ASSETS} assets`);
  globalThis.__hamster = { game, raster: game.r, audio, pack };
  if (barWrap) barWrap.hidden = true;
  status.textContent = 'THE HAMSTER DUMPSTER';
  hint.textContent = 'CLICK OR PRESS ANY KEY TO PLAY';
  $('fileBtn').hidden = true;
  wireInput(game, audio);
  const q = new URLSearchParams(location.search);
  if (q.has('autostart') || q.has('scene')) overlay.hidden = true;
  if (q.get('scene')) game.debugEnter(q.get('scene'));
  loop(game);
}

const KEYMAP = { KeyD: 'D', ArrowRight: 'D', KeyA: 'A', ArrowLeft: 'A', KeyW: 'W', ArrowUp: 'W', KeyS: 'S',
  ArrowDown: 'S', Space: 'SPACE', Enter: 'SPACE', KeyR: 'R', KeyC: 'C', Escape: 'ESC' };

function wireInput(game, audio) {
  const unlock = () => { audio.unlock(); overlay.hidden = true; canvas.focus(); };
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    unlock();
    const k = KEYMAP[e.code];
    if (k) e.preventDefault();
    if (!e.repeat) game.input.down(k || '', e.code);
  });
  window.addEventListener('keyup', (e) => game.input.up(e.code));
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

function loop(game) {
  const STEP = 1 / 60;
  let last = performance.now(), acc = 0, frames = 0, fpsT = last;
  const fps = $('fps');
  function frame(now) {
    // Keep the legend and its first voice together until a user gesture.
    if (!overlay.hidden) { last = fpsT = now; requestAnimationFrame(frame); return; }
    acc += Math.min(0.125, (now - last) / 1000);
    last = now;
    if (acc < STEP) { requestAnimationFrame(frame); return; }
    while (acc >= STEP) { game.tick({ deferAudio: true }); acc -= STEP; }
    pixels.set(game.render());
    game.pumpAudio();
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
