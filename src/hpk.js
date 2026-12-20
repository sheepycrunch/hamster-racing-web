// HPAK / HMSH / HTEX / HSFX parser. Mirrors src/asm/assets_loader.asm validation
// and include/engine_abi.inc slot tables. Works in browsers and Node (no DOM use).

const numbered = (name, n) => Array.from({length:n}, (_,i) => name + String(i+1).padStart(2,'0'));
const costumes = numbered('costume_', 18);
export const MESH_NAMES = ['hamster', 'saucer', 'cage_floor', 'hand', 'blanket', 'seed',
  'hat_flower', 'hat_ribbon', 'hat_headband', 'drift_fx', 'tut_lab', 'map_petshop',
  'map_classroom', 'map_balcony', 'map_pcdesk', 'map_sushi', 'map_sento', 'map_gacha',
  'shopkeeper', 'boss_chair', 'boss_hamster', 'boss_orb',
  ...Array.from({ length: 10 }, (_, i) => 'enemy_prop_' + i), ...costumes,
  'shop_spray', 'shop_smoke', 'shop_curtain_frame', 'shop_curtain',
  ...Array.from({ length: 7 }, (_, i) => 'enemy_prop_' + (10 + i)), 'enemy_proj_bullet', 'enemy_proj_cannon'];
export const TEX_NAMES = ['hamster_player', 'saucer', 'cage_floor', 'hamster_rival1',
  'hamster_rival2', 'hamster_rival3', 'hand', 'blanket', 'seed', 'hat_flower', 'hat_ribbon',
  'hat_headband', 'drift_fx', 'tut_lab', 'map_petshop', 'map_classroom', 'map_balcony',
  'map_pcdesk', 'map_sushi', 'map_sento', 'map_gacha', 'saucer_lab', 'saucer_petshop',
  'saucer_classroom', 'saucer_balcony', 'saucer_pcdesk', 'saucer_sushi', 'saucer_sento',
  'saucer_gacha', 'shopkeeper', 'boss_hamster', 'boss_chair',
  ...Array.from({ length: 7 }, (_, i) => 'hamster_rival' + (i + 4)), 'enemy_gear', ...numbered('coat_', 16), ...costumes,
  'shop_reveal_fx'];
export const SFX_NAMES = ['bearing_whirr', 'paw_step', 'squeak_cute', 'rival_bump',
  'spinout_screech', 'splat_boing', 'bgm_loop', 'hand_grab', 'clear_fanfare', 'voice_title',
  'bgm_title', 'bgm_tutorial', 'fail_riser', 'bgm_shop', 'bgm_clear', 'seed_pickup',
  'legend_line1', 'legend_line2', 'legend_line3', 'shopkeeper_talk', 'cine_sting', 'sfx_spray_paint', 'sfx_drilly_riser', 'sfx_curtain_swap'];
const LOOP_SFX = new Set([0, 6, 10, 11, 13, 14]);
export const TOTAL_ASSETS = MESH_NAMES.length + TEX_NAMES.length + SFX_NAMES.length;

const tag = (dv, o) => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));

export function parseMesh(buf, off, size) {
  const dv = new DataView(buf, off, size);
  if (size < 32 || tag(dv, 0) !== 'HMSH') throw new Error('bad HMSH magic');
  if (dv.getUint32(4, true) !== 1) throw new Error('bad HMSH version');
  const vc = dv.getUint32(8, true), tc = dv.getUint32(12, true), tex = dv.getUint32(16, true);
  if (vc < 3 || vc > 65536 || tc === 0) throw new Error('bad HMSH counts');
  if (32 + vc * 32 + tc * 8 !== size) throw new Error('bad HMSH size');
  if (tex >= TEX_NAMES.length) throw new Error('bad HMSH texture id');
  const pos = new Float32Array(vc * 3), nrm = new Float32Array(vc * 3);
  const uv = new Float32Array(vc * 2), seg = new Uint8Array(vc), aux = new Uint8Array(vc);
  for (let i = 0; i < vc; i++) {
    const o = 32 + i * 32;
    for (let k = 0; k < 3; k++) {
      pos[i * 3 + k] = dv.getFloat32(o + k * 4, true);
      nrm[i * 3 + k] = dv.getFloat32(o + 12 + k * 4, true);
      if (!Number.isFinite(pos[i * 3 + k]) || !Number.isFinite(nrm[i * 3 + k])) throw new Error('non-finite vertex');
    }
    uv[i * 2] = dv.getUint16(o + 24, true) / 32768;
    uv[i * 2 + 1] = dv.getUint16(o + 26, true) / 32768;
    seg[i] = dv.getUint8(o + 28);
    aux[i] = dv.getUint8(o + 29);
    if (seg[i] >= 8) throw new Error('bad vertex segment');
  }
  const idx = new Uint16Array(tc * 3), flags = new Uint16Array(tc);
  const tb = 32 + vc * 32;
  for (let t = 0; t < tc; t++) {
    for (let k = 0; k < 3; k++) {
      const v = dv.getUint16(tb + t * 8 + k * 2, true);
      if (v >= vc) throw new Error('triangle index out of range');
      idx[t * 3 + k] = v;
    }
    flags[t] = dv.getUint16(tb + t * 8 + 6, true);
  }
  return { vc, tc, tex, radius: dv.getFloat32(24, true), pos, nrm, uv, seg, aux, idx, flags };
}

