// 60 Hz saucer simulation: port of physics.asm, rivals.asm, the seed/lap/score rules in
// gameplay.asm and the Lord Cheekpuff boss. Pure logic, no DOM, so Node tests can drive it.
// All angles are in the world frame: the disc spins underneath (saucer += w*dt).

export const OMEGA100 = 10.4719755, OMEGA_MAX = 20.943951, OMEGA50 = 5.23598775;
export const LESSON = { RIM: 4, DODGE: 5, TIRED: 6, COMPLETE: 7 };
export const TILT = 0.28, SAUCER_R = 4.2, TAU = Math.PI * 2, HOME = Math.PI * 1.5;
export const BOWL_CUP_COEFF = 0.060, CUP_SLOPE = 2 * BOWL_CUP_COEFF, CRUISE_RADIUS = 2.25;
export const ROUND_TICKS = 1800, ROUND_SECONDS = ROUND_TICKS / 60;
const BONK_SECONDS = 1, SURGE_CURVE = [0, 1.25, 2, 2.5, 4, 0, .5, 4.5, 3];
const RIM_TICKS = 180, RIM_FOCUS_TICKS = 90, RIM_SAFE = 3.75, RIM_DRAG = 0.95;
const ENTRY_RADIUS = 4.65, ENTRY_TIME = 1, MIN_TRACK = 1.05, RIVAL_RIM = 3.85;
// Match the single-precision accumulator and comparisons in the x64 engine.
// A rounding difference of one frame can change a pickup, burst or near miss.
const f = Math.fround;
const add = (a, b) => f(f(a) + f(b)), sub = (a, b) => f(f(a) - f(b));
const mul = (a, b) => f(f(a) * f(b)), div = (a, b) => f(f(a) / f(b));
const sq = x => mul(x, x);
const sin = a => f(Math.sin(f(a)));
const cos = a => f(Math.cos(f(a)));
const shortArc = a => a > f(Math.PI) ? sub(a, TAU) : a < -f(Math.PI) ? add(a, TAU) : a;
function orbit(a, step) {
  let next = add(a, step);
  while (next < 0) next = add(next, TAU);
  return next >= f(TAU) ? sub(next, TAU) : next;
}
export const POSE = { RUN: 0, JUMP: 1, FRONT: 2, BACK: 3, AXEL: 4, SIDE: 5, DASH: 6, DRIFT: 7, TITLE: 9, CHARGE: 10 };
export const ATK = { NONE: 0, DASH: 1, DRIFT: 2, CHARGE: 4 };
const extendedAttack = attack => attack === ATK.DASH || attack === ATK.CHARGE;
const ATTACK_REACH = 1.5;
// rivals.asm stomp_top: scaled rider heights above the lane, including mounts.
const STOMP_TOP = [.62,.63,.80,.81,.83, 1.20,1.42,1.30,.80,.78, 1.31,1.32,1.08,1.16,1.42,1.35,1.20];
// The retired bit stays unused so existing saves keep every other unlock.
export const SKILL = { DASH: 1, BACKFLIP: 4, BARREL_ROLL: 8, FRONTFLIP: 16, DRIFT: 32, SPIN_CHARGE: 64, AXEL: 128 };
export const SKILL_MASK = 0xfd;
export const TRICK = { NONE: 0, JUMP: 1, FRONT: 2, BACK: 3, AXEL: 4, SIDE: 5, DASH: 6, DRIFT: 7, CHARGE: 9 };
export const TRICK_PTS = [0, 50, 250, 220, 600, 200, 150, 180, 0, 120];
export const TRICK_TEXT = ['', 'FLYING SQUIRREL +50', 'FRONT FLIP +250', 'BACK FLIP +220', 'TRIPLE AXEL!! +600',
  'BARREL ROLL +200', 'HYPER DASH +150', 'HOT DRIFT +180', '', 'SPIN CHARGE!! +120'];
const JUMP_V = { [POSE.JUMP]: 7.4, [POSE.FRONT]: 8.6, [POSE.BACK]: 8.4, [POSE.AXEL]: 9.4, [POSE.SIDE]: 6.8 };
const GRAV = 22, COMBO_TIME = 3.2;
const countdown = (t, dt) => { const left = sub(t, dt); return left > 0.00001 ? left : 0; };
const DIR = { W: 0, D: 1, S: 2, A: 3 };

// Absolute HPAK slots. Negative relative speed closes on the player from behind.
// Facing is independent of that speed because the dish rotates under both runners.
export const RFLAG = Object.freeze({ REVERSE: 1, NO_SCORE: 2, BIPED: 4, HANDSTAND: 8, TRAIN: 16, SWEAT: 32 });
export const ENEMIES = Object.freeze([
  // name           skin scale   rad/s  stamina (seconds at 1x drain), attack and rig
  ['QUAD_RUNNER',    3, 1.00,  0.88,  9.6],
  ['QUAD_TURRET',    4, 1.02,  0.50, 10.4, { fire: 1.71, burst: 3, interval: 0.162 }],
  ['BIPED_RUNNER',   5, 1.00,  1.40,  8.6, { biped: true }],
  ['BOXER',         32, 1.02,  0.98,  9.4, { biped: true, melee: 0.46, duration: 0.22, reach: 0.40 }],
  ['CLEAVER',       33, 1.04,  0.78,  9.4, { biped: true, melee: 0.66, duration: 0.30, reach: 0.42 }],
  ['KICKBOARD',     34, 1.02,  1.55,  5.8, { biped: true }],
  ['WHEELIE_SPIN',  35, 1.02,  1.05,  6.1, { biped: true }],
  ['ESCOOTER',      36, 1.04, -1.30,  5.4, { biped: true }],
  ['CANE_ELDER',    37, 0.98,  0.40, 11.0, { noScore: true }],
  ['HANDSTAND',     38, 1.00,  1.15,  9.0, { handstand: true }],
  ['SCOOTER',       40, 1.10, -1.05,  5.6],
  ['MOTORCYCLE',    41, 1.14,  1.90,  6.3, {}],
  ['MINICAR_PISTOL',42, 1.12,  1.00,  6.5, { fire: 1.35 }],
  ['KEICAR_SMG',    43, 1.18,  1.30,  6.6, { fire: 1.665, burst: 3, interval: 0.1215 }],
  ['TRUCK_MG',      44, 1.24,  0.45, 11.4, { fire: 1.935, burst: 4, interval: 0.094 }],
  ['TANK_CANNON',   45, 1.30,  0.36, 12.0, { reverse: true, fire: 2.16, cannon: true, burst: 3, interval: .30 }],
  ['TRAIN_3CAR',    46, 1.14,  0.72, 11.0, { train: true, hp: 3 }],
].map(([name, skin, scale, speed, stamina, options = {}], ai) => Object.freeze({
  name, skin, scale, speed, stamina, prop: ai < 10 ? 22 + ai : 44 + ai, ...options,
  flags: (options.reverse ? RFLAG.REVERSE : 0) | (options.noScore ? RFLAG.NO_SCORE : 0) |
    (options.biped ? RFLAG.BIPED : 0) | (options.handstand ? RFLAG.HANDSTAND : 0) | (options.train ? RFLAG.TRAIN : 0),
})));
const PASSING = new Set([5, 6, 7, 10, 11]);
const chaser = ai => ai >= 12 && ai <= 14;
const TANK_LANE = f(2.90);
export const FORM_SOLO = 0, FORM_HORIZONTAL = 1, FORM_VERTICAL = 2, FORM_DIAGONAL = 3,
  FORM_WALL = 4, FORM_STAGGER = 5;
const SOLO_GAP_TICKS = 90, GROUP_GAP_TICKS = 270;
const FINALE_SCALE = .40; // first shot delay and stamina for the 17-type rotation
const STAGGER_TICKS = 27, HOLD_TICKS = 120, RELEASE_TICKS = 24, MAX_LIVE = 4;
const FOLLOW_GAP = [.56, .61, .66];
// Earliest warning tick, then pattern. Shorter final-stage stamina fits
// all 17 riders in six waves, with a breath between successive ranks.
const WAVES = [
  [[132,0], [360,FORM_STAGGER], [732,0], [876,0], [1032,FORM_HORIZONTAL], [1440,0]],
  [[120,0], [282,0], [432,0], [630,FORM_VERTICAL], [936,0], [1152,FORM_DIAGONAL], [1482,0]],
  [[108,0], [246,0], [390,0], [636,FORM_WALL], [1002,0], [1224,FORM_STAGGER]],
  [[102,0], [240,0], [384,0], [612,FORM_STAGGER], [948,0], [1134,FORM_HORIZONTAL], [1470,0]],
  [[120,FORM_WALL], [498,0], [648,0], [876,FORM_DIAGONAL], [1224,0], [1410,0]],
  [[90,FORM_VERTICAL], [390,0], [780,FORM_STAGGER], [1122,0], [1302,0], [1458,0]],
  [[72,0], [210,0], [390,0], [630,0], [900,0], [1130,FORM_STAGGER], [1420,0], [1580,0]],
  [[72,0], [300,FORM_DIAGONAL], [570,FORM_WALL], [840,FORM_VERTICAL], [1122,FORM_STAGGER], [1410,FORM_STAGGER]],
];
// [offset from the player, landing radius]. Staggered riders use their
// approach bearings for foot runners and trail the player on vehicles.
const RANKS = [null,
  [[-2.25,1.2], [-2.25,2.4], [-2.25,3.6]],
  [[-1.40,2.80], [-2.08,2.80], [-2.76,2.80]],
  [[-2.55,1.3], [-1.95,2.4], [-1.35,3.5]],
  // Outside in. The glove and cleaver need the faster outer arc so that
  // one ordinary jump clears both the body and the trailing strike.
  [[-1.90,3.75], [-1.90,2.85], [-1.90,1.95], [-1.90,1.05]],
  [[-1.25,2.25], [-2.15,3.40], [-2.85,1.20]],
];
// stage_rosters in rivals.asm, in entry order.
export const STAGE_ROSTERS = [
  [0, 8, 2, 9, 5],
  [0, 8, 2, 5, 3, 4],
  [0, 2, 5, 1, 6, 7, 9],
  [0, 5, 7, 10, 11, 12, 3, 1],
  [4, 7, 10, 11, 12, 13],
  [1, 6, 11, 13, 14, 16],
  [4, 11, 13, 14, 15, 16],
  [0, 8, 2, 5, 3, 4, 1, 6, 7, 9, 10, 11, 12, 13, 14, 15, 16],
];

function bindEnemy(v, ai) {
  const { skin, scale, prop, hp = 1, flags } = ENEMIES[ai];
  return Object.assign(v, { ai, skin, scale, prop, hp, flags, sweat: false });
}

function rivalSlot(next, i) {
  return bindEnemy({
    i, state: 0, next, a: 0, r: 0, lane: 0, h: 0, vy: 0, t: 0, speed: 0, spin: 0, stride: 0, gap: 0,
    form: FORM_SOLO, formTick: 0, pose: POSE.RUN, jumpTick: 0,
    invuln: 0, meleeT: 0, hand: 0, fireCd: 0, shotCd: 0, shotsLeft: 0, lastWave: null, flight: null, tumbleTilt: null,
  }, 0);
}

// Car spacing is measured along the lane. Render, swept contacts and waves
// all sample these same positions, including across the 0/2pi seam.
export function rivalCars(v) {
  if (!ENEMIES[v.ai].train || v.state === 3) return [v];
  const cars = [v];
  // Preserve the unwrapped float32 angle until track_gap takes the short
  // arc. Wrapping before the subtraction changes which car is closest.
  const gap = v.middleLost ? mul(v.invuln, 1/.35) : 0;
  for (let i = 1; i < v.hp; i++)
    cars.push({ ...v, a: add(v.a, div(mul(add(i, gap), 1.15), v.r)) });
  return cars;
}

// Counter-based stream shared by track_random and track_emit. Particles
// never consume an entry roll, even when a full pool drops a burst.
function trackRandom(tick, stream, variant) {
  let n = (Math.imul(tick, 0x9e3779b9) + 0x68bc21eb) ^ stream ^ Math.imul(variant, 0x1b873593);
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  return n ^ (n >>> 15);
}
// Boss orb score rows: radius, angular velocity (rad/s, independent of the saucer), lead (rad).
export const BOSS_PATTERN = [[2.30, 1.63, 1.46], [3.40, -1.94, -1.67], [1.20, 2.08, 1.83], [2.30, -1.72, -1.52],
  [3.40, 2.26, 1.96], [1.20, -1.85, -1.73], [2.30, 2.19, 2.06], [3.40, -1.59, -1.43]];
export const BOSS_FIGHT_TICKS = 5400;
export const CLAW_SLAM = 1, CLAW_CENTER_SPIN = 5, CLAW_MULTI_SLAM = 6;
export const CLAW_WEAK_TICKS = 120;
const SLAM_WARN = 39, SLAM_ACTIVE = 5, MULTI_BEAT = 44, SPIN_WARN = 48;
const SPIN_REACH = 44, SPIN_RETURN = 28, SPIN_SEAT = 1.875;
// gameplay.asm boss_cues. Time within one HP pattern stops on stagger.
// All orbs retire before a claw can hit, including on a missed repeat.
const BOSS_WAVES = [null,
  { loop: 736, first: 31, second: 121, retire: 224, speed: 1, single: 224, multi: 444 },
  { loop: 784, first: 295, second: 373, retire: 484, speed: 1.23, multi: 490, span: 192, lead: 85*Math.PI/180, step: TAU/192 },
  { loop: 720, first: 500, second: 555, third: 610, retire: 714, speed: 1.48, multi: 224, span: 144, lead: 70*Math.PI/180, step: -TAU/144 },
];

export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
// gameplay.asm EASE rounds both subtractions before multiplying.
function ease(t) {
  const x = clamp(t, 0, 1);
  return mul(sq(x), sub(sub(3, x), x));
}
export const wrapPi = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
export const wrap2Pi = (a) => { a %= TAU; return a < 0 ? a + TAU : a; };

/** track_point: polar disc coordinate -> world XYZ on the tilted bowl surface. */
export function trackPoint(a, r, tilt = TILT) {
  const x = r * Math.cos(a), z = r * Math.sin(a), h = BOWL_CUP_COEFF * r * r;
  const c = Math.cos(tilt), s = Math.sin(tilt);
  return [x, 0.9 + h * c + z * s, z * c - h * s];
}
// Invert the tilted paraboloid at world X,Z. The alternate quadratic
// form stays well-conditioned as tilt approaches zero.
export function trackSurface(x, worldZ, tilt, polar = null) {
  const s = Math.sin(tilt), c = Math.cos(tilt), b = BOWL_CUP_COEFF * s;
  const q = worldZ + b * x * x;
  const z = 2 * q / (c + Math.sqrt(Math.max(0, c * c - 4 * b * q)));
  const rr = x*x + z*z;
  if (polar) { polar.r = Math.sqrt(rr); polar.a = Math.atan2(z, x); }
  return rr <= SAUCER_R ** 2 + 1e-5 ? 0.9 + BOWL_CUP_COEFF * rr * c + z * s : 0;
}
export function rivalPosition(v, tilt = TILT) {
  return v.flight ? v.flight.P : worldPoint(v.a, v.r, tilt, v.h);
}
// Physics rounds each instruction in track_point and track_surface. Keep
// these projections separate from the continuous camera and mesh helpers:
// ulp-sized differences accumulate over four constraint passes per frame.
function worldPoint(a, r, tilt, height = 0) {
  const z = mul(r, sin(a)), h = mul(BOWL_CUP_COEFF, sq(r)), c = cos(tilt), s = sin(tilt);
  return [mul(r, cos(a)), add(add(add(0.9, mul(h, c)), mul(z, s)), height), sub(mul(z, c), mul(h, s))];
}
function surfaceBelow([x, , Z], tilt, polar, clipToRim = true, brass = false) {
  const c = cos(tilt), s = sin(tilt), b = mul(BOWL_CUP_COEFF, s);
  const q = add(Z, mul(b, sq(x)));
  const disc = Math.max(0, sub(sq(c), 4 * mul(b, q)));
  let z = div(2 * q, add(c, Math.sqrt(disc))), rr = add(sq(x), sq(z));
  if (polar) { polar.r = Math.sqrt(rr); polar.a = Math.atan2(z, x); }
  if (clipToRim && rr > add(sq(SAUCER_R), 0.00001)) return 0;
  let height = mul(rr, BOWL_CUP_COEFF);
  if (brass && rr < f(.414736)) {
    // Same vertical ray through the saucer's three spindle rings as track_case_surface.
    for (let n=0; n<5; n++) {
      const r = f(Math.sqrt(rr));
      height = Math.max(mul(rr, BOWL_CUP_COEFF), Math.min(add(.350, mul(-.213270142,r)),
        add(.496751479, mul(-.710059172,r)), add(.68425, mul(-1.0625,r))));
      z = div(add(Z,mul(height,s)),c);
      rr = add(sq(x),sq(z));
    }
  }
  return add(add(0.9, mul(height, c)), mul(z, s));
}

