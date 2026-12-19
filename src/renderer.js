// 320x240 CPU software rasterizer, a JS port of the raster.asm feature set:
// Z-buffer, affine (PS1) UV mapping, Gouraud light, vertex snap jitter,
// 4x4 Bayer dither to 15-bit colour, black colour-key, fog. Zero GPU work:
// the frame is pushed with putImageData and upscaled 3x by CSS (pixelated).
// No DOM access in this module so Node tests can render frames headlessly.
import { HUD_FONT } from './font.js';

export const W = 320, H = 240;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

// ---------- tiny row-major 4x4 matrix helpers ----------
export const m4 = {
  ident() { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; },
  mul(a, b) {
    const r = new Array(16);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++)
      r[i * 4 + j] = a[i * 4] * b[j] + a[i * 4 + 1] * b[4 + j] + a[i * 4 + 2] * b[8 + j] + a[i * 4 + 3] * b[12 + j];
    return r;
  },
  trans(x, y, z) { return [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1]; },
  scale(x, y = x, z = x) { return [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]; },
  rotY(a) { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1]; },
  rotX(a) { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0, 0, 0, 0, 1]; },
  rotZ(a) { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; },
  // Translate * rotY(yaw) * rotX(pitch) * rotZ(roll) * scale
  trs(x, y, z, yaw = 0, pitch = 0, roll = 0, s = 1) {
    let m = m4.trans(x, y, z);
    if (yaw) m = m4.mul(m, m4.rotY(yaw));
    if (pitch) m = m4.mul(m, m4.rotX(pitch));
    if (roll) m = m4.mul(m, m4.rotZ(roll));
    if (s !== 1) m = m4.mul(m, m4.scale(s));
    return m;
  },
  // rotation about a pivot point
  about(px, py, pz, rot) { return m4.mul(m4.mul(m4.trans(px, py, pz), rot), m4.trans(-px, -py, -pz)); },
  apply(m, x, y, z) {
    return [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]];
  },
};

export class Raster {
  constructor() {
    this.fb = new Uint32Array(W * H);
    this.zb = new Float32Array(W * H);
    this.setLight('arena');
    this.fog = null; // {near, far, color:[r,g,b]}
    this.jitter = true;
    this.dither = true;
    this.trisDrawn = 0;
    this.setCamera([0, 2, -6], [0, 0, 0], 60);
  }

  // raster.asm light rigs: arena, title lamp, shop.
  setLight(kind) {
    const rigs = {
      arena: [[0.426, 0.780, -0.458], 0.49, 0.57, 1.0],
      title: [[-0.24, 0.97, 0], 0.52, 0.48, 1.0],
      shop: [[-0.34, 0.77, -0.54], 0.70, 0.36, 1.0],
    };
    const [l, a, k, cap] = rigs[kind] || rigs.arena;
    this.light = norm3(l); this.ambient = a; this.diffuse = k; this.lightCap = cap;
  }

  // shaders_fx.asm vignette + scanline gain: min(256, 266 - (y-120)^2/256 - (y&1)*16 - (x-160)^2/512)
  postGain() {
    if (!this._gain) {
      this._gain = new Float32Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
        this._gain[y * W + x] = Math.max(0, Math.min(256, 266 - (y - 120) ** 2 / 256 - (y & 1) * 16 - (x - 160) ** 2 / 512)) / 256;
    }
    const fb = this.fb, gn = this._gain;
    for (let i = 0; i < W * H; i++) {
      const k = gn[i];
      if (k >= 1) continue;
      const d = fb[i];
      fb[i] = (0xff000000 | ((((d >> 16) & 255) * k) << 16) | ((((d >> 8) & 255) * k) << 8) | ((d & 255) * k)) >>> 0;
    }
  }

  rgb(r, g, b) { return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0; }

  clear(r, g, b) { this.fb.fill(this.rgb(r, g, b)); this.zb.fill(1e9); this.trisDrawn = 0; }

  clearGradient(top, bottom) {
    for (let y = 0; y < H; y++) {
      const t = y / (H - 1);
      const c = this.rgb(lerp(top[0], bottom[0], t) | 0, lerp(top[1], bottom[1], t) | 0, lerp(top[2], bottom[2], t) | 0);
      this.fb.fill(c, y * W, y * W + W);
    }
    this.zb.fill(1e9); this.trisDrawn = 0;
  }

