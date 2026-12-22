// 3D scene assembly: hamster 8-segment rig (raster.asm skinning + r_poses), stage arena,
// shop counter with the rigged clerk, Lord Cheekpuff, FX decals. Pure drawing, no DOM.
import { actorFX } from './engine_data.js?v=2e0cc4da';
import { parseMesh, parseTexture } from './hpk.js?v=2e0cc4da';
import { m4, W, H } from './renderer.js?v=2e0cc4da';
import { POSE, TRICK, CLAW_SLAM, CLAW_MULTI_SLAM, CLAW_CENTER_SPIN, LESSON, ENEMIES, FORM_WALL, SAUCER_R, CUP_SLOPE, trackSurface, trackPoint, rivalPosition, rivalCars, tankModel, caseSpinTime, OMEGA_MAX, clamp, smooth, TAU } from './sim.js?v=2e0cc4da';

export const MESH = { HAMSTER: 0, SAUCER: 1, CAGE: 2, HAND: 3, BLANKET: 4, SEED: 5, FLOWER: 6, RIBBON: 7, HEADBAND: 8,
  DRIFT: 9, TUT_LAB: 10, SHOPKEEPER: 18, BOSS_CHAIR: 19, BOSS_HAMSTER: 20, BOSS_ORB: 21, ENEMY_PROP_0: 22,
  SHOP_SPRAY: 50, SHOP_SMOKE: 51, SHOP_CURTAIN_FRAME: 52, SHOP_CURTAIN: 53,
  ENEMY_PROP_10: 54, ENEMY_PROJ_BULLET: 61, ENEMY_PROJ_CANNON: 62 };
export const TEX = { PLAYER: 0, SAUCER: 1, RIVAL1: 3, HAND: 6, BLANKET: 7, SEED: 8, DRIFT: 12, SAUCER_LAB: 21,
  SHOPKEEPER: 29, BOSS_HAMSTER: 30, BOSS_CHAIR: 31, RIVAL6: 34, RIVAL9: 37, ENEMY_GEAR: 39, SHOP_REVEAL_FX: 74 };
export const STAGES = [
  { name: '1/8 PET SHOP', mesh: 11, saucer: 22 }, { name: '2/8 CLASSROOM', mesh: 12, saucer: 23 },
  { name: '3/8 BALCONY', mesh: 13, saucer: 24 }, { name: '4/8 1999 PC DESK', mesh: 14, saucer: 25 },
  { name: '5/8 SUSHI BAR', mesh: 15, saucer: 26 }, { name: '6/8 SENTO 1997', mesh: 16, saucer: 27 },
  { name: '7/8 GACHAPON', mesh: 17, saucer: 28 }, { name: '8/8 XMAS SPECIAL', mesh: 2, saucer: 1 },
];
export const TUTORIAL_STAGE = { name: 'LAB-01 TUTORIAL', mesh: 10, saucer: 21 };
export const WARDROBE = [
  'ORIGINAL|CREAM GOLDEN|CINNAMON|SILVER DWARF|BLUE SAPPHIRE|CHARCOAL SABLE|CHESTNUT|BANDED HONEY|PEARL WHITE|PIEBALD|CALICO|TUXEDO|PANDA|COW|TABBY|SHIBA|RACCOON'.split('|'),
  'NONE|PHARAOH|DINO|KNIGHT|ARCHMAGE|PIRATE|INVENTOR|SKATER|CHEF|DETECTIVE|ASTRONAUT|HACKER|SPRITE|HONEYBEE|SHARK|FROG RAINCOAT|DIVER|SKIER|DEMON LORD'.split('|'),
];
const NECK = [0, 0.30, 0.19];

// r_poses (raster.asm:112-186,258-261). Size and torso pivot, body
// pitch, neck rotation and shift, then the two paw pairs. +Z is forward.
const BALL = { size: [1.11,1.14,.70,.35], head: .34, face: [-.032,-.062],
  front: [-.082,.120,-.102], back: [-.088,.103,.077] };
const ACTION = {
  [POSE.JUMP]: { size: [1.08,.82,1.03,.26], front: [.31,.145,.105], back: [.30,.140,-.155] },
  [POSE.FRONT]: BALL,
  [POSE.BACK]: { size: [.98,1.08,1.01,.34], torso: .025, head: -.43, face: [.059,-.018],
    front: [.188,.270,.102], back: [.162,.223,-.148] },
  [POSE.AXEL]: { size: [.89,.91,1,.495], pitch: -1.30899694, head: .62, face: [-.014,.022],
    front: [-.096,.043,-.126], back: [-.108,.104,-.124] },
  [POSE.SIDE]: { size: [.94,.93,.86,.292], head: .17, face: [-.012,-.034],
    front: [-.055,.056,-.065], back: [-.063,.066,.046] },
  [POSE.DASH]: { size: [.92,.81,1.30,.244], face: [0,.015],
    front: [.028,.033,-.17], back: [.043,.057,-.215] },
  [POSE.DRIFT]: { size: [1.04,.90,1.04,.377], pitch: .30, torso: .012, face: [-.019,0],
    front: [.043,-.012,.118], back: [.064,.018,-.095] },
  [POSE.CHARGE]: { size: [1.13,.68,.93,0], head: .115, roll: -.065, face: [-.016,-.045],
    front: [-.020,.008,-.039], back: [-.015,.010,.061] },
};

/** Local skinning matrices for the eight segments, also used by outfits. */
export function hamsterRig(o) {
  const bones = Array(8).fill(m4.ident());
  const pose = ACTION[o.pose];
  const [pitch,yaw,roll] = o.head ?? [0,0,0];
  const title = o.pose === POSE.TITLE;
  const [fy,fz] = pose?.face ?? [0,0];
  const rotation = m4.trs(0,0,0,yaw,pitch + (title ? .62 : pose?.head ?? 0),roll + (pose?.roll ?? 0));
  const head = m4.mul(m4.trans(0,fy,fz),m4.about(...NECK,rotation));
  bones[1] = head;
  bones[2] = bones[3] = o.chew ? m4.mul(head,m4.about(0,.2,.3,m4.scale(1 + .18*o.chew))) : head;
  if (pose || title) {
    const [x,y,z] = title ? [-.07,.17,.03] : pose.front;
    const bank = o.pose === POSE.DRIFT ? .028 * (o.driftDir ?? 0) : 0;
    bones[4] = m4.trans(x,y-bank,z);
    bones[5] = m4.trans(-x,y+bank,z);
    if (pose) {
      const [bx,by,bz] = pose.back;
      bones[6] = m4.trans(bx,by,bz);
      bones[7] = m4.trans(-bx,by,bz);
      if (pose.torso) bones[0] = m4.trans(0,pose.torso,0);
    }
    return bones;
  }

  // r_stride_offsets and .smear (5391-5445,5765-5776). The paw
  // lengthens about its own centre at peak velocity, never at full reach.
  const s = Math.sin(o.stride ?? 0), c = Math.cos(o.stride ?? 0);
  const rate = clamp(o.strideRate ?? 0,0,16), reach = s*(.077+.0028*rate);
  const blur = .047*rate*Math.abs(c);
  for (let i = 0; i < 4; ++i) {
    const step = i === 0 || i === 3 ? 1 : -1, pivot = i < 2 ? .255 : -.178;
    const paw = m4.trans(0,Math.max(0,.051*c*step),step*reach - pivot*blur);
    paw[10] += blur;
    bones[4+i] = paw;
  }
  if (o.panic > 0) {
    const time = (o.tick & 0xffff)*.5;
    const x = .036*o.panic*Math.sin(time), y = .022*o.panic*Math.cos(time);
    bones[1] = m4.mul(m4.trans(x,0,0),head);
    bones[2] = m4.mul(m4.trans(x,y,0),bones[2]);
    bones[3] = m4.mul(m4.trans(x,-y,0),bones[3]);
  }
  return bones;
}

/** Model matrix: T(P + up*0.30) * Ry * Rx * Rz * S * T(0,-0.30,0), squash keeps volume. */
export function hamsterModel(P, yaw, pitch, roll, squash = 1, scale = 1, extra = null) {
  const s = clamp(squash, 0.48, 1.55);
  let m = m4.trans(P[0], P[1] + 0.30 * scale, P[2]);
  m = m4.mul(m, m4.rotY(yaw)); m = m4.mul(m, m4.rotX(pitch)); m = m4.mul(m, m4.rotZ(roll));
  if (extra) m = m4.mul(m, extra);
  m = m4.mul(m, m4.scale(scale / Math.sqrt(s), scale * s, scale / Math.sqrt(s)));
  return m4.mul(m, m4.trans(0, -0.30, 0));
}

export function drawHamster(r, pack, model, rig, texSlot, equip = 0, opts = {}) {
  const coat = equip?.coat, costume = equip?.costume;
  const tex = pack.textures[coat ? 39 + coat : texSlot];
  r.drawMesh(pack.meshes[MESH.HAMSTER], { tex, model, bones: rig, ...opts });
  if (costume) {
    const mesh = pack.meshes[31 + costume];
    r.drawMesh(mesh, { tex: pack.textures[mesh.tex], model, bones: rig, ...opts });
  }
}

// Native INK_CUP lives in the tag byte. Web pixels need that byte for
// opacity, so retain the depth of newly visible dish pixels per renderer.
const dishDepth = new WeakMap();
function dim(pixel, amount) {
  const k = 256 - amount;
  return (pixel & 0xff000000) | (((pixel & 0xff00ff) * k >>> 8) & 0xff00ff) |
    (((pixel & 0xff00) * k >>> 8) & 0xff00);
}

// Clip the caster box to the near plane before rounding its footprint to
// pixel centres (raster.asm:7249-7326, 7481-7504).
function shadowBounds(r, x, lo, z, hi, radius) {
  const corners = [];
  let left = W, right = 0, top = H, bottom = 0;
  function cover(x, y, w) {
    const u = r.cx + r.focal*x/w, v = r.cy - r.focal*y/w;
    left = Math.min(left,u); right = Math.max(right,u);
    top = Math.min(top,v); bottom = Math.max(bottom,v);
  }
  for (let k = 0; k < 8; ++k) {
    const p = m4.apply(r.view, x + (k&1 ? radius : -radius), k&4 ? hi : lo, z + (k&2 ? radius : -radius));
    corners.push(p);
    if (p[2] >= NEAR) cover(...p);
  }
  for (let k = 0; k < 8; ++k) {
    const p = corners[k];
    if (p[2] >= NEAR) continue;
    for (let bit = 1; bit <= 4; bit *= 2) {
      const q = corners[k ^ bit];
      if (q[2] <= NEAR) continue;
      const t = (NEAR - p[2]) / (q[2] - p[2]);
      cover(p[0] + t*(q[0]-p[0]), p[1] + t*(q[1]-p[1]), NEAR);
    }
  }
  return [Math.max(0,nearest(left)), Math.min(W,nearest(right)), Math.max(0,nearest(top)), Math.min(H,nearest(bottom))];
}

// Reconstruct visible pixel centres from the raster's camera and depth.
// The Q8 attenuation compounds on overlap without changing any Z sample.
function contactCast(r, [x,y,z], radius, alpha, tilt = null, target = null) {
  if (!r.fb || !r.zb || !r.view || !(radius > 0 && alpha > 0)) return;
  const c = Math.cos(tilt), s = Math.sin(tilt), depth = dishDepth.get(r);
  const cup = tilt !== null && x*x + ((z + 1.0584*s) / c)**2 <= 17.6401;
  const low = Math.max(cup ? .45 : -.05, y - 2.5);
  if (low >= y + .15) return;
  const [left,right,top,bottom] = shadowBounds(r,x,low,z,y+.15,radius);
  const v = r.view, eye = r.eye, r2 = radius*radius;
  for (let py = top; py < bottom; ++py) {
    const b = (r.cy - py - .5) / r.focal;
    for (let px = left; px < right; ++px) {
      const i = py*W + px, w = r.zb[i];
      if (w < NEAR || w > FAR || (cup && depth && depth[i] !== w)) continue;
      const d = Z_MUL / (Z_BIAS - z16(w));
      const a = (px + .5 - r.cx) / r.focal;
      const wx = eye[0] + d*(v[8] + a*v[0] + b*v[4]);
      const wy = eye[1] + d*(v[9] + a*v[1] + b*v[5]);
      const wz = eye[2] + d*(v[10] + a*v[2] + b*v[6]);
      const dy = y - wy, dx = wx - x, dz = wz - z, d2 = dx*dx + dz*dz;
      if (dy < -.135 || dy >= 2.5 || d2 >= r2) continue;
      // v20: cup .065 -> .095, bed .045 -> .070, lift -.10 -> -.135.
      if (cup) {
        const ly = (wy-.9)*c - wz*s, lz = wz*c + (wy-.9)*s;
        if (ly + .095 < .060*(wx*wx + lz*lz)) continue;
      } else if (tilt !== null && Math.abs(wy) > .070) continue;
      const t = d2 / r2;
      const kind = target?.[2] ?? 1;
      if (target && (kind === 2 || kind === 4) && t >= .48) {
        const color = kind === 4 ? (t < .74 ? 0xffdc49 : 0x79eaff) : (t < .74 ? 0xff6843 : 0x481730);
        r.fb[i] = (r.fb[i] & 0xff000000) | rgb24(color);
      } else if (target && (kind === 1 || kind === 3)) {
        const across = Math.abs(dx*target[1] - dz*target[0]);
        const edge = dx*target[0] + dz*target[1] + 1.42*across;
        if ((kind === 3 || t < .48) && (across > .41 || edge > .57 || edge < .09)) continue;
        const color = kind === 3 ? 0xffd575 : t >= .48 && t < .74 ? 0xffce5d : 0x68152a;
        r.fb[i] = (r.fb[i] & 0xff000000) | rgb24(color);
      } else {
        const amount = Math.trunc(256 * alpha * (1 - .4*Math.max(0,dy)) * (1 - t*t));
        if (amount > 0) r.fb[i] = dim(r.fb[i], amount);
      }
    }
  }
}