export const caseSpinTime = c => c.bounce ? add(c.bounce, mul(.40,c.tick-c.bounce)) : c.tick;

// rivals.asm gun_sockets, in each prop's bind space. Only the pistol
// inherits a paw translation. All other sockets are rigid on the chassis.
const GUNS = {
  1:  { lift: 0,    cap: [0,.740,.556],       port: [.163,.725,-.035],  eject: [2.45,3.65,-.55],  bore: [0,.072976,.997334] },
  12: { lift: .262, cap: [-.157,.151,.613],   port: [-.203,.166,.330],  eject: [-2.25,3.20,-.68], bore: [0,0,1] },
  13: { lift: .327, cap: [-.960,.300,-.320],  port: [-.685,.321,-.364], eject: [-.85,3.22,-2.12], bore: [-1,0,0] },
  14: { lift: .350, cap: [0,.870,.340],       port: [.081,.842,-.364],  eject: [2.75,3.80,-.55],  bore: [0,.058722,.998274] },
  15: { lift: .265, cap: [-.254,.287,1.284],  port: [-.391,.256,.446],  eject: [-2.42,4.30,-1.22], bore: [0,.118333676,.992973887] },
};
const PISTOL_GRIP = [-.285,.203,.126];
const FLASH_BURN = 4, TANK_BURN = 5, SMOKE_END = 16;

function gunFrame(v, tilt, lift = GUNS[v.ai].lift) {
  const scale = v.scale > 0 ? v.scale : 1;
  const reverse = v.flags & RFLAG.REVERSE;
  const yaw = sub(reverse ? 0 : Math.PI, v.a);
  const bank = f(Math.atan(f(v.r) * f(CUP_SLOPE))) * (reverse ? 1 : -1);
  const cy = cos(yaw), sy = sin(yaw), cb = cos(bank), sb = sin(bank), c = cos(tilt), s = sin(tilt);
  // rival_mount: Rx(-tilt) * (Ry(yaw) * Rz(bank) * scale), column by column.
  function axis(x, y, z) {
    y = mul(y, scale); z = mul(z, scale);
    return [mul(x, scale), add(mul(c, y), mul(s, z)), sub(mul(c, z), mul(s, y))];
  }
  const X = axis(mul(cy, cb), sb, -mul(sy, cb));
  const Y = axis(-mul(cy, sb), cb, mul(sy, sb));
  const Z = axis(sy, 0, cy);
  const origin = rivalPosition(v, tilt).map((p, i) => add(p, mul(Y[i], lift)));
  if (v.ai === 15 && v.tankTarget) {
    // Solve the projected bore line for a turn around the cup normal.
    // The cap is left of center and its final tube rises .023 over .193.
    const { cap, bore } = GUNS[15], k = div(bore[1], bore[2]);
    const y = sub(cap[1], mul(k, cap[2])), x = mul(cap[0], scale);
    const e = i => sub(sub(v.tankTarget[i], origin[i]), mul(y, Y[i]));
    const ex = e(0), ez = e(2);
    const coefficient = T => add(sub(mul(ex, T[2]), mul(ez, T[0])), mul(mul(k, x), T[1]));
    const A = coefficient(X), B = coefficient(Z);
    const C = sub(mul(x, Y[1]), mul(k, sub(mul(ex, Y[2]), mul(ez, Y[0]))));
    const D = add(sq(A), sq(B));
    if (D > sq(C)) {
      // Forward solution of A*sin + B*cos = C. No iterative yaw or lead.
      const H = f(Math.sqrt(sub(D, sq(C))));
      const sn = div(add(mul(B, H), mul(A, C)), D), cs = div(sub(mul(B, C), mul(A, H)), D);
      for (let i = 0; i < 3; i++) {
        const x = X[i], z = Z[i];
        X[i] = sub(mul(x, cs), mul(z, sn));
        Z[i] = add(mul(x, sn), mul(z, cs));
      }
    }
  }
  return { X, Y, Z, origin, scale };
}

// scene.js uses row-major matrices. Reuse the exact socket frame for the
// tank mesh, seated rider, cap, ejector and brass velocity.
export function tankModel(v, tilt, mounted) {
  const { X, Y, Z, origin: O } = gunFrame(v, tilt, mounted ? GUNS[15].lift : 0);
  return [X[0],Y[0],Z[0],O[0], X[1],Y[1],Z[1],O[1], X[2],Y[2],Z[2],O[2], 0,0,0,1];
}

function gunPose(v, tilt, eject = false) {
  const gun = GUNS[v.ai], { X, Y, Z, origin, scale } = gunFrame(v, tilt);
  function project([x, y, z], i) {
    return add(add(mul(X[i], x), mul(Y[i], y)), mul(Z[i], z));
  }
  function point(local) {
    if (v.ai === 12) local = local.map((n, i) => add(n, PISTOL_GRIP[i]));
    return origin.map((p, i) => add(p, project(local, i)));
  }
  const vector = local => local.map((_, i) => div(project(local, i), scale));
  const pose = { world: point(gun.cap), dir: vector(gun.bore) };
  if (eject) { pose.port = point(gun.port); pose.vel = vector(gun.eject); }
  return pose;
}

function laneRound(v, muzzle, tilt) {
  // The flash stays on the barrel. Project its azimuth onto the firing
  // lane once, including side-mounted and overhanging weapons.
  const cap = {};
  surfaceBelow(muzzle, tilt, cap, false);
  let a = f(cap.a);
  if (a < 0) a = add(a, TAU);
  const reverse = v.ai === 13 || (v.flags & RFLAG.REVERSE); // rear-window SMG
  const r = f(v.r), av = div(reverse ? 3.795 : -3.795, r);
  const world = worldPoint(a, r, tilt), h = Math.max(f(.12), sub(muzzle[1], world[1]));
  const flight = f(.80 / 1.10);
  const vy = div(sub(.22, h), flight);
  const dy = mul(vy, 1 / 60);
  const next = worldPoint(add(a, mul(av, 1 / 60)), r, tilt, dy);
  const dir = next.map((x, k) => sub(x, world[k]));
  world[1] = add(world[1], h);
  return { type: v.ai, kind: 'bullet', a, r, av, vr: 0,
    h, vy, ttl: add(flight, .35), world, dir, age: -1 };
}

function cannonSurface(q, tilt) {
  const floor = surfaceBelow(q.world, tilt, q);
  q.r = f(q.r);
  q.a = f(q.a);
  if (q.a < 0) q.a = add(q.a, TAU);
  return floor;
}

function cannonRound(v, world, tilt, floor) {
  // Every trigger snapshots a new chord, aiming at standing height even
  // when the player is jumping. No player or tank state is kept on the round.
  const dx = sub(v.tankTarget[0], world[0]), dz = sub(v.tankTarget[2], world[2]);
  const rate = div(3.795, Math.sqrt(Math.max(f(.00001), add(sq(dx), sq(dz)))));
  const vx = mul(dx, rate), vz = mul(dz, rate), vy = mul(sub(add(floor, .20), world[1]), rate);
  const q = { type: 15, kind: 'cannon', av: 0, vr: 0, vx, vy, vz, startY: world[1],
    ttl: 3, world, dir: [vx,vy,vz].map(x => mul(x, 1/60)), age: -1 };
  q.h = sub(world[1], cannonSurface(q, tilt));
  return q;
}

function cannonGap(q, player, previous, dt) {
  // Sweep the relative world-space segment. Angular lane contact is
  // singular near the spindle and misses dashes across the line of fire.
  const d = q.world.map((x,i) => sub(x, player[i]));
  d[1] = sub(d[1], .20);
  const step = q.dir.map((x,i) => sub(x, mul(mul(sub(player[i], previous[i]), 60), dt)));
  const dot = (a,b) => add(add(mul(a[0],b[0]), mul(a[1],b[1])), mul(a[2],b[2]));
  const along = dot(step, d), len2 = dot(step, step);
  if (along > 0 && len2 >= f(.00001)) {
    const t = Math.min(1, div(along, len2));
    for (let i = 0; i < 3; i++) d[i] = sub(d[i], mul(step[i], t));
  }
  return dot(d, d);
}

// ragdoll.asm: torso, head, cheeks, front and rear paws. The last three
// columns are inverse mass, tether length and clearance from the plastic.
const REST = [
  [0, 0, 0, 0, 0, .135],
  [0, .245, .032, .8, .24708096, .092],
  [.115, .220, -.012, 1.2, .24853370, .061], [-.115, .220, -.012, 1.2, .24853370, .061],
  [.164, .140, -.085, 1.8, .23177791, .026], [-.164, .140, -.085, 1.8, .23177791, .026],
  [.147, -.172, -.085, 1.8, .24169816, .026], [-.147, -.172, -.085, 1.8, .24169816, .026],
];
const LINKS = [
  [1,2,.12564235], [1,3,.12564235], [2,3,.230], [1,4,.22717834], [1,5,.22717834],
  [4,6,.31246280], [5,7,.31246280], [4,5,.328], [6,7,.294],
  ...REST.slice(1).map((row, i) => [0, i + 1, row[4]]),
];
function contact(pos, clearance, tilt) {
  const y = surfaceBelow(pos, tilt);
  if (y > 0) pos[1] = Math.max(pos[1], add(y, clearance));
}
function constrain(nodes) {
  for (const [i, j, rest] of LINKS) {
    const a = nodes[i], b = nodes[j], A = a.pos, B = b.pos;
    const x = sub(B[0], A[0]), y = sub(B[1], A[1]), z = sub(B[2], A[2]);
    const len = f(Math.sqrt(add(add(sq(x), sq(y)), sq(z))));
    if (len <= 1e-5) continue;
    const gain = div(sub(len, rest), mul(add(a.inv, b.inv), len));
    for (let k = 0; k < 3; k++) {
      const delta = mul(sub(B[k], A[k]), gain);
      A[k] = add(A[k], mul(delta, a.inv));
      B[k] = sub(B[k], mul(delta, b.inv));
    }
  }
}

/** Radial push of the spinning bowl (motion in physics.asm). */
export function outward(w, stage = 0, radialSpeed = 0, race = stage < 8) {
  const x = div(w, OMEGA100);
  const bend = add(SURGE_CURVE[stage], 2 * sq(clamp(radialSpeed, 0, 1)));
  const t = add(sub(x, .8), mul(bend, sq(Math.max(0, sub(x, 1.15)))));
  return add(mul(.42, sq(x)), mul(race ? 4.20 : 4.12, ease(t)));
}
export const gap2 = (a1, r1, a2, r2) => add(sq(sub(r1, r2)), mul(mul(sq(2 * sin(sub(a1, a2) / 2)), r2), r1));

// The native pools reuse the first vacant slot. Stable ordering matters when
// several seeds overlap the sweep (one pickup) or two rounds arrive together.
function insertSlot(pool, obj) {
  let i = 0;
  while (i < pool.length && (pool[i].slot ?? i) === i) i++;
  obj.slot = i;
  pool.splice(i, 0, obj);
}

function throttle(t, period, duration, gain) {
  const phase = sub(t, mul(Math.trunc(div(t, period)), period));
  return phase < f(duration) ? add(1, mul(sin(div(mul(phase, Math.PI), duration)), gain)) : 1;
}

/** Deterministic xorshift32 (GS_TITLE_RNG style) so tests are reproducible. */
export class Rng {
  constructor(seed = 0x9e3779b9) { this.s = seed >>> 0 || 1; }
  u32() { let x = this.s; x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; this.s = x >>> 0; return this.s; }
  byte() { return this.u32() & 255; }
  f() { return this.u32() / 4294967296; }
  range(a, b) { return a + (b - a) * this.f(); }
}

export class Sim {
  constructor(mode = 'stage', opts = {}) {
    this.mode = mode;                 // 'stage' | 'tutorial' | 'boss'
    this.ownedSkills = (opts.skills ?? 0) & SKILL_MASK;
    this.rimSweatSeen = !!opts.rimSweatSeen;
    this.fxSeed = opts.seed ?? 12345;
    this.rivalSeed = opts.seed ?? 0;
    this.stage = STAGE_ROSTERS[opts.stage] ? opts.stage : 0;
    this.roster = STAGE_ROSTERS[this.stage];
    this.events = [];                 // {type, ...} consumed by the game each tick
    this.reset();
  }

  emit(type, data = {}) { this.events.push({ type, ...data }); }

  reset() {
    this.tick = 0; this.time = 0; this.finished = false; this.banked = false; this.rank = null;
    this.events.length = 0;
    this.rng = new Rng(this.fxSeed);
    this.inputTick = 0; this.queuedJump = null; this.queuedAttack = ATK.NONE;
    this.saucerAngle = 0; this.omega = 2.2; this.wobble = 0; this.rimGrace = 0; this.rimFocus = 0;
    this.p = {
      a: HOME, r: CRUISE_RADIUS, vr: 0, h: 0, vy: 0, pose: POSE.RUN, yaw: Math.PI - HOME, pitch: 0, roll: 0,
      stride: 0, strideRate: 4, stability: 1, panic: 0, squash: 1, spinYaw: 0, sideSpin: 0,
      offTimer: 0, running: false, airPitch: 0, airRoll: 0, airYaw: 0,
    };
    this.attack = ATK.NONE; this.dashSpeed = 0; this.coast = 0; this.lastDTick = -99;
    this.rollDustT = 0; this.rollPaw = -1;
    this.driftTimer = 0; this.driftDir = 0; this.driftHot = false; this.driftPoint = null;
    this.pumpKey = null; this.pumpTick = -99; this.pumpCount = 0;
    this.chargeT = 0; this.ring = []; this.lastATick = -99;
    this.wsTap = 0; this.wsHold = 0; this.wsDir = 0; this.wHold = this.sHold = 0;
    this.score = 0; this.combo = 1; this.comboTimer = 0; this.comboPop = 0; this.hist = [];
    this.trick = 0; this.trickPts = 0; this.trickTimer = 0; this.laps = 0; this.lapAccum = 0; this.survive = 0;
    this.hits = 0; this.bonkCd = 0; this.flash = 0; this.shake = 0; this.lastKo = 2; this.nearMisses = 0;
    this.runSeeds = 0; this.seeds = [];
    this.shock = null;                // {x,y,z,r,t}
    this.enemyProjs = []; this.cases = []; this.muzzles = [];
    this.rosterCursor = this.waveCursor = this.waveDelay = this.staggerLeft = 0;
    this.rivals = Array.from({ length: 6 }, (_, i) => rivalSlot(0, i));
    this.caption = null; this.captionT = 0;
    this.slowmo = 1; this.slowT = 0; this.slowCd = 0;
    this.fail = null;                 // {kind:'spinout'|'eject', t, pos, vel, rot, spin}
    this.ghosts = []; this.ghostTicks = 0; this.dust = []; this.particles = []; this.fxSlots = new Uint8Array(128);
    this.cine = null;
    this.tutStep = 0; this.tutProg = 0; this.tutDone = 0; this.tutSeenW = false; this.tutSeenS = false;
    this.tutFocus = 0; this.tutFall = 0;
    this.tutDanger = false; this.tutControl = false; this.tutEvade = false;
    this.boss = this.mode === 'boss' ? this._bossInit() : null;
    this._pose(1 / 60);
  }

