// Boot the controls first. Neither the engine module nor the pack gates sound check.
import { parseHpk, TOTAL_ASSETS } from './hpk.js';
import { initGuide, createSoundCheck } from './guide.js';
import { bindTouchControls } from './mobile_controls.js';
import { drawKey, layoutDeck } from './deck.js';

const $ = id => document.getElementById(id);
const canvas = $('screen'), ctx2d = canvas.getContext('2d', { alpha: false });
const drop = $('drop'), overlay = $('overlay'), start = $('start'), status = $('status');
const check = createSoundCheck();
const guide = initGuide(check, canvas);
const runtime = import('./runtime.js');
const image = ctx2d.createImageData(canvas.width, canvas.height);
const pixels = new Uint32Array(image.data.buffer);
const query = new URLSearchParams(location.search);

// Repository server uses /web/ and /assets/. Static builds serve the pack next to index.html.
const packs = ['./hamster.hpk', '../assets/export/hamster.hpk'];
if (/^\/web\/(?:index\.html)?$/.test(location.pathname)) packs.reverse();

async function readWithProgress(res) {
  const total = Number(res.headers.get('content-length'));
  if (!res.body?.getReader || !total) return res.arrayBuffer();
  const reader = res.body.getReader(), chunks = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    if (!preparing) guide.loading(Math.min(100, Math.round(100 * loaded / total)));
  }
  return new Blob(chunks).arrayBuffer();
}

async function fetchPack() {
  for (const url of [query.get('hpk'), ...packs].filter(Boolean)) {
    try {
      const res = await fetch(url);
      if (res.ok) return { buf: await readWithProgress(res), url };
    } catch { /* Try the next location, then offer the local file picker. */ }
  }
  return null;
}

function loadError(message, picker = true) {
  start.hidden = true;
  $('hint').hidden = false;
  $('hint').textContent = message;
  $('fileBtn').hidden = !picker;
  guide.draw();
}

const root = document.documentElement;
const fullscreen = () => document.fullscreenElement || document.webkitFullscreenElement;
const requestFull = root.requestFullscreen || root.webkitRequestFullscreen;
const exitFull = document.exitFullscreen || document.webkitExitFullscreen;

function toggleFullscreen() {
  // Keep the request on the gesture stack. WebKit may return void or throw
  // synchronously. Denials leave the same viewport and input targets intact.
  try {
    const result = fullscreen() ? exitFull?.call(document) : requestFull?.call(root);
    result?.catch(() => {});
  } catch { /* Full viewport also works without the browser API. */ }
}

function syncFullscreen() {
  const full = !!fullscreen(), button = $('fsBtn');
  button.hidden = full ? !exitFull : !requestFull;
  button.classList.toggle('full', full);
  button.setAttribute('aria-pressed', String(full));
  button.title = full ? '전체화면 나가기' : '전체화면';
  button.setAttribute('aria-label', button.title);
  drawKey(button);
}

const KEYMAP = { KeyD: 'D', ArrowRight: 'D', KeyA: 'A', ArrowLeft: 'A', KeyW: 'W', ArrowUp: 'W', KeyS: 'S',
  ArrowDown: 'S', Space: 'SPACE', Enter: 'SPACE', NumpadEnter: 'SPACE', KeyR: 'R', KeyC: 'C', Escape: 'ESC' };