// r_saucer_shadow (7509-7599) projects the lip along the key light
// before the dish is submitted. Its floor band remains .045 m in v20.
function saucerShadow(r, tilt) {
  const v = r.view, eye = r.eye, c = Math.cos(tilt), s = Math.sin(tilt);
  for (let py = 0; py < H; py++) {
    const b = (r.cy - py - .5) / r.focal;
    for (let px = 0; px < W; px++) {
      const i = py*W + px, w = r.zb[i];
      if (w < NEAR || w > FAR) continue;
      const a = (px + .5 - r.cx) / r.focal;
      const d = Z_MUL / (Z_BIAS - z16(w));
      const y = eye[1] + d*(v[9] + a*v[1] + b*v[5]);
      if (Math.abs(y) > .045) continue;
      const x = eye[0] + d*(v[8] + a*v[0] + b*v[4]);
      const z = eye[2] + d*(v[10] + a*v[2] + b*v[6]);
      const lz = (z + 1.0584*s)/c, lx = x + .32*(.9 + 1.0584*c + lz*s);
      const edge = (18.8356 - (lx*lx + lz*lz)) * .42517007;
      if (edge <= 0) continue;
      const foot = Math.max(0, 1 - (x*x + z*z)*.390625);
      r.fb[i] = dim(r.fb[i], nearest(93*Math.min(1,edge) + 80*foot*foot));
    }
  }
}

function castActor(r, point, h, scale, tilt, direction = null) {
  const radius = .42 * clamp(scale,.38,1.55) * (1 - .08 * clamp(h,0,2.5));
  let target = null;
  if (direction) {
    const length = Math.hypot(...direction) * radius;
    target = [direction[0]/length, direction[1]/length];
  }
  contactCast(r,point,radius,.72,tilt,target);
}

// Keep the polar helper for callers that provide an explicit radius.
export function shadowOnDish(r, a, rr, tilt, radius, alpha) {
  if (alpha <= .01) return;
  const c = trackPoint(a,rr,tilt);
  contactCast(r,c,radius,alpha,tilt);
  return c;
}

export function drawStage(r, pack, stage, sim) {
  const map = pack.meshes[stage.mesh], tilt = sim?.tilt ?? .28;
  r.drawMesh(map, { tex: pack.textures[map.tex], model: m4.trans(0, 1.04, 0) });
  const saucer = m4.mul(m4.trs(0, .9, 0, 0, -tilt), m4.rotY(-(sim?.saucerAngle ?? 0)));
  let depth;
  if (r.zb && r.fb && pack.meshes[MESH.SAUCER]) {
    saucerShadow(r, tilt);
    depth = dishDepth.get(r);
    if (!depth) dishDepth.set(r, depth = new Float32Array(W*H));
    depth.set(r.zb);
  }
  r.drawMesh(pack.meshes[MESH.SAUCER], { tex: pack.textures[stage.saucer] ?? pack.textures[TEX.SAUCER], model: saucer });
  if (depth) for (let i = 0; i < depth.length; i++) depth[i] = r.zb[i] < depth[i] ? r.zb[i] : 0;
}

export const SLUMP_ORIGIN = [0, 0, -5.30];

// Mirror raster.asm's seated skin. Spatial falloff spans the continuous
// throat and back, including the matching vertices on the equipped clothes.
export function slumpMesh(mesh, tick) {
  const u = smooth(tick / 60);
  const head = m4.mul(m4.trs(-.056*u, .49-.067*u, .09+.024*u, -.31*u, .46*u, .35*u),
    m4.trans(0, -.30, -.19));
  const paw = m4.mul(m4.trs(.114+.142*u, .302-.15*u, .354-.056*u, 0, -.35+.96*u),
    m4.mul(m4.scale(1, 1.12, 1.24), m4.trans(-.15, -.024, -.257)));
  return seatedMesh(mesh, head, paw);
}

// raster.asm:5811-5945. During the shop idle the forepaws follow the
// skull. The game-over animation supplies independent hanging wrists.
function seatedMesh(mesh, head, wrist, nod = 0, grip = null) {
  const seatY = wrist ? .016 : .099, seatZ = wrist ? .351 : .271;
  const footX = wrist ? .001 : .038, footZ = wrist ? .440 : .32125;
  const pos = new Float32Array(mesh.pos.length), nrm = new Float32Array(mesh.nrm.length);
  for (let i = 0; i < mesh.vc; i++) {
    const j = 3*i, seg = mesh.seg[i], y = mesh.pos[j+1], z = mesh.pos[j+2];
    const sign = mesh.pos[j] < 0 ? -1 : 1;
    const tail = Math.min(0, z+.16) ** 2;
    const bib = smooth((.79-z-1.46*y)/.556);
    const seat = seg < 4 ? smooth((.15-z-.06*y)/(.24+.54*y)) : 0;
    const blend = seat + (1-seat) * mesh.aux[i]/255;
    for (let normal = 0; normal <= 1; normal++) {
      const src = normal ? mesh.nrm : mesh.pos, dst = normal ? nrm : pos;
      const a = src[j], b = src[j+1], c = src[j+2], w = 1-normal;
      const hx = 1.17*a, hy = .77*b+.65*c+w*(seatY+.89*tail), hz = -.77*b+.635*c+w*(seatZ-.87*tail);
      let x, y1, z1;
      if (seg >= 6) {
        x = sign*(1.08*sign*a+.18*c+w*footX);
        y1 = normal ? b : Math.max(0, (b-.01)*(9.25*z+2.5075));
        z1 = -.21*sign*a+.93*c+w*footZ;
      } else {
        const hanging = seg >= 4 && !!wrist, m = hanging ? wrist : head;
        let px, py, pz;
        if (seg < 4) {
          px = a+bib*((.54+2.02*w*b)*a-a);
          py = b+bib*(.57*b+.78*c+w*(-.122+.017*nod)-b);
          pz = c+bib*(-.60*b+.37*c+w*.32485-c);
        } else if (hanging) {
          px = sign*a; py = b; pz = c;
        } else {
          px = sign*(.75*sign*a+.94*b-.11*c-w*.05015);
          py = .28*b+.48*c+w*(-.0782+.037*nod);
          pz = -1.30*b+.125*c+w*.416;
          if (grip && !normal) {
            px += sign*grip[0];
            py += grip[1];
            pz += grip[2];
          }
        }
        x = m[0]*px + m[1]*py + m[2]*pz + w*m[3];
        y1 = m[4]*px + m[5]*py + m[6]*pz + w*m[7];
        z1 = m[8]*px + m[9]*py + m[10]*pz + w*m[11];
        if (hanging) x *= sign;
      }
      dst[j] = x + (hx-x)*blend;
      dst[j+1] = y1 + ((normal ? hy : Math.max(0,hy))-y1)*blend;
      dst[j+2] = z1 + (hz-z1)*blend;
    }
  }
  return { ...mesh, pos, nrm };
}

export function drawGameOver(r, pack, stage, sim, equip, tick) {
  drawStage(r, pack, stage, sim);
  const [x, y, z] = SLUMP_ORIGIN;
  castActor(r,SLUMP_ORIGIN,0,1,sim.tilt);
  const model = m4.mul(m4.trs(x, y, z, Math.PI), m4.scale(1.05, .88, .99));
  const coat = equip.coat ? 39 + equip.coat : TEX.PLAYER;
  r.drawMesh(slumpMesh(pack.meshes[MESH.HAMSTER], tick), { tex: pack.textures[coat], model });
  if (equip.costume) {
    const mesh = pack.meshes[31 + equip.costume];
    r.drawMesh(slumpMesh(mesh, tick), { tex: pack.textures[mesh.tex], model });
  }
}

// r_rival_pose, IDs 5..16. Torso pitch/Y/Z, seated dimensions, head
// pitch/Y/Z, then left front and rear paw offsets (right mirrors X).
// Bind paw centres are (+/-.155,.025,.254) and (+/-.175,.025,-.15).
const RIDERS = [
  [-1.500, .515, .205,   1.000, 1.000, 1.000,   -.070, .374, -.196,   .088, .489, .091,   -.015, .000, .073], // 5
  [-1.500, .515, .205,   1.000, 1.000, 1.000,   -.070, .374, -.196,   .088, .489, .091,   -.015, .000, .073], // 6
  [-1.250, .457, .249,   1.000, 1.000, 1.000,   .055, .383, -.124,   .088, .452, .153,   -.015, .000, .073], // 7
  [-.640, .192, .270,   1.000, 1.000, 1.000,   .075, .226, -.012,   .040, .311, .010,   .000, .000, -.046], // 8
  null, // handstand
  [-1.220, .362, .076,   1.000, .960, .705,   -.035, .252, -.195,   .090, .354, .070,   .108, .020, .202], // 10
  [-.950, .275, .089,   1.000, .965, .710,   .076, .237, -.109,   .090, .279, .148,   .108, .020, .181], // 11
  [-1.250, .180, .173,   .840, .850, .470,   .000, .103, -.192,   -.034, .186, .012,   -.046, -.095, .180], // 12
  [-1.250, .153, .206,   .840, .850, .430,   .000, .016, -.184,   -.034, .186, .012,   -.046, -.095, .180], // 13
  [-1.250, .153, .206,   .840, .850, .430,   .000, .016, -.184,   -.034, .186, .012,   -.046, -.095, .180], // 14
  [-1.450, .190, .158,   .830, .840, .380,   .000, .188, -.308,   -.044, .150, -.239,   -.050, .092, .155], // 15
  [-1.320, .192, .139,   .810, .770, .413,   .000, .122, -.268,   .026, .226, .118,   .000, .000, .000], // 16
];

// raster.asm:5097-5154. Both clocks count down. At impact the first
// 35% of the swing has elapsed and the free paw starts to relax.
function chopPose(v) {
  if (!(v.meleeT > 0)) {
    const wind = smooth(1 - (v.fireCd ?? .36) / .36);
    return [.30 - 2.60 * wind, -.20 * wind];
  }
  const s = Math.max(0, 1 - v.meleeT / .30);
  const hit = Math.min(1, s / .35) ** 2, settle = clamp((s - .35) / .65, 0, 1);
  return [-2.30 + 2.92 * hit - .32 * settle, (-.20 + .54 * hit) * (1 - settle)];
}

function rivalRig(v, spec, coach) {
  const rig = Array(8).fill(m4.ident());
  const beat = Math.sin(v.stride ?? 0), lift = Math.cos(v.stride ?? 0);
  const seat = RIDERS[v.ai - 5];
  if (seat) {
    const [pitch,y,z, sx,sy,sz, look,hy,hz, x1,y1,z1, x2,y2,z2] = seat;
    rig[0] = m4.mul(m4.trs(0,y,z,0,pitch), m4.scale(sx,sy,sz));
    rig[1] = rig[2] = rig[3] = m4.trs(0,hy,hz,0,look);
    rig[4] = m4.trans(x1,y1,z1);
    rig[5] = m4.trans(-x1,y1,z1);
    rig[6] = m4.trans(x2,y2,z2);
    rig[7] = m4.trans(-x2,y2,z2);
    if (v.ai === 5 && v.pose !== POSE.JUMP) {
      // Push on the downstroke, recover above the outside edge of the deck.
      rig[7] = m4.trans(-.126, -.21 * Math.max(0,lift) - .10 * Math.min(0,lift), -.081 - .205 * beat);
    } else if (v.ai === 8) {
      const up = Math.max(0,lift), down = Math.max(0,-lift);
      rig[4] = m4.trans(x1,y1,z1 - .039*beat);
      rig[5] = m4.trans(-.102,.350 + .052*up,.138 + .055*beat);
      rig[6] = m4.trans(x2,y2 + .033*up,z2 + .045*beat);
      rig[7] = m4.trans(-x2,y2 + .033*down,z2 - .045*beat);
    } else if (v.ai === 12) {
      rig[5] = m4.trans(-.285,.203,.126);
    } else if (v.ai === 16 && coach) {
      // Engine-only segment folds to a point inside the carriage floor.
      rig[6] = m4.scale(0);
    }
    return rig;
  }
  if (v.state === 3) return rig;
  // raster.asm:5064-5156, 5213-5260. The punch peaks at 1/4 of the
  // 220 ms jab. The other hand guards and the whole spine turns with it.
  const jab = v.ai === 3 && v.meleeT > 0
    ? Math.max(0, Math.sin(Math.PI * Math.sqrt(Math.max(0, 1 - v.meleeT / .22)))) : 0;
  const [chop, lean] = v.ai === 4 ? chopPose(v) : [0, 0];
  if (spec.biped || spec.handstand) {
    const spine = spec.handstand ? m4.trs(0, .485, -.277, 0, 1.43) :
      m4.trs(0, .225, .193, (v.hand ? -.24 : .24) * jab, -.78 + lean);
    rig[0] = rig[1] = rig[2] = rig[3] = spine;
  } else if (v.ai > 1) return rig;

  rig[4] = rig[7] = m4.trans(0, Math.max(0, 0.051 * lift), 0.077 * beat);
  rig[5] = rig[6] = m4.trans(0, Math.max(0, -0.051 * lift), -0.077 * beat);
  if (spec.handstand) {
    rig[6] = m4.trans(.052, .916 + .103 * lift, -.038 + .112 * beat);
    rig[7] = m4.trans(-.052, .916 - .103 * lift, -.038 - .112 * beat);
  } else if (spec.biped) {
    const arm = v.ai === 2 ? 0.124 * beat : 0;
    rig[4] = m4.trans(0, 0.368, arm);
    rig[5] = m4.trans(0, 0.368, -arm);
    if (jab > 0) {
      rig[v.hand ? 5 : 4] = m4.trans(0, .368 + .05 * jab, .42 * jab);
      rig[v.hand ? 4 : 5] = m4.trans(0, .368, -.06 * jab);
    } else if (v.ai === 4) {
      // R * (vertex + base - shoulder) + shoulder, including the blade.
      rig[5] = m4.mul(m4.trs(-.155, .47, .13, 0, chop), m4.trans(.155, -.102, -.13));
      rig[4] = m4.trans(0, .368 - .03 * chop, 0);
    }
  }
  return rig;
}