  // Game.stepSim calls exactly one of these per display frame. A held
  // frame advances the survival clock and samples edges, but has no motion.
  step(inp, dt = 1 / 60) { this._frame(inp, dt, true); }
  bufferInput(inp, dt = 1 / 60) { this._frame(inp, dt, false); }

  _frame(inp, dt, simulate) {
    this.events.length = 0;
    ++this.tick;
    if (this.rimFocus) { --this.rimFocus; return; }
    const shake = this.shake;
    this._advanceFrame(inp, dt, simulate);
    // The crossing can occur before input buffering or during physics.
    if (this.rimFocus && !this.boss) {
      this.shake = shake;
      this.flash = 0;
    }
  }

  _advanceFrame(inp, dt, simulate) {
    this.time = this.tick / 60;
    if (this.tutFocus && --this.tutFocus) return;
    this._timers(dt);
    if (simulate) this._stepFx(dt);
    if (this.boss?.result === 'win' || this.boss?.phase === 0) { this._bossStep(dt); return; }
    if (this.finished) { this._jog(dt); return; }
    if (this.fail) {
      if (this.fail.over) {
        // Game over coasts the dish without moving the settled skeleton.
        this.omega = mul(this.omega, .96);
        if (this.omega <= f(.005)) this.omega = 0;
        this._spin(dt);
        return;
      }
      this.fail.t = (Math.round(this.fail.t * 60) + 1) / 60;
      if (simulate) {
        this._stepFail(dt);
        if (this.mode === 'stage') this._rivals(dt);
      }
      if (!this.fail.over) this._failureShake();
      return;
    }
    // game_tick sends an existing crossing straight to physics, even on
    // a held frame. That display tick doesn't advance the survival clock.
    if (this.boss || (this.mode !== 'tutorial' && f(this.p.r) <= f(SAUCER_R))) {
      const tick = this.boss ? ++this.boss.fight : Math.round(this.survive * 60) + 1;
      const limit = this.boss ? BOSS_FIGHT_TICKS : ROUND_TICKS;
      if (this.boss) this.boss.timer = tick;
      this.survive = Math.min(limit, tick) / 60;
      if (tick >= limit) {
        if (this.boss) this._bossTimeout();
        else this._finish();
        return;
      }
      if (tick % 60 === 0) this.score += 120;
      this.trickTimer = countdown(this.trickTimer, dt);
      if (!this.trickTimer) this.trick = TRICK.NONE;
      this.comboTimer = countdown(this.comboTimer, dt);
      if (!this.comboTimer) { this.combo = 1; this.hist.length = 0; }
      this.lastKo = (Math.round(this.lastKo * 60) + 1) / 60;
      const onLip = f(this.p.r) >= f(SAUCER_R);
      if (!simulate && !(onLip && this.rimGrace >= RIM_TICKS - 1)) {
        if (onLip) this._touchRim();
        const pose = this.p.pose, sway = this.driftDir;
        this._sampleInput(inp, dt);
        if (pose !== this.p.pose || sway !== this.driftDir) this._pose(dt);
        this._running(inp.held);
        return;
      }
    }
    if (this.mode === 'tutorial') {
      this._tutorial(inp, dt);
      if (this.tutStep === LESSON.COMPLETE) return;
      if (this.tutStep >= LESSON.RIM) {
        this.bonkCd = countdown(this.bonkCd, dt);
        if (this.tutFall) return this._tutorialFall(dt);
        if (f(this.p.r) > f(SAUCER_R)) return this._leaveRim();
      }
    } else this.bonkCd = countdown(this.bonkCd, dt);
    this.p.prevA = this.p.a; this.p.prevR = this.p.r;
    if (this.enemyProjs.some(q => q.kind === 'cannon')) this.p.prevWorld = this.playerPos();
    if (this.mode !== 'tutorial' && this.rimGrace >= RIM_TICKS - 1 && f(this.p.r) > f(SAUCER_R)) {
      this._failEject();
      return;
    }
    this._player(inp, dt);
    if (this.fail) return;
    if (this.mode === 'tutorial' && this.tutStep >= LESSON.RIM) return this._practice(inp, dt);
    if (this.mode === 'stage') {
      this._seedsStep(dt);
      this._laps(dt);
      const firstEvent = this.events.length;
      this._rivals(dt);
      if (this.events.some((e, i) => i >= firstEvent && e.type === 'bump')) return;
      this._recover();
      if (!this.slowCd && this.omega > mul(0.68, OMEGA_MAX) && this.events.some(e => e.type === 'nearmiss')) {
        this.slow(0.35, 0.16); this.slowCd = 3;
      }
    } else if (this.boss) this._bossStep(dt);
  }

  _touchRim() {
    if (!this.rimSweatSeen) {
      this.rimSweatSeen = true;
      this.rimFocus = RIM_FOCUS_TICKS;
      if (this.boss) this.flash = this.shake = 0;
      else this.rimPoseTick = this.tick;
    }
    return ++this.rimGrace;
  }

  _recover() {
    this.p.stability = Math.min(1, add(this.p.stability, Math.min(mul(this.omega, 0.00066666667), 0.002)));
  }

  _spin(dt) {
    this.saucerAngle = orbit(this.saucerAngle, mul(this.omega, dt));
    this.wobble = mul(mul(sin(2 * this.saucerAngle), this.omega), 0.00096);
    this.p.panic = clamp(sub(div(this.omega, OMEGA100), 1), 0, 1);
  }
  get tilt() { return add(TILT, this.wobble); }

  _timers(dt) {
    this.comboPop = countdown(this.comboPop, 3.5 * dt);
    this.captionT = countdown(this.captionT, dt); if (!this.captionT) this.caption = null;
    this.flash = countdown(this.flash, 1 / 33);
    this.shake = countdown(this.shake, 0.025);
    if (this.shock) {
      this.shock.t = countdown(this.shock.t, dt);
      const next = add(this.shock.r, this.shock.counter ? .1025 : .15375);
      this.shock.r = this.shock.counter ? Math.min(f(2.4), next) :
        next >= f(3.599999) ? f(3.6) : next;
      if (!this.shock.t) this.shock = null;
    }
    this.slowCd = countdown(this.slowCd, dt);
    this.slowT = countdown(this.slowT, dt);
    if (!this.slowT) this.slowmo = 1;
    if (this.cine) {
      this.cine.t = countdown(this.cine.t, dt);
      if (!this.cine.t) this.cine = null;
    }
  }

  _endRun() {
    this._endDrift();
    this.rimGrace = 0;
    this.attack = this.queuedAttack = ATK.NONE;
    this.queuedJump = this.cine = null;
    this.chargeT = this.p.spinYaw = this.coast = this.dashSpeed = 0;
    this.ghosts.length = this.ghostTicks = 0;
    this.trickTimer = 0;
    this.p.vr = this.p.vy = 0; this.p.pose = POSE.RUN;
  }

  _finish() {
    this._endRun();
    this.finished = true;
    this.rank = this.boss?.counters ? 'S' : rankFor(this.score, this.hits);
    this.p.h = this.flash = this.shake = this.slowT = 0;
    this.p.running = true; this.slowmo = 1;
    this._jog(1 / 60);
    this.seeds.length = this.enemyProjs.length = this.cases.length = this.muzzles.length = 0;
    this.particles.length = this.dust.length = 0;
    for (const v of this.rivals) Object.assign(v, rivalSlot(Infinity, v.i), { hp: 0 });
    this.setCaption(this.boss ? 'BOSS CLEAR!!' : 'STAGE CLEAR!!', 4);
    this.fxSlots.fill(0);
    const P = this.playerPos();
    this._emitAt(P, 0x04ffda35, 32);
    this._emitAt(P, 0x0344ed74, 24);
    this._emitAt(P, 0x04ffffff, 24);
    for (const q of this.particles) {
      q.vx = mul(q.vx, 1.45); q.vy = mul(q.vy, 1.65); q.vz = mul(q.vz, 1.45);
      q.max = q.life = mul(q.life, 1.85);
    }
  }

  _jog(dt) {
    const p = this.p;
    this.omega = Math.max(2.2, sub(this.omega, mul(add(0.85, mul(0.34, this.omega)), dt)));
    p.a = orbit(p.a, -mul(mul(this.omega, 0.26), dt));
    p.r = add(p.r, mul(sub(CRUISE_RADIUS, p.r), 0.065));
    this._spin(dt); p.panic = 0;
    p.strideRate = mul(12, div(this.omega, OMEGA_MAX));
    this._stride(dt);
  }

  setCaption(text, t, color) { this.caption = { text, color }; this.captionT = t; }
  slow(scale, t) { this.slowmo = scale; this.slowT = t; }
  cut(id, dur) {
    if (!this.boss) this.cine = { id, t: dur, dur, param: div(this.omega, OMEGA_MAX) };
  }

  _sampleInput({ held, edge, rel }, dt) {
    this.inputTick++;
    const p = this.p, skills = this.ownedSkills;
    const grounded = !p.h && !p.vy;
    const jump = grounded && edge.has('SPACE');
    if (this.mode === 'tutorial') {
      if (jump) this.queuedJump = { pose: POSE.JUMP };
      return;
    }
    this.coast = countdown(this.coast, dt);
    if (rel.has('D') && f(this.omega) >= f(8.37758041)) this.coast = 0.5;
    if (this.attack === ATK.CHARGE) {
      // A last-frame Space still consumes the visible spin.
      if (jump) {
        this.ring.length = 0;
        this.queuedJump = { pose: skills & SKILL.AXEL ? POSE.AXEL : POSE.JUMP };
        this._endDrift();
        return;
      }
      this.chargeT = countdown(this.chargeT, dt);
      if (!this.chargeT) { this.attack = ATK.NONE; p.pose = POSE.RUN; p.spinYaw = 0; }
    }

    // Each steering finger has its own hold clock. A joint release has
    // no direction. An earlier short tap wins over an opposite held key.
    this.wsTap = countdown(this.wsTap, dt);
    if (!this.wsTap) this.wsDir = 0;
    const upW = rel.has('W'), upS = rel.has('S');
    if (upW !== upS && (upW ? this.wHold : this.sHold) <= f(0.32)) {
      this.wsTap = 0.18; this.wsDir = upW ? -1 : 1;
    }
    if (upW) this.wHold = 0;
    if (upS) this.sHold = 0;
    if (held.has('W')) this.wHold = add(this.wHold, dt);
    if (held.has('S')) this.sHold = add(this.sHold, dt);
    this.wsHold = Math.max(this.wHold, this.sHold);
    if (edge.has('A')) this.lastATick = this.inputTick;

    if (grounded && edge.has('D') && this.attack !== ATK.CHARGE && (skills & SKILL.DASH)) {
      if (this.inputTick - this.lastDTick <= 13) {
        this.queuedAttack = ATK.DASH; this.lastDTick = -99;
      } else this.lastDTick = this.inputTick;
    }

    // Even a locked wheel masks its final A or W/S. A completed circle
    // outranks DD, but cannot overwrite a queued jump.
    if (edge.size) this._sampleWheel(edge);
    const circle = grounded && (jump || this.ring.at(-1)?.t === this.inputTick) && this._circleDone();
    if (circle && (skills & SKILL.SPIN_CHARGE) && !jump && !this.queuedJump) {
      this.ring.length = 0;
      this.lastDTick = -99; this.chargeT = 0.65;
      if (this.attack !== ATK.CHARGE) {
        this.queuedAttack = this.attack = ATK.CHARGE;
        p.pose = POSE.CHARGE; p.spinYaw = this.dashSpeed = 0;
        this.cut('charge', 0.30);
      }
    } else if (jump && (circle || !this.queuedJump)) {
      let pose = POSE.JUMP, dir = this.wsDir;
      const w = held.has('W') || edge.has('W'), s = held.has('S') || edge.has('S');
      if (circle) {
        if (skills & SKILL.SPIN_CHARGE) {
          this.ring.length = 0;
          if (skills & SKILL.AXEL) pose = POSE.AXEL;
        }
      } else if (this.wsTap || (w !== s && ((w ? this.wHold : this.sHold) <= f(0.28) || edge.has(w ? 'W' : 'S')))) {
        if (!this.wsTap) dir = w ? -1 : 1;
        if (skills & SKILL.BARREL_ROLL) pose = POSE.SIDE;
        this.wsTap = this.wsDir = 0;
      } else if (this.attack === ATK.DASH) {
        if (skills & SKILL.FRONTFLIP) pose = POSE.FRONT;
      } else if ((skills & SKILL.BACKFLIP) && this.inputTick - this.lastATick <= 15) pose = POSE.BACK;
      this.queuedJump = { pose, dir };
    }

    if (!(skills & SKILL.DRIFT) || !grounded || this.queuedJump ||
        this.queuedAttack === ATK.DASH || (this.attack && this.attack !== ATK.DRIFT) || f(this.omega) < f(OMEGA50)) {
      this._endDrift();
    } else this._pump(edge, dt);
  }

