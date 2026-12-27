import { text, rect, backplate, percent, gauge, DARK, NAVY, INK, GOLD, ICE, CREAM } from './hud.js?v=49fad649';

const $ = id => document.getElementById(id);
const key = name => document.querySelector('[data-key="' + name + '"]');
const move = (el, left, top, width, height) => Object.assign(el.style, {
  left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px',
});

function surface(el) {
  let canvas = el.querySelector('canvas');
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    el.prepend(canvas);
  }
  const w = el.offsetWidth, h = el.offsetHeight;
  const ctx = canvas.getContext('2d');
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  } else ctx.clearRect(0, 0, w, h);
  return ctx;
}

// Two hard steps at each corner. Pressed keys sink into the dark edge.
function keycap(ctx, x, y, w, h, pressed) {
  const top = pressed ? INK : '#59718a', face = pressed ? NAVY : DARK;
  rect(ctx, x + 2, y, w - 4, h, NAVY);
  rect(ctx, x, y + 2, w, h - 4, NAVY);
  rect(ctx, x + 4, y, w - 8, 2, top);
  rect(ctx, x, y + 4, 2, h - 8, top);
  rect(ctx, x + 2, y + 2, w - 4, h - 6, face);
  rect(ctx, x + 4, y + h - 4, w - 8, 2, INK);
}

function arrow(ctx, x, y, direction, color, scale) {
  // Three steps, rotated around the button axis.
  const sign = 'WA'.includes(direction) ? -1 : 1;
  for (let i = 0; i < 4; i++) {
    const d = sign * (2 - i) * scale;
    const extent = i * scale;
    if (direction === 'W' || direction === 'S') rect(ctx, x - extent, y + d, 2 * extent + scale, scale, color);
    else rect(ctx, x + d, y - extent, scale, 2 * extent + scale, color);
  }
}

function drawPad(pad) {
  const ctx = surface(pad), size = ctx.canvas.width / 3;
  const s = size >= 40 ? 2 : 1, mid = Math.floor(size / 2);
  rect(ctx, size - 2, size - 2, size + 4, size + 4, DARK);
  rect(ctx, size + mid - 6, size + mid - 2, 12, 4, NAVY);
  rect(ctx, size + mid - 2, size + mid - 6, 4, 12, NAVY);
  for (const el of pad.querySelectorAll('[data-dir]')) {
    const k = el.dataset.dir, pressed = el.classList.contains('pressed');
    const dx = Number(k === 'D') - Number(k === 'A'), dy = Number(k === 'S') - Number(k === 'W');
    const x = (1 + dx) * size, y = (1 + dy) * size;
    keycap(ctx, x, y, size, size, pressed);
    const cx = x + mid, cy = y + mid + (pressed ? 1 : -1);
    arrow(ctx, cx + dx * 5 * s - 1, cy + dy * 5 * s - 1, k, k === 'D' || pressed ? GOLD : ICE, s);
    text(ctx, k, cx - dx * 3 * s, cy - dy * 3 * s - Math.floor(3.5 * s), pressed ? GOLD : CREAM, s, 'center');
  }
}