// Tire depth plus clearance over the curved surface, in local bind units.
const AXLE_LIFT = [0,0,0,0,0, .215,.442,.307, 0,0, .352,.403,.262,.327,.350,.265,.340];

// raster.asm:886-899, 3344-3427. The second crew member is rigidly
// attached to the car frame. Both forepaws grip the gun on the gear mesh.
function drawPassenger(r, pack, car, truck) {
  const seat = truck ? m4.trs(0, .30, -.96, 0, 0, 0, .66) : m4.trs(-.22, 0, -.32, -Math.PI/2, 0, 0, .86);
  const spine = truck ? m4.trs(0, .225, .193, 0, -.78) : m4.trs(0, .10, .08, 0, -.45);
  const [x, y, z] = truck ? [-.041, .64, .32] : [-.06, .24, .16];
  const bones = [spine, spine, spine, spine, m4.trans(x,y,z), m4.trans(-x,y,z), m4.ident(), m4.ident()];
  r.drawMesh(pack.meshes[MESH.HAMSTER], {
    tex: pack.textures[truck ? TEX.RIVAL6 : TEX.RIVAL9], model: m4.mul(car, seat), bones,
  });
}

export function drawRival(r, pack, v, tilt, coach = false, focused = false) {
  const P = rivalPosition(v, tilt), spec = ENEMIES[v.ai];
  const scale = v.scale > 0 ? v.scale : 1, spin = v.spin ?? 0;
  const yaw = (spec.reverse ? 0 : Math.PI) - v.a;
  const bank = Math.atan(CUP_SLOPE * v.r) * (spec.reverse ? 1 : -1);
  let model = m4.mul(m4.trs(...P, 0, -tilt), m4.trs(0, 0, 0, yaw, 0, bank, scale));
  if (v.state === 3) {
    model = m4.mul(model, m4.trs(0, 0, 0, spin, 0, Math.PI / 2 + 0.18 * Math.sin(spin)));
    model = m4.mul(m4.trans(0, 0.25 * scale, 0), m4.mul(model, m4.trans(0, -0.25, 0)));
  } else if (v.ai === 9) {
    // One forward somersault per hop around the lane-local pivot (4958-4978).
    model = m4.mul(model, m4.about(0, .34, 0, m4.rotX(spin)));
  } else if (spec.cannon) {
    model = tankModel(v, tilt, pack.meshes[spec.prop] && pack.textures[TEX.ENEMY_GEAR]?.w === 512);
  } else if (AXLE_LIFT[v.ai]) {
    if (pack.meshes[spec.prop] && pack.textures[TEX.ENEMY_GEAR]?.w === 512)
      model = m4.mul(model, m4.trans(0, AXLE_LIFT[v.ai], 0));
    if (v.ai === 5 && v.pose === POSE.JUMP) {
      // Both feet stay on the deck. Level the front wheel before touchdown.
      model = m4.mul(model, m4.rotX(-.036 * v.vy * Math.min(1, 4*v.h)));
    } else if (v.ai === 6) model = m4.mul(model, m4.trs(0, 0, 0, spin, -0.42));
    else if (v.ai === 11) model = m4.mul(model, m4.trs(0, 0, 0, spin, 0, -0.28 / v.r));
  }
  const body = rivalRig(v, spec, coach);
  // SEG_TORSO is identity on all mounted props, including the elder's cane.
  const rig = RIDERS[v.ai - 5] ? [m4.ident(), ...body.slice(1)] : body;
  r.drawMesh(pack.meshes[MESH.HAMSTER], { tex: pack.textures[v.skin] ?? pack.textures[TEX.RIVAL1], model, bones: body });
  r.drawMesh(pack.meshes[spec.prop], { tex: pack.textures[TEX.ENEMY_GEAR], model, bones: rig });
  if (v.ai === 13 || v.ai === 14) drawPassenger(r, pack, model, v.ai === 14);
  if (!coach && v.state === 2 && (v.sweat || focused)) return { v, model, body, rig };
}

// The JS raster stores view distance and little-endian RGBA. Convert at
// the effect boundary to the Z16 and XRGB conventions of raster.asm.
const NEAR = .15, FAR = 140, Z_BIAS = 65534 * FAR / (FAR - NEAR), Z_MUL = NEAR * Z_BIAS;
const f32 = Math.fround;
function nearest(x) { // CVTSS2SI rounds ties to even.
  const n = Math.floor(x);
  return x - n === .5 ? n + (n & 1) : Math.round(x);
}
function z16(z) {
  return z > FAR ? 65535 : Math.max(0, nearest(f32(Z_BIAS - Z_MUL / z)));
}
function rgb24(hex) {
  return ((hex & 255) << 16) | (hex & 0xff00) | (hex >>> 16);
}
function addLight(pixel, color, strength) {
  const r = Math.min(255, (pixel & 255) + (color[0] * strength >> 8));
  const g = Math.min(255, (pixel >> 8 & 255) + (color[1] * strength >> 8));
  const b = Math.min(255, (pixel >> 16 & 255) + (color[2] * strength >> 8));
  return (pixel & 0xff000000) | (b << 16) | (g << 8) | r;
}

// r_project_px (2849-2885) uses the longest projected basis vector,
// including a shifted principal point. Mesh depth rounds, sprites truncate.
function projectFx(r, point, bias) {
  const p = r.project(point);
  if (!p || p[2] < NEAR || p[2] > FAR) return null;
  const v = r.view;
  let basis2 = 0;
  for (let i = 0; i < 3; ++i) {
    const x = v[i]*r.focal + v[8+i]*(r.cx-W/2);
    const y = -v[4+i]*r.focal + v[8+i]*(r.cy-H/2);
    basis2 = Math.max(basis2, x*x + y*y);
  }
  const z = f32(Z_BIAS - Z_MUL / p[2]);
  return { x: f32(p[0]), y: f32(p[1]), depth: Math.max(0, Math.trunc(z) - bias),
    ppm: f32(Math.sqrt(basis2) / p[2]) };
}

// Reuse the actual assembled meshes, HTEX palettes and arch profiles in
// the standalone JS preview. The browser game runs the NASM through Wasm.
const FX = {};
for (const [name, b64] of Object.entries(actorFX)) {
  const raw = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  if (name.startsWith('sweat_') || name.startsWith('tut_')) FX[name] = raw;
  else {
    const read = name.endsWith('_mesh') ? parseMesh : parseTexture;
    FX[name] = { name, ...read(raw.buffer, 0, raw.length) };
  }
}
const BOLT = { 1: FX.cyan, 12: FX.magenta, 13: FX.lemon, 14: FX.amber, 15: FX.vermilion };
const EXIT_SCALE = [.34,.57,.79,1], BURN_SCALE = [.88,1.10,.86,.54,.31], BURN_ROLL = [.14,.57,.82,1.23,1.55];

function along(point, [x,y,z], roll) {
  return m4.trs(...point, Math.atan2(x,z), -Math.atan2(y,Math.hypot(x,z)), roll);
}

function drawBallistics(r, pack, sim) {
  for (const q of sim.enemyProjs) {
    const pos = q.world ?? aboveDish(q,sim.tilt), p = projectFx(r,pos,0);
    if (!p) continue;
    const heavy = q.kind === 'cannon', age = Math.max(0,q.age ?? 3);
    const mesh = pack.meshes[heavy ? MESH.ENEMY_PROJ_CANNON : MESH.ENEMY_PROJ_BULLET];
    const orient = along(pos,q.dir ?? [0,0,1],age*.165);
    const size = clamp(32/p.ppm,1,2.60) * EXIT_SCALE[Math.min(3,age)];
    const model = m4.mul(orient,m4.scale(size));
    r.drawMesh(mesh, { model, tex: BOLT[q.type] ?? FX.lemon, bolt: true, subpixel: true });
    if (age < 2) continue;
    const rim = Math.min(.34,(heavy ? 5.8 : 10)/p.ppm);
    const tex = q.type === 1 ? FX.rim_cool : q.type === 12 ? FX.rim_pink : FX.rim_warm;
    r.drawMesh(mesh, { model: m4.mul(orient,m4.scale(size+rim,size+rim,size+.47*rim)),
      tex, inverted: true, unlit: true, subpixel: true });
  }
  for (const c of sim.cases ?? []) {
    if (!c) continue;
    const p = projectFx(r,c.world,0);
    if (!p) continue;
    const scale = clamp(35/p.ppm,1,2.55) * (c.type === 15 ? 1.64 : 1);
    const t = caseSpinTime(c);
    const model = m4.trs(...c.world,c.phase+t*.217,c.phase+t*.331,c.phase+t*.459,scale);
    r.drawMesh(FX.case_mesh, { model, tex: FX.bronze, unlit: true, subpixel: true });
  }
}

function drawMuzzles(r, sim) {
  for (const flash of sim.muzzles ?? []) {
    if (!flash) continue;
    const t = flash.tick-1, heavy = flash.type === 15;
    if (t < (heavy ? 5 : 4)) {
      const size = BURN_SCALE[t] * (heavy ? 1.47 : 1);
      const model = m4.mul(along(flash.world,flash.dir,BURN_ROLL[t]), m4.scale(1.26*size,1.26*size,.90*size));
      r.drawMesh(FX.fire_mesh, { model, tex: FX.powder, cull: false, unlit: true, zwrite: false, subpixel: true });
    } else if (heavy && t < 16) {
      const age = t-5, lift = age*.027, remaining = 16-t;
      const point = flash.world.map((x,i) => x+flash.dir[i]*(.21+.039*age));
      point[1] += lift;
      const model = m4.mul(along(point,flash.dir,lift),m4.scale(.21+.028*age));
      r.drawMesh(FX.fume_mesh, { model, tex: FX.fumes, normalCenter: point, ambient: .82, diffuse: .18,
        ditherLevel: remaining+(remaining >> 2) });
    }
  }
}

function drawSweat(r, pack, pose, tick, focus) {
  const { v, model, body, rig } = pose;
  const p = projectFx(r,m4.apply(m4.mul(model,body[1]),0,.522,.195),0);
  if (!p) return;
  const crown = Math.trunc(p.y);
  const profile = focus ? FX.tut_arches : FX.sweat_arches;
  const base = (clamp(nearest(p.ppm*v.scale*.05),1,profile.length/32)-1)*32;
  const rim = pose.rim;
  const center = focus && pose.player ? projectFx(r, pose.center, 0) : null;
  let left = p.x, right = p.x, bottom = p.y;
  function include(x, y) {
    left = Math.min(left, x); right = Math.max(right, x);
    p.y = Math.min(p.y, y); bottom = Math.max(bottom, y);
  }
  if (rim && center) include(center.x, center.y);
  // Project the live rig to make room for ears, helmet and cab roof.
  function clearance(mesh, bones, half) {
    const transforms = bones.map(b => m4.mul(model,b));
    for (let i=0; i<mesh.vc; i++) {
      const k = i*3;
      const q = r.project(m4.apply(transforms[mesh.seg[i]],mesh.pos[k],mesh.pos[k+1],mesh.pos[k+2]));
      if (!q) continue;
      if (rim) include(q[0], q[1]);
      else p.y = Math.min(p.y, q[1]+Math.max(0,Math.abs(q[0]-p.x)-half));
    }
  }
  const half = (profile[base] >> 1)+profile[base+2];
  clearance(pack.meshes[MESH.HAMSTER],body,half);
  if (pose.player) {
    if (pose.costume) clearance(pack.meshes[31+pose.costume],body,half);
  } else clearance(pack.meshes[ENEMIES[v.ai].prop],rig,v.ai === 13 || v.ai === 14 ? W : half);
  for (let t=0; t<4; t++) {
    const k = base+t*8, w = profile[k], h = profile[k+1];
    for (let c=-1; c<=1; c++) {
      const phase = (tick+11*(v.i ?? 0)+c*2-(focus ? 0 : t*3)) & 31;
      const pulse = focus ? FX.sweat_wave[phase] >> 1 : (FX.sweat_wave[phase]*(t+1)+2) >> 2;
      const x = Math.trunc(p.x)+c*(profile[k+2]+(pulse>=2 ? 1 : 0))-(w >> 1);
      const y = Math.trunc(p.y)-1-pulse-profile[k+3]-(c===0 ? 1 : 0)-h;
      for (let row=0; row<h; row++) {
        if (y+row < 0 || y+row >= H) continue;
        const rule = profile[k+4+Math.min(row,3)], inset = rule >> 4, stroke = rule & 15;
        for (let j=inset; j<w-inset; j++) {
          if (x+j < 0 || x+j >= W) continue;
          const i = (y+row)*W+x+j;
          if (p.depth >= z16(r.zb[i])) continue;
          const ink = j < inset+stroke || j >= w-inset-stroke;
          if (ink || row < h-1 || h < 4) r.fb[i] = (r.fb[i] & 0xff000000) | (ink ? 0 : 0xffffff);
        }
      }
    }
  }
  if (rim) {
    // Fit the whole three-column envelope, independent of the pulse phase.
    left = Math.min(left, p.x - 12); right = Math.max(right, p.x + 12);
    const top = p.y - 18;
    const radius = nearest(Math.hypot(right-left, bottom-top)/2) + 5;
    const edge = radius + 2;
    return { x: clamp(nearest((left+right)/2), edge, W-1-edge),
      y: clamp(nearest((top+bottom)/2), edge, H-1-edge), radius };
  }
  if (focus && pose.player) {
    if (center) return { x: Math.trunc(center.x), y: Math.trunc(center.y), radius: 64 };
  } else if (focus) return { x: Math.trunc(p.x), y: crown, radius: 36 };
}