  _player(inp, dt) {
    const p = this.p, held = inp.held, tut = this.mode === 'tutorial';
    const protectedLesson = tut && this.tutStep < LESSON.RIM;
    const wMax = protectedLesson ? 0.4 * OMEGA_MAX : OMEGA_MAX;
    this._sampleInput(inp, dt);
    const jump = this.queuedJump, attack = this.queuedAttack;
    this.queuedJump = null; this.queuedAttack = ATK.NONE;
    let axelLanded = false;
    if (jump) {
      this._launch(jump.pose, jump.dir, dt);
    } else if (p.h || p.vy) {
      // Gravity starts on the tick after takeoff.
      p.vy = sub(p.vy, mul(GRAV, dt)); p.h = add(p.h, mul(p.vy, dt));
      if (p.h <= 0) {
        axelLanded = p.pose === POSE.AXEL;
        this._land();
      }
    } else if (attack === ATK.CHARGE) {
      this._award(TRICK.CHARGE);
    } else if (attack === ATK.DRIFT) {
      this._award(TRICK.DRIFT);
    } else if (attack === ATK.DASH) {
      this.omega = Math.min(add(this.omega, 3), OMEGA_MAX); this.coast = 0.5; this.dashSpeed = 7.2;
      this.attack = ATK.DASH; p.pose = POSE.DASH; this._award(TRICK.DASH);
      this.cut('charge', 0.15);
    } else if (this.attack === ATK.DASH) {
      this.dashSpeed = mul(this.dashSpeed, 0.84);
      if (this.dashSpeed <= 1.5) { this.dashSpeed = 0; this.attack = ATK.NONE; p.pose = POSE.RUN; }
    }

    if (p.pose === POSE.CHARGE) p.spinYaw = add(p.spinYaw, mul(24, dt));
    if (p.stability <= 0 && this.attack !== ATK.DASH && !tut) { this._failSpinout(); return; }

    const air = !!(p.h || p.vy);
    if (air) {
      this.omega = clamp(sub(this.omega, mul(add(.85, mul(.34, this.omega)), dt)), 2.2, wMax);
    } else {
      if (this.attack === ATK.CHARGE || (this.attack === ATK.DRIFT && !held.has('D'))) {
        // A successful pump holds speed on its own frame.
        if (this.attack !== ATK.DRIFT || this.driftTimer !== 0.65) {
          this.omega = Math.max(sub(this.omega, mul(0.45, dt)), Math.min(this.omega, OMEGA50));
          if (this.attack === ATK.DRIFT && f(this.omega) <= f(OMEGA50)) this._endDrift();
        }
      } else if (held.has('A') && this.attack !== ATK.DRIFT) {
        this.omega = sub(this.omega, mul(10, dt)); this.coast = 0;
      } else if (held.has('D')) {
        const pacing = tut && this.tutStep === LESSON.TIRED && this.omega < f(11.51917306);
        const drive = pacing ? (this.omega < f(8.37758041) ? 9 : .82) : add(2.2, mul(Math.max(sub(this.omega, 7), 0), 0.64));
        this.omega = add(this.omega, mul(add(drive, this.dashSpeed), dt));
      } else if (!this.coast) this.omega = sub(this.omega, mul(add(0.85, mul(0.34, this.omega)), dt));
      this.omega = clamp(this.omega, 2.2, wMax);
    }

    // At the lip A or off-throttle W overrides pressure and recoil.
    // S cancels the catch. Drag alone cannot take us below 100 RPM.
    const W = held.has('W'), S = held.has('S');
    const catchRim = !air && !tut && this.rimGrace > 0 && !S && (held.has('A') || (W && !held.has('D')));
    const redline = !air && f(this.omega) >= f(OMEGA100);
    if (catchRim || redline || (p.pose !== POSE.SIDE && this.bonkCd <= f(BONK_SECONDS - 1.5/60))) {
      if (catchRim) this.omega = Math.min(this.omega, Math.max(f(OMEGA100), mul(this.omega, RIM_DRAG)));
      const track = this.boss ? 8 : tut ? 0 : this.stage;
      const atLip = this.boss && f(this.omega) <= f(2.2) && p.r >= f(3.80);
      const base = catchRim || air || atLip ? 0 : outward(this.omega, track, p.vr, !tut && !this.boss);
      const u = clamp(div(sub(p.r, .60), sub(SAUCER_R, .60)), 0, 1);
      const steer = catchRim || (W && !S) ? -3 : S && !W ? mul(3, Math.max(.18, cos(mul(u, Math.PI/2)))) : 0;
      const min = sub(base, 3), target = Math.min(add(base, steer), 3.2);
      p.vr = add(p.vr, mul(sub(target, p.vr), 0.19));
      if (min > 0) p.vr = Math.max(p.vr, min);
    }
    p.r = add(p.r, mul(p.vr, dt));
    // Ease the inner stop out with the chair. Ordinary lanes start at 1.5 m.
    const rotor = this.boss?.claw;
    const inner = rotor?.kind === CLAW_CENTER_SPIN ? add(.60, mul(.70, rotor.blend)) : .60;
    if (p.r <= f(inner)) { p.r = inner; p.vr = 0; }
    if (protectedLesson && p.r >= f(3.90)) { p.r = 3.90; p.vr = 0; }

    if (p.pose === POSE.BACK) {
      p.offTimer = 0;
      p.angleStep = mul(.88, dt);
    } else {
      const err = shortArc(sub(HOME, p.a));
      p.offTimer = Math.abs(err) > f(0.30) ? Math.min(1, add(p.offTimer, dt)) : 0;
      let rate = mul(err, add(2.2, mul(18, p.offTimer)));
      if (!air) {
        const sprint = held.has('D') || this.attack === ATK.DASH;
        const slip = sprint ? add(-0.36, mul(-0.035, this.omega)) : add(0.24, mul(0.10, this.omega));
        rate = add(slip * 0.5, 2 * rate);
      }
      const downhill = 2 * Math.cos(f(p.a)) * Math.sin(f(TILT));
      p.angleStep = mul(sub(sub(rate, this.dashSpeed), downhill), dt);
    }
    p.a = orbit(p.a, p.angleStep);
    // Count a pre-step crossing and a post-motion crossing only once.
    // On the last tick keep the true takeoff point for the ragdoll.
    if (!tut && (f(p.prevR) > f(SAUCER_R) || f(p.r) >= f(SAUCER_R))) {
      if (this._touchRim() >= RIM_TICKS) { this._failEject(); return; }
      p.r = SAUCER_R; p.vr = 0;
    }

    // Apply this tick's drive to the dish before projecting the actors.
    this._spin(dt);
    this._running(held);
    if (!p.h && !p.vy) {
      const fraction = div(this.omega, OMEGA_MAX);
      if (held.has('D') && (!held.has('A') || p.pose !== POSE.RUN)) {
        p.strideRate = add(4, mul(11, fraction));
        if (p.pose === POSE.RUN && !tut) {
          const points = 4 * sq(fraction), whole = Math.trunc(points);
          this.score += points - whole === 0.5 ? whole + (whole & 1) : Math.round(points);
        }
      } else p.strideRate = mul(12, fraction);
    }
    this._stride(dt);
    if (axelLanded) {
      this._shockwave();
      this.shake = 0.32;
      this.emit('bump'); this.emit('squeak');
    }
    this._trails(dt);
  }

  _running(held) {
    if (this.p.h || this.p.vy) return;
    this.p.running = held.has('D') || this.attack === ATK.DRIFT ||
      this.attack === ATK.CHARGE || this.dashSpeed > .50 || f(this.omega) > f(5.8);
  }

  _stride(dt) {
    const p = this.p, prev = p.stride;
    const next = add(prev, mul(mul(p.strideRate, TAU), dt));
    p.stride = next >= f(TAU) ? sub(next, TAU) : next;
    this._pose(dt);
    if (p.pose === POSE.RUN && (next >= f(TAU) || (prev < f(Math.PI) && next >= f(Math.PI)))) {
      this.emit('step');
      this._emitAt(this.playerPos(), 0x01e7bd82, 2);
      if (p.panic) this._emitAt(this.playerPos(), 0x0278e8ff, 1);
    }
  }

  _pose(dt) {
    const p = this.p, speed = div(this.omega, OMEGA_MAX);
    if (f(p.r) <= RIM_SAFE) this.rimGrace = 0;
    p.squash = p.pose === POSE.RUN ? sub(1, mul(mul(speed, cos(2 * p.stride)), 0.048)) : 1;
    // Airborne spins continue from the launch pose, including charged yaw.
    if (p.pose === POSE.AXEL || p.pose === POSE.CHARGE) {
      p.yaw = p.pose === POSE.AXEL ? add(p.yaw, mul(28, dt)) : add(sub(Math.PI, p.a), p.spinYaw);
      p.pitch = p.roll = 0;
      return;
    }
    p.yaw = add(sub(Math.PI, p.a), mul(this.driftDir, 0.5235988));
    p.roll = p.pose === POSE.SIDE ? add(p.roll, mul(p.sideSpin, dt)) :
      sub(-mul(sin(p.a), this.tilt), Math.atan(f(CUP_SLOPE) * f(p.r)));
    if (p.pose === POSE.FRONT || p.pose === POSE.BACK) {
      p.pitch = add(p.pitch, mul(p.pose === POSE.FRONT ? 16 : -15, dt));
    } else {
      p.pitch = add(mul(cos(p.a), this.tilt), mul(0.16, speed));
    }
  }

  _trails(dt) {
    const p = this.p;
    if (this.attack === ATK.DASH || this.dashSpeed > 0.35) this.ghostTicks = 8;
    else if (this.ghostTicks) this.ghostTicks--;
    this.ghosts.length = 0;
    if (this.ghostTicks) {
      const gap = Math.min(0.165, add(0.105, mul(this.dashSpeed, 0.010)));
      let a = p.a;
      for (const opacity of [0.68, 0.50, 0.34, 0.20]) {
        a = add(a, gap);
        const alpha = mul(opacity, this.ghostTicks / 8);
        this.ghosts.push({ a, r: p.r, h: p.h, pos: worldPoint(a, p.r, this.tilt, p.h),
          yaw: p.yaw, pitch: p.pitch, roll: p.roll, pose: p.pose, alpha, life: alpha * 0.25 / 0.62 });
      }
    }
    if (this.attack === ATK.CHARGE) {
      const paw = worldPoint(sub(p.a, div(mul(0.36, cos(p.spinYaw)), p.r)),
        Math.min(SAUCER_R, sub(p.r, mul(0.36, sin(p.spinYaw)))), this.tilt);
      this._emitAt(paw, this.tick & 1 ? 0x03bcf6ff : 0x03fff6a8, 2);
    } else if (!p.h && !p.vy) this._rollDust(dt);
    if (this.driftHot) {
      this.driftPoint = [add(p.a, div(0.66, p.r)), p.r];
      if (!(this.tick & 2)) this._emitAt(worldPoint(...this.driftPoint, this.tilt), this.tick & 1 ? 0x03ff9a19 : 0x03ff420e, 1);
    }
  }

  // Match sample_input's key-bit order when two directions arrive in
  // one poll. A later edge disambiguates a simultaneous opening pair.
  _sampleWheel(edge) {
    const ring = this.ring, now = this.inputTick;
    const dirs = ['D', 'A', 'W', 'S'].filter(k => edge.has(k)).map(k => DIR[k]);
    if (!dirs.length) return;
    if (ring.length && now - ring.at(-1).t > 45) ring.length = 0;
    const last = ring.at(-1);
    if (dirs.length > 1) {
      if (dirs.length > 2 || (dirs[0] ^ dirs[1]) === 2) { ring.length = 0; return; }
      if (last && (last.d === dirs[1] || (last.d ^ dirs[0]) === 2)) dirs.reverse();
    } else if (last && (last.d ^ dirs[0]) === 2 && last.t === ring.at(-2)?.t) {
      const prev = ring.at(-2);
      [prev.d, last.d] = [last.d, prev.d];
    }
    for (const d of dirs) {
      if (d === ring.at(-1)?.d) continue;
      ring.push({ d, t: now });
      if (ring.length > 4) ring.shift();
    }
  }

  _circleDone() {
    const R = this.ring;
    if (R.length < 4) return false;
    const [k0, k1, k2, k3] = R;
    const adj = ((k1.d - k0.d) & 3) === 1 || ((k1.d - k0.d) & 3) === 3;
    return (k0.d ^ k2.d) === 2 && (k1.d ^ k3.d) === 2 && adj && k3.t - k0.t <= 45 && this.inputTick - k3.t <= 24;
  }

  _pump(edge, dt) {
    const a = edge.has('A'), w = edge.has('W');
    if (this.driftTimer) {
      this.driftTimer = countdown(this.driftTimer, dt);
      if (!this.driftTimer) this._endDrift();
    } else if (this.inputTick - this.pumpTick > 29) this._endDrift();
    if (a === w) return;
    const k = a ? 'A' : 'W';
    if (this.pumpKey === k) {
      if (this.driftTimer) return;
      this.pumpCount = 0;
    }
    this.pumpKey = k; this.pumpTick = this.inputTick;
    if (++this.pumpCount < 3) return;
    if (this.pumpCount === 3) {
      this.queuedAttack = this.attack = ATK.DRIFT;
      this.p.pose = POSE.DRIFT; this.driftHot = true;
    }
    this.driftTimer = 0.65; this.driftDir = a ? 1 : -1;
  }
  _endDrift() {
    this.pumpKey = null; this.pumpCount = 0; this.pumpTick = -99;
    this.driftHot = false; this.driftDir = 0; this.driftTimer = 0;
    if (this.attack !== ATK.DRIFT) return;
    this.attack = ATK.NONE; this.p.pose = POSE.RUN;
    if (this.queuedAttack === ATK.DRIFT) this.queuedAttack = ATK.NONE;
  }

  _launch(pose, dir, dt) {
    const p = this.p;
    if (this.attack === ATK.DRIFT) this._endDrift();
    // Like physics.asm actions, every launch consumes the ground attack.
    this.attack = ATK.NONE; this.dashSpeed = 0; this.lastDTick = -99; this.chargeT = 0; p.spinYaw = 0;
    this.coast = 0;
    p.vr = Math.min(p.vr, 0);
    this.pumpCount = 0;
    p.pose = pose; p.vy = JUMP_V[pose]; p.h = mul(p.vy, dt);
    if (pose === POSE.SIDE) { p.vr = 1.65 * dir; p.sideSpin = 20 * dir; }
    // The jump poses and trick IDs share their ABI values.
    if (this.mode !== 'tutorial') this._award(pose);
    if (pose === POSE.AXEL) {
      this.cut('axel', 0.46);
      if (!this.boss) this.emit('sting');
      this._emitAt(worldPoint(p.a, p.r, this.tilt), 0x04fff261, 24);
    }
    this.emit('squeak', { soft: true });
  }

  _land() {
    const p = this.p;
    p.h = 0; p.vy = 0; p.pose = POSE.RUN;
  }

  _shockwave(counter = false) {
    const [x, y, z] = this.playerPos();
    this.shock = { x, y, z, r: f(counter ? .35 : .525), t: .36, counter };
    this.emit('shock');
  }

  _award(id) {
    if (!id) return;
    if (!this.hist.length) this.comboTimer = COMBO_TIME;
    else if (!this.hist.includes(id)) this._comboUp();
    this.hist.push(id); if (this.hist.length > 3) this.hist.shift();
    // Native scoring applies the new variety multiplier to this action.
    this.trickPts = TRICK_PTS[id] * (id === TRICK.CHARGE ? 1 : this.combo);
    this.score += this.trickPts;
    this.trick = id; this.trickTimer = 1.2;
  }

  get trickText() { return TRICK_TEXT[this.trick].replace(/\+\d+$/, '+' + this.trickPts); }

  playerPos() {
    const p = this.p;
    if (this.fail?.over) return [0, 0, f(-5.30)];
    return this.fail ? this.fail.pos.slice() : worldPoint(p.a, p.r, this.tilt, p.h);
  }
  surfaceY() {
    if (this.fail?.over) return 0;
    return this.fail ? surfaceBelow(this.fail.pos, this.tilt) : worldPoint(this.p.a, this.p.r, this.tilt)[1];
  }

  // ---------------- failure / ragdoll ----------------
  _bindFailure(stuck) {
    const p = this.p, origin = worldPoint(p.a, p.r, this.tilt, stuck ? 0 : p.h);
    this._endRun();
    Object.assign(p, { running: false, roll: 0, stability: 0, strideRate: 0, pitch: 1.28, squash: .71 });
    const c = cos(p.a), s = sin(p.a), tilt = f(TILT) + this.wobble;
    const ct = f(Math.cos(tilt)), st = f(Math.sin(tilt));
    const nodes = REST.map(([out, forward, up, inv, , clearance]) => {
      const z = sub(mul(out, s), mul(forward, c));
      const pos = [
        add(origin[0], add(mul(out, c), mul(forward, s))),
        add(origin[1], add(.135, add(mul(z, st), mul(up, ct)))),
        add(origin[2], sub(mul(z, ct), mul(up, st))),
      ];
      contact(pos, clearance, this.tilt);
      return { pos, prev: pos.slice(), vel: [0, 0, 0], inv, clearance };
    });
    const root = nodes[0], speed = mul(this.omega, p.r);
    root.vel = [-mul(s, speed), mul(mul(c, speed), st), mul(mul(c, speed), ct)];
    this.fail = { kind: stuck ? 'spinout' : 'eject', t: 0, nodes, pos: root.pos, vel: root.vel,
      rot: [p.pitch, p.yaw, p.roll], spin: [0, 0, 0], a: p.a, r: p.r, phase: sub(p.a, this.saucerAngle),
      stick: stuck ? 1.8 : 0, landed: false, over: false };
    p.h = Math.max(0, sub(root.pos[1], this.surfaceY()));
  }