export function parseTexture(buf, off, size) {
  const dv = new DataView(buf, off, size);
  if (size < 16 || tag(dv, 0) !== 'HTEX') throw new Error('bad HTEX magic');
  const w = dv.getUint16(4, true), h = dv.getUint16(6, true);
  if (!w || !h || (w & (w - 1)) || (h & (h - 1))) throw new Error('HTEX not power of two');
  if (dv.getUint8(13) !== 32 || dv.getUint16(8, true) !== w - 1 || dv.getUint16(10, true) !== h - 1) throw new Error('bad HTEX header');
  if (16 + w * h * 4 !== size) throw new Error('bad HTEX size');
  // XRGB8888 little-endian (B,G,R,X bytes) -> RGBA bytes.
  const src = new Uint8Array(buf, off + 16, w * h * 4), rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h * 4; i += 4) {
    rgba[i] = src[i + 2]; rgba[i + 1] = src[i + 1]; rgba[i + 2] = src[i]; rgba[i + 3] = 255;
  }
  return { w, h, rgba };
}

export function parseSfx(buf, off, size, slot) {
  const dv = new DataView(buf, off, size);
  if (size < 16 || tag(dv, 0) !== 'HSFX') throw new Error('bad HSFX magic');
  const rate = dv.getUint32(4, true), n = dv.getUint32(8, true), loop = dv.getUint32(12, true);
  if (rate !== (slot >= 21 ? 44100 : 22050) || !n || 16 + n * 2 !== size) throw new Error('bad HSFX header');
  if (slot !== undefined && (loop ? 1 : 0) !== (LOOP_SFX.has(slot) ? 1 : 0)) throw new Error('HSFX loop flag mismatch');
  const pcm = new Float32Array(n);
  for (let i = 0; i < n; i++) pcm[i] = dv.getInt16(16 + i * 2, true) / 32768;
  return { rate, loop: !!loop, pcm };
}

export function parseHpk(buf) {
  if (buf instanceof Uint8Array) buf = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const dv = new DataView(buf);
  if (buf.byteLength < 8 || tag(dv, 0) !== 'HPAK') throw new Error('not an HPAK file');
  const count = dv.getUint32(4, true);
  if (count > TOTAL_ASSETS || 8 + count * 16 > buf.byteLength) throw new Error('bad HPAK directory');
  // Keep the original packed vertices, signed PCM and BGRA bytes for the
  // shared ASM renderer. Only validated records may populate its pointers.
  const pack = { meshes: [], textures: [], sfx: [], errors: [], loaded: 0, count, bytes: new Uint8Array(buf), records: [] };
  const seen = new Set();
  for (let e = 0; e < count; e++) {
    const o = 8 + e * 16;
    const kind = dv.getUint32(o, true), slot = dv.getUint32(o + 4, true);
    const off = dv.getUint32(o + 8, true), size = dv.getUint32(o + 12, true);
    const key = kind + ':' + slot;
    try {
      if (off & 15) throw new Error('unaligned record');
      if (off + size > buf.byteLength) throw new Error('record past EOF');
      if (seen.has(key)) throw new Error('duplicate slot');
      if (kind === 0 && slot < MESH_NAMES.length) pack.meshes[slot] = { name: MESH_NAMES[slot], ...parseMesh(buf, off, size) };
      else if (kind === 1 && slot < TEX_NAMES.length) pack.textures[slot] = { name: TEX_NAMES[slot], ...parseTexture(buf, off, size) };
      else if (kind === 2 && slot < SFX_NAMES.length) pack.sfx[slot] = { name: SFX_NAMES[slot], ...parseSfx(buf, off, size, slot) };
      else throw new Error('unknown kind/slot');
      seen.add(key);
      pack.records.push({ kind, slot, off, size });
      pack.loaded++;
    } catch (err) {
      pack.errors.push(`entry ${e} (kind ${kind} slot ${slot}): ${err.message}`);
    }
  }
  return pack;
}

export function meshByName(pack, name) { return pack.meshes[MESH_NAMES.indexOf(name)]; }
export function texByName(pack, name) { return pack.textures[TEX_NAMES.indexOf(name)]; }