// The native and Wasm builds share fx_tutorial_spot. Keep the standalone
// preview's RGBA pass in the same place, between the scene grade and HUD.
export function tutorialSpot(r, { x, y, radius, arrow }) {
  if (x < 0 || x >= W || y < 0 || y >= H) return;
  const inner = radius * (radius+1), ring = inner + 2*radius + 2;
  const near = (radius+8)**2, outer = (radius+18)**2;
  const color = arrow ? 0xff56dbff : 0xffffe48d;
  for (let j=0; j<H; ++j) for (let i=0; i<W; ++i) {
    const d2 = (i-x)**2 + (j-y)**2, idx = j*W+i;
    if (d2 <= inner) continue;
    if (d2 <= ring) { r.fb[idx] = color; continue; }
    if (d2 <= ring + 2*radius + 4) { r.fb[idx] = 0xff3e3025; continue; }
    const half = (r.fb[idx] >>> 1) & 0x7f7f7f;
    const extra = d2 <= near ? (half >>> 1) & 0x3f3f3f : d2 <= outer ? (half >>> 2) & 0x1f1f1f : 0;
    r.fb[idx] = 0xff000000 | (half+extra);
  }
  if (!arrow) return;
  const mask = new DataView(FX.tut_arrow.buffer), rows = mask.byteLength/4;
  for (let j=0; j<rows; j++) {
    const v = y-radius-3-rows+j;
    if (v < 0 || v >= H) continue;
    const ink = mask.getUint16(4*j,true), fill = mask.getUint16(4*j+2,true);
    for (let i=0; i<15; ++i) {
      const u = x+i-7;
      if (u >= 0 && u < W && ink & (1<<i)) r.fb[v*W+u] = fill & (1<<i) ? color : 0xff1b0f10;
    }
  }
}

// r_dust_cells, one bit per pixel. The second paw mirrors the 15x11 cutout.
const ROLL_DUST = [
  [0, 0, 0, 0, 0x00c0, 0x01f0, 0x0bf8, 0x00f0],
  [0, 0, 0x00e0, 0x01f0, 0x0ff8, 0x1ffc, 0x1ffc, 0x0ff8, 0x01c0],
  [0x00e0, 0x01f8, 0x1bf8, 0x3ffc, 0x3ffe, 0x1fcf, 0x0fef, 0x1ffe, 0x071c, 0x3000],
  [0x0070, 0x00f8, 0x18f0, 0x3cc2, 0x3cf0, 0x187e, 0x001e, 0x010c, 0x1800, 0x1000],
  [0, 0x000c, 0x040c, 0x0c00, 0x0800, 0x0020, 0x0018, 0x2008],
];
// r_particles (6944-7165). The horizontal step also mirrors the
// second sample of a doubled pixel. Test each sample against Z separately.
function drawDust(r, d, tilt, index) {
  if (!r.zb || !r.fb || d.life <= 0) return;
  const point = d.x != null ? [d.x,d.y,d.z] : trackPoint(d.a,Math.min(d.r,SAUCER_R-.02),tilt);
  if (d.x == null) point[1] += .09;
  const p = r.project(point);
  if (!p || p[2] > FAR) return;
  const cx = nearest(p[0]), cy = nearest(p[1]), depth = z16(p[2]);
  const scale = clamp(nearest(f32(4.88/p[2])),1,2);
  const step = (d.paw ?? (index & 1)) > 0 ? -1 : 1;
  const rows = ROLL_DUST[d.life > .315 ? 0 : d.life > .255 ? 1 : d.life > .165 ? 2 : d.life > .085 ? 3 : 4];
  const alpha = Math.min(256,nearest(f32(d.life*2560))), inv = 256-alpha;
  for (let j = 0; j < rows.length; ++j) {
    for (let bits = rows[j], i = 0; bits; ++i, bits >>= 1) {
      if (!(bits & 1)) continue;
      const x = cx + (i-7)*scale*step, y = cy + (j-5)*scale;
      for (let dy = 0; dy < scale; ++dy) for (let dx = 0; dx < scale; ++dx) {
        const u = x + step*dx, v = y + dy, at = v*W + u;
        if (u < 0 || u >= W || v < 0 || v >= H || depth >= z16(r.zb[at])) continue;
        const color = r.fb[at];
        const red = ((color & 255)*inv + 245*alpha) >> 8;
        const green = ((color >> 8 & 255)*inv + 230*alpha) >> 8;
        const blue = ((color >> 16 & 255)*inv + 202*alpha) >> 8;
        r.fb[at] = (color & 0xff000000) | (blue << 16) | (green << 8) | red;
      }
    }
  }
}

function aboveDish(obj, tilt) {
  const p = trackPoint(obj.a, obj.r, tilt);
  p[1] += obj.h;
  return p;
}

// r_seeds pass 0 dispatches to r_boss while the boss is active.
function bossShadows(r, B, tilt, tick) {
  if (B.result === 'win' && B.timer >= 99) return;
  const floor = trackSurface(B.x,B.z,tilt);
  const scale = bossScale(B);
  const height = Math.max(0, B.y - floor - .762*scale);
  castActor(r,[B.x,floor+height,B.z],height,1.55*scale,tilt);
  bossArms(r,B,tick,tilt,true);
  clawMarks(r,B,tilt);
  for (const o of B.orbs) {
    if (o.phase === 0) {
      const aim = trackPoint(o.a,o.r,tilt), sign = o.av < 0 ? -1 : 1;
      aim[1] += .5;
      const tangent = [-Math.sin(o.a)*sign, Math.cos(o.a)*Math.cos(tilt)*sign];
      castActor(r,aim,.5,.625 + .5*(1 - o.age/54),tilt,tangent);
    }
    const [x,y,z] = o.pos;
    castActor(r,o.pos,y - trackSurface(x,z,tilt),.625,tilt);
  }
}

// Before drawing any actors the Z buffer contains only the receivers.
// Approach shadows are at the *landing* radius, even for trailing cars.
function castDishShadows(r, sim, hidePlayer) {
  const tilt = sim.tilt;
  const isolate = sim.rimFocus && !sim.boss;
  if (sim.boss) bossShadows(r,sim.boss,tilt,sim.tick);
  else for (const s of sim.seeds) castActor(r,aboveDish(s,tilt),s.h,.38,tilt);
  for (const v of isolate ? [] : sim.rivals) {
    if (!v.state) continue;
    const caster = v.state === 1 ? { ...v, r: v.lane, h: 0 } : v;
    for (const car of rivalCars(caster)) {
      const point = rivalPosition(car,tilt);
      if ((car.form && car.state === 1) || (car.form === FORM_WALL && car.state === 2)) {
        // Only the wall keeps its four linked outlines after landing.
        point[1] += .5;
        if (car.state === 1) {
          castActor(r,point,.5,1.16,tilt,[-Math.sin(car.a), Math.cos(car.a)*Math.cos(tilt)]);
        } else contactCast(r,point,.42 * 1.16 * .96,.72,tilt,[0,0,2]);
      } else {
        const scale = car.pose === POSE.JUMP ? car.scale * (1 - .26 * Math.min(1,car.h)) : car.scale;
        castActor(r,point,car.h,scale,tilt);
      }
    }
  }
  for (const q of isolate ? [] : sim.enemyProjs)
    castActor(r,q.world ?? aboveDish(q,tilt),q.h,q.kind === 'cannon' ? .625 : .38,tilt);
  if (sim.fail) {
    const [x,y,z] = sim.fail.pos, floor = trackSurface(x,z,tilt);
    const height = Math.max(0,y-floor);
    const spread = sim.fail.kind === 'eject' && floor <= .045 ? Math.max(0,.40-height) : 0;
    castActor(r,[x,floor+height,z],height,1+spread,tilt);
  } else if (!hidePlayer) castActor(r,sim.playerPos(),sim.p.h,1,tilt);
}

// r_seed_glow (3871-3994) uses an integer radius and a Q16 reciprocal.
// Only pickups get this halo. A held seed never comes through this pass.
function drawSeedGlow(r, [x,y,z]) {
  if (!r.fb || !r.zb) return;
  const p = r.project([x,y+.16,z]);
  if (!p || p[2] > FAR) return;
  const cx = nearest(p[0]), cy = nearest(p[1]), depth = Math.max(0,z16(p[2])-18);
  const radius = clamp(nearest(46/p[2]),3,8), rr = radius*radius, inv = Math.floor(65536/rr);
  const color = [128,92,24];
  for (let py = Math.max(0,cy-radius); py <= Math.min(H-1,cy+radius); ++py) {
    for (let px = Math.max(0,cx-radius); px <= Math.min(W-1,cx+radius); ++px) {
      const rem = rr - (py-cy)**2 - (px-cx)**2, i = py*W + px;
      if (rem <= 0 || depth >= z16(r.zb[i])) continue;
      const t = rem*inv >> 8;
      r.fb[i] = addLight(r.fb[i],color,t*t >> 8);
    }
  }
}

function drawPickups(r, pack, sim) {
  for (const [index,s] of sim.seeds.entries()) {
    const point = aboveDish(s, sim.tilt);
    const angle = ((sim.tick + 23*(s.slot ?? index)) & 127) * (TAU/128);
    point[1] += .032 * (1 + Math.sin(2*angle));
    drawSeedGlow(r,point);
    r.drawMesh(pack.meshes[MESH.SEED], {
      tex: pack.textures[TEX.SEED], model: m4.trs(...point, angle), ambient: .87,
    });
  }
}

// The dish is tilted, but the collision circle lives in world XZ. Clip
// crossing edges at the lip so an off-dish vertex never drops to the floor.
function drawShockwave(r, wave, tilt) {
  const fade = Math.min(1, wave.t * 18.75);
  function point(x, z) {
    const y = trackSurface(x, z, tilt);
    return [x, y ? y + .073 : 0, z];
  }
  function strip(quad, color, alpha) {
    const clipped = [];
    let prev = quad[3];
    for (const p of quad) {
      if (!!p[1] !== !!prev[1]) {
        let inside = p[1] ? p : prev, outside = p[1] ? prev : p;
        for (let i = 0; i < 12; i++) {
          const mid = point((inside[0] + outside[0]) / 2, (inside[2] + outside[2]) / 2);
          if (mid[1]) inside = mid; else outside = mid;
        }
        clipped.push(inside);
      }
      if (p[1]) clipped.push(p);
      prev = p;
    }
    if (clipped.length >= 3) r.drawPoly(clipped, color, alpha * fade);
  }
  let last;
  for (let i = 0; i <= 64; i++) {
    const a = i * TAU / 64, c = Math.cos(a), s = Math.sin(a);
    const at = d => point(wave.x + c * d, wave.z + s * d);
    const band = [at(wave.r), at(Math.max(0, wave.r - .224 * Math.max(.5, fade))),
      at(Math.max(0, wave.r - .25)), at(Math.max(0, wave.r - .35))];
    if (last) {
      strip([last[1], last[0], band[0], band[1]], [255, 244, 209], .75);
      strip([last[3], last[2], band[2], band[3]], [141, 228, 255], .45);
    }
    last = band;
  }
}

/** Keep the pass order from raster_render_frame (1354-1584). */
export function drawDishActors(r, pack, sim, equip, hidePlayer = false) {
  const tilt = sim.tilt;
  if (sim.tutFocus) {
    const [x,,z] = rivalPosition(sim.rivals[0],tilt), [px,,pz] = sim.playerPos();
    if ((px-x)**2 + (pz-z)**2 < 4) hidePlayer = true;
  }
  castDishShadows(r,sim,hidePlayer);
  if (sim.shock) drawShockwave(r, sim.shock, tilt);
  if (!sim.boss) drawPickups(r,pack,sim);
  const tired = [];
  let spot;
  for (const v of sim.rimFocus ? [] : sim.rivals) {
    if (!v.state || (v.state === 3 && sim.mode !== 'tutorial' && (sim.tick & (v.t > .45 ? 4 : 2)))) continue;
    for (const [i, car] of rivalCars(v).entries()) {
      const pose = drawRival(r,pack,car,tilt,i > 0,sim.tutFocus);
      if (!pose) continue;
      if (v.sweat) tired.push(pose);
      else if (sim.tutFocus && sim.tutStep === LESSON.DODGE) {
        const p = projectFx(r,m4.apply(pose.model,0,.25,0),0);
        if (p) spot = { x: Math.trunc(p.x), y: Math.trunc(p.y), radius: 38, arrow: true };
      }
    }
  }
  if (!sim.boss && !sim.rimFocus) drawBallistics(r,pack,sim);
  if (!sim.tutFocus && !sim.rimFocus) for (const [i,d] of sim.dust.entries()) drawDust(r,d,tilt,i);
  if (!hidePlayer) spot = drawPlayer(r,pack,sim,equip) ?? spot;
  if (sim.rimFocus) return spot;
  if (!sim.boss) {
    drawMuzzles(r,sim);
    for (const pose of tired) spot = drawSweat(r,pack,pose,sim.tick,sim.tutFocus);
  }
  return spot;
}

// Fit the feet to the tilted cup, including the .022 raised ribs.
// This is the one-step correction and tangent basis in r_drift_plane.
function contactFrame([x,y,z], p, tilt) {
  const c = Math.cos(tilt), s = Math.sin(tilt);
  const ly = (y-.9)*c - z*s, lz = (y-.9)*s + z*c;
  const den = c - CUP_SLOPE*lz*s;
  const lift = (.060*(x*x + lz*lz) + .022 - ly) / den;
  const dx = CUP_SLOPE*x / den, dz = (CUP_SLOPE*lz*c + s) / den;
  const yaw = p.pose === POSE.CHARGE ? Math.PI - p.a + p.spinYaw : p.yaw;
  const forward = dx*Math.sin(yaw) + dz*Math.cos(yaw);
  const lateral = dx*Math.cos(yaw) - dz*Math.sin(yaw);
  const pitch = -Math.atan(forward);
  return { pos: [x,y+lift,z], yaw, pitch, roll: Math.atan(lateral*Math.cos(pitch)) };
}