  _failureShake() {
    const pulse = this.fail.kind === 'spinout' ? f(.11) : mul(.072, Math.max(0, sub(1, this.fail.t)));
    this.shake = Math.max(this.shake, pulse);
  }
  _failSpinout() {
    this.omega = Math.max(this.omega, 4.55);
    this._bindFailure(true);
    this.setCaption('TOO FAST!! SPINOUT!!', 1.8);
    this.slow(0.30, 0.15);
    this.emit('spinout');
    if (this.omega >= mul(OMEGA_MAX, 1.32)) this._release(false);
    this._failureShake();
  }
  _failEject(reason = 'rim') {
    if (reason !== 'ko') {
      this.p.yaw = sub(Math.PI, this.p.a);
      this.emit('spinout');
    }
    this._bindFailure(false);
    this._release(true, reason);
    this._failureShake();
  }

  // Rim exits and KOs kick outward from the actual takeoff height. Only
  // a slip first sticks to the dish and then launches along its tangent.
  _release(outwardKick, reason = 'rim') {
    const F = this.fail, s = sin(this.p.a), c = cos(this.p.a);
    const speed = Math.max(8.5, mul(this.omega, F.r)), z = mul(c, speed);
    const tilt = f(TILT) + this.wobble;
    const impulse = outwardKick ?
      [sub(mul(8.5, c), mul(3.2, s)), 8.2, add(mul(8.5, s), mul(3.2, c))] :
      [-mul(s, speed), Math.max(4.75, add(mul(z, Math.sin(tilt)), 4.75)), mul(z, Math.cos(tilt))];
    F.kind = 'eject'; F.t = F.stick = 0; F.nodes[0].inv = .42;
    F.spin[2] = .147 * 60;
    for (const { pos, prev, vel } of F.nodes) {
      vel[0] = add(impulse[0], mul(sub(pos[1], F.pos[1]), 6.2));
      vel[1] = sub(impulse[1], mul(sub(pos[0], F.pos[0]), 6.2));
      vel[2] = impulse[2];
      for (let k = 0; k < 3; k++) prev[k] = sub(pos[k], mul(vel[k], 1 / 60));
    }
    if (reason === 'ko') this.setCaption('KO!! HAMSTER PILEUP!!', 4.5);
    else { this.caption = null; this.captionT = 0; }
    this.slow(reason === 'ko' ? 0.28 : 0.32, 0.19);
    this.emit('eject');
  }

  _floorContacts() {
    const F = this.fail, root = F.nodes[0];
    let lowest = 0;
    for (const node of F.nodes) lowest = Math.min(lowest, node.pos[1]);
    if (lowest >= 0) return;
    if (!F.landed) {
      F.landed = true; F.spin[2] = 0;
      this.flash = 1; this.captionT = .42;
      this.emit('splat');
    }
    // A hard landing transmits the first paw's impulse to all eight
    // nodes. Softer residual contacts rebound and settle individually.
    const dy = sub(F.pos[1], root.prev[1]), hard = dy <= f(-.038);
    for (const { pos, prev } of F.nodes) {
      if (!hard && pos[1] >= 0) continue;
      const impact = hard ? dy : sub(pos[1], prev[1]);
      pos[1] = hard ? sub(pos[1], lowest) : 0;
      if (!hard && prev[1] < 0) continue;
      for (const k of [0, 2]) prev[k] = add(pos[k], mul(sub(prev[k], pos[k]), .55));
      prev[1] = impact < f(-.012) ? add(pos[1], mul(impact, .32)) : 0;
    }
  }

  _stepFail(dt) {
    const F = this.fail, { pos, nodes } = F, prev = nodes[0].prev, stuck = F.kind === 'spinout', p = this.p;
    if (!stuck) this.omega = mul(this.omega, .987);
    this._spin(dt);
    const radius2 = () => add(sq(pos[0]), sq(pos[2]));
    if (stuck) {
      F.a = p.a = orbit(this.saucerAngle, F.phase);
      p.yaw = sub(Math.PI, p.a); p.roll = this.saucerAngle;
      const anchor = worldPoint(p.a, F.r, this.tilt, .135);
      const offset = anchor.map((val, k) => add(sub(val, pos[k]), mul(sub(prev[k], pos[k]), .77)));
      offset[1] = sub(offset[1], .002725);
      const w2 = sq(mul(this.omega, dt)), vertical = mul(w2, Math.tan(f(TILT) + this.wobble));
      for (let k = 0; k < 3; k++) { prev[k] = pos[k]; pos[k] = anchor[k]; }
      for (let i = 1; i < nodes.length; i++) {
        const { pos: P, prev: Q } = nodes[i];
        for (let k = 0; k < 3; k++) {
          const inertia = mul(sub(P[k], Q[k]), .77);
          const push = k === 1 ? mul(P[2], vertical) : mul(P[k], w2);
          Q[k] = P[k]; P[k] = add(P[k], add(add(inertia, offset[k]), push));
        }
      }
    } else {
      // Uniform drag past the rim keeps the joints from stretching.
      let drag = 1;
      if (radius2() >= sq(SAUCER_R)) {
        const d = Math.sqrt(add(sq(sub(pos[0], prev[0])), sq(sub(pos[2], prev[2]))));
        drag = div(1, add(1, mul(.71, d)));
      }
      for (const { pos: P, prev: Q } of nodes) {
        for (let k = 0; k < 3; k++) {
          const d = sub(P[k], Q[k]);
          Q[k] = P[k]; P[k] = add(P[k], k === 1 ? sub(mul(d, .99), .002725) : mul(d, drag));
        }
      }
      if (!F.landed) p.roll = add(p.roll, .147);
    }
    for (let pass = 0; pass < 4; pass++) {
      constrain(nodes);
      if (stuck || radius2() <= sq(add(SAUCER_R, .35))) {
        for (let i = stuck ? 1 : 0; i < nodes.length; i++) contact(nodes[i].pos, nodes[i].clearance, this.tilt);
      }
      if (!stuck) this._floorContacts();
    }
    for (const n of nodes) for (let k = 0; k < 3; k++) n.vel[k] = mul(sub(n.pos[k], n.prev[k]), 60);
    if (stuck) {
      if (!(this.tick & 3)) {
        this._emitAt(nodes[1].pos, 0x04fff25a, 2);
        this._emitAt(pos, 0x01dba76b, 4);
      }
      F.stick = countdown(F.stick, dt);
      if (!F.stick || this.omega >= mul(OMEGA_MAX, 1.32)) this._release(false);
    } else if (F.t >= 1.75 && pos[1] <= f(.26) && nodes.every(n => n.vel.every(v => Math.abs(v) <= f(.28)))) {
      F.over = true;
    }
    F.rot[1] = p.yaw; F.rot[2] = p.roll;
    // The game-over camera uses the final seat, leaving all eight settled
    // nodes intact for replay and inspection.
    if (F.over) Object.assign(p, { yaw: f(Math.PI), pitch: 0, roll: 0, h: 0, pose: POSE.TITLE, squash: 1 });
    else p.h = Math.max(0, sub(pos[1], this.surfaceY()));
  }

  // ---------------- seeds ----------------
  // A live rival can pay only on a terminal fall. The player cannot
  // pick up a rising kernel, so the first one starts at the impact.
  _dropSeeds(v, smash = false) {
    if (this.mode !== 'stage' || this.fail) return;
    const spaced = !v.form || v.form === FORM_STAGGER;
    const bonus = smash || (this.stage !== 7 && (v.ai >= 12 || (spaced && v.hp > 0)));
    let prior = -1;
    for (let n = 0; n < (bonus ? 2 : 1); n++) {
      if (this.seeds.length === 16) {
        const landed = this.seeds.findLastIndex(s => s.state === 1);
        this.seeds.splice(landed >= 0 ? landed : +(prior === 0), 1);
      }
      let r = f(clamp(v.r, 1.10, 3.05)), a = f(v.a), step = div(.60, r);
      for (let i = 0; i < 22; i++, a = sub(a, step)) {
        // Each seed can block at most one of the 18 fallback sites.
        if (i === 4) { a = f(v.a); r = f(3.05); step = f(.34906585); }
        if (this.seeds.every(s => gap2(a, r, s.a, s.r) >= f(.2025))) break;
      }
      const seed = { state: 2, a: orbit(a, 0), r, h: add(v.h, .18), vy: f(2.85) };
      insertSlot(this.seeds, seed);
      prior = seed.slot;
    }
  }
  _seedsStep(dt) {
    const p = this.p;
    let picked = false;
    for (const s of this.seeds) {
      // Keep the launch readable at high RPM. Spin up only on descent.
      const speed = s.state === 2 ? mul(this.omega, clamp(mul(s.vy, -.375), 0, 1)) : this.omega;
      const angle = add(s.a, mul(speed, dt));
      if (s.state === 2) {
        s.r = add(s.r, mul(sub(CRUISE_RADIUS, s.r), .022));
        s.vy = sub(s.vy, 0.1635); s.h = add(s.h, mul(s.vy, dt));
        if (s.h <= f(0.18)) { s.vy = 0; s.state = 1; }
      }
      if (s.state === 1) s.h = f(f(0.18) + f(0.048) * Math.sin(5.5 * f(this.survive) + angle));
      s.a = orbit(angle, 0);
      if (!picked && s.vy <= 0 && add(this._trackGap(s.a, s.r, speed, dt), sq(sub(add(p.h, 0.18), s.h))) <= f(0.28)) {
        s.state = 0; picked = true;
        this.runSeeds++; this.score += 50 * this.combo;
        this.emit('seed');
        this._emitAt(rivalPosition(s, this.tilt), 0x04ffdf4a, 8);
      }
    }
    this.seeds = this.seeds.filter(s => s.state !== 0);
  }

  _laps(dt) {
    this.lapAccum = add(this.lapAccum, mul(this.omega, dt));
    if (this.lapAccum >= f(TAU)) {
      do {
        this.lapAccum = sub(this.lapAccum, TAU); this.laps++; this.score += 50;
      } while (this.lapAccum >= f(TAU));
      this.setCaption('LAP COMPLETE!!', 0.9);
    }
  }

  // ---------------- rivals ----------------
  _nextWave() {
    if (this.waveDelay && --this.waveDelay) return;
    // All three slots were available on the first beat. No other cue can
    // take one in the meantime, even if the survival clock skips a tick.
    if (this.staggerLeft) {
      const member = 3 - this.staggerLeft;
      this.waveDelay = --this.staggerLeft ? STAGGER_TICKS : GROUP_GAP_TICKS - 2 * STAGGER_TICKS;
      return { form: FORM_STAGGER, count: 1, member };
    }
    const cue = WAVES[this.stage][this.waveCursor];
    const tick = Math.round(this.survive * 60);
    if (!cue || tick < cue[0] || tick > 1650) return;
    const form = cue[1], size = RANKS[form]?.length ?? 1;
    let live = 0, free = 0;
    for (const v of this.rivals) {
      if (v.state === 1 || v.state === 2) live++;
      if (!v.state && v.next <= this.survive) free++;
    }
    if (live + size > MAX_LIVE || free < size) return;
    this.waveCursor++;
    this.staggerLeft = form === FORM_STAGGER ? 2 : 0;
    this.waveDelay = this.staggerLeft ? STAGGER_TICKS : form ? GROUP_GAP_TICKS : SOLO_GAP_TICKS;
    return { form, count: this.staggerLeft ? 1 : size, member: 0 };
  }

  _spawnRival(v, form = FORM_SOLO, member = 0) {
    bindEnemy(v, v.ai);
    const bits = trackRandom(this.tick, Math.imul(v.i, 0x85ebca6b), this.rivalSeed);
    const spec = ENEMIES[v.ai], spread = mul(bits & 255, 0.8 / 255);
    Object.assign(v, {
      state: 1, t: 0, r: ENTRY_RADIUS, h: 1.45, vy: div(sub(add(1.35, 1.45), 2 * f(1.45)), ENTRY_TIME),
      speed: 0, stride: 0, gap: 0, flight: null, tumbleTilt: null,
      a: PASSING.has(v.ai) || chaser(v.ai) ? orbit(this.p.a, add(.65, mul(spread, .5))) : add(1.15, spread),
      lane: add(MIN_TRACK, mul((bits >>> 8) & 255, 0.010)),
      form, formTick: 0, pose: POSE.RUN, jumpTick: 0,
      spin: 0, meleeT: 0, hand: 0, invuln: 0, lastWave: null, middleLost: false,
      fireCd: spec.fire ? mul(add(spec.fire, .99), this.stage === 7 ? FINALE_SCALE : 1) : spec.melee || 0,
      shotsLeft: 0, shotCd: 0,
    });
    if (spec.cannon) {
      v.a = orbit(this.p.a, Math.PI);
      v.r = v.lane = TANK_LANE;
      v.tankTarget = this.playerPos();
    } else if (this.stage >= 4 && (v.ai === 13 || v.ai === 14)) {
      v.lane = f([1.15, 2.44][v.ai-13]);
    } else if (form) {
      const [angle, lane] = RANKS[form][member];
      v.lane = f(this.stage === 7 && form === FORM_VERTICAL ? CRUISE_RADIUS : lane);
      if (form !== FORM_STAGGER || v.ai <= 4 || v.ai === 8) v.a = orbit(this.p.a, angle);
    }
    this.emit('rivalHop');
  }

  // Semi-implicit gravity, with the same 22 m/s² as the player's jump.
  // The board pushes off every 60 ticks, the acrobat turns once in 38 airborne steps.
  _hopRival(v, dt) {
    const acrobat = v.ai === 9;
    if (v.pose !== POSE.JUMP) {
      if (++v.jumpTick < (acrobat ? 41 : 25)) return false;
      v.pose = POSE.JUMP;
      v.jumpTick = 0;
      v.vy = acrobat ? 7.10 : 6.75;
    }
    v.vy = sub(v.vy, GRAV / 60);
    v.h = add(v.h, mul(v.vy, dt));
    if (v.h > 0) {
      if (acrobat) v.spin = add(v.spin, TAU / 38);
      return false;
    }
    v.pose = POSE.RUN;
    v.spin = v.h = v.vy = 0;
    return true;
  }

  _rivalLandingDust(v) {
    const P = rivalPosition(v, this.tilt);
    for (const paw of [-1, 1]) {
      const slot = this.fxSlots.indexOf(0);
      if (slot < 0) break;
      this.fxSlots[slot] = 1;
      const [x,y,z] = worldPoint(add(v.a, div(.14, v.r)), add(v.r, paw * .15), this.tilt, .09);
      this.dust.push({ slot, paw, kind: 5, c: paw < 0 ? [238,221,194] : [245,234,214],
        x, y, z, vx: mul(sub(x, P[0]), 7), vz: mul(sub(z, P[2]), 7),
        vy: paw < 0 ? .68 : .88, life: paw < 0 ? .34 : .37 });
    }
  }

  _followRival(v, dt) {
    // Forward is decreasing angle. Measure the shortest signed error about
    // the trailing point at tick start, then feed forward the player's turn.
    const step = this.p.angleStep ?? 0;
    const rpm = Math.min(1, div(Math.abs(this.omega), OMEGA_MAX));
    const trail = add(FOLLOW_GAP[v.ai - 12], mul(.12, rpm));
    const error = shortArc(sub(add(sub(v.a, this.p.a), step), trail));
    const limit = add(2.4, mul(2.4, rpm));
    const aim = clamp(sub(div(step, dt), mul(4, error)), -limit, limit);
    return add(v.speed, clamp(mul(.32, sub(aim, v.speed)), -f(.24), f(.24)));
  }