function wireInput(game) {
  const { audio } = check, { input } = game;
  const { closeVolume } = guide;
  const touch = bindTouchControls($('mobileControls'), input, drawKey);
  function clear() {
    touch.clear();
    input.clear();
  }

  function begin() {
    if (start.disabled || overlay.hidden) return;
    check.start();
    if (!fullscreen()) toggleFullscreen();
    overlay.hidden = true;
    canvas.hidden = $('deck').hidden = false;
    syncFullscreen();
    layoutDeck();
    new ResizeObserver(() => {
      touch.clear();
      layoutDeck();
    }).observe(drop);
    canvas.focus({ preventScroll: true });
    // Even debug scenes require confirmation. A query must never bypass sound check.
    if (query.get('scene')) game.debugEnter(query.get('scene'));
    loop(game);
  }
  start.addEventListener('click', begin);
  window.addEventListener('keydown', e => {
    if (e.isComposing || e.altKey || e.metaKey || e.ctrlKey) return;
    let key = KEYMAP[e.code];
    if (!overlay.hidden) {
      if (key === 'SPACE' && !e.target.closest('button, input[type=file]')) {
        e.preventDefault();
        if (!e.repeat) begin();
      }
      return;
    }
    if (key === 'ESC') {
      if (e.repeat) return;
      if (!$('volumePanel').hidden) { closeVolume(); return; }
      // A browser-owned Escape must never also quit the current race.
      if (fullscreen()) { toggleFullscreen(); return; }
    } else if (key === 'SPACE' && e.target.dataset.key) {
      key = e.target.dataset.key;
    } else if (e.target.closest('button, input')) {
      return;
    }
    if (key) e.preventDefault();
    if (e.repeat) return;
    if (!audio.ready) audio.unlock();
    input.down(key || '', e.code);
  });
  window.addEventListener('keyup', e => input.up(e.code));
  window.addEventListener('blur', clear);
  window.addEventListener('pagehide', clear);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clear();
  });
  for (const event of ['fullscreenchange', 'webkitfullscreenchange']) {
    document.addEventListener(event, () => {
      syncFullscreen();
      clear();
      if (overlay.hidden) closeVolume();
    });
  }
  $('fsBtn').addEventListener('click', () => {
    closeVolume();
    toggleFullscreen();
  });
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    if (!audio.ready) audio.unlock();
    canvas.focus({ preventScroll: true });
    input.click(); // Controls scopes KEY_CLICK to shop and story dialogue.
  });
  $('mobileControls').addEventListener('pointerdown', () => {
    if (!audio.ready) audio.unlock();
    canvas.focus({ preventScroll: true });
  });
}

function loop(game) {
  const STEP = 1 / 60;
  let last = performance.now(), acc = 0;
  function frame(now) {
    acc += Math.min(0.125, (now - last) / 1000);
    last = now;
    if (acc >= STEP) {
      while (acc >= STEP) { game.tick({ deferAudio: true }); acc -= STEP; }
      pixels.set(game.render());
      game.pumpAudio();
      ctx2d.putImageData(image, 0, 0);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

let preparing = false;
async function prepare(buf, label) {
  if (preparing) return;
  preparing = true;
  try {
    const pack = parseHpk(buf);
    if (pack.loaded !== TOTAL_ASSETS) throw new Error(pack.errors[0] || 'Incomplete HPAK');
    check.audio.attachPack(pack);
    guide.updateIndicator();
    const { createGame } = await runtime;
    const game = await createGame(pack, check.audio);
    wireInput(game);
    globalThis.__hamster = { game, raster: game.r, audio: check.audio, pack };
    console.info('HPAK ' + label + ': ' + pack.loaded + '/' + TOTAL_ASSETS + ' assets');
    $('fileBtn').hidden = $('hint').hidden = true;
    status.textContent = 'START';
    start.disabled = start.hidden = false;
    guide.draw();
  } catch (e) {
    preparing = false;
    if (!globalThis.WebAssembly || e instanceof WebAssembly.CompileError) {
      loadError('WebAssembly SIMD를 지원하는 브라우저에서 열어 주세요.', false);
    } else loadError('LOAD ERROR: ' + e.message);
  }
}

async function openLocal(file) {
  if (file && !preparing) await prepare(await file.arrayBuffer(), file.name);
}
drop.addEventListener('dragover', e => e.preventDefault());
drop.addEventListener('drop', e => {
  e.preventDefault();
  openLocal(e.dataTransfer.files[0]);
});
$('file').addEventListener('change', e => openLocal(e.target.files[0]));

const got = await fetchPack();
if (got) await prepare(got.buf, got.url);
else if (!preparing) loadError('HAMSTER.HPK 파일을 끌어 놓거나 직접 열어 주세요.');