export function drawKey(button) {
  if (button.hasAttribute('data-pad')) return drawPad(button);
  const ctx = surface(button), { width: w, height: h } = ctx.canvas;
  const pressed = button.classList.contains('pressed') || button.getAttribute('aria-expanded') === 'true' ||
    button.getAttribute('aria-pressed') === 'true';
  const jump = button.dataset.key === 'SPACE';
  const cx = Math.floor(w / 2), cy = Math.floor(h / 2) + (pressed ? 1 : -1);
  let label = button.dataset.label || button.textContent.trim(), color = pressed ? GOLD : CREAM;
  if (button.id === 'volBtn') {
    label = 'VOL ' + ($('mute').getAttribute('aria-pressed') === 'true' ? 'OFF' : percent($('gameVol').valueAsNumber));
    color = pressed ? GOLD : ICE;
  }
  if (button.id === 'fsBtn' && button.classList.contains('full')) color = ICE;
  if (button.id === 'mute') color = GOLD;
  if (button.id === 'gameVolUp' || button.id === 'gameVolDown') {
    text(ctx, button.id === 'gameVolUp' ? '>' : '<', cx, cy - 7, GOLD, 2, 'center');
    return;
  }
  keycap(ctx, 0, 0, w, h, pressed);
  if (button.dataset.key === 'I') {
    // Mirror the in-game shield even on a square display with narrow keys.
    const scale = Math.min(w, h) >= 28 ? 2 : 1;
    const x = cx - 5 * scale, y = cy - 5 * scale;
    const guard = button.getAttribute('aria-pressed') === 'true';
    const tint = guard ? '#67ffac' : '#8295ab';
    rect(ctx, x, y, 10*scale, 6*scale, tint);
    rect(ctx, x+scale, y+6*scale, 8*scale, 2*scale, tint);
    rect(ctx, x+3*scale, y+8*scale, 4*scale, 2*scale, tint);
    if (guard) rect(ctx, x+2*scale, y+scale, 2*scale, 4*scale, '#ffffff');
    return;
  }
  const s = Math.min(jump ? 3 : 2, Math.max(1, Math.floor((w - 8) / (label.length * 6 - 1))));
  if (jump) {
    arrow(ctx, cx - 1, cy - 6 * s, 'W', pressed ? CREAM : GOLD, s);
    text(ctx, label, cx, cy - s, pressed ? CREAM : GOLD, s, 'center');
  } else text(ctx, label, cx, cy - Math.floor(3.5 * s), color, s, 'center');
}

export function drawVolume() {
  if ($('deck').hidden) return;
  drawKey($('volBtn'));
  const panel = $('volumePanel'), bar = $('gameVol');
  if (panel.hidden) return;
  const ctx = surface(panel), cy = Math.floor(bar.offsetHeight / 2);
  backplate(ctx, 0, cy - 12, bar.offsetWidth + 2 * bar.offsetLeft, 24);
  gauge(ctx, bar.offsetLeft, cy - 4, bar.offsetWidth, 8, bar.valueAsNumber, bar.matches(':focus-visible'));
  for (const button of panel.querySelectorAll('button')) drawKey(button);
}

function positionVolume(x, y, width, row, inline) {
  const mute = inline ? Math.min(86, Math.floor(width / 4)) : Math.min(width, 108);
  const bar = inline ? width - mute - 4 : width;
  // Reserve a full 100 px of travel in the standard 160 px side gutter.
  const step = Math.min(40, Math.floor(bar * .25), Math.max(26, Math.floor((bar - 100) / 2)));
  move($('volumePanel'), x, y, width, inline ? row : 2 * row + 4);
  move($('gameVolDown'), 0, 0, step, row);
  move($('gameVol'), step, 0, bar - 2 * step, row);
  move($('gameVolUp'), bar - step, 0, step, row);
  move($('mute'), inline ? bar + 4 : Math.floor((width - mute) / 2), inline ? 0 : row + 4, mute, row);
}

// Reserve a full row only in the back room. Keep it clear of the volume panel,
// even when rotating a phone while moving.
export function syncPractice(state) {
  const panel = $('sparControls');
  const changed = panel.hidden === !!state;
  panel.hidden = !state;
  if (state) {
    for (const el of panel.querySelectorAll('[data-key]')) {
      const key = el.dataset.key;
      const on = String(key === 'Q' ? state.count === 3 : key === 'I' ? state.guard : +key === state.preset);
      if (on === el.getAttribute('aria-pressed')) continue;
      el.setAttribute('aria-pressed', on);
      if (key === 'Q') el.dataset.label = 'X' + state.count;
      if (!changed) drawKey(el);
    }
  }
  if (changed) layoutDeck();
}

