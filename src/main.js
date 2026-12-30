// Boot the controls first. Neither the engine module nor the pack gates sound check.
import { unpackHpk, TOTAL_ASSETS } from './hpk.js?v=58afdd49';
import { initGuide, createSoundCheck } from './guide.js?v=58afdd49';
import { bindTouchControls } from './mobile_controls.js?v=58afdd49';
import { drawKey, layoutDeck, syncPractice } from './deck.js?v=58afdd49';
import { createPresenter } from './presenter.js?v=58afdd49';

const $ = id => document.getElementById(id);
const canvas = $('screen');
const presenter = createPresenter(canvas);
const drop = $('drop'), overlay = $('overlay'), start = $('start'), status = $('status');
const check = createSoundCheck();
const guide = initGuide(check, canvas);
const query = new URLSearchParams(location.search);

// Repository server uses /web/ and /assets/. Static builds serve the pack next to index.html.
const repo = /^\/web\/(?:index\.html)?$/.test(location.pathname);
const packURL = query.get('hpk') || (repo ? '../assets/export/hamster.hpk' : './hamster.hpk?v=58afdd49');
const EXPECTED_HPK_BYTES = 18997221; // Refreshed from the actual pack by build_web_site.py.

async function readWithProgress(res, signal) {
  // Fetch exposes decoded chunks. Content-Length can describe compressed bytes
  // even when the page cannot see Content-Encoding (e.g. a cross-origin pack).
  const total = Math.max(EXPECTED_HPK_BYTES, Number(res.headers.get('content-length')) || 0);
  if (!res.body?.getReader) return res.arrayBuffer();
  const reader = res.body.getReader(), chunks = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    if (!signal.aborted) guide.loading(Math.min(99, Math.floor(100 * loaded / total)));
  }
  return new Blob(chunks).arrayBuffer();
}

async function fetchPack(signal) {
  const res = await fetch(packURL, { signal });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return readWithProgress(res, signal);
}

function loadError(message, error, picker) {
  start.hidden = true;
  $('hint').textContent = message;
  $('loadError').hidden = false;
  $('fileBtn').hidden = !picker;
  console.warn(message, error);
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
  ArrowDown: 'S', Space: 'SPACE', Enter: 'SPACE', NumpadEnter: 'SPACE', KeyR: 'R', KeyC: 'C', KeyL: 'L', Escape: 'ESC',
  KeyQ: 'Q', KeyI: 'I' };
for (let i = 1; i <= 5; ++i) KEYMAP['Digit' + i] = KEYMAP['Numpad' + i] = String(i);
const V37_KEYBITS = { ShiftLeft: 4, ShiftRight: 4, KeyE: 8, Digit1: 16, Digit2: 32, Digit3: 64, KeyQ: 128, Tab: 256 };

function wireInput(game) {
  const { audio } = check, { input } = game;
  const { closeVolume } = guide;
  const touch = bindTouchControls($('mobileControls'), input, drawKey);
  const shifts = new Set();
  function clear() {
    shifts.clear();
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
    presenter.resize();
    const ro = new ResizeObserver(entries => {
      if (entries.some(e => e.target === drop)) {
        touch.clear();
        layoutDeck();
      }
      presenter.resize();
    });
    ro.observe(drop);
    ro.observe(canvas);
    canvas.focus({ preventScroll: true });
    // Interactive launch enters v37 Stage 1 by default unless ?scene= requests a legacy scene.
    const reqScene = query.get('scene');
    if (reqScene) {
      if (reqScene !== 'v36') game.debugEnter(reqScene);
    } else {
      game.debugEnter('v37');
    }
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
      // Let shop submenus and the jump handle Back, while protecting a
      // running race or the shop root from a browser fullscreen exit.
      const back = game.inCommandDemo || game.inTalkBranch || game.inPracticeJump || game.state === 'map' || game.sparring;
      if (fullscreen() && !back && game.state !== 'v37') { toggleFullscreen(); return; }
    } else if (key === 'SPACE' && e.target.dataset.key) {
      key = e.target.dataset.key;
    } else if (e.target.closest('button, input')) {
      return;
    }
    if (game.state === 'v37' && V37_KEYBITS[e.code]) {
      e.preventDefault();
      if (!e.repeat) {
        if (!audio.ready) audio.unlock();
        if (V37_KEYBITS[e.code] === 4) shifts.add(e.code);
        input.v37Down(V37_KEYBITS[e.code]);
      }
      return;
    }
    if (key) e.preventDefault();
    if (e.repeat) return;
    if (!audio.ready) audio.unlock();
    input.down(key || '', e.code);
  });
  window.addEventListener('keyup', e => {
    const bit = V37_KEYBITS[e.code];
    if (bit === 4) shifts.delete(e.code);
    if (bit && (bit !== 4 || !shifts.size)) input.v37Up(bit);
    input.up(e.code);
  });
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
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  document.addEventListener('pointerlockchange', () => {
    input.v37Locked = document.pointerLockElement === canvas ? 1 : 0;
    if (!input.v37Locked) {
      input.v37Up(1);
      input.v37Up(2);
    }
  });
  window.addEventListener('mousemove', e => {
    if (game.state === 'v37' && document.pointerLockElement === canvas) {
      input.v37Move(e.movementX || 0, e.movementY || 0);
    }
  });
  function pressMouse(event) {
    if (event.button === 0 && !(input.v37Held & 1)) {
      input.v37Down(1);
      if (document.pointerLockElement !== canvas) canvas.requestPointerLock?.()?.catch?.(() => {});
    } else if (event.button === 2) {
      input.v37Down(2);
    }
  }
  function releaseMouse(event) {
    if (event.button === 0) input.v37Up(1);
    else if (event.button === 2) input.v37Up(2);
  }
  // Pointer events only cover the first down / last up of a mouse chord.
  // Mouse events also deliver the intervening aim + fire transitions.
  canvas.addEventListener('mousedown', event => {
    if (game.state === 'v37') pressMouse(event);
  });
  window.addEventListener('mouseup', releaseMouse);
  canvas.addEventListener('pointerdown', event => {
    if (!audio.ready) audio.unlock();
    canvas.focus({ preventScroll: true });
    if (game.state === 'v37') return pressMouse(event);
    if (event.button !== 0) return;
    const rect = canvas.getBoundingClientRect();
    input.click((event.clientX - rect.left) * presenter.width / rect.width,
      (event.clientY - rect.top) * presenter.height / rect.height);
  });
  window.addEventListener('pointerup', releaseMouse);
  window.addEventListener('pointercancel', () => {
    input.v37Up(1);
    input.v37Up(2);
  });
  $('mobileControls').addEventListener('pointerdown', () => {
    if (!audio.ready) audio.unlock();
    canvas.focus({ preventScroll: true });
  });
}