// Run and charge turn about the feet. For an airborne pose the simulated
// point tracks a fixed height below the torso (raster.asm:4355-4477).
function stageModel([x,y,z], angles, pose, squash, driftDir = 0) {
  const action = ACTION[pose];
  const [sx,sy,sz,pivot] = action?.size ?? [1,1,1,0];
  const k = squash > 0 ? clamp(squash,.48,1.55) : 1, width = 1/Math.sqrt(k);
  const pitch = (angles.pitch ?? 0) + (action?.pitch ?? 0);
  const roll = (angles.roll ?? 0) + (pose === POSE.DRIFT ? .12*driftDir : 0);
  const frame = m4.trs(x,y+pivot,z,angles.yaw,pitch,roll);
  const model = m4.mul(frame,m4.scale(sx*width,sy*k,sz*width));
  return pivot ? m4.mul(model,m4.trans(0,-.30,0)) : model;
}

// r_drift_fan (4280-4345,5643-5674). Each two-sided face has a
// stationary root, a different pulse delay and a tip that follows the cup.
const PLUME = [.38,.52,.78,1.02,1.16,1.19,1.11,1,.92,.81,.75,.68,.60,.53,.43,.39];
const FIRE_INK = [0xc82726,0xff4315,0xff6414,0xff8714,0xffb521,0xffce3d,0xffff87,0xfffff6];
const DASH_INK = [0x192cbd,0x2445ea,0x145cfe,0x089fff,0x00c8ff,0x19ecff,0xb8ffff,0xffffff];
const GHOST_INK = [0x007ecd,0x009cec,0x0bbdff,0x38cdff];
const effectTextures = new WeakMap();

// The ASM pixel loop indexes fixed palettes. Precompute the same keyed
// texels once per texture and palette for the standard JS mesh interface.
function effectTexture(src, ink, band = 0) {
  let cache = effectTextures.get(src);
  if (!cache) effectTextures.set(src, cache = new Map());
  const key = ink[band];
  if (cache.has(key)) return cache.get(key);
  const rgba = src.rgba.slice();
  for (let i = 0; i < rgba.length; i += 4) {
    if (ink === GHOST_INK) {
      rgba[i] = (rgba[i] >> 1) + (key >> 16);
      rgba[i+1] = (rgba[i+1] >> 1) + (key >> 8 & 255);
      rgba[i+2] = (rgba[i+2] >> 1) + (key & 255);
    } else {
      const x = (i >> 2) & 63, y = i >> 8;
      const cut = Math.abs(x-32) > (y >> 1) + 2 || (rgba[i] | rgba[i+1] | rgba[i+2]) < 16;
      const color = cut ? 0 : ink[Math.max(0, (((rgba[i+1]-24) >> 5) & 7) - (y >> 4))];
      rgba[i] = color >> 16;
      rgba[i+1] = color >> 8 & 255;
      rgba[i+2] = color & 255;
    }
  }
  const tex = { ...src, rgba };
  cache.set(key,tex);
  return tex;
}

function drawFan(r, pack, sim, frame, dash) {
  const src = pack.meshes[MESH.DRIFT], atlas = pack.textures[TEX.DRIFT], hot = sim.driftHot;
  if (!src || !atlas) return;
  const scale = hot ? (sim.trick === TRICK.DRIFT ? clamp((1.2666667-sim.trickTimer)*7.5,.5,1) : 1)
    : Math.min(1,dash*1.47059);
  const sx = (hot ? 1.13 : .78)*scale, sy = (hot ? 1.27 : .76)*scale, sz = (hot ? 1.67 : 1.80)*scale;
  const local = m4.trs(0,hot ? 0 : .115,0,hot ? -.29*sim.driftDir : -.225);
  const model = m4.mul(m4.trs(...frame.pos,frame.yaw,frame.pitch,frame.roll),m4.mul(local,m4.scale(sx,sy,sz)));
  const mesh = deformable(r,src,false);
  if (mesh.uv === src.uv) {
    mesh.uv = src.uv.slice();
    for (let i = 0; i < mesh.uv.length; i += 2) mesh.uv[i] = .40625*src.uv[i] + 19/64;
  }
  for (let i = 0; i < src.vc; ++i) {
    if (!src.uv[2*i+1]) continue;
    const n = i >> 3, pulse = PLUME[(sim.tick + 3*n) & 15], k = n ? pulse : .75+.30*pulse;
    const j = i*3, x = src.pos[j]*k, z = src.pos[j+2]*k;
    mesh.pos[j] = x;
    mesh.pos[j+1] = src.pos[j+1]*k + .060*((x*sx)**2 + (z*sz)**2)/sy;
    mesh.pos[j+2] = z;
  }
  r.drawMesh(mesh,{ tex: effectTexture(atlas,hot ? FIRE_INK : DASH_INK), model, keyBlack: true, unlit: true, zwrite: false });
}

function drawPlayer(r, pack, sim, equip) {
  const tilt = sim.tilt, p = sim.p, pos = sim.playerPos();
  const fitted = p.pose === POSE.DRIFT || p.pose === POSE.CHARGE;
  const frame = fitted ? contactFrame(pos,p,tilt) : p;
  const rim = sim.rimFocus && !sim.boss;
  const tick = rim ? sim.rimPoseTick : sim.tick;
  const rig = hamsterRig({ ...p, tick, driftDir: sim.driftDir });
  // physics.asm:1344-1405, raster.asm:1422-1462,6681-6704. Reconstruct
  // ghost links from the moving contact, far to near, with ordered coverage.
  const dash = p.pose === POSE.DASH || sim.dashSpeed > .35;
  const fade = dash ? 1 : clamp((sim.ghosts?.[0]?.life ?? 0) / .25,0,1);
  if (!rim && fade > 0) {
    const tex = pack.textures[equip?.coat ? 39+equip.coat : TEX.PLAYER];
    const gap = Math.min(.165,.105 + .010*(sim.dashSpeed ?? 0));
    const opacity = [.68,.50,.34,.20];
    for (let i = 3; i >= 0; --i) {
      const alpha = opacity[i]*fade;
      if (alpha <= .02) continue;
      const q = trackPoint(p.a + (i+1)*gap,p.r,tilt);
      q[1] += p.h;
      const level = Math.max(1,nearest(16*alpha));
      r.drawMesh(pack.meshes[MESH.HAMSTER], { model: stageModel(q,p,p.pose,1,sim.driftDir), bones: rig,
        tex: effectTexture(tex,GHOST_INK,(level-1)>>2), ditherLevel: level, unlit: true, zwrite: false });
    }
  }
  if (!rim && (sim.driftHot || .68*fade > .02))
    drawFan(r,pack,sim,fitted ? frame : contactFrame(pos,p,tilt),.68*fade);
  const model = stageModel(fitted ? frame.pos : pos,frame,p.pose,p.squash,sim.driftDir);
  // r_ink / INK_HIT (1516-1521,6596-6603). Flash only the pixels won
  // by the body or its costume. Set red after lighting and dim G/B in Q16.
  const flash = sim.flash > 0 && !(sim.tick & 2) && r.fb && r.zb;
  const before = flash && r.zb.slice();
  drawHamster(r,pack,model,rig,TEX.PLAYER,equip);
  if (before) for (let i = 0; i < before.length; ++i) {
    if (r.zb[i] >= before[i]) continue;
    const c = r.fb[i], green = (c >> 8 & 255)*19661 >> 16, blue = (c >> 16 & 255)*19661 >> 16;
    r.fb[i] = (c & 0xff000000) | (blue << 16) | (green << 8) | 255;
  }
  if (sim.rimGrace) {
    const center = [pos[0],pos[1]+.39,pos[2]];
    return drawSweat(r,pack,{ v: { scale: 1 }, player: true, rim, model, body: rig, center, costume: equip?.costume },
      sim.tick,sim.rimFocus);
  }
}

// ---------------- title ----------------
export function drawTitleScene(r, pack, t, look, chew, eatSeed, equip, extra = {}) {
  r.drawMesh(pack.meshes[MESH.BLANKET], { tex: pack.textures[TEX.BLANKET], model: m4.trs(0, 0, 0.35, 0.18) });
  const P = [0, 0.08 + (extra.lift || 0), 0];
  const breath = 1 + 0.012 * Math.sin(t * 2.1);
  const rig = hamsterRig({ pose: POSE.TITLE, head: [look[0], look[1], look[2]], chew });
  // seated: lean back about the rump, torso twisted 20 deg away, head turned back to camera-ish
  const seat = m4.about(0, 0, -0.28, m4.rotX(-0.62));
  const model = hamsterModel(P, Math.PI + 0.33 + (extra.yaw || 0), 0, 0, breath, 1, null);
  const M = m4.mul(model, seat);
  contactCast(r,P,.50,.72);
  drawHamster(r, pack, M, rig, TEX.PLAYER, equip);
  if (eatSeed) {
    // seed held in the front paws at the mouth (no glow: 0 px)
    const hm = m4.mul(M, rig[1]);
    const sm = m4.mul(hm, m4.mul(m4.trs(0, 0.33, 0.5, 0, 1.2, 0.3), m4.scale(0.55)));
    r.drawMesh(pack.meshes[MESH.SEED], { tex: pack.textures[TEX.SEED], model: sm, ambient: 0.8 });
  }
  return M;
}

// ---------------- hand (intro drop / title grab) ----------------
export function drawHand(r, pack, P, open = 0, yaw = 0) {
  const m = m4.mul(m4.trs(P[0], P[1], P[2], yaw, 0, 0), m4.scale(1, 1 - open * 0.08, 1 + open * 0.1));
  r.drawMesh(pack.meshes[MESH.HAND], { tex: pack.textures[TEX.HAND], model: m });
}

// ---------------- shop ----------------
const SHOP_SCALE = 1.44;
const SHOP_PROP_MODEL = m4.scale(SHOP_SCALE);
export function shopScale(menu, scene) {
  const dialogue = menu === 'talk' && scene !== 'boss_clear' && scene !== 'kidnap_intro';
  return menu === 'root' || menu === 'customize' || dialogue ? SHOP_SCALE : 1;
}
// The mesh-local bore is also the emitter. Times are 60 Hz ticks, as in r_shop_reveal.
const BORE = [-.145,.300,0];
const RECOIL = [0.14,0.81,1,0.69,0.36,0.08,-0.12,-0.16,-0.1,0,0.04,0.02,0];
const JET = [0.47,0.86,1,0.96,1.14,0.87,0.95,0.7,0.4,0.12,0,0,0];
// XYZ, full radius, birth, flight time, phase, spin.
const PUFFS = [
  [-0.32,0.78,-0.51,0.215,4,16,0.18,0.08],
  [0.11,0.86,-0.59,0.262,5,16,1.62,-0.062],
  [-0.11,0.64,-0.62,0.28,6,17,0.85,-0.067],
  [0.32,0.82,-0.63,0.252,7,18,3.34,0.055],
  [0.49,0.61,-0.429,0.263,8,19,2.12,0.081],
  [0.705,0.512,-0.485,0.23,9,19,4.35,-0.09],
  [0.04,0.35,-0.66,0.31,13,14,0.47,-0.057],
  [-0.24,0.36,-0.61,0.28,14,13,3.76,0.071],
  [0.32,0.32,-0.66,0.265,15,13,2.58,-0.088],
  [-0.06,0.58,-0.78,0.285,16,12,1.04,0.061],
  [0.245,0.58,-0.68,0.275,17,11,4.22,0.075],
  [-0.124,0.915,-0.65,0.239,17,11,1.75,-0.075],
  [-0.34,0.57,-0.55,0.215,18,10,5.25,-0.087],
  [0.55,0.28,-0.46,0.197,25,9,0.14,0.107],
  [-0.22,0.23,-0.71,0.179,26,9,1.35,-0.086],
  [0.08,0.82,-0.83,0.194,27,9,2.08,-0.079],
  [0.32,0.47,-0.92,0.164,28,10,4.02,0.102],
];

// Per-renderer scratch copies. Never deform the shared HPAK buffers.
const propCache = new WeakMap();
function deformable(r, src, mirror) {
  let cache = propCache.get(r);
  if (!cache) propCache.set(r, cache = new WeakMap());
  let copies = cache.get(src);
  if (!copies) cache.set(src, copies = []);
  if (!copies[+mirror]) {
    const idx = src.idx.slice();
    if (mirror) for (let i = 0; i < idx.length; i += 3)
      [idx[i+1], idx[i+2]] = [idx[i+2], idx[i+1]];
    copies[+mirror] = { ...src, pos: src.pos.slice(), nrm: src.nrm.slice(), idx };
  }
  return copies[+mirror];
}

function coatProps(r, pack, t, props, shade) {
  const phase = t - (t >= 25 ? 25 : t >= 13 ? 13 : 0);
  const kick = RECOIL[phase] ?? 0, jet = 1.35*(JET[phase] ?? 0);
  const sweep = Math.min(t,33), enter = 1-smooth(t/6), leave = smooth((t-36)/7);
  const can = m4.trs(.925-.005*sweep+.104*enter+.056*kick+.56*leave,
    .650-.0096*sweep+.059*kick-.14*enter+.27*leave,
    -.446-.0156*sweep-.05*enter+.033*kick+.092*leave,
    .15, .09, .49-.17*kick-.36*enter-.565*leave-.012*sweep);
  if (t < 43) {
    const src = pack.meshes[MESH.SHOP_SPRAY], mesh = deformable(r, src, false);
    for (let i = 0; i < src.vc; i++) if (src.aux[i]) {
      for (let j = 0; j < 3; j++)
        mesh.pos[i*3+j] = BORE[j] + jet*(src.pos[i*3+j]-BORE[j]);
    }
    shade(can[3], can[7], can[11], .21, .36);
    props.push([mesh, can]);
  }
  const bore = m4.apply(can, ...BORE);
  const level = Math.min(16, Math.ceil((86-t)*16/45));
  if (level <= 0) return;
  // Center (0,.50,-.58) with a common upward/forward bias (0,.40,-.35).
  const smoke = { normalCenter: [0,.10*SHOP_SCALE,-.23*SHOP_SCALE], ambient: .82, diffuse: .18, ditherLevel: level };
  for (const [x,y,z,radius,birth,flight,phase0,spin] of PUFFS) {
    if (t < birth) continue;
    const f = smooth((t-birth+1)/flight);
    const a = phase0+spin*Math.min(t,41), s = Math.sin(a), c = Math.cos(a);
    const size = radius*1.03*f*(1+.045*c);
    const px = bore[0]+(x-bore[0])*f;
    const py = bore[1]+(y+.025*s-bore[1])*f;
    const pz = bore[2]+(z+.022*c-bore[2])*f;
    shade(px, py, pz, size, .055*level/16);
    props.push([pack.meshes[MESH.SHOP_SMOKE], m4.trs(px,py,pz,a,.19*s,.24*c,size), smoke]);
  }
}

