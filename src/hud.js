// The host draws with the same 5 x 7 cells and six-pixel advance as hud_font.asm.
import { HUD_FONT } from './font.js?v=480e54e0';

export const INK = '#181020', DARK = '#0a0c14', NAVY = '#334459', EMPTY = '#344758';
export const CREAM = '#fff4d1', ICE = '#8de4ff', GOLD = '#ffe066', CORAL = '#ff5a5a';

// Software stage HUD. The time since damage is deliberately invisible.
const HEART = [
  '..111.111..',
  '.133313331.',
  '13423333321',
  '14233333321',
  '12333333221',
  '.123333221.',
  '..1233221..',
  '...12221...',
  '....121....',
  '.....1.....',
];
const LIVE = [null, [16,15,27], [178,34,64], [255,78,69], [255,244,209]];
const SPENT = [null, [16,15,27], [92,86,96], [57,53,71], [146,130,150]];

export function hearts(r, hp) {
  for (let i = 0; i < 2; i++) {
    const palette = i < hp ? LIVE : SPENT;
    HEART.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        if (row[x] !== '.') r.rect(46 + i*14 + x, 7 + y, 1, 1, palette[row[x]]);
      }
    });
  }
}

const MOVE_LABELS = [['STOMP',22],['RUSH',85],['UPPER',145],['BARREL',201],['FLURRY',262]];

export function bossHealth(r, b, colors, label, campaign, hitstop) {
  if (campaign) {
    const width = hp => Math.floor(93 * hp / b.maxHp);
    r.rect(11, 25, 95, 6, colors.INK);
    r.rect(12, 26, 93, 4, [69,55,75]);
    const remaining = b.finalStop ? hitstop-1 : b.hitCd;
    const duration = b.finalStop ? 6 : 9;
    if (remaining > 0) {
      const chip = Math.floor(93*(b.hp*duration + b.beatDamage*remaining)/(b.maxHp*duration));
      r.rect(12, 26, chip, 4, colors.CREAM);
    }
    if (b.hp) r.rect(12, 26, width(b.hp), 4, b.groggyT && b.hp*3 > b.maxHp ? colors.GOLD : colors.CORAL);
    if (!b.groggyT) return;
    label(r, b.finalStop ? 'KO!' : 'GROGGY!', 11, 34, b.finalStop ? colors.MINT : colors.GOLD);
    label(r, String(b.hp).padStart(2,'0'), 76, 34, colors.CREAM);
    label(r, '/', 88, 34, colors.LILAC);
    label(r, String(b.maxHp), 94, 34, colors.CREAM);
    const factor = b.beatPower / 2 || 1;
    r.center('MIX X'+factor, 13, factor < 1 ? colors.AMBER : factor >= 3 ? colors.MINT : colors.GOLD, 2);
    MOVE_LABELS.forEach(([text,x], i) => {
      const active = b.chain.includes(i+1);
      const color = b.beatKind === i+1 ? colors.GOLD : active ? colors.ICE : [151,143,171];
      if (active) r.rect(x, 230, text.length*6-1, 2, color);
      label(r, text, x, 220, color);
    });
    return;
  }
  for (let n = 1; n <= 3; n++) {
    const x = 11 + (n-1)*32;
    r.rect(x, 25, 31, 6, colors.INK);
    r.rect(x+1, 26, 29, 4, [69,55,75]);
    if (n > b.hp) continue;
    const w = n === b.hp ? Math.floor(29 * b.phaseHp / b.phaseCap) : 29;
    const open = n === b.hp && b.groggyT;
    if (w) r.rect(x+1, 26, w, 4, open ? (b.hitCd >= 7 ? colors.CREAM : colors.GOLD) : colors.CORAL);
  }
  if (b.groggyT) label(r, 'GROGGY! STOMP!', 11, 34, colors.GOLD);
  else if (b.open) label(r, 'COUNTER!', 11, 34, colors.ICE);
}

export function rect(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

// Keep the two stepped corners on each side translucent without overpainting.
export function backplate(ctx, x, y, w, h) {
  const shade = DARK + 'e6';
  rect(ctx, x, y + 2, w, h - 4, shade);
  for (let i = 0; i < 2; i++) {
    const inset = 2 - i;
    rect(ctx, x + inset, y + i, w - 2 * inset, 1, shade);
    rect(ctx, x + inset, y + h - i - 1, w - 2 * inset, 1, shade);
  }
}

export function text(ctx, label, x, y, color = CREAM, scale = 1, align = 'left') {
  const width = (label.length * 6 - 1) * scale;
  if (align === 'center') x -= Math.floor(width / 2);
  if (align === 'right') x -= width;
  for (const offset of [1, 0]) {
    ctx.fillStyle = offset ? INK : color;
    for (let i = 0; i < label.length; i++) {
      const glyph = (label.charCodeAt(i) - 32) * 8;
      for (let row = 0; row < 7; row++) {
        const bits = HUD_FONT[glyph + row];
        for (let bit = 0; bit < 5; bit++) {
          if (bits & (128 >> bit)) {
            ctx.fillRect(x + (6 * i + bit) * scale + offset, y + row * scale + offset, scale, scale);
          }
        }
      }
    }
  }
}

export const percent = n => String(n).padStart(2, '0') + '%';

// Keep the entire handle inside the drag target, including at both ends.
export function gauge(ctx, x, y, width, height, value, focused) {
  const end = x + Math.round(width * value / 100);
  rect(ctx, x, y, width, height, INK);
  for (let i = 0; i < 20; i++) {
    const left = x + Math.round(i * width / 20);
    const right = x + Math.round((i + 1) * width / 20) - 1;
    rect(ctx, left, y, right - left, height, EMPTY);
    const fill = Math.min(end, right) - left;
    if (fill > 0) rect(ctx, left, y, fill, height, i < 10 ? ICE : i < 16 ? GOLD : CORAL);
  }
  const color = focused ? GOLD : CREAM;
  const knob = x + Math.round((width - 5) * value / 100);
  rect(ctx, knob, y - 2, 5, height + 5, INK);
  rect(ctx, knob + 1, y - 2, 3, height + 4, color);
  rect(ctx, knob, y - 3, 5, 2, color);
  rect(ctx, knob, y + height + 1, 5, 2, color);
}