  // Right-handed look-at (math.asm mat4_lookat), vertical FOV in radians, optional
  // principal-point offset (title framing / camera shake) in pixels.
  setCamera(eye, target, fov, roll = 0, cx = 0, cy = 0) {
    if (!(fov > 0 && fov < 3.1)) fov = 1.05;
    this.cx = W / 2 + cx; this.cy = H / 2 + cy;
    const f = norm3([target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]]);
    let r = norm3(cross(f, [0, 1, 0]));
    if (!isFinite(r[0])) r = [1, 0, 0];
    let u = cross(r, f);
    if (roll) {
      const c = Math.cos(roll), s = Math.sin(roll);
      const r2 = [r[0] * c + u[0] * s, r[1] * c + u[1] * s, r[2] * c + u[2] * s];
      u = [u[0] * c - r[0] * s, u[1] * c - r[1] * s, u[2] * c - r[2] * s];
      r = r2;
    }
    this.view = [r[0], r[1], r[2], -dot(r, eye), u[0], u[1], u[2], -dot(u, eye), f[0], f[1], f[2], -dot(f, eye), 0, 0, 0, 1];
    this.eye = eye;
    this.focal = (H / 2) / Math.tan(fov / 2);
  }

  // Project a world point -> [sx, sy, z] or null if behind the camera.
  project(p) {
    const v = m4.apply(this.view, p[0], p[1], p[2]);
    if (v[2] < 0.15) return null;
    return [this.cx + v[0] / v[2] * this.focal, this.cy - v[1] / v[2] * this.focal, v[2]];
  }

  /**
   * Draw an HMSH mesh.
   * opts: model (mat4), tex (HTEX), bones (array[8] of mat4 in model space, optional),
   *       tint [r,g,b] multiplier, unlit, keyBlack, alpha (0..1 => 50% blend when <1),
   *       cull (default true), bright (extra light), flat colour override `color`.
   */
  drawMesh(mesh, opts = {}) {
    if (!mesh) return;
    const model = opts.model || m4.ident();
    const MV = m4.mul(this.view, model);
    const tex = opts.tex;
    const vc = mesh.vc, P = mesh.pos, N = mesh.nrm;
    const vx = this._vx && this._vx.length >= vc ? this._vx : (this._vx = new Float32Array(Math.max(vc, 8192)));
    const vy = this._vy && this._vy.length >= vc ? this._vy : (this._vy = new Float32Array(vx.length));
    const vz = this._vz && this._vz.length >= vc ? this._vz : (this._vz = new Float32Array(vx.length));
    const vl = this._vl && this._vl.length >= vc ? this._vl : (this._vl = new Float32Array(vx.length));
    const L = this.light, amb = opts.ambient ?? this.ambient, kd = opts.diffuse ?? this.diffuse, unlit = !!opts.unlit, bright = opts.bright || 0;
    const center = opts.normalCenter;
    const bones = opts.bones;
    const bm = bones ? bones.map(b => b ? m4.mul(MV, b) : MV) : null;
    const bw = bones ? bones.map(b => b ? m4.mul(model, b) : model) : null;
    for (let i = 0; i < vc; i++) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      const s = bm ? mesh.seg[i] : 0;
      const m = bm ? bm[s] : MV, mw = bw ? bw[s] : model;
      vx[i] = m[0] * x + m[1] * y + m[2] * z + m[3];
      vy[i] = m[4] * x + m[5] * y + m[6] * z + m[7];
      vz[i] = m[8] * x + m[9] * y + m[10] * z + m[11];
      if (unlit) { vl[i] = 1 + bright; continue; }
      // One radial light field for overlapping meshes, in world space.
      const nx = center ? x : N[i * 3], ny = center ? y : N[i * 3 + 1], nz = center ? z : N[i * 3 + 2];
      let wx = mw[0] * nx + mw[1] * ny + mw[2] * nz, wy = mw[4] * nx + mw[5] * ny + mw[6] * nz, wz = mw[8] * nx + mw[9] * ny + mw[10] * nz;
      if (center) {
        wx += mw[3] - center[0];
        wy += mw[7] - center[1];
        wz += mw[11] - center[2];
      }
      const il = 1 / (Math.hypot(wx, wy, wz) || 1);
      const d = (wx * L[0] + wy * L[1] + wz * L[2]) * il;
      vl[i] = Math.min(this.lightCap, amb + (d > 0 ? d : 0) * kd) + bright;
    }
    const idx = mesh.idx, cull = opts.cull !== false;
    const poly = this._poly || (this._poly = []);
    for (let t = 0; t < mesh.tc; t++) {
      const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
      poly.length = 0;
      poly.push(this._vert(a, mesh), this._vert(b, mesh), this._vert(c, mesh));
      let pts = poly;
      if (vz[a] < 0.06 || vz[b] < 0.06 || vz[c] < 0.06) {
        if (vz[a] < 0.06 && vz[b] < 0.06 && vz[c] < 0.06) continue;
        pts = clipNear(poly, 0.06);
        if (pts.length < 3) continue;
      }
      for (let k = 1; k + 1 < pts.length; k++) this._tri(pts[0], pts[k], pts[k + 1], tex, opts, cull);
    }
  }

  _vert(i, mesh) {
    return { x: this._vx[i], y: this._vy[i], z: this._vz[i], u: mesh.uv[i * 2], v: mesh.uv[i * 2 + 1], l: this._vl[i] };
  }

  _tri(A, B, C, tex, opts, cull) {
    const f = this.focal, jit = this.jitter, cx = this.cx, cy = this.cy;
    const pr = (p) => {
      let sx = cx + p.x / p.z * f, sy = cy - p.y / p.z * f;
      if (jit) { sx = Math.round(sx); sy = Math.round(sy); } // PS1 integer vertex snap
      return sx === sx ? [sx, sy] : [0, 0];
    };
    const [x0, y0] = pr(A), [x1, y1] = pr(B), [x2, y2] = pr(C);
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (area === 0) return;
    // Verified against the real HPAK maps with the right-handed camera.
    if (cull && area > 0) return;
    let minX = Math.max(0, Math.floor(Math.min(x0, x1, x2))), maxX = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2)));
    let minY = Math.max(0, Math.floor(Math.min(y0, y1, y2))), maxY = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)));
    if (minX > maxX || minY > maxY) return;
    if ((maxX - minX) * (maxY - minY) > W * H * 4) return;
    this.trisDrawn++;
    const inv = 1 / area;
    const iz0 = 1 / A.z, iz1 = 1 / B.z, iz2 = 1 / C.z;
    const fb = this.fb, zb = this.zb;
    const tw = tex ? tex.w : 1, th = tex ? tex.h : 1, tp = tex ? tex.rgba : null;
    const twm = tw - 1, thm = th - 1;
    const tint = opts.tint, tr = tint ? tint[0] : 1, tg = tint ? tint[1] : 1, tb = tint ? tint[2] : 1;
    const col = opts.color;
    const key = !!opts.keyBlack, alpha = opts.alpha ?? 1, zwrite = opts.zwrite !== false, ztest = opts.ztest !== false;
    const fog = this.fog, dith = this.dither;
    const zbias = opts.zbias || 0, level = opts.ditherLevel ?? 16;
    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5;
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        let w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) * inv;
        let w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) * inv;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        if (level < 16 && BAYER[((y & 3) << 2) | (x & 3)] >= level) continue;
        const iz = w0 * iz0 + w1 * iz1 + w2 * iz2;
        const z = 1 / iz - zbias;
        const o = y * W + x;
        if (ztest && z >= zb[o]) continue;
        let r, g, b;
        if (tp) {
          // Affine (screen-linear) UVs: the PS1 texture swim.
          const u = w0 * A.u + w1 * B.u + w2 * C.u, v = w0 * A.v + w1 * B.v + w2 * C.v;
          const ti = (((Math.floor(v * th) & thm) * tw) + (Math.floor(u * tw) & twm)) << 2;
          r = tp[ti]; g = tp[ti + 1]; b = tp[ti + 2];
          if (key && r + g + b < 40) continue;
        } else if (col) { r = col[0]; g = col[1]; b = col[2]; }
        else { r = g = b = 200; }
        const l = w0 * A.l + w1 * B.l + w2 * C.l;
        r *= l * tr; g *= l * tg; b *= l * tb;
        if (fog && z > fog.near) {
          const k = Math.min(fog.max, (z - fog.near) * fog.rate);
          r += (fog.color[0] - r) * k; g += (fog.color[1] - g) * k; b += (fog.color[2] - b) * k;
        }
        if (alpha < 1) {
          const d = fb[o];
          r = r * alpha + (d & 255) * (1 - alpha);
          g = g * alpha + ((d >> 8) & 255) * (1 - alpha);
          b = b * alpha + ((d >> 16) & 255) * (1 - alpha);
        }
        if (dith) {
          const dv = BAYER[((y & 3) << 2) | (x & 3)] * 0.5 - 4; // +-4 => 15-bit quantise
          r = (r + dv) & ~7; g = (g + dv) & ~7; b = (b + dv) & ~7;
        }
        r = r < 0 ? 0 : r > 255 ? 255 : r | 0;
        g = g < 0 ? 0 : g > 255 ? 255 : g | 0;
        b = b < 0 ? 0 : b > 255 ? 255 : b | 0;
        fb[o] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        if (zwrite) zb[o] = z;
      }
    }
  }

  // Flat world-space quad/ring decals (shadows, shockwaves, telegraphs) drawn as triangles.
  drawPoly(points, rgb, alpha = 1, opts = {}) {
    const vs = points.map(p => {
      const v = m4.apply(this.view, p[0], p[1], p[2]);
      return { x: v[0], y: v[1], z: v[2], u: 0, v: 0, l: 1 };
    });
    let pts = vs;
    if (vs.some(p => p.z < 0.06)) { pts = clipNear(vs, 0.06); if (pts.length < 3) return; }
    const o = { color: rgb, alpha, zwrite: false, zbias: opts.zbias ?? 0.02, ztest: opts.ztest };
    for (let k = 1; k + 1 < pts.length; k++) this._tri(pts[0], pts[k], pts[k + 1], null, o, false);
  }

  disc(cx, cy, cz, r, rgb, alpha, segs = 14, zbias) {
    const ring = [];
    for (let i = 0; i < segs; i++) { const a = i / segs * Math.PI * 2; ring.push([cx + Math.cos(a) * r, cy, cz + Math.sin(a) * r]); }
    this.drawPoly(ring, rgb, alpha, { zbias });
  }

  ring(cx, cy, cz, r0, r1, rgb, alpha, segs = 24, yOf = null) {
    for (let i = 0; i < segs; i++) {
      const a0 = i / segs * Math.PI * 2, a1 = (i + 1) / segs * Math.PI * 2;
      const P = (a, r) => [cx + Math.cos(a) * r, yOf ? yOf(cx + Math.cos(a) * r, cz + Math.sin(a) * r) : cy, cz + Math.sin(a) * r];
      this.drawPoly([P(a0, r0), P(a0, r1), P(a1, r1), P(a1, r0)], rgb, alpha);
    }
  }

  // Depth-tested square particle (confetti, sparks, sweat, shavings).
  billboard(p, size, rgb) {
    const s = this.project(p);
    if (!s) return;
    const n = Math.max(1, Math.round(size * this.focal / s[2])), x0 = Math.round(s[0] - n / 2), y0 = Math.round(s[1] - n / 2);
    const c = this.rgb(rgb[0], rgb[1], rgb[2]);
    for (let y = y0; y < y0 + n; y++) for (let x = x0; x < x0 + n; x++) {
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const o = y * W + x;
      if (s[2] < this.zb[o]) this.fb[o] = c;
    }
  }

  // ---------- 2D overlay ----------
  rect(x, y, w, h, rgb, alpha = 1) {
    x |= 0; y |= 0;
    const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(W, x + w), y1 = Math.min(H, y + h);
    const c = this.rgb(rgb[0], rgb[1], rgb[2]);
    for (let yy = y0; yy < y1; yy++) {
      if (alpha >= 1) { this.fb.fill(c, yy * W + x0, yy * W + x1); continue; }
      for (let xx = x0; xx < x1; xx++) this._blend(yy * W + xx, rgb, alpha);
    }
  }

  // Ordered-dither gradient band (the only panel style the art direction allows).
  ditherBand(y, h, rgb, maxAlpha, fromTop = false) {
    for (let yy = Math.max(0, y); yy < Math.min(H, y + h); yy++) {
      const t = (yy - y) / h, a = maxAlpha * (fromTop ? 1 - t : t);
      for (let x = 0; x < W; x++) if (BAYER[((yy & 3) << 2) | (x & 3)] / 16 < a) this.fb[yy * W + x] = this.rgb(rgb[0], rgb[1], rgb[2]);
    }
  }

  _blend(o, rgb, a) {
    const d = this.fb[o];
    const r = rgb[0] * a + (d & 255) * (1 - a), g = rgb[1] * a + ((d >> 8) & 255) * (1 - a), b = rgb[2] * a + ((d >> 16) & 255) * (1 - a);
    this.fb[o] = (0xff000000 | ((b | 0) << 16) | ((g | 0) << 8) | (r | 0)) >>> 0;
  }

  pset(x, y, rgb) { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < W && y < H) this.fb[y * W + x] = this.rgb(rgb[0], rgb[1], rgb[2]); }

  glyph(ch, x, y, rgb, s = 1) {
    let c = ch.charCodeAt(0);
    if (c >= 0x61 && c <= 0x7a) c -= 32;
    if (c < 0x20 || c > 0x5f) c = 0x3f;
    const g = (c - 0x20) * 8, col = this.rgb(rgb[0], rgb[1], rgb[2]);
    for (let r = 0; r < 8; r++) {
      const bits = HUD_FONT[g + r];
      if (!bits) continue;
      for (let b = 0; b < 8; b++) if (bits & (0x80 >> b)) {
        for (let yy = 0; yy < s; yy++) for (let xx = 0; xx < s; xx++) {
          const px = x + b * s + xx, py = y + r * s + yy;
          if (px >= 0 && py >= 0 && px < W && py < H) this.fb[py * W + px] = col;
        }
      }
    }
  }

  // HUD_TEXT: 6px advance per scale, INK drop shadow offset by `scale`.
  text(str, x, y, rgb = [255, 244, 209], s = 1, opts = {}) {
    const shadow = opts.shadow !== false;
    str = String(str);
    for (let i = 0; i < str.length; i++) {
      const dy = opts.wave ? opts.wave(i) : 0, dx = opts.jit ? opts.jit(i) : 0;
      if (shadow) this.glyph(str[i], x + i * 6 * s + s + dx, y + s + dy, [0x10, 0x0f, 0x1b], s);
      this.glyph(str[i], x + i * 6 * s + dx, y + dy, rgb, s);
    }
  }
  textW(str, s = 1) { return String(str).length * 6 * s; }
  center(str, y, rgb, s = 1, opts) { this.text(str, ((W - this.textW(str, s)) / 2) | 0, y, rgb, s, opts); }
  right(str, xr, y, rgb, s = 1, opts) { this.text(str, xr - this.textW(str, s), y, rgb, s, opts); }

  // Full-frame post: optional CRT scanline darkening on odd rows (FX_CRT_SCANLINES).
  scanlines(k = 0.86) {
    const fb = this.fb;
    for (let y = 1; y < H; y += 2) for (let x = 0; x < W; x++) {
      const o = y * W + x, d = fb[o];
      fb[o] = (0xff000000 | ((((d >> 16) & 255) * k) << 16) | ((((d >> 8) & 255) * k) << 8) | ((d & 255) * k)) >>> 0;
    }
  }
}

function clipNear(poly, zn) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ain = a.z >= zn, bin = b.z >= zn;
    if (ain) out.push(a);
    if (ain !== bin) {
      const t = (zn - a.z) / (b.z - a.z);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: zn, u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t, l: a.l + (b.l - a.l) * t });
    }
  }
  return out;
}

export function lerp(a, b, t) { return a + (b - a) * t; }
export function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
export function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
export function norm3(a) { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; }