// Each triangle belongs to its first corner's bone, including shared neck seams.
// Compact once per costume, preserving the original UVs and winding.
const tossCache = new WeakMap();
function costumePieces(src) {
  if (tossCache.has(src)) return tossCache.get(src);
  const buckets = [[], [], [], []], group = [3,0,3,3,1,1,2,2];
  for (let i = 0; i < src.idx.length; i += 3) {
    const a = src.idx[i];
    buckets[group[src.seg[a]]].push(a,src.idx[i+1],src.idx[i+2]);
  }
  const pieces = [];
  buckets.forEach((corners, part) => {
    if (!corners.length) return;
    const vc = corners.length, pos = new Float32Array(3*vc), nrm = new Float32Array(3*vc);
    const uv = new Float32Array(2*vc), idx = new Uint16Array(vc), sum = [0,0,0];
    corners.forEach((v,i) => {
      idx[i] = i;
      for (let k = 0; k < 3; k++) {
        pos[i*3+k] = src.pos[v*3+k];
        sum[k] += pos[i*3+k];
        nrm[i*3+k] = src.nrm[v*3+k];
      }
      uv[i*2] = src.uv[v*2];
      uv[i*2+1] = src.uv[v*2+1];
    });
    for (let i = 0; i < pos.length; i++) pos[i] -= sum[i%3]/vc;
    const mesh = { name: src.name, tex: src.tex, vc, tc: vc/3, pos, nrm, uv, idx };
    pieces.push({ mesh, part, scale: [.65,1,1,.55][part] });
  });
  tossCache.set(src,pieces);
  return pieces;
}

function tossCostume(pack, t, props, id) {
  if (!id || t < 23 || t > 66) return;
  costumePieces(pack.meshes[31+id]).forEach(({mesh,part,scale},i) => {
    const age = t-23-5*i, side = i%2 ? -1 : 1;
    if (age < 0 || age > 28) return;
    const model = m4.trs(side*(.08+.082*age), 1.15+age*(.088-.0048*age), -.52-.021*age,
      part === 0 ? .12*age-1 : (part === 3 ? .38 : .23)*age,
      (part === 0 ? -.095 : part === 3 ? -.07 : .06)*age,side*(part === 0 ? .065 : .12)*age,scale);
    props.push([mesh,model,{tex:pack.textures[mesh.tex]}]);
  });
}

function boothProps(r, pack, t, props, shade) {
  const lift = 2.1*(1-smooth(t/9)+smooth((t-80)/10));
  const close = smooth(Math.min(t/21, (80-t)/23));
  const width = .148+.76*close, sx = width/.84;
  const cycle = clamp(t-21,0,36), beat = cycle*Math.PI/3, index = Math.floor(cycle/6)%6;
  const sway = Math.sin(beat), bump = (1-Math.cos(beat))/2, accent = index%2 ? -1 : 1;
  const focus = [.08,-.17,.19,-.08,.13,-.20][index];
  const height = [1,-1,-.6,.8,-1,.5][index];
  // Shear only above the two feet and carry the rings with the rail.
  const stand = pack.meshes[MESH.SHOP_CURTAIN_FRAME], frame = deformable(r, stand, false);
  const shake = .027*sway;
  for (let j = 0; j < stand.pos.length; j += 3) {
    const y = stand.pos[j+1];
    if (y > .10) frame.pos[j] = stand.pos[j]+shake*y;
  }
  props.push([frame, m4.trans(0,lift,-.73)]);
  for (const side of [1,-1]) {
    shade(side*.81,lift,-.73,.169,.59);
    const bulge = bump*(.68+.32*side*accent);
    const src = pack.meshes[MESH.SHOP_CURTAIN], mesh = deformable(r, src, side > 0);
    const flex = [-side*.066*sway, .17*bulge*height, -.40*bulge];
    for (let i = 0; i < src.vc; i++) {
      const j = 3*i, weight = src.aux[i]/255, dx = src.pos[j]-focus;
      const falloff = Math.max(0,1-6*dx*dx);
      for (let k = 0; k < 3; k++) mesh.pos[j+k] = src.pos[j+k]+weight*falloff*flex[k];
      // Raster uses the model for normals. Undo the X scale twice for inverse transpose.
      const tilt = falloff > 0 ? 4.8*dx*bulge*weight*src.nrm[j+2] : 0;
      mesh.nrm[j] = (src.nrm[j]-tilt)/(sx*sx);
      mesh.nrm[j+1] = src.nrm[j+1] - bulge*falloff*1.38*(src.pos[j+1]+.604)*src.nrm[j+2];
    }
    const model = m4.mul(m4.trs(side*(.87-width/2)+shake*1.245,1.245+lift,-.73+.008*side,
      side*.022*bulge,.043*sway,0), m4.scale(-side*sx,1,1));
    props.push([mesh,model]);
    for (let i = 0; i < 4; i++)
      shade(side*(.87-width*(i+.5)/4),lift+.06,-.73-.05*sway,.075+width*.117,.085*close);
  }
}

// Submit blanket contacts before opaque props. The projected samples
// follow the actual blanket folds, including under the two weighted feet.
function shopReveal(r, pack, shop) {
  const props = [], tex = pack.textures[TEX.SHOP_REVEAL_FX];
  if (!tex) return;
  const shade = (x,y,z,radius,opacity) =>
    contactCast(r,[x*SHOP_SCALE,y*SHOP_SCALE,z*SHOP_SCALE],radius*SHOP_SCALE,opacity);
  if (shop.revealType === 1) coatProps(r,pack,shop.revealTimer,props,shade);
  else {
    boothProps(r,pack,shop.revealTimer,props,shade);
    tossCostume(pack,shop.revealTimer,props,shop.revealPrevId);
  }
  for (const [mesh,model,options] of props)
    r.drawMesh(mesh, { model: m4.mul(SHOP_PROP_MODEL, model), tex, ...options });
}