function loop(game) {
  const STEP = 1 / 60, EPS = 0.001;
  let last = performance.now(), acc = 0;
  function frame(now) {
    const elapsed = Math.max(0, Math.min(0.125, (now - last) / 1000));
    acc += elapsed;
    last = now;
    // A rounded rAF timestamp can arrive just before a tick. Apply the
    // tolerance only to this interval's nominal steps. Borrowing it for
    // a further catch-up tick produces 2,0 pairs on a steady 60 Hz display.
    const nominal = Math.max(1, Math.round(elapsed / STEP));
    let steps = 0;
    while (acc >= STEP - (steps < nominal ? EPS : 0)) {
      game.tick({ deferAudio: true });
      acc -= STEP;
      steps++;
    }
    if (steps) {
      if (drop.dataset.mode === 'mobile') syncPractice(game.sparring);
      presenter.present(game);
      game.pumpAudio();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

let activeLoad;
async function prepare(file) {
  if (!start.disabled) return;
  // A local drop supersedes an in-flight download, including its progress
  // callbacks and any pending module or WebAssembly initialization.
  activeLoad?.abort();
  const controller = activeLoad = new AbortController();
  const { signal } = controller;
  $('loadError').hidden = true;
  start.hidden = false;
  guide.loading(0);
  let message = file ? '파일을 읽지 못했습니다.' : 'HAMSTER.HPK 다운로드에 실패했습니다.';
  let picker = true;

  async function readPack() {
    const buf = file ? await file.arrayBuffer() : await fetchPack(signal);
    if (signal.aborted) return;
    guide.loading(null);
    message = '올바른 HAMSTER.HPK 파일이 아닙니다.';
    const pack = await unpackHpk(buf);
    if (signal.aborted) return;
    if (pack.loaded !== TOTAL_ASSETS) throw new Error(pack.errors[0] || 'Incomplete HPAK');
    return pack;
  }

  try {
    // Observe both rejections immediately, even if the other request is slow.
    const [pack, { createGame }] = await Promise.all([
      readPack(),
      import('./runtime.js?v=58afdd49').catch(error => {
        message = '게임 모듈을 불러오지 못했습니다.';
        picker = false;
        throw error;
      }),
    ]);
    if (signal.aborted) return;
    message = '게임을 초기화하지 못했습니다.';
    picker = false;
    const game = await createGame(pack, check.audio);
    if (signal.aborted) return;
    check.audio.attachPack(pack);
    guide.updateIndicator();
    wireInput(game);
    globalThis.__hamster = {
      game, raster: game.r, audio: check.audio, pack,
      presenter: { kind: presenter.kind, desynchronized: presenter.desynchronized },
    };
    console.info('HPAK ' + (file?.name || packURL) + ': ' + pack.loaded + '/' + TOTAL_ASSETS + ' assets');
    status.textContent = 'START';
    start.disabled = false;
    guide.draw();
  } catch (e) {
    if (signal.aborted) return;
    controller.abort();
    if (!globalThis.WebAssembly || e instanceof WebAssembly.CompileError) {
      loadError('WebAssembly SIMD를 지원하는 브라우저에서 열어 주세요.', e, false);
    } else loadError(message, e, picker);
  }
}

drop.addEventListener('dragover', e => e.preventDefault());
drop.addEventListener('drop', e => {
  e.preventDefault();
  if (e.dataTransfer.files.length) prepare(e.dataTransfer.files[0]);
});
$('file').addEventListener('change', e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) prepare(file);
});

prepare();