  // rivals.asm running reads the previous attack state before advancing its
  // clocks. The pattern clock is shared survival time, independent of stamina.
  _runRival(v, dt) {
    const spec = ENEMIES[v.ai], t = add(this.survive, mul(v.i, 1.618034));
    if (!spec.train && !(v.lane >= f(MIN_TRACK))) v.lane = v.r;
    const wall = !spec.cannon && v.form === FORM_WALL;
    const grouped = !spec.cannon && v.form && v.form !== FORM_STAGGER;
    const rank = wall || (grouped && v.formTick < HOLD_TICKS);
    if (grouped && !wall && v.formTick < HOLD_TICKS + RELEASE_TICKS) v.formTick++;
    // Fade lane offsets in after the first pass. A slalom could otherwise
    // jump nearly half a metre sideways on the first independent step.
    const weave = grouped ? clamp(div(v.formTick - HOLD_TICKS, RELEASE_TICKS), 0, 1) : 1;
    let speed = 1, landed = false;
    switch (v.ai) {
      case 0:
        speed = add(1, mul(0.08, sin(mul(t, 1.3))));
        break;
      case 1:
        if (v.fireCd <= f(0.55) || v.shotsLeft) speed = 0.18;
        break;
      case 2:
        speed = throttle(t, 2.6, 0.6, 1.05);
        break;
      case 3:
        v.r = add(v.lane, mul(weave, mul(0.16, sin(mul(t, 3.4)))));
        if (v.meleeT) speed = 1.85;
        break;
      case 4:
        if (v.meleeT || v.fireCd <= f(0.30)) speed = 0.12;
        break;
      case 5: case 9:
        if (!wall) landed = this._hopRival(v, dt);
        if (v.ai === 5) speed = add(1, mul(.28, sub(1, v.h)));
        break;
      case 6:
        v.spin = orbit(v.spin, 14 / 60);
        speed = throttle(t, 2.2, 0.55, 0.85);
        break;
      case 7: {
        const phase = mul(t, 0.8) % 1;
        v.r = add(v.lane, mul(weave, mul(0.48, 2 * Math.abs(sub(2 * phase, 1)) - 1)));
        break;
      }
      case 8:
        if (!rank) v.r = add(v.r, mul(0.01, sub(1.2, v.r)));
        speed = add(0.55, mul(0.45, Math.abs(sin(mul(t, 2.2)))));
        break;
      case 10:
        v.r = add(v.lane, mul(weave, mul(0.30, sin(mul(t, 2.6)))));
        speed = add(1, mul(0.16, sin(mul(t, 1.3))));
        break;
      case 11:
        if (!rank) v.r = add(v.r, mul(0.01, sub(3.4, v.r)));
        speed = throttle(t, 3, 0.7, 0.55);
        break;
      case 12:
        v.r = add(v.r, clamp(sub(this.p.r, v.r), -0.0092, 0.0092));
        break;
      case 16: break; // fixed-speed convoy
    }
    if ([3, 7, 8, 10, 11, 12].includes(v.ai)) v.r = clamp(v.r, MIN_TRACK, RIVAL_RIM);
    if (spec.cannon && !this.fail) {
      // Feed through the player's signed angular velocity. Correct only
      // the phase error left at tick start, including across the 0/2π seam.
      const step = this.p.angleStep ?? 0;
      const error = shortArc(add(sub(v.a, orbit(this.p.a, Math.PI)), step));
      v.r = TANK_LANE;
      speed = sub(div(step, dt), mul(12, error));
    } else if (rank) speed = f(wall ? (this.stage === 7 ? 2.75 : 1.65) : 1.55);
    else if (chaser(v.ai) && !this.fail) speed = this._followRival(v, dt);
    else if (PASSING.has(v.ai)) {
      const step = this.p.angleStep ?? 0;
      const gap = shortArc(add(sub(v.a, this.p.a), step));
      speed = mul(spec.speed, speed);
      if (!this.fail) {
        // Positive gaps trail the player. Only RPM reverses a pass.
        const delta = sub(this.omega, 8.901179185);
        const gain = add(.78, mul(.30, Math.abs(speed)));
        let relative = mul(div(delta, add(Math.abs(delta), 2.617993878)), gain);
        if (mul(gap, relative) > 0) relative = mul(relative, clamp(sub(2.5, Math.abs(gap)), 0, 1));
        const target = add(div(step, dt), relative);
        speed = add(v.speed, clamp(sub(target, v.speed), -f(.24), f(.24)));
      }
    } else speed = mul(spec.speed, speed);
    v.speed = speed;
    const stride = add(0.28, mul(0.39, Math.abs(v.speed)));
    v.stride = orbit(v.stride, spec.noScore ? stride * 0.5 : stride);
    v.meleeT = Math.max(0, sub(v.meleeT, dt));
    const period = spec.fire || spec.melee;
    let trigger = false;
    if (period && !this.fail) {
      // Retain sub-tick remainders for both the attack and the burst.
      v.fireCd = sub(v.fireCd, dt);
      if (v.fireCd <= 1e-5) {
        v.fireCd = add(v.fireCd, period);
        if (spec.melee) {
          v.meleeT = spec.duration;
          if (v.ai === 3) v.hand ^= 1; // sign bit of RE_AUX selects the right glove
        } else {
          v.shotsLeft = spec.burst || 1;
          v.shotCd = 0;
        }
      } else if (v.shotsLeft) v.shotCd = sub(v.shotCd, dt);
      if (v.shotsLeft && v.shotCd <= 1e-5) {
        v.shotsLeft--;
        v.shotCd = add(v.shotCd, spec.interval || 0);
        trigger = true;
      }
    }
    v.a = orbit(v.a, mul(v.speed, dt));
    if (landed) this._rivalLandingDust(v);
    // A trigger samples the post-orbit pose. Only burning flashes follow it.
    const flash = this.muzzles[v.i];
    if (trigger) this._fireEnemy(v);
    else {
      if (spec.cannon) v.tankTarget = this.playerPos();
      if (flash && flash.tick <= TANK_BURN && flash.type === v.ai) Object.assign(flash, gunPose(v, this.tilt));
    }
  }

  _fireEnemy(v) {
    const type = v.ai;
    if (type === 15) v.tankTarget = this.playerPos();
    const { world, dir, port, vel } = gunPose(v, this.tilt, true);
    this.muzzles[v.i] = { type, world, dir, tick: 1 };
    if (this.enemyProjs.length < 16) insertSlot(this.enemyProjs,
      type === 15 ? cannonRound(v, world, this.tilt, this.surfaceY()) : laneRound(v, world, this.tilt));
    // A saturated round pool still emits brass. Variation uses no gameplay RNG.
    let slot = 0;
    while (this.cases[slot]) slot++;
    if (slot >= 32) return;
    const n = ((this.tick + v.shotsLeft + v.i * 4) * 7) & 15;
    const gain = add(.84, mul(n, .024));
    this.cases[slot] = { type, world: port, vel: vel.map(d => mul(d, gain)), phase: mul(n, .41887902), tick: 1, bounce: 0 };
  }

  _stepCases(dt) {
    for (let i = 0; i < this.cases.length; i++) {
      const c = this.cases[i];
      if (!c) continue;
      if (++c.tick > 84 || (c.bounce && c.tick - c.bounce > 13)) {
        this.cases[i] = null;
        continue;
      }
      const { world, vel } = c;
      vel[1] = sub(vel[1], .23);
      for (let k = 0; k < 3; k++) world[k] = add(world[k], mul(vel[k], dt));
      const y = surfaceBelow(world, this.tilt, null, true, true);
      if (y <= 0 || sub(world[1],y) > f(.205)) continue;
      const pitch = add(c.phase,mul(caseSpinTime(c),.331));
      const extent = add(mul(.052,Math.abs(cos(pitch))),mul(.108,Math.abs(sin(pitch))));
      const floor = add(y, c.type === 15 ? mul(extent,1.64) : extent);
      if (world[1] > floor) continue;
      world[1] = floor;
      if (c.bounce) {
        if (vel[1] <= 0) this.cases[i] = null;
        continue;
      }
      c.bounce = c.tick;
      vel[0] = mul(vel[0], .63); vel[1] = mul(vel[1], -.31); vel[2] = mul(vel[2], .63);
    }
  }

  _enemyProjectiles(dt) {
    const p = this.p, wave = this.shock;
    let keep = 0;
    for (let i = 0; i < this.enemyProjs.length; i++) {
      const q = this.enemyProjs[i];
      const cannon = q.kind === 'cannon';
      // Unfired shells placed by polar position have no world velocity.
      const chord = cannon && (q.vx || q.vz);
      q.age = (q.age ?? 0) + 1;
      if (!q.age) { // first draw at the launch point, before collision
        this.enemyProjs[keep++] = q;
        continue;
      }
      q.ttl = sub(q.ttl, dt);
      if (q.ttl <= 1e-5) continue;
      const previous = q.world ?? worldPoint(q.a, q.r, this.tilt, q.h);
      if (chord) {
        q.world = [add(previous[0], mul(q.vx, dt)), 0, add(previous[2], mul(q.vz, dt))];
        const floor = cannonSurface(q, this.tilt);
        if (floor <= 0) continue;
        // Raise only Y over the hub and the far lip. Keep the launch
        // line independent of any previous height correction.
        const support = q.r < .65 ? surfaceBelow(q.world, this.tilt, null, true, true) : floor;
        q.world[1] = Math.max(add(support,.20), add(q.startY, mul(mul(q.age, dt), q.vy)));
        q.h = sub(q.world[1], floor);
      } else {
        if (q.r <= 0 || q.r > f(SAUCER_R)) continue;
        if (!cannon) {
          q.a = orbit(q.a, mul(q.av, dt));
          q.h = Math.max(f(.12), add(q.h, mul(q.vy, dt)));
        }
        q.world = worldPoint(q.a, q.r, this.tilt, q.h);
      }
      q.dir = q.world.map((x, k) => sub(x, previous[k]));
      if (this.fail) {
        this.enemyProjs[keep++] = q;
        continue;
      }
      const P = q.world;
      const shattered = wave && add(sq(sub(P[0], wave.x)), sq(sub(P[2], wave.z))) <= sq(wave.r);
      const player = chord && this.playerPos();
      const d2 = chord ? cannonGap(q, player, p.prevWorld ?? player, dt) :
        add(this._trackGap(q.a, q.r, q.av, dt), sq(sub(sub(q.h, p.h), 0.20)));
      const intercept = extendedAttack(this.attack), base2 = f(cannon ? .09 : .0676);
      const reach2 = intercept ? mul(base2, sq(ATTACK_REACH)) :
        q.age < 18 || this.bonkCd > 0 ? base2 : mul(base2, .5041);
      if (shattered || d2 <= reach2) {
        if (shattered || intercept) this._emitAt(P, 0x03ffbe42, 7);
        else if (q.age >= 18 && !this.bonkCd && !this.fail) {
          this._bonk(null, P);
          if (this.fail) {
            // A fatal contact exits rivals_step before advancing any later slots.
            this.enemyProjs.copyWithin(keep, i + 1);
            this.enemyProjs.length -= i + 1 - keep;
            return;
          }
        }
        continue;
      }
      this.enemyProjs[keep++] = q;
    }
    this.enemyProjs.length = keep;
  }

  _rivals(dt, omegaMax = OMEGA_MAX) {
    if (this.boss) return;
    const lab = this.mode === 'tutorial';
    if (lab && (this.tutStep < LESSON.DODGE || this.tutStep > LESSON.TIRED || this.tutFocus || this.tutFall)) return;
    this._stepCases(dt);
    const wave = !lab && !this.fail && this._nextWave();
    const fraction = Math.min(div(Math.abs(this.omega), Math.max(omegaMax, 1)), 1);
    const drain = mul(dt, add(0.65, mul(1.85, fraction)));
    for (const v of this.rivals) {
      const flash = this.muzzles[v.i];
      if (flash && ++flash.tick > (flash.type === 15 ? SMOKE_END : FLASH_BURN)) this.muzzles[v.i] = null;
      if (v.state === 0) {
        if (!wave || !wave.count || v.next > this.survive) continue;
        const unlocked = this.stage === 0 && this.survive < 16 ? 2 :
          this.stage >= 1 && this.stage <= 3 && this.survive < 10 ? 3 : this.roster.length;
        // Wrap only on demand so a newly unlocked entry can be next.
        if (this.rosterCursor >= unlocked) this.rosterCursor = 0;
        v.ai = this.roster[this.rosterCursor++];
        this._spawnRival(v, wave.form, wave.member++);
        wave.count--;
      } else if (v.state === 3) {
        v.t = countdown(v.t, dt);
        if (!v.t) {
          // retire emits at the last R_WORLD, before this frame's reprojection.
          this._emitAt(rivalPosition(v, v.tumbleTilt ?? this.tilt), 0x04fff6df, 9);
          v.state = 0; v.t = v.h = v.vy = 0; v.next = 0;
          continue;
        }
        v.speed = mul(v.speed, 0.955); v.spin = add(v.spin, 0.31);
        if (v.flight) this._rivalFlight(v, dt);
        else {
          v.r = Math.min(RIVAL_RIM, add(v.r, 0.018));
          v.vy = sub(v.vy, 0.1635); v.h = Math.max(0, add(v.h, mul(v.vy, dt)));
          v.a = orbit(v.a, mul(v.speed, dt));
          v.tumbleTilt = this.tilt;
        }
        continue;
      } else {
        v.invuln = countdown(v.invuln, dt);
        if (v.state === 1) v.t = add(v.t, dt);
        else if (!lab) v.t = add(v.t, drain);
        else if (this.tutStep === LESSON.TIRED) {
          const effort = clamp(div(sub(this.omega, 6.70206433), 2.19911486), 0, 1);
          v.t = add(v.t, mul(dt, v.sweat ? 2 : mul(3.2, effort)));
          this.tutProg = Math.min(1, div(v.t, ENEMIES[v.ai].stamina));
        }
      }

      if (v.state === 1) {
        if (v.ai === 15) {
          v.a = orbit(this.p.a, Math.PI);
          v.speed = div(this.p.angleStep ?? 0, dt);
          v.tankTarget = this.playerPos();
        }
        if (v.t < sub(ENTRY_TIME, 1e-5)) {
          const u = div(v.t, ENTRY_TIME), arc = add(1.45, mul(1.35, u));
          v.r = v.ai === 15 || (v.form && v.form !== FORM_STAGGER) ? v.lane : add(ENTRY_RADIUS, mul(sub(v.lane, ENTRY_RADIUS), u));
          v.h = mul(arc, sub(1, u));
          v.vy = div(sub(add(1.35, 1.45), 2 * arc), ENTRY_TIME);
          continue;
        }
        v.state = 2; v.t = v.h = v.vy = v.gap = 0; v.r = v.lane;
      } else {
        const spec = ENEMIES[v.ai], budget = mul(spec.stamina, !lab && this.stage === 7 ? FINALE_SCALE : 1);
        const wasSweating = v.sweat;
        v.sweat = v.t >= mul(budget, 0.90) && v.t < budget;
        v.flags = spec.flags | (v.sweat ? RFLAG.SWEAT : 0);
        if (lab && v.sweat && !wasSweating) this._focus(90);
        if (v.t >= budget) {
          this._knock(v, 2.9, 2.8);
          this._dropSeeds(v);
          continue;
        }
        this._runRival(v, dt);
      }

      if (this.fail || v.invuln) continue;
      const cars = rivalCars(v);
      if (!this.shock) v.lastWave = null;
      if (this.shock && !v.lastWave) {
        for (const car of cars) {
          const P = rivalPosition(car, this.tilt);
          const dx = sub(P[0], this.shock.x), dz = sub(P[2], this.shock.z);
          const d2 = add(sq(dx), sq(dz));
          if (d2 > sq(this.shock.r)) continue;
          v.lastWave = this.shock;
          if (this._detachCar(v)) break;
          this._knockOut(v, 0);
          const scale = d2 <= 0.00001 ? 0 : div(8.5, Math.sqrt(d2));
          v.flight = { P, vx: scale ? mul(dx, scale) : 8.5, vz: scale ? mul(dz, scale) : 0 };
          this._rivalFlight(v, dt);
          this._smashFeedback(v);
          break;
        }
      }
      if (v.state === 2) this._rivalContact(v, dt, cars);
      if (this.fail) return;
    }
    this._enemyProjectiles(dt);
  }