// raster.asm:3429-3509. The first 448 triangles (vertices 0..909)
// belong to the counter and till. Only the skinned figure moves back.
const CLERK_FIRST = 910, COUNTER_TRIS = 448, CLERK_BACK = 1.60;
export function drawShop(r, pack, t, talking, equip, squash, react, shop, scale = shopScale(shop?.menu)) {
  const mesh = pack.meshes[MESH.SHOPKEEPER];
  const base = m4.ident();
  // Each renderer owns its pose and scratch buffers. Vertex byte 28 stays material.
  const tick = Math.round(t * 60);
  const cache = drawShop.clerks ??= new WeakMap();
  let c = cache.get(r);
  if (!c || c.source !== mesh || tick < c.tick || tick - c.tick > 96) {
    // BEGIN GENERATED CLERK
    const spans = [ // count, parent, game-space pivot
      [1477, 0, 1.5, -1.466666667, 7.021666667], // hips
      [176, 0, 1.5, -0.216666667, 7.016666667], // spine
      [425, 1, 1.5, 2.241666667, 6.973333333], // chest
      [40, 2, 1.5, 5.283333333, 6.908333333], // neck
      [605, 3, 1.5, 5.98, 6.908333333], // head
      [34, 4, -0.403090825, 9.381666667, 8.09875], // twintail_01.L
      [55, 5, -0.631666667, 4.033333333, 8.438333333], // twintail_02.L
      [34, 4, 3.403090825, 9.381666667, 8.09875], // twintail_01.R
      [55, 7, 3.631666667, 4.033333333, 8.438333333], // twintail_02.R
      [160, 2, 1.5, 4.566666667, 6.95], // shoulder.L
      [61, 9, 0.045, 3.958333333, 6.975], // upper_arm.L
      [39, 10, -0.938333333, 1.091666667, 7.01], // forearm.L
      [76, 11, -1.73, -1.213333333, 6.558333333], // hand.L
      [162, 2, 1.5, 4.566666667, 6.95], // shoulder.R
      [77, 13, 2.955, 3.958333333, 6.975], // upper_arm.R
      [39, 14, 3.938333333, 1.091666667, 7.053333333], // forearm.R
      [76, 15, 4.73, -1.213333333, 6.761666667], // hand.R
    ];
    const bytes = atob(
      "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" +
      "AAAAABcBAAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3BwAIAAAAAAAAAAAAAAAAAP//AAAAAAAAAAAAAAEA" +
      "AAAAAOL+AAAAAAAAAAAAAB4BAAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3BQAIAAAAAAAAAAAAAAAAAAAA" +
      "AAAAAP//AAAAAP7/AAAAAOb+AAAAAAAAAAAAACIBAAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3AwAIAAAA" +
      "AAAAAAAAAAAAAAAAAAAAAP//AAAAAPz/AAAAAOj+AAAAAAAAAAAAACQBAAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9" +
      "yfez/vf3AQAIAAAAAAAAAAAAAAAAAAAAAAAAAP7/AAAAAPz/AAAAAOj+AAAAAAAAAAAAACQBAAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAA" +
      "XQFIAE/8ZQvfA7f9yfez/vf3//8IAAAAAAAAAAAAAAAAAAAAAAAAAP7/AAAAAPz/AAAAAOn+AAAAAAAAAAAAACUBAAAAAAAAAAAAAAAAdQDq/50DvQok/HAC" +
      "PvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3/f8IAAAAAAAAAAAAAAAAAAAAAAAAAP7/AAAAAPz/AAAAAOn+AAAAAAAAAAAAACUBAAAAAAAAAAAAAAAA" +
      "dQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3/P8IAAAAAAAAAAAAAAAAAP//AAAAAP7/AAAAAPz/AAAAAOn+AAAAAAAAAAAAACUB" +
      "AAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3/P8IAAAAAAAAAAAAAAAAAP//AAAAAP7/AAAAAPz/AAAAAOn+" +
      "AAAAAAAAAAAAACUBAAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3/P8IAAAAAAAAAAAAAAAAAP//AAAAAP//" +
      "AAAAAPz/AAAAAOj+AAAAAAAAAAAAACQBAAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3/P8IAAAAAAAAAAAA" +
      "AAAAAP//AAAAAP//AAAAAP3/AAAAAOf+AAAAAAAAAAAAACMBAAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3" +
      "/P8IAAAAAAAAAAAAAAAAAP//AAAAAP//AAAAAP7/AAAAAOX+AAAAAAAAAAAAACEBAAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8" +
      "ZQvfA7f9yfez/vf3/P8HAAAAAAAAAAAAAAAAAP//AAAAAAAAAAAAAP//AAAAAOT+AAAAAAAAAAAAACABAAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0H" +
      "AAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3+/8HAAAAAAAAAAAAAAAAAP//AAAAAAAAAAAAAAAAAAAAAOL+AAAAAAAAAAAAAB4BAAAAAAAAAAAAAAAAdQDq/50D" +
      "vQok/HACPvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3+f8GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAOH+AAAAAAAAAAAAAB0BAAAAAAAA" +
      "AAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3+P8GAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAIAAAAAAOD+AAAAAAAA" +
      "AAAAABwBAAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3+P8GAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAIA" +
      "AAAAAOD+AAAAAAAAAAAAABwBAAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3+P8FAAAAAAAAAAAAAAAAAAAA" +
      "AAAAAAEAAAAAAAIAAAAAAN/+AAAAAAAAAAAAABsBAAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3+f8FAAAA" +
      "AAAAAAAAAAAAAAAAAAAAAAEAAAAAAAMAAAAAAN/+AAAAAAAAAAAAABsBAAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9" +
      "yfez/vf3+v8FAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAMAAAAAAN/+AAAAAAAAAAAAABsBAAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAA" +
      "XQFIAE/8ZQvfA7f9yfez/vf3+/8FAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAMAAAAAAN/+AAAAAAAAAAAAABsBAAAAAAAAAAAAAAAAdQDq/50DvQok/HAC" +
      "PvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3/P8EAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAMAAAAAAN/+AAAAAAAAAAAAABsBAAAAAAAAAAAAAAAA" +
      "dQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3/f8EAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAIAAAAAAN/+AAAAAAAAAAAAABsB" +
      "AAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3/v8DAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAIAAAAAAOD+" +
      "AAAAAAAAAAAAABwBAAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3//8DAAAAAAAAAAAAAAAAAAAAAAAAAAAA" +
      "AAAAAAEAAAAAAOH+AAAAAAAAAAAAAB0BAAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3//8CAAAAAAAAAAAA" +
      "AAAAAAAAAAAAAAAAAAAAAAEAAAAAAOL+AAAAAAAAAAAAAB4BAAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8ZQvfA7f9yfez/vf3" +
      "//8CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOL+AAAAAAAAAAAAAB4BAAAAAAAAAAAAAAAAdQDq/50DvQok/HACPvfoAP0HAAAAAAAAXQFIAE/8" +
      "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");
    const tracks = new Int16Array(Uint8Array.from(bytes, x => x.charCodeAt(0)).buffer);
    // END GENERATED CLERK
    // The web entry point can load a v11 HPAK. It has the same corners
    // and UVs, but packs both arms, spine and neck into the chest range.
    // Reconstruct those bindings once in pattern centimetres. Never write
    // into the pack, and keep the original triangle indices for drawing.
    let valid = mesh.vc === spans.reduce((n, row) => n + row[0], 0) && mesh.tc === 4050;
    let order = null, bind = mesh.aux;
    if (valid && mesh.seg[mesh.vc - 1] === 1) {
      const groups = spans.map(() => []);
      const ramp = (v, a, b) => {
        const u = Math.max(0, Math.min(1, (v - a) / (b - a)));
        return u * u * (3 - 2 * u);
      };
      const cm = v => Math.round(v * 1e4) / 1e4;
      bind = mesh.aux.slice();
      let i = spans[0][0];
      const joint = (id, amount = 1) => {
        const byte = Math.round(amount * 255);
        groups[byte ? id : spans[id][1]].push(i);
        bind[i] = byte || 255;
      };
      for (; i < 2808; i++) {
        const lift = 2 * mesh.aux[i] / 255;
        if (lift < 2) {
          if (lift < 1) joint(1, lift);
          else joint(2, lift - 1);
          continue;
        }
        const dx = cm(-6 * mesh.pos[i * 3]) + 9, x = Math.abs(dx);
        const z = cm(66.6 + 6 * mesh.pos[i * 3 + 1]), arm = dx > 0 ? 10 : 14;
        if (mesh.seg[i] === 0 && z >= 98.3) joint(3, ramp(z, 97.95, 99.6));
        else if (mesh.seg[i] === 6 || (z < 83 && mesh.seg[i] === 5)) joint(2);
        else if (z >= 83) {
          if (x < 8.1) joint(arm - 1, ramp(x, 4.2, 8.1) * ramp(z, 84.9, 90.5));
          else joint(arm, ramp(x, 8.1, 10.1) * ramp(z, 88.4, 83.9));
        } else if (z >= 66) {
          const depth = cm(6 * mesh.pos[i * 3 + 2]) - 42 - (dx > 0 ? 0.06 : 0.32);
          const mid = 73.25 - 0.15 * depth, r = 4.5 + 0.325 * depth;
          joint(arm + 1, ramp(z, mid + r, mid - r));
        } else joint(arm + 2, ramp(z, 62.9, 55.6));
      }
      // Head and both tail pairs already carry the v13 mix.
      for (let id = 4; id <= 8; id++) {
        for (let k = 0; k < spans[id][0]; k++) groups[id].push(i++);
      }
      valid = groups.every((g, id) => !id || g.length === spans[id][0]);
      order = new Uint16Array(mesh.vc);
      let start = spans[0][0];
      for (const group of groups) {
        order.set(group, start);
        start += group.length;
      }
    } else if (valid) valid = mesh.seg[mesh.vc - 1] === 0;
    c = { source: mesh, order, bind, spans, tracks, tick: tick - 1, current: -1, next: 0, start: 0,
      speaking: false, angles: new Float64Array(spans.length * 3 + 2), fade: 0,
      posed: valid ? { ...mesh, pos: mesh.pos.slice(), nrm: mesh.nrm.slice() } : mesh };
    if (valid) {
      c.counter = { ...mesh, vc: CLERK_FIRST, tc: COUNTER_TRIS,
        idx: mesh.idx.subarray(0,3*COUNTER_TRIS), flags: mesh.flags?.subarray(0,COUNTER_TRIS) };
      c.figure = { ...c.posed, tc: mesh.tc-COUNTER_TRIS,
        idx: mesh.idx.subarray(3*COUNTER_TRIS), flags: mesh.flags?.subarray(COUNTER_TRIS) };
    }
    cache.set(r, c);
  }
  if (tick !== c.tick && c.posed !== mesh) {
    const { angles, spans, tracks } = c;
    // A line continues through its typewriter hold. A reverse shot
    // separates the two pairs of lines.
    if (Number.isInteger(shop?.motion)) {
      c.current = shop.motion;
      c.speaking = c.current >= 0;
      c.start = tick - (shop.motionAge || 0);
    } else if (!talking) {
      c.speaking = false;
      if (react || (shop && shop.menu !== 'talk') || r.eye?.[1] < 2.2) {
        c.current = -1;
        c.next = react && (c.next === 1 || c.next === 2) ? 2 : 0;
      }
    } else if (!c.speaking) {
      c.speaking = true;
      c.current = c.next;
      c.next = (c.next + 1) & 3;
      c.start = tick;
    }
    const slot = c.current;
    const elapsed = tick - c.tick;
    if (c.wasTalking !== (slot >= 0) && elapsed <= 4 && c.initialized) {
      c.from = angles.slice();
      c.fade = 10;
    }
    c.fade = elapsed > 4 ? 0 : Math.max(0, c.fade - elapsed);
    c.initialized = true;
    c.wasTalking = slot >= 0;
    c.tick = tick;
    const frame = slot < 0 ? tick & 255 : [256,388,520,826][slot] +
      Math.min(tick - c.start, [131,131,305,131][slot]);
    const root = spans.length * 3;
    for (let i = 0; i < root; ++i) angles[i] = tracks[frame * root + i] / 8192;
    angles[root] = angles[root + 1] = 0;
    if (slot < 0) {
      // Same two-beat groove and phase delays as ck_pose (112.5 BPM).
      const beatTick = tick - (shop?.musicStart ?? 0);
      const wave = (delay, rate = 1) => Math.sin(((rate * beatTick - delay) & 63) * Math.PI / 32);
      angles[root] = .76 * wave(0);
      angles[root + 1] = .135 * wave(-16, 2);
      angles[3 + 2] += .048 * wave(0);
      angles[6 + 2] += .054 * wave(2);
      angles[9 + 2] -= .042 * wave(5);
      angles[12] += .032 * wave(-8, 2);
      for (const joint of [10, 14]) angles[joint * 3 + 2] -= .095 * wave(4);
      for (const joint of [5, 7]) {
        angles[joint * 3 + 2] -= .115 * wave(6);
        angles[(joint + 1) * 3 + 2] -= .085 * wave(10);
      }
    }
    if (c.fade) {
      for (let i = 0; i < angles.length; ++i) angles[i] += (c.from[i] - angles[i]) * c.fade / 10;
    }
    const palette = [m4.ident()], mix = new Float64Array(12);
    const { pos, nrm } = mesh, { order, bind } = c;
    let end = spans[0][0];
    palette[0][3] = angles[root];
    palette[0][7] = angles[root + 1];
    // Skip counter and till. Pin ankles and give the entire lower apron
    // the same root translation as the weighted spine vertices above it.
    for (let i = CLERK_FIRST * 3; i < end * 3; i += 3) {
      const u = Math.max(0, Math.min(1, (pos[i + 1] + 9) / 7));
      const weight = u * u * (3 - 2 * u);
      c.posed.pos[i] = pos[i] + weight * angles[root];
      c.posed.pos[i + 1] = pos[i + 1] + weight * angles[root + 1];
      c.posed.pos[i + 2] = pos[i + 2] + CLERK_BACK;
    }
    for (let j = 1; j < spans.length; j++) {
      const [count, parent, px, py, pz] = spans[j], n = j * 3;
      const local = m4.about(px, py, pz, m4.trs(0, 0, 0, angles[n + 1], angles[n], angles[n + 2]));
      if (j === 1) {
        local[3] += angles[0];
        local[7] += angles[1];
        local[11] += angles[2];
      }
      const from = palette[parent], to = palette[j] = m4.mul(from, local);
      let weight = -1, i = end;
      end += count;
      for (; i < end; i++) {
        const vertex = order ? order[i] : i;
        if (weight !== bind[vertex]) {
          weight = bind[vertex];
          for (let a = 0; a < 12; a++) mix[a] = from[a] + (to[a] - from[a]) * (weight / 255);
        }
        const p = 3 * vertex;
        for (let a = 0; a < 3; a++) {
          const b = 4 * a;
          c.posed.pos[p + a] = mix[b] * pos[p] + mix[b + 1] * pos[p + 1] + mix[b + 2] * pos[p + 2] + mix[b + 3];
          c.posed.nrm[p + a] = mix[b] * nrm[p] + mix[b + 1] * nrm[p + 1] + mix[b + 2] * nrm[p + 2];
        }
        c.posed.pos[p+2] += CLERK_BACK;
        // Raster.drawMesh normalises after applying the model transform.
      }
    }
  }
  const options = { tex: pack.textures[mesh.tex], model: base };
  r.drawMesh(c.counter ?? mesh, options);
  if (c.figure) {
    // ck_polygon draws the moving figure at subpixel precision with Z writes.
    const snap = r.jitter;
    try {
      r.jitter = false;
      r.drawMesh(c.figure, options);
    } finally {
      r.jitter = snap;
    }
  }
  r.drawMesh(pack.meshes[MESH.BLANKET], { tex: pack.textures[TEX.BLANKET], model: base });
  contactCast(r,[0,0,0],.50*scale,.72);
  if (shop?.revealType) shopReveal(r, pack, shop);
  // r_seated and .idle (raster.asm:187-192, 4552-4605). Model-space
  // skinning keeps the pads fixed during breathing and the reveal bounce.
  const age = (tick - (shop?.musicStart ?? 0)) / 60;
  const idle = shop?.menu === 'root' ? shop.title : null;
  const meal = idle?.eat && idle.eatTotal ? Math.min(1, idle.eat / idle.eatTotal) : 0;
  const regrip = idle?.regrip || 0;
  const grip = meal ? [-.020+.058*meal+.012*regrip, .120-.065*meal-.018*regrip,
    .089+.085*meal+.009*regrip].map(x => x*Math.min(1, idle.eat/12)) : null;
  const nod = meal ? idle.chew : (1 + Math.sin((tick & 0xffff)*.19))**2 / 16;
  const [pitch,yaw,roll] = shop?.look ?? [react ? -.25 : .05*Math.sin(6*t), .30*Math.sin(.7*t), 0];
  const head = m4.mul(m4.trs(0, .49-.009*nod, .09, yaw-.45378561,
    pitch-.01745329+(meal ? .06981317 : .03490659)*nod, roll-.08726646), m4.trans(0,-.30,-.19));
  const breath = squash ?? (1 + .028*Math.sin(3.65*age));
  const model = m4.mul(m4.rotY(3.63028484), m4.scale(1.05*scale, .88*clamp(breath,.48,1.55)*scale, .99*scale));
  const coat = equip?.coat ? 39+equip.coat : TEX.PLAYER;
  r.drawMesh(seatedMesh(pack.meshes[MESH.HAMSTER], head, null, nod, grip), { tex: pack.textures[coat], model });
  if (equip?.costume) {
    const outfit = pack.meshes[31+equip.costume];
    r.drawMesh(seatedMesh(outfit, head, null, nod, grip), { tex: pack.textures[outfit.tex], model });
  }
  if (meal) {
    // Same mouth socket and tip pivot as r_title_seed in the shop.
    const kernel = m4.mul(m4.trs(0,.213,.495,(meal-.5)*.62+regrip*.38,-.73,-.06,meal),
      m4.trans(-.012,-.34,0));
    r.drawMesh(pack.meshes[MESH.SEED], { model: m4.mul(model, m4.mul(head, kernel)),
      tex: pack.textures[TEX.SEED], ambient: .87, diffuse: .13 });
  }
}

// ---------------- Lord Cheekpuff ----------------
// Standalone preview of claw_rig.inc. The browser runtime draws the
// NASM meshes directly. Ring stations here use the same metre dimensions.
function clawMesh(vertices, idx) {
  const pos = [], nrm = [], aux = [];
  for (const [x,y,z,u,v,w,ink] of vertices) {
    pos.push(x,y,z); nrm.push(u,v,w);
    // Raster._vert addresses bolt swatches in eighths, this ramp has 32.
    aux.push((ink + .5) / 4 - .5);
  }
  return { vc: vertices.length, tc: idx.length / 3, pos, nrm, idx, aux, uv: new Float32Array(2*vertices.length) };
}

function clawStrip(stations) {
  const vertices = [], idx = [];
  for (const row of stations) {
    if (row.length === 4) {
      const [x,y,z,k] = row;
      vertices.push([ x, y,z, 1,.4,0,k], [ y, x,z,.4, 1,0,k+3], [-y, x,z,-.4, 1,0,k+1], [-x, y,z,-1,.4,0,k-2],
                    [-x,-y,z,-1,-.4,0,k-2], [-y,-x,z,-.4,-1,0,k+1], [y,-x,z,.4,-1,0,k+3], [x,-y,z,1,-.4,0,k]);
    } else {
      const [a,b,c,d,e,f,g,h,z,k] = row;
      vertices.push([a,b,.016,1,0,0,9], [c,d,z,.72,0,.68,15+k], [e,f,z,-.67,0,.74,10+k], [g,h,.006,-.85,0,.52,23],
                    [g,h,-.006,-.85,0,-.52,23], [e,f,-z,-.67,0,-.74,10+k], [c,d,-z,.72,0,-.68,15+k], [a,b,-.016,1,0,0,9]);
    }
  }
  const last = vertices.length - 8;
  for (let i=1; i<7; ++i) idx.push(0,i+1,i, last,last+i,last+i+1);
  for (let i=0; i<last; ++i) {
    const j = (i & ~7) | ((i+1) & 7);
    idx.push(i,j,j+8, i,j+8,i+8);
  }
  return clawMesh(vertices,idx);
}

function clawGlint(k) {
  const v = [[0,1],[.2,.22],[.82,0],[.2,-.22],[0,-1],[-.2,-.22],[-.82,0],[-.2,.22]];
  const idx = v.flatMap((_,i) => [8,i,(i+1)&7]);
  const vertices = v.map(([x,y],i) => [x,y,0,0,0,-1,k+(i&1)]);
  vertices.push([0,0,-.2,0,0,-1,k+2]);
  return clawMesh(vertices,idx);
}

