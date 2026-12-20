import { buildLogoMask, LOGO_INK } from './font.js';
import { hamster } from './boot_sprite.js';
import { runTile } from './run_tile.js';
import { rect, text, backplate, percent, gauge, CREAM, ICE, GOLD, CORAL, NAVY } from './hud.js';

const $ = id => document.getElementById(id);

// Transparent controls and the bitmap share one coordinate system at every zoom.
function hit(el, x, y, width, height) {
  el.style.left = x / 320 * 100 + '%';
  el.style.top = y / 240 * 100 + '%';
  el.style.width = width / 320 * 100 + '%';
  el.style.height = height / 240 * 100 + '%';
}

function logoStamp(ctx) {
  const logo = ctx.createImageData(152, 38);
  buildLogoMask().forEach((ink, i) => {
    if (!ink) return;
    logo.data.set(LOGO_INK[ink], i * 4);
    logo.data[i * 4 + 3] = 255;
  });
  return logo;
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
  const logo = logoStamp(ctx), sprite = new Image();
  const mode = name => document.querySelector('[data-mode-option="' + name + '"]');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const bar = $('vol'), start = $('start'), overlay = $('overlay');
  const active = el => el.matches(':focus-visible, :hover, :active');
  let progress = 0;

  hit($('volDown'), 24, 133, 36, 32);
  hit(bar, 60, 133, 200, 32);
  hit($('volUp'), 260, 133, 36, 32);
  hit(mode('pc'), 132, 165, 54, 30);
  hit(mode('mobile'), 186, 165, 84, 30);
  hit(start, 84, 195, 152, 43);
  hit($('fileBtn'), 60, 209, 200, 30);

  function beatIndex() {
    if (!audio.ready || !audio.preview || motion.matches) return 0;
    const lead = audio.preview.kind === 'title' ? 517 / 22050 : 0;
    return Math.floor((audio.ctx.currentTime - audio.preview.start - lead) * 168 / 30) & 3;
  }

  const blinkOn = now => motion.matches || now % 1000 < 700;
  function draw() {
    if (overlay.hidden) return;
    const mobile = $('drop').dataset.mode === 'mobile';
    const playing = audio.ready && audio.preview;
    const title = playing?.kind === 'title';
    const beat = beatIndex();
    ctx.clearRect(0, 0, 320, 240);
    ctx.putImageData(logo, 84, 10);
    if (sprite.naturalWidth) ctx.drawImage(sprite, 120, 46);
    if (playing) {
      note(ctx, 108, 82 - (beat === 0 ? 3 : 0), beat === 0 ? GOLD : ICE);
      note(ctx, 215, 74 - (beat === 2 ? 3 : 0), beat === 2 ? GOLD : ICE);
    }
    backplate(ctx, 32, 125, 256, 36);
    speaker(ctx, 60, 129, playing && !(beat & 1));
    text(ctx, 'VOLUME', 74, 129);
    text(ctx, percent(bar.valueAsNumber), 116, 129, GOLD);
    const hint = playing ? (title ? 'LOW BEAM V2' : 'TEST TONE') : audio.masterGain ? 'SOUND OFF' : 'DRAG TO TEST';
    text(ctx, hint, 260, 129, ICE, 1, 'right');
    gauge(ctx, 60, 145, 200, 8, bar.valueAsNumber, bar.matches(':focus-visible'));
    text(ctx, '<', 42, 142, active($('volDown')) ? CREAM : GOLD, 2, 'center');
    text(ctx, '>', 278, 142, active($('volUp')) ? CREAM : GOLD, 2, 'center');

    backplate(ctx, 55, 172, 210, 18);
    text(ctx, 'CONTROLS', 60, 176, ICE);
    for (const [name, x] of [['pc', 151], ['mobile', 218]]) {
      const chosen = mobile === (name === 'mobile');
      if (chosen) text(ctx, '>', x - 12, 176, GOLD);
      text(ctx, name.toUpperCase(), x, 176, chosen ? GOLD : CREAM);
      if (active(mode(name))) rect(ctx, x, 185, name.length * 6 - 1, 1, ICE);
    }

    if (!$('hint').hidden) {
      const canOpen = !$('fileBtn').hidden;
      if (canOpen) backplate(ctx, 101, 195, 118, 35);
      else backplate(ctx, 80, 195, 160, 16);
      text(ctx, canOpen ? 'HPAK LOAD ERROR' : 'WEBASSEMBLY SIMD REQUIRED', 160, 199, CORAL, 1, 'center');
      if (canOpen) text(ctx, '> OPEN HAMSTER.HPK', 160, 218, active($('file')) ? CREAM : GOLD, 1, 'center');
    } else if (start.disabled) {
      backplate(ctx, 95, 200, 130, 26);
      text(ctx, 'LOADING ' + progress + '%', 160, 204, CREAM, 1, 'center');
      rect(ctx, 100, 218, 120, 4, NAVY);
      rect(ctx, 100, 218, Math.round(progress * 1.2), 4, ICE);
    } else {
      backplate(ctx, 103, 198, 114, 37);
      if (blinkOn(performance.now()) || active(start)) text(ctx, '>', 108, 202, GOLD, 2);
      text(ctx, 'START', 160, 202, active(start) ? GOLD : CREAM, 2, 'center');
      text(ctx, mobile ? '[TAP]' : '[SPACE]', 160, 223, ICE, 1, 'center');
    }
  }

  // Blink on the UI clock, meter on the device clock. Neither steps the game.
  let lastPhase;
  function animate(now) {
    if (overlay.hidden) return;
    const phase = beatIndex() + (blinkOn(now) ? 4 : 0);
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
      $('status').textContent = 'LOADING ' + value + '%';
      draw();
    },
  };
}