  // Shockwave launches move in world space. Invert trackPoint for the
  // shadow and floor test, including flight across the edge of the dish.
  _rivalFlight(v, dt) {
    const f = v.flight, P = f.P;
    f.vx = mul(f.vx, 0.955); f.vz = mul(f.vz, 0.955); v.vy = sub(v.vy, 0.1635);
    P[0] = add(P[0], mul(f.vx, dt)); P[2] = add(P[2], mul(f.vz, dt));
    const y = surfaceBelow(P, this.tilt, f);
    P[1] = Math.max(y, add(P[1], mul(v.vy, dt)));
    v.h = sub(P[1], y);
  }

  // Closest point of the relative sweep during this tick, as in track_gap.
  _trackGap(a, radius, speed, dt) {
    const p = this.p;
    let da = sub(a, p.a), r = p.r;
    if (p.prevR) {
      da = shortArc(da);
      const step = p.angleStep ?? shortArc(sub(p.a, p.prevA));
      const va = sub(mul(speed, dt), step), dr = sub(r, p.prevR);
      const arc = mul(mul(r, radius), va);
      const dot = add(mul(arc, da), mul(sub(r, radius), dr)), den = add(mul(arc, va), sq(dr));
      if (dot > 0 && den >= f(0.00001)) {
        const fraction = Math.min(div(dot, den), 1);
        da = sub(da, mul(fraction, va)); r = sub(r, mul(fraction, dr));
      }
    }
    return gap2(da, r, 0, radius);
  }

  _attacking() { return this.attack !== ATK.NONE; }
  _rivalContact(v, dt = 1 / 60, cars = rivalCars(v)) {
    if (v.invuln || v.state !== 2) return;
    const p = this.p, spec = ENEMIES[v.ai];
    const trail = this.attack === ATK.DRIFT && this.driftHot && this.driftPoint
      ? worldPoint(...this.driftPoint, this.tilt) : null;
    let d2 = Infinity, closest = v;
    for (const car of cars) {
      if (trail) {
        const P = rivalPosition(car, this.tilt);
        const d = add(sq(sub(P[0], trail[0])), sq(sub(P[1], trail[1])));
        if (add(d, sq(sub(P[2], trail[2]))) <= f(0.2116)) {
          this._smash(v); return;
        }
      }
      const gap = this._trackGap(car.a, v.r, v.speed, dt);
      if (gap < d2) { d2 = gap; closest = car; }
    }
    const c = mul(0.202, add(1, v.scale)), band = sq(add(c, 0.23));
    if (!this._attacking()) {
      // Only the rider can be stomped. Keep the current trick through the bounce.
      if (this.mode === 'stage' && !this.fail && !this.boss &&
          p.pose >= POSE.JUMP && p.pose <= POSE.SIDE && p.vy < 0 && p.vy < v.vy && d2 <= sq(c)) {
        const above = sub(sub(p.h, v.h), STOMP_TOP[v.ai]);
        if (above >= f(-.32) && above <= f(.05)) {
          p.vy = f(5.6);
          this.bonkCd = Math.max(this.bonkCd, f(.20));
          this.lastKo = 0; // The first stomp also advances the combo.
          this._smash(v, closest);
          if (!spec.noScore) {
            this.score += 200;
            this.setCaption('STOMP! +200', .88);
          }
          return;
        }
      }
      if (this.bonkCd > 0) { v.gap = -1; return; }
    }
    // The extended hit volume follows the glove/blade on the forward tangent.
    if (v.meleeT > 0) d2 = Math.min(d2, this._trackGap(sub(v.a, div(spec.reach, v.r)), v.r, v.speed, dt));
    d2 = add(d2, sq(sub(v.h, p.h)));
    // Only the live dash and spin extend contact. The near-miss band stays fixed.
    const reach = this.mode === 'tutorial' ? c : extendedAttack(this.attack) ? mul(c, ATTACK_REACH) :
      this._attacking() ? c : v.form === FORM_WALL ? f(.47) : mul(c, .73);
    if (d2 <= sq(reach)) {
      if (this.mode === 'tutorial') {
        if (this.tutFocus) return;
        this.bonkCd = .8; this.flash = .30; this.shake = .18; this.hits++;
        p.vr = Math.min(f(1.35), mul(4, sub(SAUCER_R, p.r)));
        if (this.tutStep === LESSON.DODGE) {
          this.tutEvade = false;
          this.tutProg = Math.max(0, sub(this.tutProg, .2));
        }
        this.emit('bump');
        return;
      }
      if (this._attacking()) this._smash(v);
      else {
        // The entire train tumbles from the car that made contact.
        v.a = closest.a;
        this._bonk(v);
      }
      return;
    }
    if (this._attacking()) v.gap = -1;
    if (v.gap < 0 && d2 <= add(band, 0.10)) return;
    if (v.gap > 0 && v.gap <= band && d2 > v.gap) {
      v.gap = -1;
      if (this.mode === 'tutorial') return;
      this.nearMisses++; this.score += 100;
      this._comboUp();
      this.setCaption('CLOSE CALL!! +100', 0.88);
      this.emit('nearmiss');
      this._emitAt(this.playerPos(), 0x03ffda38, 10);
    } else v.gap = d2;
  }
  _comboUp() {
    if (this.combo < 3) { this.combo++; this.comboPop = 1; }
    this.comboTimer = COMBO_TIME;
  }
  _knock(v, speed, vy) {
    v.pose = POSE.RUN;
    v.state = 3; v.t = 1.2; v.speed = speed; v.vy = vy; v.spin = 0.31;
    v.tumbleTilt = this.tilt;
  }
  _knockOut(v, speed = 5.6) {
    v.hp = 0;
    this._knock(v, speed, 5.25);
  }
  _detachCar(v, struck) {
    if (v.hp <= 1) return false;
    const cars = rivalCars(v), lost = struck ?? cars.at(-1);
    const point = rivalPosition(lost, this.tilt);
    v.middleLost = v.hp === 3 && lost.a === cars[1].a;
    if (lost === v) v.a = orbit(v.a, div(1.15, v.r));
    v.hp--;
    v.invuln = f(.35); v.gap = -1;
    this._smashFeedback(v, point);
    return true;
  }
  _smash(v, struck) {
    if (v.invuln || this._detachCar(v, struck)) return;
    this._knockOut(v);
    this._smashFeedback(v);
  }
  _smashFeedback(v, point = rivalPosition(v, this.tilt)) {
    const spec = ENEMIES[v.ai];
    if (spec.noScore || spec.train || this.lastKo <= 1) this._comboUp();
    this.comboTimer = COMBO_TIME; this.lastKo = 0;
    this.setCaption('RIVAL SMASHED!!', 0.88);
    if (!v.hp) this._dropSeeds(v, true);
    this._strike(point, 0x0740dfff);
    this._emitAt(point, spec.train || this.attack === ATK.DRIFT ? 0x03ff4810 : 0x04ffed48, 16);
    this.emit('bump');
  }
  _bonk(v, point = v ? rivalPosition(v, this.tilt) : this.playerPos()) {
    const p = this.p;
    this.bonkCd = BONK_SECONDS; this.flash = 0.65; this.shake = 0.45; this.hits++; this.combo = 1; this.hist = []; this.comboTimer = 0;
    this.comboPop = 0; this.lastKo = 2;
    this.score = Math.max(0, this.score - 2500);
    if (this.runSeeds > 0) this.runSeeds--;
    p.vr = Math.min(f(2.15), mul(4, sub(SAUCER_R, p.r)));
    p.stability = f(p.stability) <= f(.55) ? 0 : sub(p.stability, .30);
    this.omega = Math.max(2.2, mul(this.omega, .70));
    if (v) { this._knockOut(v); this._dropSeeds(v); }
    this._strike(point, p.stability ? 0x06ff6a22 : 0x08ff3479);
    this._emitAt(this.playerPos(), 0x03ff9146, 12);
    this._emitAt(this.playerPos(), 0x04ffed48, 8);
    if (v) this._emitAt(point, 0x04fff6df, 9);
    this.emit('bump');
    if (p.stability <= 0) { this._failEject('ko'); return; }
    this.setCaption('BONK! -2500', 0.65);
  }

  // ---------------- particles (dust, sparks, confetti) ----------------
  _rollDust(dt) {
    const speed = add(this.omega, this.dashSpeed);
    if (speed <= 0) return;
    this.rollDustT = countdown(this.rollDustT, dt);
    if (this.rollDustT) return;
    this.rollDustT = sub(0.125, mul(0.055, Math.min(1, div(speed, OMEGA_MAX))));
    const slot = this.fxSlots.indexOf(0);
    if (slot < 0) return;
    this.fxSlots[slot] = 1;
    // paw_dust: alternate rear paws, then drift along the local chord.
    const p = this.p, paw = this.rollPaw, origin = this.playerPos();
    const [x, y, z] = worldPoint(add(p.a, div(0.49, p.r)), add(p.r, 0.115 * paw), this.tilt, .09);
    this.dust.push({ slot, paw, kind: 5, c: paw < 0 ? [238,221,194] : [245,234,214],
      x, y, z, vx: mul(sub(x, origin[0]), 5.1), vz: mul(sub(z, origin[2]), 5.1),
      vy: paw < 0 ? 0.68 : 0.88, life: paw < 0 ? 0.34 : 0.37 });
    this.rollPaw = -paw;
  }

  _strike(point, color, boss = false) {
    const slot = this.fxSlots.indexOf(0);
    if (slot < 0) return;
    this.fxSlots[slot] = 1;
    const origin = this.playerPos(), kind = color >>> 24;
    const half = point.map((v, i) => boss ? 0 : sub(v, origin[i]) / 2);
    const [x, y, z] = kind === 7 ? point : point.map((v, i) => sub(v, half[i]));
    this.particles.push({ slot, kind, x, y: boss ? y : add(y, 0.46), z, vx: half[0], vy: 0.90, vz: half[2],
      life: 0.20, max: 0.20, c: [color >>> 16 & 255, color >>> 8 & 255, color & 255] });
    if (boss) this._emitAt(point, 0x03ffae41, 9);
  }

  _emitAt([x, y, z], color, count) {
    const kind = color >>> 24, c = [color >>> 16 & 255, color >>> 8 & 255, color & 255];
    let bits = trackRandom(this.tick, color, this.rivalSeed);
    y = add(y, kind & 1 ? 0.045 : 0.29);
    for (let slot = 0; count && slot < this.fxSlots.length; slot++) {
      bits = (Math.imul(bits, 1664525) + 1013904223) | 0;
      if (this.fxSlots[slot]) continue;
      this.fxSlots[slot] = 1;
      const life = add(0.29, mul(bits >>> 24, 0.0016));
      this.particles.push({ slot, x, y, z, kind, c, life, max: life, vx: ((bits & 255) - 128) / 64,
        vy: add(1.24, mul(bits >>> 8 & 255, 0.009)), vz: ((bits >>> 16 & 255) - 128) / 64 });
      count--;
    }
  }
  burst(x, y, z, n, colors, speed = 3, life = 1.2) {
    for (let i = 0; i < n; i++) {
      const slot = this.fxSlots.indexOf(0);
      if (slot < 0) break;
      this.fxSlots[slot] = 1;
      const a = this.rng.f() * TAU, up = this.rng.range(0.5, 1.4);
      this.particles.push({ slot, x, y, z, vx: Math.cos(a) * speed * this.rng.f(), vy: up * speed, vz: Math.sin(a) * speed * this.rng.f(), life, max: life, c: colors[i % colors.length] });
    }
  }

  _stepFx(dt) {
    for (const pool of [this.dust, this.particles]) {
      let keep = 0;
      for (const q of pool) {
        q.life = sub(q.life, dt);
        if (q.life > 0) {
          q.vy = sub(q.vy, q.paw ? 0.04 : 0.1635);
          q.x = add(q.x, mul(q.vx, dt)); q.y = add(q.y, mul(q.vy, dt)); q.z = add(q.z, mul(q.vz, dt));
        }
        if (q.life > 0 && q.y > 0) pool[keep++] = q;
        else this.fxSlots[q.slot] = 0;
      }
      pool.length = keep;
    }
  }

  // ---------------- LAB-01: four protected controls, three live lessons ----------------
  _tutorial(inp, dt) {
    const grounded = !this.p.h, { held, edge } = inp;
    switch (this.tutStep) {
      case 0: if (grounded && held.has('D') && !held.has('A')) this.tutProg = add(this.tutProg, 1 / 90); break;
      case 1:
        if (held.has('W') === held.has('S')) return;
        this.tutSeenW ||= held.has('W'); this.tutSeenS ||= held.has('S');
        this.tutProg = this.tutSeenW && this.tutSeenS ? 1 : add(this.tutProg, 1 / 90);
        break;
      case 2: if (grounded && held.has('A')) this.tutProg = add(this.tutProg, dt); break;
      case 3: if (grounded && edge.has('SPACE')) this.tutProg = 1; break;
      case LESSON.COMPLETE:
        this.tutDone = edge.has('SPACE') ? 2.2 : (Math.round(this.tutDone * 60) + 1) / 60;
        return;
      default: return;
    }
    if (this.tutProg >= 1 - 1e-5) {
      this.tutStep++;
      this.tutProg = 0;
    }
  }

  _focus(ticks) {
    this.tutFocus = ticks;
    this.shake = this.flash = 0;
    this.emit('sting');
  }

  _leaveRim() {
    this.tutFall = 54;
    Object.assign(this.p, { vy: f(1.65), pose: POSE.JUMP, running: false });
    this.flash = .32;
    this.emit('spinout');
    if (this.tutStep === LESSON.RIM) {
      this.tutDanger = true; this.tutControl = false; this.tutProg = .5;
    }
  }

  _tutorialFall(dt) {
    const p = this.p;
    if (--this.tutFall) {
      p.r = add(p.r, .014); p.vy = sub(p.vy, .1635); p.h = add(p.h, mul(p.vy, dt));
      this._pose(dt);
      p.roll = add(p.roll, mul(54 - this.tutFall, .108));
    } else {
      Object.assign(p, { r: f(2.2), a: f(HOME), vr: 0, vy: 0, h: 0, panic: 0,
        pose: POSE.RUN, angleStep: 0, strideRate: 4 });
      this.omega = f(3.14); this.shake = 0;
      this.emit('squeak'); this._pose(dt);
    }
  }

  _practice({ held, edge }, dt) {
    const p = this.p;
    if (f(p.r) > f(SAUCER_R)) return this._leaveRim();
    if (this.tutStep === LESSON.RIM) {
      if (!this.tutDanger) {
        if (this.omega < f(13.08996939) || p.r < f(3.65)) {
          this.tutProg = .5 * Math.min(1, div(this.omega, 13.08996939));
          return;
        }
        this.tutDanger = true; this.emit('bump');
      }
      this.tutControl ||= held.has('A') || (held.has('W') && !held.has('S'));
      const safe = this.tutControl && p.r <= f(2.95) && this.omega <= f(OMEGA100);
      this.tutProg = safe ? add(this.tutProg, .5 / 66) : .5;
      if (this.tutProg < 1 - 1e-5) return;
      this.tutStep = LESSON.DODGE; this.tutProg = 0; this.tutDanger = this.tutControl = false;
      const lane = Math.max(f(1.2), p.r);
      this.rivals[0] = Object.assign(rivalSlot(Infinity, 0), { state: 2, a: f(3.66), r: lane, lane });
      this._focus(84);
      return;
    }
    const hits = this.hits;
    this._rivals(dt);
    if (this.tutStep === LESSON.DODGE) {
      if (this.hits !== hits) return;
      this.tutEvade ||= held.has('W') !== held.has('S') || edge.has('SPACE');
      if (!this.tutEvade || this.bonkCd) return;
      this.tutProg = add(this.tutProg, 1 / 216);
      if (this.tutProg < 1 - 1e-5) return;
      this.tutStep = LESSON.TIRED; this.tutProg = 0; this.tutEvade = false;
      this.emit('nearmiss');
    } else if (!this.rivals[0].state) {
      this.tutStep = LESSON.COMPLETE; this.tutProg = 1; this.tutDone = 0;
      this.emit('fanfare');
    }
  }

