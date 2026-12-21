// The host draws with the same 5 x 7 cells and six-pixel advance as hud_font.asm.
import { HUD_FONT } from './font.js?v=04a51bc0';

export const INK = '#181020', DARK = '#0a0c14', NAVY = '#334459', EMPTY = '#344758';
export const CREAM = '#fff4d1', ICE = '#8de4ff', GOLD = '#ffe066', CORAL = '#ff5a5a';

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