// Fit the 4:3 frame first. Never borrow its pixels for a pad, a tool or the
// open volume control, including on short landscape phones and square tablets.
export function layoutDeck() {
  const drop = $('drop'), mobile = drop.dataset.mode === 'mobile';
  const w = drop.clientWidth, h = drop.clientHeight;
  const wide = mobile ? w >= h : w - h * 4 / 3 >= 284;
  const pad = document.querySelector('[data-pad]');
  const tools = ['ESC', 'C', 'R'].map(key);
  const vol = $('volBtn'), full = $('fsBtn'), jump = key('SPACE');
  const row = Math.min(46, Math.floor(h * .118), Math.floor(w / 7));
  const gap = 6;
  const panel = $('sparControls');
  const practice = mobile && panel && !panel.hidden ? [...panel.querySelectorAll('[data-key]')] : [];
  const extra = practice.length ? row + gap : 0;
  function positionPractice(x, y, width) {
    const step = (width + 3) / 7;
    practice.forEach((el, i) => move(el, x + i * step, y, step - 3, row));
  }
  if (wide) {
    const side = mobile ? Math.min(156, Math.floor(w * .24)) : 0;
    const width = Math.min(w - 2 * side, (h - extra) * 4 / 3), height = width * .75;
    const gutter = (w - width) / 2;
    const top = (h - height - extra) / 2;
    move($('screen'), gutter, top, width, height);
    positionPractice(gutter, top + height + gap, width);
    const margin = Math.min(22, Math.floor(h * .036));
    const group = Math.min(gutter, 248);
    const left = Math.floor(group / 2), right = w - left;
    const size = Math.min(108, Math.floor(group - 12));
    const v = mobile ? right : left;
    move(full, right - size / 2, margin, size, row);
    move(vol, v - size / 2, margin + (mobile ? row + gap : 0), size, row);
    const panel = Math.floor(group) - 4;
    positionVolume(v - panel / 2, margin + (mobile ? 2 : 1) * (row + gap), panel, row, false);
    if (mobile) {
      tools.forEach((el, i) => move(el, left - size / 2, margin + i * (row + gap), size, row));
      const d = Math.floor(Math.min(group - 10, h * .46) / 3) * 3;
      const cy = Math.floor(h * .72), j = Math.floor(d * .74);
      move(pad, Math.floor(left - d / 2), Math.floor(cy - d / 2), d, d);
      move(jump, Math.floor(right - j / 2), cy - Math.floor(j * .4), j, Math.floor(j * .8));
    }
  } else {
    const margin = Math.min(16, Math.floor(w * .04));
    const size = Math.min(108, Math.floor((w - 4 * margin) / 3));
    const inline = !mobile && w >= 540;
    const reserve = mobile ? extra + 3 * (row + gap) + Math.min(w * .48, h * .32, 240) + 16 : (inline ? 1 : 2) * (row + gap);
    const height = Math.min(w * .75, h - reserve), width = height * 4 / 3;
    move($('screen'), (w - width) / 2, mobile ? 0 : (h + reserve - height) / 2, width, height);
    const space = h - height;
    const top = mobile ? height + Math.max(gap, Math.floor(space * .04)) : 2;
    move(vol, margin, top, size, row);
    move(full, w - margin - size, top, size, row);
    const pw = Math.min(440, w - 2 * (margin + (inline ? size + gap : 0)));
    positionVolume((w - pw) / 2, inline ? top : top + row + gap, pw, row, true);
    if (mobile) {
      const ty = top + Math.max(2 * (row + gap), Math.floor(space * .23)) + extra;
      positionPractice(margin, ty - extra, w - 2 * margin);
      tools.forEach((el, i) => move(el, margin + i * (w - 2 * margin - size) / 2, ty, size, row));
      const d = Math.floor(Math.min(w * .48, h - ty - row - 2 * gap, 240) / 3) * 3;
      const j = Math.floor(d * .68), cy = Math.min(h - d / 2 - gap, Math.max(ty + row + gap + d / 2, height + space * .67));
      move(pad, margin, Math.floor(cy - d / 2), d, d);
      move(jump, Math.floor(w - margin - j - w * .025), Math.floor(cy - j * .4), j, Math.floor(j * .8));
    }
  }
  if (mobile) [pad, jump, ...tools, ...practice].forEach(drawKey);
  drawKey(full);
  drawVolume();
}