  // ---------------- Lord Cheekpuff ----------------
  _bossInit() {
    return { phase: 0, timer: 0, fight: 0, beat: 0, counters: 0, hp: 3, wave: 1,
      throwCd: BOSS_WAVES[1].first, laughT: 0, open: false, stun: 0, throwT: 0,
      pattern: 0, dodges: 0, yaw: Math.PI, x: 0, y: 2.56, z: 0, lean: 0, chuckle: 0, cast: 0, bank: 0, orbs: [], claw: null, result: null, exitT: 0 };
  }
  bossLaugh() { this.boss.laughT = 31; this.emit('laugh'); }
  _bossAct() {
    const B = this.boss;
    const beat = B.laughT ? 30 - --B.laughT : 30;
    B.chuckle = beat < 27 ? [0.35, 0.94, 1, 0.76, 0.51, 0.24, 0.065, 0, 0][beat % 9] : 0;
    B.lean = add(mul(B.chuckle, 0.128), mul(B.cast, -0.142));
  }
  _bossStep(dt) {
    const B = this.boss;
    if (B.phase === 0) {
      const t = ++B.timer;
      B.yaw = mul(Math.PI, sub(1, ease(div(t - 21, 79))));
      if (t === 98) this.bossLaugh();
      const e = ease(div(t - 132, 36)), bob = f(f(.069) * Math.sin(f(.061) * t));
      B.z = mul(2.48, e); B.x = 0;
      B.y = add(add(2.56, mul(.675, e)), mul(sub(1, e), bob));
      if (t === 168) { B.phase = 1; B.timer = B.fight = 0; }
      else this._bossAct();
      return;
    }
    if (B.result === 'win') {
      if (B.timer < 99) {
        B.exitT = ++B.timer;
        B.yaw = add(B.yaw, mul(B.exitT, 0.0035)); B.bank = mul(B.exitT, 0.013);
        B.x = add(B.x, 0.019);
        if (B.exitBlend) {
          const old = B.exitBlend;
          B.exitBlend = ease(div(SPIN_RETURN-B.exitT, SPIN_RETURN));
          B.z = mul(2.48, sub(1, B.exitBlend));
          B.y = add(B.y, mul(1.36, sub(sq(old), sq(B.exitBlend))));
        }
        B.y = add(B.y, mul(B.exitT, .0026));
      }
      this._jog(dt);
      return;
    }

    const t = B.timer;
    const sway = Math.sin(f(0.019) * t);
    B.x = f(f(1.13) * sway); B.bank = f(f(0.025) * sway);
    B.z = f(f(2.48) + f(0.22) * Math.sin(f(0.038) * t));
    B.y = f(f(2.56) + f(0.675) + f(0.069) * Math.sin(f(0.061) * t));
    B.y = add(B.y, add(mul(1.30, Math.max(0, sub(B.z,2.48))), mul(.10, sq(B.x))));
    B.yaw = clamp(mul(0.24, sub(B.x, this.playerPos()[0])), f(-.53), f(.53));
    if (B.stun) { B.bank = f(f(0.21) * Math.sin(f(0.236) * B.stun)); B.stun--; }
    if (!B.stun) {
      B.beat = B.beat % BOSS_WAVES[B.wave].loop + 1;
      if (B.beat === 1 && B.wave > 1) this.bossLaugh();
    }

    B.cast = 0;
    if (!B.stun) {
      if (B.throwT) B.cast = div(--B.throwT, 14);
      if (B.throwCd) B.throwCd--;
      if (!B.throwCd) {
        B.cast = 1;
        this._bossThrow(BOSS_WAVES[B.wave]);
      } else if (B.throwCd <= 22) B.cast = sub(1, div(B.throwCd, 22));
      B.cast = ease(B.cast);
    }
    this._bossAct();
    this._bossOrbs(dt);
    this._bossClaws(dt);
    if (B.claw?.kind === CLAW_CENTER_SPIN) {
      const k = B.claw.blend, rest = sub(1, k);
      B.chuckle = 0;
      // Lead with the horizontal glide, then settle. Reverse this path on a parry.
      B.x = mul(B.x, rest); B.z = mul(B.z, rest); B.bank = mul(B.bank, rest);
      B.y = add(B.y, mul(sub(SPIN_SEAT, B.y), sq(k)));
      B.yaw = sub(mul(B.yaw, rest), mul(shortArc(B.claw.angle), k));
    }
    if (!B.hp) this._bossEnd();
    else this._recover();
  }

  _bossThrow(W) {
    const B = this.boss, p = this.p;
    if (B.orbs.length === 8) return;
    const row = BOSS_PATTERN[B.pattern++ % 8];
    const c = cos(B.yaw), s = sin(B.yaw);
    const hx = -0.72, hy = 0.85, hz = -0.82;
    const from = [add(B.x, add(mul(c, hx), mul(s, hz))), add(B.y, hy), add(B.z, sub(mul(c, hz), mul(s, hx)))];
    // _bossOrbs runs in this same step. The release frame is age zero.
    insertSlot(B.orbs, { active: true, phase: 0, a: orbit(p.a, -row[2]), r: row[0], av: mul(row[1], W.speed),
      age: -1, ttl: W.retire - B.beat, from, pos: from.slice(), pass: false });
    const next = B.beat < W.second ? W.second : W.third && B.beat < W.third ? W.third : W.loop + W.first;
    B.throwCd = next - B.beat;
    B.throwT = 14;
    this.emit('throw');
  }
  orbTarget(o) { return worldPoint(o.a, o.r, this.tilt, 0.235); }
  _bossOrbs(dt) {
    const B = this.boss, p = this.p;
    for (const o of B.orbs) {
      if (++o.age >= o.ttl) { o.active = false; continue; }
      if (o.phase) o.a = orbit(o.a, mul(o.av, dt)); // independent of the dish
      const T = this.orbTarget(o);
      if (o.age < 54 && !o.phase) {
        const t = o.u = div(o.age, 54);
        o.pos = T.map((v, i) => add(o.from[i], mul(sub(v, o.from[i]), t)));
        o.pos[1] = add(o.pos[1], mul(4.8, mul(t, sub(1, t))));
        o.h = sub(o.pos[1], surfaceBelow(o.pos, this.tilt));
        continue;
      }
      o.pos = T; o.h = 0.235; o.u = 1;
      if (!o.phase) { o.phase = 1; o.pass = true; this.emit('orbLand'); }
      const g = this._trackGap(o.a, o.r, o.av, dt);
      if (g >= f(0.36)) o.pass = false;
      if (g <= f(0.1764) && !o.pass) {
        if (f(p.h) >= f(0.34)) {
          o.pass = true;
          this._bossDodge();
        } else if (g <= f(0.099225)) {
          o.pass = true;
          if (this.bonkCd > 0) continue;
          o.active = false;
          this._bossBonk(o.pos);
        }
      }
    }
    B.orbs = B.orbs.filter(o => o.active);
  }
  _bossBonk(point) {
    this.score = Math.max(0, this.score - 2000); this.comboTimer = this.comboPop = 0;
    this.hits++; this.combo = 1; this.hist = [];
    this.p.vr = Math.min(f(2.15), mul(4, sub(SAUCER_R, this.p.r)));
    this.bonkCd = BONK_SECONDS; this.flash = 0.65; this.shake = 0.42;
    this.setCaption('BONK! -2000', 0.72); this.emit('bump');
    this._strike(point, 0x06ff6a22, true);
  }
  _bossDodge() {
    this.boss.dodges++; this.nearMisses++; this.score += 500;
    this.setCaption('CLOSE CALL! +500', .72); this.emit('nearmiss');
  }
  _bossClaws(dt = 1 / 60) {
    const B = this.boss, W = BOSS_WAVES[B.wave], p = this.p;
    let c = B.claw;
    if (!c) {
      if (B.stun) return;
      const kind = B.beat === W.single ? CLAW_SLAM : B.beat === W.multi ? CLAW_MULTI_SLAM :
        W.span && B.beat === 1 ? CLAW_CENTER_SPIN : 0;
      if (!kind) return;
      const spin = kind === CLAW_CENTER_SPIN, multi = kind === CLAW_MULTI_SLAM;
      c = B.claw = {
        kind, side: spin ? 3 : multi ? 2 : 1, strike: multi ? 1 : 0,
        radius: spin ? 4 : multi ? 0 : clamp(f(p.r), f(.95), f(3.8)),
        angle: f(p.a), base: spin ? add(p.a, W.lead) : 0,
        age: 0, warn: spin ? SPIN_WARN : SLAM_WARN, active: spin ? W.span + 1 : SLAM_ACTIVE,
        hit: false, retract: 0, hands: [], from: null,
      };
    } else {
      c.age++;
      if (c.phase !== 3 && c.strike && c.strike < 3 && c.age === MULTI_BEAT) {
        c.from = c.hands[0];
        c.age = 0; c.hit = false; c.strike++;
        c.radius = c.strike === 2 ? CRUISE_RADIUS : clamp(f(p.r), f(.95), f(3.8));
        c.angle = f(p.a);
      }
    }
    const spin = c.kind === CLAW_CENTER_SPIN, t = c.age - c.warn;
    if (c.phase === 3 || t >= c.active + (spin ? 0 : CLAW_WEAK_TICKS)) {
      B.open = false;
      const duration = spin ? SPIN_RETURN : 18;
      if (c.retract === duration) { B.claw = null; return; }
      c.phase = 3;
      c.blend = ease(div(duration - c.retract++, duration));
      if (spin) {
        this._spinHands(c, 0);
        return;
      }
      const hand = c.hands[0];
      hand[1] = add(hand[1], .055);
      hand[3] = Math.min(1, add(hand[3], .055));
      return;
    }
    if (spin) {
      c.angle = add(c.base, mul(Math.max(0, t), W.step));
      while (c.angle < 0) c.angle = add(c.angle, TAU);
      while (c.angle >= f(TAU)) c.angle = sub(c.angle, TAU);
    }
    c.phase = t < 0 ? 1 : t < c.active ? 2 : 4;
    c.blend = 1;
    const open = t < 0 ? sub(1, sq(Math.max(0, add(1, div(t, 8))))) : 0;
    if (spin) {
      const opposite = this._spinHands(c, open);
      if (t < 0) { c.blend = ease(div(c.age, SPIN_REACH)); return; }
      const radius = Math.min(f(p.r), 4), speed = mul(W.step, 60);
      const right = this._trackGap(c.angle, radius, speed, dt);
      const left = this._trackGap(opposite, radius, speed, dt);
      const gap = Math.min(left, right);
      if (this.bossShockCheck(gap, [0, SPIN_SEAT, 0])) return;
      // The two 0.75 m release zones cannot overlap outside the inner stop.
      if (gap >= f(.5625)) c.hit = false;
      if (c.hit || gap > f(.1225)) return;
      c.hit = true;
      if (f(p.h) >= f(.42)) this._bossDodge();
      else if (!this.bonkCd) this._bossBonk(worldPoint(left < right ? opposite : c.angle, radius, this.tilt, .28));
      return;
    }
    c.target = worldPoint(c.angle, c.radius, this.tilt);
    const hand = c.hands[0] = [...c.target, 0];
    hand[1] = add(hand[1], .28);
    if (t < 0) {
      const reach = ease(div(c.age, 16));
      hand[3] = open;
      hand[1] = add(hand[1], mul(2.2, hand[3]));
      if (c.from) {
        for (let i = 0; i < 4; i++) hand[i] = add(c.from[i], mul(sub(hand[i], c.from[i]), reach));
      } else c.blend = reach;
      return;
    }

    const gap = this._trackGap(c.angle, c.radius, 0, dt);
    B.open = c.phase === 4;
    if ((!c.strike || c.strike === 3) && this.bossShockCheck(gap, hand)) return;
    if (B.open) return;
    if (!c.hit && !this.bonkCd && add(gap, sq(p.h)) <= f(.1089)) {
      c.hit = true;
      this._bossBonk(hand.slice(0, 3));
    } else if (!t && !c.hit) {
      this.shake = Math.max(this.shake, .16);
      this.emit('bump');
      this._strike(hand.slice(0, 3), 0x06ffae41, true);
    }
  }
  _spinHands(c, open) {
    // Index zero stays the primary grip (+X), including the shared target.
    const opposite = orbit(c.angle, Math.PI);
    c.target = worldPoint(c.angle, c.radius, this.tilt);
    c.hands[0] = [...c.target, open];
    c.hands[0][1] = add(c.target[1], .28);
    c.hands[1] = [...worldPoint(opposite, c.radius, this.tilt, .28), open];
    return opposite;
  }
  bossShockCheck(gap, target) {
    const B = this.boss, c = B?.claw, p = this.p;
    if (!c || !B.hp || B.stun || B.result || (c.phase !== 2 && c.phase !== 4)) return false;
    let powered = this.attack === ATK.DASH && (this.ownedSkills & SKILL.DASH) && gap <= f(.81);
    if (!powered && (this.ownedSkills & SKILL.SPIN_CHARGE)) {
      if (!this.shock && this.attack === ATK.CHARGE) this._shockwave(true);
      const s = this.shock;
      if (s) powered = add(sq(sub(s.x, target[0])), sq(sub(s.z, target[2]))) <= sq(add(s.r, .61));
    }
    if (!powered) {
      const stomp = p.pose !== POSE.AXEL && p.h > 0 && f(p.h) <= f(.70) && p.vy < 0;
      const ram = !p.h && f(this.omega) >= f(OMEGA100);
      if (!B.open || gap > f(.49) || !(stomp || ram)) return false;
    } else B.counters++;
    c.phase = 3;
    B.open = false; B.stun = 105; B.throwT = B.laughT = B.beat = 0;
    if (--B.hp) {
      B.phase = 2; B.wave++;
      B.throwCd = BOSS_WAVES[B.wave].first;
    }
    this.score += powered ? 6000 : 3000;
    this.setCaption('HIT!', .85); this.shake = .42; this.emit('bossHit');
    this._strike(target.slice(0, 3), 0x08ffc046, true);
    return true;
  }
  _bossDisarm() {
    const B = this.boss;
    B.open = false;
    B.stun = B.cast = B.throwT = B.throwCd = B.laughT = 0;
    B.orbs.length = 0;
    B.claw = this.shock = null;
  }
  _bossTimeout() {
    this._bossDisarm();
    this._endRun();
    this.boss.result = 'timeout';
    this.fail = { kind: 'timeout', over: true, t: 0 };
    Object.assign(this.p, { h: 0, pitch: 0, roll: 0, pose: POSE.TITLE, squash: 1 });
    this.flash = this.shake = 0;
    this.emit('fail');
  }
  _bossEnd() {
    const B = this.boss;
    if (B.hp || B.result) return;
    B.exitBlend = B.claw?.kind === CLAW_CENTER_SPIN ? 1 : 0;
    this._bossDisarm();
    B.result = 'win'; B.phase = 3; B.timer = 0;
    this.score += 9000 + (B.counters ? 35000 : 0);
    this._finish();
    this.emit('fanfare');
  }
}

export function rankFor(score, hits) {
  if (score >= 26000 && hits === 0) return 'S';
  if (score >= 17500 && hits <= 1) return 'A';
  if (score >= 6500 && hits <= 4) return 'B';
  return 'C';
}
