import { hamster, hamsterFrames, hamsterSize } from './boot_sprite.js?v=55a4783b';
import { runTile } from './run_tile.js?v=55a4783b';
import { rect, text, backplate, percent, gauge, CREAM, ICE, GOLD, NAVY } from './hud.js?v=55a4783b';

const $ = id => document.getElementById(id);

// Transparent controls and the bitmap share one coordinate system at every zoom.
function hit(el, x, y, width, height) {
  el.style.left = x / 320 * 100 + '%';
  el.style.top = y / 240 * 100 + '%';
  el.style.width = width / 320 * 100 + '%';
  el.style.height = height / 240 * 100 + '%';
}

function speaker(ctx, x, y, beat) {
  const ink = beat ? GOLD : CREAM;
  rect(ctx, x, y + 2, 3, 3, ink);
  rect(ctx, x + 3, y + 1, 1, 5, ink);
  rect(ctx, x + 4, y, 1, 7, ink);
  if (beat) {
    rect(ctx, x + 6, y + 2, 1, 3, ICE);
    rect(ctx, x + 8, y + 1, 1, 5, ICE);
  }
}

function note(ctx, x, y, color) {
  rect(ctx, x, y, 4, 1, color);
  rect(ctx, x + 3, y + 1, 2, 2, color);
  rect(ctx, x, y + 1, 1, 6, color);
  rect(ctx, x - 3, y + 6, 4, 2, color);
  rect(ctx, x - 2, y + 5, 2, 4, color);
}

export function bootScreen(audio) {
  document.body.style.backgroundImage = `url("${runTile}")`;
  const ctx = $('guideArt').getContext('2d');
  const sprite = new Image();
  const mode = name => document.querySelector('[data-mode-option="' + name + '"]');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const bar = $('vol'), start = $('start'), overlay = $('overlay');
  const active = el => el.matches(':focus-visible, :hover, :active');
  const status = $('status');
  let progress;

  hit($('volDown'), 24, 112, 36, 32);
  hit(bar, 60, 112, 200, 32);
  hit($('volUp'), 260, 112, 36, 32);
  hit(mode('pc'), 132, 144, 54, 30);
  hit(mode('mobile'), 186, 144, 84, 30);
  hit(start, 84, 174, 152, 43);

  function beatClock(now) {
    if (audio.ready && audio.preview) {
      const lead = audio.preview.kind === 'title' ? 517 / 22050 : 0;
      return Math.max(0, audio.ctx.currentTime - audio.preview.start - lead) * 168 / 60;
    }
    return (now / 1000) * 168 / 60;
  }

  function beatIndex() {
    if (!audio.ready || !audio.preview || motion.matches) return 0;
    const lead = audio.preview.kind === 'title' ? 517 / 22050 : 0;
    return Math.floor((audio.ctx.currentTime - audio.preview.start - lead) * 168 / 30) & 3;
  }

  const blinkOn = now => motion.matches || now % 1000 < 700;
  const spinFrame = now => motion.matches ? 0 : Math.floor((now % 2000) * hamsterFrames / 2000) % hamsterFrames;
  function draw() {
    if (overlay.hidden) return;
    const now = performance.now();
    const mobile = $('drop').dataset.mode === 'mobile';
    const playing = audio.ready && audio.preview;
    const title = playing?.kind === 'title';
    const beat = beatIndex();
    const frame = spinFrame(now);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, 320, 240);
    if (sprite.naturalWidth) {
      let dw = hamsterSize, dh = hamsterSize, dx = 120, dy = 19;
      if (!motion.matches) {
        const b = beatClock(now);
        const step = Math.floor(b), frac = b - step;
        const pulse = Math.exp(-frac * 5.5);
        const amp = playing ? 0.13 : 0.08;
        dw = Math.round(hamsterSize * (1 + amp * 0.9 * pulse));
        dh = Math.round(hamsterSize * (1 - amp * pulse));
        const sway = (step & 1 ? 1 : -1) * Math.round((playing ? 2.5 : 1.5) * pulse);
        const hop = Math.round(Math.sin(frac * Math.PI) * (playing ? 1.5 : 1.0));
        dx = Math.round(160 - dw / 2 + sway);
        dy = Math.max(18, 100 - dh - hop);
      }
      ctx.drawImage(sprite, frame * hamsterSize, 0, hamsterSize, hamsterSize, dx, dy, dw, dh);
    }
    if (playing) {
      note(ctx, 108, 54 - (beat === 0 ? 3 : 0), beat === 0 ? GOLD : ICE);
      note(ctx, 215, 46 - (beat === 2 ? 3 : 0), beat === 2 ? GOLD : ICE);
    }
    backplate(ctx, 32, 104, 256, 36);
    speaker(ctx, 60, 108, playing && !(beat & 1));
    text(ctx, 'VOLUME', 74, 108);
    text(ctx, percent(bar.valueAsNumber), 116, 108, GOLD);
    const hint = playing ? (title ? 'LOW BEAM V2' : 'TEST TONE') :
      !audio.masterGain ? 'DRAG TO TEST' : audio.resuming ? 'WAKING...' : 'TAP TO RETRY';
    text(ctx, hint, 260, 108, ICE, 1, 'right');
    gauge(ctx, 60, 124, 200, 8, bar.valueAsNumber, bar.matches(':focus-visible'));
    text(ctx, '<', 42, 121, active($('volDown')) ? CREAM : GOLD, 2, 'center');
    text(ctx, '>', 278, 121, active($('volUp')) ? CREAM : GOLD, 2, 'center');

    backplate(ctx, 55, 151, 210, 18);
    text(ctx, 'CONTROLS', 60, 155, ICE);
    for (const [name, x] of [['pc', 151], ['mobile', 218]]) {
      const chosen = mobile === (name === 'mobile');
      if (chosen) text(ctx, '>', x - 12, 155, GOLD);
      text(ctx, name.toUpperCase(), x, 155, chosen ? GOLD : CREAM);
      if (active(mode(name))) rect(ctx, x, 164, name.length * 6 - 1, 1, ICE);
    }

    if (start.hidden) return; // The HTML recovery controls occupy this row.
    if (start.disabled) {
      backplate(ctx, 95, 179, 130, 26);
      text(ctx, status.textContent, 160, 183, CREAM, 1, 'center');
      rect(ctx, 100, 197, 120, 4, NAVY);
      rect(ctx, 100, 197, Math.round((progress ?? 100) * 1.2), 4, ICE);
    } else {
      backplate(ctx, 103, 177, 114, 37);
      if (blinkOn(now) || active(start)) text(ctx, '>', 108, 181, GOLD, 2);
      text(ctx, 'START', 160, 181, active(start) ? GOLD : CREAM, 2, 'center');
      text(ctx, mobile ? '[TAP]' : '[SPACE]', 160, 202, ICE, 1, 'center');
    }
  }

  // Spin, groove and blink on the UI/device clocks. Neither steps the game.
  let lastPhase;
  function animate(now) {
    if (overlay.hidden) return;
    const phase = motion.matches ? 0 : Math.floor(now / 33);
    if (phase !== lastPhase) { lastPhase = phase; draw(); }
    requestAnimationFrame(animate);
  }
  sprite.onload = draw;
  sprite.src = hamster;
  for (const event of ['focusin', 'focusout', 'pointerover', 'pointerout']) overlay.addEventListener(event, draw);
  requestAnimationFrame(animate);
  return {
    draw,
    loading(value) {
      if (progress === value) return;
      progress = value;
      status.textContent = value === null ? 'INIT...' : 'LOADING ' + value + '%';
      draw();
    },
  };
}