const CLAW_METAL = [
  0xfff4bf,0xffda71,0xffb644,0xff9325,0xe36c20,0xaa4019,0x572821,0x261a22,
  0x100f19,0x181721,0x20202c,0x292a39,0x333647,0x404457,0x505468,0x61687c,
  0x727b91,0x878fa4,0x9ba4b5,0xadb7c8,0xc5cddd,0xd6e1ed,0xeaeef1,0xfff7e1,
  0xffa41c,0xffde55,0xffffe1,0xffffff,0x29b6fa,0x92edff,0xffffff,0xffffff,
];
function clawRamp(colors) {
  return { w: 32, h: 1, rgba: new Uint8Array(colors.flatMap(k => [k>>16,k>>8,k,255])) };
}
const CLAW = {
  metal: clawRamp(CLAW_METAL),
  weak: clawRamp([...CLAW_METAL.slice(0,8),
    0x542010,0x633226,0x9a4a12,0xc57518,0xe0901e,0xffb127,0xffc733,0xffdd4a,
    0xffed6b,0xffee8a,0xfff3a7,0xfff7b3,0xfff9dc,0xfffdf0,0xffffeb,0xffffff, ...Array(8).fill(0xffffff)]),
  gold: clawGlint(24), ice: clawGlint(28),
  axle: clawStrip([
    [.242,.1,-.96,12], [.31,.128,-.875,8], [.375,.155,-.865,3],
    [.527,.218,-.865,3], [.571,.237,-.845,9], [.738,.306,-.82,11],
    [.828,.343,-.805,17], [.925,.383,-.6,12], [.925,.383,-.175,13],
    [.855,.354,-.086,10], [.855,.354,.086,10], [.925,.383,.175,12],
    [.925,.383,.6,10], [.828,.343,.805,16], [.59,.244,.845,10],
    [.468,.194,.865,3], [.298,.123,.865,3], [.254,.105,.895,10],
  ]),
  upper: clawStrip([
    [.09,.06,.06,9], [.122,.073,.22,11], [.148,.093,.26,17],
    [.148,.093,.3,10], [.132,.07,.68,11], [.118,.067,.74,16],
    [.11,.062,.78,9], [.087,.049,.84,9], [.086,.048,.94,10],
  ]),
  barrel: clawStrip([
    [.113,.045,.04,9], [.126,.058,.27,11], [.157,.074,.34,17],
    [.158,.074,.39,11], [.146,.07,.7,12], [.141,.062,.76,9],
    [.141,.062,.77,3], [.141,.062,.86,3], [.148,.067,.87,9],
    [.147,.067,.96,13], [.128,.046,1,10],
  ]),
  ram: clawStrip([
    [.103,.043,0,14], [.103,.043,.58,18], [.124,.05,.59,11],
    [.123,.05,.63,12], [.111,.046,.65,16], [.103,.043,.67,9],
    [.078,.032,.68,19], [.078,.032,.86,16], [.1,.041,.87,10],
    [.117,.048,.89,13], [.121,.05,.98,10],
  ]),
  spoke: clawStrip([
    [.106,.045,0,11], [.132,.055,.12,9], [.116,.048,.16,9],
    [.116,.048,.18,3], [.116,.048,.32,3], [.116,.048,.34,9],
    [.116,.048,.49,9], [.116,.048,.51,3], [.116,.048,.65,3],
    [.116,.048,.67,9], [.116,.048,.81,9], [.128,.052,.84,17],
    [.11,.045,1,11],
  ]),
  tine: clawStrip([
    [.035,.055,.013,.016,-.038,-.026,-.065,-.044,.062,0],
    [.275,-.112,.243,-.146,.177,-.186,.119,-.21,.078,2],
    [.305,-.423,.259,-.402,.195,-.381,.144,-.369,.071,0],
    [.27,-.499,.224,-.478,.174,-.447,.118,-.413,.062,1],
    [.251,-.538,.212,-.52,.164,-.481,.105,-.438,.052,4],
    [-.085,-.665,-.086,-.663,-.087,-.661,-.088,-.659,.018,7],
  ]),
};

// The last counter disarms the rig immediately. Its withdrawal still plays.
function bossSpread(B) {
  return B.claw?.kind === CLAW_CENTER_SPIN ? B.claw.blend : B.exitBlend || 0;
}
function bossScale(B) { return 1 - .28*bossSpread(B); }

// Solve once per pass from the same pin positions, so the links, palms,
// contact shadows and rotating hazard stay on the bowl as it wobbles.
function bossArms(r, B, tick, tilt, shadows) {
  const seat = m4.trs(B.x,B.y,B.z,B.yaw,0,B.bank);
  const axis = i => [seat[i],seat[i+4],seat[i+8]];
  const axes = [axis(0),axis(1),axis(2)];
  const dot = (a,b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
  const cross = ([x,y,z],[u,v,w]) => [y*w-z*v,z*u-x*w,x*v-y*u];
  const unit = a => { const n = Math.hypot(...a) || 1; return a.map(x => x/n); };
  const offset = (a,b,k=1) => a.map((x,i) => x+k*b[i]);
  const mix = (a,b,t) => a.map((x,i) => x+(b[i]-x)*t);
  const rotate = a => [0,4,8].map(i => a[0]*seat[i]+a[1]*seat[i+1]+a[2]*seat[i+2]);
  const basis = (p,x,y,z) => [x[0],y[0],z[0],p[0], x[1],y[1],z[1],p[1], x[2],y[2],z[2],p[2], 0,0,0,1];
  const link = (p,q) => {
    const d = offset(q,p,-1), z = unit(d);
    let x = cross(axes[2],z);
    if (dot(x,x) < 1e-8) x = cross(axes[1],z);
    x = unit(x);
    return basis(p,x,cross(z,x),d);
  };
  const draw = (mesh,model,tex=CLAW.metal) => r.drawMesh(mesh, { tex, model, bolt: true, subpixel: true });
  const joint = (p,size,frame=axes) => draw(CLAW.axle, m4.mul(basis(p,...frame),m4.scale(size)));
  const shade = (point, radius, strength) => {
    const h = Math.max(0, point[1] - trackSurface(point[0], point[2], tilt));
    contactCast(r,point,.42*clamp(radius,.38,1.55)*(1-.08*Math.min(h,2.5)),strength/256,tilt);
  };

  for (const side of [1,2]) {
    const sign = side === 1 ? -1 : 1;
    const c = B.claw?.side & side ? B.claw : null;
    const spin = bossSpread(B), k = spin || c?.blend || 0, weak = c?.phase === 4;
    const reach = spin ? 0 : k;
    const spring = Math.sin(((tick & 511) + side*8) * .061359232);
    let grip = m4.apply(seat, sign*(1.572+.019*spring), .365+.049*spring, -.25-.02*spring);
    let gap = .354 + .063*spring;
    if (c && !spin) {
      grip = mix(grip,c.hands[0],k);
      gap += (c.hands[0][3]-gap)*k;
    }
    let up = unit(mix(rotate([sign*.322,.926,.199]),[0,1,.22],reach));
    let hinge = mix(axes[2],[0,0,Math.sign(axes[2][2]) || 1],reach);
    let pin = offset(grip,up,.418);
    let shoulder = m4.apply(seat,sign*1.006,.325,.12);
    const delta = offset(pin,shoulder,-1);
    const [x,y,z] = axes.map(a => dot(a,delta));
    const bend = [sign*(.176 + reach*(.737+Math.max(-.26,.18*sign*x))),
      .838 + reach*Math.max(-.36,.125*y), .06 + reach*Math.max(-4,.219*z)];
    const extended = k > 0 && (c?.kind === CLAW_SLAM || c?.kind === CLAW_MULTI_SLAM);
    const upper = unit(bend).map(v => v*.851);
    let elbow = offset(shoulder, rotate(extended ?
      offset(upper,[sign*2,-.65+.8*gap,-4.40],k) : upper));

    let end = pin;
    if (spin) {
      const a = (c ? c.angle : -B.yaw) + (side === 1 ? Math.PI : 0);
      const point = (radius,h) => offset(trackPoint(a,radius,tilt),[0,h,0]);
      const tip = c ? c.hands[side === 1 ? 1 : 0] : [...point(4,.28),0];
      const target = point(3.50,.30);
      shoulder = mix(shoulder,m4.apply(seat,sign*.595,-.317,0),k);
      elbow = mix(elbow,point(1.36,.32),k);
      const nodes = [point(2,.273),point(2.78,.273),target].map(q => offset(mix(pin,q,k), [0,2*k*(1-k),0]));
      end = nodes[0]; pin = nodes[2];
      up = unit(mix(up,unit(offset(target,tip,-1)),k));
      hinge = mix(axes[2],[0,-sign,0],k);
      gap += (.24+.34*tip[3]-gap)*k;
      for (let j=0; j<2; j++) {
        if (shadows) {
          for (let i=0; i<5; i++) shade(mix(nodes[j],nodes[j+1],i/5),.54,65);
        } else {
          draw(CLAW.spoke, link(nodes[j],nodes[j+1]));
          joint(nodes[j], .135);
        }
      }
    }
    const spread = unit(cross(up,hinge));
    const wrist = [spread,up,cross(spread,up)];
    const size = 1 - .15*spin;
    if (shadows) {
      const castLink = (p,q) => {
        const n = Math.min(32, Math.trunc(5.5*Math.hypot(q[0]-p[0],q[2]-p[2])));
        if (n) for (let i=1; i<=n+1; i++) shade(mix(p,q,i/(n+1)),.54,29);
      };
      if (extended || spin) castLink(elbow,shoulder);
      castLink(end,elbow);
      shade(pin,.74,108);
    } else {
      draw(CLAW.upper, extended || spin ?
        link(mix(shoulder,elbow,-.0625),mix(shoulder,elbow,1.0625)) : link(shoulder,elbow));
      const ram = m4.mul(link(elbow,end),m4.rotZ(k*1.075));
      draw(CLAW.ram,ram);
      const sleeve = Math.min(.66,.285+.41/(Math.hypot(...offset(elbow,end,-1)) || 1));
      draw(CLAW.barrel, m4.mul(ram,m4.scale(1,1,sleeve)));
      joint(shoulder,.221); joint(elbow,.182); joint(pin,.168,wrist);
      if (weak) {
        for (const [x,y,z,phase] of [[-.58,.18,-.06,0],[.57,.03,.03,1],[.25,.47,.01,2]]) {
          const pulse = Math.sin(c.age*.22 + phase*TAU/3);
          const p = offset(pin,[x,y+.08*pulse,z]);
          const model = basis(p,[1,0,0],[0,.90,.48],[0,0,1]);
          draw(phase === 1 ? CLAW.ice : CLAW.gold,m4.mul(model,m4.scale(.155+.101*pulse)));
        }
      }
    }
    for (const jaw of [1,-1]) {
      const pivot = offset(pin,spread,.091*jaw*size);
      const frame = m4.mul(basis(pivot,...wrist),m4.scale(jaw*size,size,jaw*size));
      const finger = m4.mul(frame,m4.rotZ(.774*gap));
      if (shadows) {
        for (const [x,y,strength,radius] of [[.153,-.185,52,.56],[.189,-.42,77,.482],[.032,-.588,109,.42]])
          shade(m4.apply(finger,x,y,0),radius,strength);
      } else draw(CLAW.tine,finger,weak ? CLAW.weak : CLAW.metal);
    }
  }
}

function clawMarks(r,B,tilt) {
  const c = B.claw;
  if (!c || c.phase === 3) return;
  const mark = (point,scale,kind,x=0,z=1) => {
    const radius = .42 * Math.min(1.55,scale) * .96;
    const length = Math.hypot(x,z)*radius;
    contactCast(r,[point[0],point[1]+.5,point[2]],radius,.72,tilt,[x/length,z/length,kind]);
  };
  if (c.kind === CLAW_CENTER_SPIN) {
    const sign = B.wave === 3 ? -1 : 1, step = sign * .36;
    const tipScale = 1.40 + .088*Math.sin(c.age*.28);
    for (let arm=1; arm>=0; --arm) {
      const base = c.angle + arm*Math.PI;
      if (c.phase === 1) mark(trackPoint(base,3.5,tilt),tipScale,2);
      for (let i=2; i>0; --i) {
        const a = base + i*step;
        mark(trackPoint(a,3.1,tilt),1.40,3,-Math.sin(a)*sign,Math.cos(a)*Math.cos(tilt)*sign);
      }
    }
    return;
  }
  if (c.phase === 1 || c.phase === 4) mark(c.target,1.56+.088*Math.sin(c.age*.28),c.phase === 1 ? 2 : 4);
}

export function drawBoss(r, pack, B, tick, tilt = .28) {
  bossArms(r,B,tick,tilt,false);
  const hover = m4.trs(B.x, B.y, B.z, B.yaw, 0, B.bank, bossScale(B));
  r.drawMesh(pack.meshes[MESH.BOSS_CHAIR], { tex: pack.textures[TEX.BOSS_CHAIR], model: hover });
  const bob = B.chuckle * 0.05, cast = B.cast;
  const I = m4.ident();
  const head = m4.mul(m4.trans(0, bob, 0), m4.about(0, 0.95, -0.1, m4.rotX(-B.chuckle * 0.15 + B.lean)));
  const puff = 1 + 0.06 * Math.sin(tick * 0.2) + B.chuckle * 0.08;
  const cheekL = m4.mul(head, m4.about(0.86, 0.99, 0.42, m4.scale(puff)));
  const cheekR = m4.mul(head, m4.about(-0.86, 0.99, 0.42, m4.scale(puff)));
  const pawR = m4.about(0.65, 0.61, -0.23, m4.rotX(-cast * 1.4));
  const bones = [I, head, cheekL, cheekR, I, I, head, pawR];
  r.drawMesh(pack.meshes[MESH.BOSS_HAMSTER], { tex: pack.textures[TEX.BOSS_HAMSTER], model: hover, bones, tint: B.stun > 0 && (tick >> 2) & 1 ? [1.6, 1.6, 1.6] : null });
}

export function drawOrbs(r, pack, sim) {
  const B = sim.boss;
  for (const o of B.orbs) {
    const model = m4.trs(...o.pos, o.a, o.age * .142);
    r.drawMesh(pack.meshes[MESH.BOSS_ORB], { tex: pack.textures[TEX.BOSS_CHAIR], model });
  }
}

export { OMEGA_MAX };
