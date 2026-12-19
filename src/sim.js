// 60 Hz saucer simulation: port of physics.asm, rivals.asm, the seed/lap/score rules in
// gameplay.asm and the Lord Cheekpuff boss. Pure logic, no DOM, so Node tests can drive it.
// All angles are in the world frame: the disc spins underneath (saucer += w*dt).

export const OMEGA100 = 10.4719755, OMEGA_MAX = 20.943951, OMEGA50 = 5.23598775;
export const TILT = 0.28, SAUCER_R = 4.2, TAU = Math.PI * 2, HOME = Math.PI * 1.5;
export const BOWL_CUP_COEFF = 0.060, CUP_SLOPE = 2 * BOWL_CUP_COEFF, CRUISE_RADIUS = 2.25;
const ENTRY_RADIUS = 4.65, ENTRY_TIME = 1.15, MIN_TRACK = 1.05, RIVAL_RIM = 3.85;
export const POSE = { RUN: 0, JUMP: 1, FRONT: 2, BACK: 3, AXEL: 4, SIDE: 5, DASH: 6, DRIFT: 7, ROLL: 8, TITLE: 9, CHARGE: 10 };
export const ATK = { NONE: 0, DASH: 1, DRIFT: 2, ROLL: 3, CHARGE: 4 };
// Bit order is shared with engine_abi.inc and the eight shop rows.
export const SKILL = { DASH: 1, ROLL: 2, BACKFLIP: 4, BARREL_ROLL: 8, FRONTFLIP: 16, DRIFT: 32, SPIN_CHARGE: 64, AXEL: 128 };
export const SKILL_MASK = 0xff;
export const TRICK = { NONE: 0, JUMP: 1, FRONT: 2, BACK: 3, AXEL: 4, SIDE: 5, DASH: 6, DRIFT: 7, ROLL: 8, CHARGE: 9 };
export const TRICK_PTS = [0, 50, 250, 220, 600, 200, 150, 180, 160, 120];
export const TRICK_TEXT = ['', 'FLYING SQUIRREL +50', 'FRONT FLIP +250', 'BACK FLIP +220', 'TRIPLE AXEL!! +600',
  'BARREL ROLL +200', 'HYPER DASH +150', 'HOT DRIFT +180', 'FORWARD ROLL +160', 'SPIN CHARGE!! +120'];
const JUMP_V = { [POSE.JUMP]: 7.4, [POSE.FRONT]: 8.6, [POSE.BACK]: 8.4, [POSE.AXEL]: 9.4, [POSE.SIDE]: 6.8 };
const GRAV = 22, COMBO_TIME = 3.2;
const LAND_SECS = 0.15, ROLL_SECS = 0.575, ROLY_SPIN = 2 * TAU / ROLL_SECS;
const countdown = (t, dt) => t - dt > 0.00001 ? t - dt : 0;
const DIR = { W: 0, D: 1, S: 2, A: 3 };

// Absolute HPAK slots. Negative relative speed closes on the player from behind.
// Facing is independent of that speed because the dish rotates under both runners.
export const ENEMIES = Object.freeze([
  ['QUAD_RUNNER',    3, 1.00,  0.82],
  ['QUAD_TURRET',    4, 1.02,  0.74, { fire: 1.70 }],
  ['BIPED_RUNNER',   5, 1.00,  0.95, { biped: true }],
  ['BOXER',         32, 1.02,  0.88, { biped: true, melee: 0.75, reach: 0.32 }],
  ['CLEAVER',       33, 1.04,  0.80, { biped: true, melee: 1.15, reach: 0.42 }],
  ['KICKBOARD',     34, 1.02,  1.15, { biped: true }],
  ['WHEELIE_SPIN',  35, 1.02,  0.92, { biped: true }],
  ['ESCOOTER',      36, 1.04, -1.55, { biped: true }],
  ['CANE_ELDER',    37, 0.98,  0.42, { noScore: true }],
  ['HANDSTAND',     38, 1.00,  0.86, { handstand: true }],
  ['SCOOTER',       40, 1.10, -1.25],
  ['MOTORCYCLE',    41, 1.14,  2.15, { reverse: true }],
  ['MINICAR_PISTOL',42, 1.12,  0.96, { fire: 1.45 }],
  ['KEICAR_SMG',    43, 1.18,  0.84, { fire: 2.30, burst: 3, interval: 0.14 }],
  ['TRUCK_MG',      44, 1.24,  0.70, { fire: 2.60, burst: 5, interval: 0.11 }],
  ['TANK_CANNON',   45, 1.30,  0.56, { reverse: true, fire: 2.40, cannon: true }],
  ['TRAIN_3CAR',    46, 1.14,  0.76, { train: true, hp: 3 }],
].map(([name, skin, scale, speed, flags], ai) => Object.freeze({
  name, skin, scale, speed, prop: ai < 10 ? 22 + ai : 54 + ai - 10, ...flags,
})));
const ENTRY_TIMES = [2.8, 7.8, 13.5, 20.5, 28.5, 36];
// stage_rosters in rivals.asm, in entry order. Six slots run concurrently.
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
  const { skin, scale, prop, hp = 1 } = ENEMIES[ai];
  return Object.assign(v, { ai, skin, scale, prop, hp });
}

// Car spacing is measured along the lane. Render, swept contacts and waves
// all sample these same positions, including across the 0/2pi seam.
export function rivalCars(v) {
  if (!ENEMIES[v.ai].train || v.state === 3) return [v];
  const cars = [v];
  for (let i = 1; i < v.hp; i++) cars.push({ ...v, a: wrap2Pi(v.a + i * 1.15 / v.r) });
  return cars;
}

// Like track_random, this stream is independent of seed pickups and FX.
function rivalEntry(tick, slot, variant) {
  let n = (Math.imul(tick, 0x9e3779b9) + 0x68bc21eb) ^ Math.imul(slot, 0x85ebca6b) ^ Math.imul(variant, 0x1b873593);
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  return n ^ (n >>> 15);
}
// Boss orb score rows: radius, angular velocity (rad/s, independent of the saucer), lead (rad).
export const BOSS_PATTERN = [[2.30, 1.63, 1.46], [3.40, -1.94, -1.67], [1.20, 2.08, 1.83], [2.30, -1.72, -1.52],
  [3.40, 2.26, 1.96], [1.20, -1.85, -1.73], [2.30, 2.19, 2.06], [3.40, -1.59, -1.43]];
const BOSS_WAVES = [null, { every: 126, ttl: 378, speed: 1.0 }, { every: 94, ttl: 345, speed: 1.23 }, { every: 69, ttl: 345, speed: 1.48 }];

export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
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
export function rivalPosition(v, tilt) {
  if (v.flight) return v.flight.P;
  const P = trackPoint(v.a, v.r, tilt);
  P[1] += v.h;
  return P;
}
/** Radial push of the spinning bowl (motion in physics.asm). */
export function outward(w) {
  const x = w / OMEGA100;
  return x < 1 ? 0.42 * x * x + 64.5 * Math.max(x - 0.8, 0) ** 2 : 3.22 + 2.58 * (x - 1);
}
export const gap2 = (a1, r1, a2, r2) => r1 * r1 + r2 * r2 - 2 * r1 * r2 * Math.cos(a1 - a2);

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
    this.rng = new Rng(opts.seed ?? 12345);
    this.rivalSeed = opts.seed ?? 0;
    this.stage = STAGE_ROSTERS[opts.stage] ? opts.stage : 0;
    this.roster = STAGE_ROSTERS[this.stage];
    this.events = [];                 // {type, ...} consumed by the game each tick
    this.reset();
  }

  emit(type, data = {}) { this.events.push({ type, ...data }); }

  reset() {
    this.tick = 0; this.time = 0;
    this.inputTick = 0; this.queuedJump = null; this.queuedAttack = ATK.NONE;
    this.saucerAngle = 0; this.omega = 2.2; this.wobble = 0;
    this.p = {
      a: HOME, r: CRUISE_RADIUS, vr: 0, h: 0, vy: 0, pose: POSE.RUN, yaw: Math.PI - HOME, pitch: 0, roll: 0,
      stride: 0, strideRate: 0, stability: 1, panic: 0, squash: 1, spinYaw: 0, sideSpin: 0,
      offTimer: 0, running: false, airPitch: 0, airRoll: 0, airYaw: 0,
    };
    this.attack = ATK.NONE; this.dashSpeed = 0; this.coast = 0; this.lastDTick = -99;
    this.rollTimer = 0; this.landWindow = 0; this.prelandD = 0;
    this.rollDustT = 0; this.rollPaw = -1;
    this.driftTimer = 0; this.driftDir = 0; this.driftHot = false; this.pumpKey = null; this.pumpTick = -99; this.pumpCount = 0;
    this.chargeT = 0; this.ring = []; this.lastATick = -99;
    this.wsTap = 0; this.wsHold = 0; this.wsDir = 0;
    this.score = 0; this.combo = 1; this.comboTimer = 0; this.comboPop = 0; this.hist = [];
    this.trick = 0; this.trickPts = 0; this.trickTimer = 0; this.laps = 0; this.lapAccum = 0; this.survive = 0;
    this.hits = 0; this.bonkCd = 0; this.flash = 0; this.shake = 0; this.lastKo = 2; this.nearMisses = 0;
    this.runSeeds = 0; this.seeds = []; this.seedLane = 0; this.seedDue = 0;
    this.shock = null;                // {x,y,z,r,t}
    this.enemyProjs = [];
    this.rosterCursor = 0;
    this.rivals = ENTRY_TIMES.map((next, i) => bindEnemy({
      i, state: 0, next, a: 0, r: 0, lane: 0, h: 0, vy: 0, t: 0, speed: 0, spin: 0, stride: 0, gap: 0,
    }, 0));
    this.caption = null; this.captionT = 0;
    this.slowmo = 1; this.slowT = 0; this.slowCd = 0;
    this.fail = null;                 // {kind:'spinout'|'eject', t, pos, vel, rot, spin}
    this.ghosts = []; this.dust = []; this.particles = [];
    this.cine = null;
    this.tutStep = 0; this.tutProg = 0; this.tutDone = 0; this.tutSeenW = false; this.tutSeenS = false;
    this.boss = this.mode === 'boss' ? this._bossInit() : null;
    if (this.mode === 'stage') this._seedsFill(true);
  }

  // ---------------- per-tick entry ----------------
  step(inp, dt = 1 / 60) {
    this.events.length = 0;
    this.tick++;
    // boss_entrance runs without player physics. Begin the first counter
    // at the same position as the native 60 Hz replay.
    if (this.boss?.result) { this._bossStep(dt); return; }
    if (this.boss?.phase === 0) { this._bossStep(dt); return; }
    if (!this.fail && (this.mode === 'stage' || this.mode === 'boss')) {
      // As in game_tick, the 45th second freezes the result without another payout.
      const tick = this.boss ? this.boss.fight + 1 : this.tick;
      if (this.mode === 'stage') this.survive = tick / 60;
      if (tick === 2700 && this.p.r <= SAUCER_R) {
        if (this.boss) { this.boss.fight = tick; this.survive = 45; this._bossEnd(false); }
        return;
      }
      if (tick < 2700 && tick % 60 === 0) this.score += 120;
    }
    if (this.shock) {
      this.shock.t = countdown(this.shock.t, dt);
      this.shock.r = Math.min(2.4, this.shock.r + 0.1025);
      if (!this.shock.t) this.shock = null;
    }
    if (this.fail) {
      this._stepFail(dt); this._timers(dt); this._stepFx(dt); this._spin(dt);
      if (this.boss?.phase) this._bossOrbs(dt);
      else if (this.mode === 'stage') this._rivals(dt);
      return;
    }
    this._spin(dt);
    this.p.prevA = this.p.a; this.p.prevR = this.p.r;
    this._player(inp, dt);
    if (this.fail) { this._stepFx(dt); return; }
    if (this.mode === 'stage') {
      this._seedsStep(dt);
      if (this.trickTimer === 1.2 && this.trick > TRICK.JUMP) this._dropSeed(false);
      this._laps(dt);
      this._seedsFill(false);
      this._rivals(dt);
    } else if (this.mode === 'tutorial') {
      this._tutorial(inp, dt);
    } else if (this.mode === 'boss') {
      this._bossStep(dt);
    }
    this._timers(dt);
    this._stepFx(dt);
  }

  _spin(dt) {
    this.saucerAngle = wrap2Pi(this.saucerAngle + this.omega * dt);
    this.wobble = Math.sin(2 * this.saucerAngle) * this.omega * 0.00096;
  }
  get tilt() { return TILT + this.wobble; }

  _timers(dt) {
    if (this.comboTimer > 0) { this.comboTimer -= dt; if (this.comboTimer <= 0) { this.combo = 1; this.hist = []; this.comboTimer = 0; } }
    this.comboPop = Math.max(0, this.comboPop - dt * 4);
    this.trickTimer = Math.max(0, this.trickTimer - dt);
    this.captionT = Math.max(0, this.captionT - dt); if (!this.captionT) this.caption = null;
    this.bonkCd = Math.max(0, this.bonkCd - dt);
    this.flash = Math.max(0, this.flash - dt);
    this.shake = Math.max(0, this.shake - dt * 1.6);
    this.lastKo += dt;
    this.slowCd = Math.max(0, this.slowCd - dt);
    if (this.slowT > 0) { this.slowT -= dt; if (this.slowT <= 0) this.slowmo = 1; }
    if (this.cine) { this.cine.t -= dt; if (this.cine.t <= 0) this.cine = null; }
  }

  setCaption(text, t, color) { this.caption = { text, color }; this.captionT = t; }
  slow(scale, t) { this.slowmo = scale; this.slowT = t; }
  cut(id, dur) { this.cine = { id, t: dur, dur }; }

  // Like physics_buffer, sample every display frame, including slow-motion
  // holds. Only _player can spend a queued action or advance a landing.
  bufferInput({ held, edge, rel }, dt = 1 / 60) {
    if (this.fail) return;
    this.inputTick++;
    const p = this.p, skills = this.mode === 'tutorial' ? 0 : this.ownedSkills;
    const grounded = p.h <= 0;
    this.coast = countdown(this.coast, dt);
    if (rel.has('D') && this.omega >= 8.37758) this.coast = 0.5;

    // --- W/S tap window (side roll) ---
    this.wsTap = countdown(this.wsTap, dt);
    for (const k of ['W', 'S']) if (rel.has(k)) { if (this.wsHold <= 0.32) { this.wsTap = 0.18; this.wsDir = k === 'W' ? -1 : 1; } }
    if (held.has('W') || held.has('S')) this.wsHold += dt; else this.wsHold = 0;
    for (const k of ['W', 'S']) if (edge.has(k)) this.wsHold = 0;
    if (edge.has('A')) this.lastATick = this.inputTick;

    // Space still consumes the last visible tick of a grounded charge.
    const jump = grounded && edge.has('SPACE');
    const rolling = this.attack === ATK.ROLL || this.queuedAttack === ATK.ROLL;
    if (this.attack === ATK.CHARGE && !jump) {
      this.chargeT = countdown(this.chargeT, dt);
      if (!this.chargeT) { this.attack = ATK.NONE; p.pose = POSE.RUN; p.spinYaw = 0; }
    }

    // Test the edge before ageing either clock. A held D cannot retrigger.
    const rollKey = edge.has('D') && (skills & SKILL.ROLL) && this.attack !== ATK.CHARGE;
    if (rollKey && !grounded) this.prelandD = LAND_SECS;
    const rollNow = rollKey && grounded && this.landWindow > 0;

    // Keep even a locked circle recognizable until Space. Its last A or
    // W/S edge must never substitute a purchased flip for a basic jump.
    if (!rolling && edge.size) this._sampleWheel(edge);
    const circle = grounded && !rolling && (jump || this.ring.at(-1)?.t === this.inputTick) && this._circleDone();
    const charge = circle && (skills & SKILL.SPIN_CHARGE);
    if (charge || (jump && this.attack === ATK.CHARGE)) this.ring.length = 0;

    if (jump) {
      let pose = POSE.JUMP;
      const w = held.has('W') || edge.has('W'), s = held.has('S') || edge.has('S');
      if (circle || this.attack === ATK.CHARGE) {
        if ((skills & SKILL.SPIN_CHARGE) && (skills & SKILL.AXEL)) pose = POSE.AXEL;
      } else if (this.wsTap > 0 || (w !== s && (this.wsHold <= 0.28 || edge.has('W') || edge.has('S')))) {
        if (skills & SKILL.BARREL_ROLL) pose = POSE.SIDE;
        this.wsTap = 0;
      } else if (this.attack === ATK.DASH) {
        if (skills & SKILL.FRONTFLIP) pose = POSE.FRONT;
      } else if ((skills & SKILL.BACKFLIP) && this.inputTick - this.lastATick <= 15) pose = POSE.BACK;
      if (!this.queuedJump || pose === POSE.AXEL) this.queuedJump = { pose, held, edge };
      return;
    }
    if (!grounded || this.queuedJump || rolling) return;
    // Completing the whole wheel takes priority over a lone landing D.
    if (rollNow && !charge) {
      this.lastDTick = -99; this.queuedAttack = ATK.ROLL;
    } else if (charge) {
      if (this.attack === ATK.DRIFT) this._endDrift();
      this.lastDTick = -99; this.landWindow = 0; this.chargeT = 0.65;
      if (this.attack !== ATK.CHARGE) {
        this.queuedAttack = this.attack = ATK.CHARGE;
        p.pose = POSE.CHARGE; this.dashSpeed = 0;
        this.cut('charge', 0.30);
      }
    } else if (this.attack !== ATK.CHARGE) {
      if ((skills & SKILL.DASH) && edge.has('D')) {
        if (this.inputTick - this.lastDTick <= 13) {
          this.queuedAttack = ATK.DASH; this.lastDTick = -99;
        } else this.lastDTick = this.inputTick;
      }
      if (this.queuedAttack === ATK.DASH || this.attack === ATK.DASH) {
        if (this.attack === ATK.DRIFT) this._endDrift();
        this.pumpCount = 0;
      } else if (skills & SKILL.DRIFT) {
        if (this.attack === ATK.DRIFT) {
          this.driftTimer = countdown(this.driftTimer, dt);
          if (!this.driftTimer || this.omega <= OMEGA50) this._endDrift();
        }
        this._pump(edge);
      }
    }
  }

  _player(inp, dt) {
    const p = this.p, held = inp.held, tut = this.mode === 'tutorial';
    const wMax = tut ? 0.4 * OMEGA_MAX : OMEGA_MAX;
    this.bufferInput(inp, dt);
    const jump = this.queuedJump, attack = this.queuedAttack;
    this.queuedJump = null; this.queuedAttack = ATK.NONE;
    this.landWindow = countdown(this.landWindow, dt);
    let axelLanded = false;
    if (jump) {
      this._launch(jump.pose, jump.held, jump.edge);
    } else if (p.h > 0) {
      // _launch supplied the first frame's height. Gravity begins next tick.
      p.vy -= GRAV * dt; p.h += p.vy * dt;
      if (p.h <= 0) {
        axelLanded = p.pose === POSE.AXEL;
        this._land();
      }
      else if (!inp.edge.has('D')) this.prelandD = countdown(this.prelandD, dt);
    } else if (this.attack === ATK.ROLL) {
      this.rollTimer = countdown(this.rollTimer, dt);
      if (!this.rollTimer) { this.attack = ATK.NONE; p.pose = POSE.RUN; }
    } else if (attack === ATK.ROLL) {
      this._startRoll();
    } else if (attack === ATK.CHARGE) {
      this._award(TRICK.CHARGE);
    } else if (attack === ATK.DRIFT) {
      this._award(TRICK.DRIFT);
    } else if (attack === ATK.DASH) {
      this.omega = Math.min(this.omega + 3, OMEGA_MAX); this.coast = 0.5; this.dashSpeed = 7.2;
      this.attack = ATK.DASH; p.pose = POSE.DASH; this._award(TRICK.DASH);
    } else if (this.attack === ATK.DASH) {
      this.dashSpeed *= 0.84;
      if (this.dashSpeed <= 1.5) { this.dashSpeed = 0; this.attack = ATK.NONE; p.pose = POSE.RUN; }
    }

    if (p.pose === POSE.FRONT) p.airPitch += 16 * dt;
    else if (p.pose === POSE.BACK) p.airPitch -= 15 * dt;
    else if (p.pose === POSE.SIDE) p.airRoll += p.sideSpin * dt;
    else if (p.pose === POSE.AXEL) p.airYaw += 28 * dt;
    else if (p.pose === POSE.CHARGE) p.spinYaw += 24 * dt;

    // Only feet on the dish can accelerate it. Circle keys cannot brake
    // or accelerate the bearing while the charge is spinning.
    if (p.h <= 0) {
      if (this.attack === ATK.CHARGE || (this.attack === ATK.DRIFT && !held.has('D')))
        this.omega = Math.max(this.omega - 0.45 * dt, Math.min(this.omega, OMEGA50));
      else if (held.has('A')) { this.omega -= 10 * dt; this.coast = 0; }
      else if (held.has('D')) this.omega += (2.2 + Math.max(this.omega - 7, 0) * 0.64 + this.dashSpeed) * dt;
      else if (this.coast <= 0) this.omega -= (0.85 + 0.34 * this.omega) * dt;
      this.omega = clamp(this.omega, 2.2, wMax);
    }

    // --- traction / panic ---
    p.panic = clamp(this.omega / OMEGA100 - 1, 0, 1);
    p.stability = Math.min(1, p.stability + Math.min(this.omega * 0.00066667, 0.002));
    if (p.stability <= 0 && this.attack !== ATK.DASH && this.mode !== 'tutorial') { this._failSpinout(); return; }

    // --- radial motion ---
    if (p.r > SAUCER_R && !tut) { this._failEject(); return; }
    const out = outward(this.omega);
    let base;
    if (this.omega >= OMEGA100) base = out;
    else if (p.h > 0 && (p.pose === POSE.SIDE || this.bonkCd > 0.61)) base = p.vr;
    else base = p.h > 0 ? 0 : out;
    let tgt = base;
    const W = held.has('W'), S = held.has('S');
    if (W && !S) tgt = base - 3; else if (S && !W) tgt = base + 3;
    tgt = Math.min(tgt, 3.2);
    p.vr += (tgt - p.vr) * 0.19;
    if (base - 3 > 0) p.vr = Math.max(p.vr, base - 3);
    p.r += p.vr * dt;
    if (p.r < 0.60) { p.r = 0.60; p.vr = 0; }
    if (tut) p.r = Math.min(p.r, 3.90);
    if (p.r > SAUCER_R && !tut) { this._failEject(); return; }

    // --- angular motion (keeps the runner near the front of the dish) ---
    const err = wrapPi(HOME - p.a);
    p.offTimer = Math.abs(err) > 0.30 ? Math.min(1, p.offTimer + dt) : 0;
    const c = err * (2.2 + 18 * p.offTimer);
    let rate;
    if (p.h <= 0) {
      const s = (held.has('D') || this.attack === ATK.DASH || this.attack === ATK.ROLL) ? (-0.36 - 0.035 * this.omega) : (0.24 + 0.10 * this.omega);
      rate = 0.5 * s + 2 * c;
    } else rate = c;
    rate -= this.dashSpeed + 2.4 * this.rollTimer + 2 * Math.cos(p.a) * Math.sin(TILT);
    p.a = wrap2Pi(p.a + rate * dt);
    // Use the actual point of contact, even if landing also starts a roll.
    if (axelLanded) {
      this._shockwave();
      this.shake = Math.max(this.shake, 0.32);
    }

    // --- stride / steps / run score ---
    if (p.h <= 0) {
      if (held.has('D') && !held.has('A')) {
        p.strideRate = 4 + 11 * (this.omega / OMEGA_MAX);
        if (p.pose === POSE.RUN && !tut) this.score += Math.round(4 * (this.omega / OMEGA_MAX) ** 2);
      } else p.strideRate = 12 * (this.omega / OMEGA_MAX);
    }
    const prev = p.stride;
    p.stride += p.strideRate * TAU * dt;
    if (p.pose === POSE.RUN && Math.floor(prev / Math.PI) !== Math.floor(p.stride / Math.PI)) {
      this.emit('step');
      this._dustPuff();
    }
    if (p.stride > TAU * 64) p.stride -= TAU * 64;
    p.running = held.has('D') || this.attack !== ATK.NONE;
    if (this.attack === ATK.ROLL) this._rollDust(dt);

    // --- orientation (track_pose) ---
    p.yaw = Math.PI - p.a + this.driftDir * 0.5235988 + (p.pose === POSE.CHARGE ? p.spinYaw : 0) + (p.pose === POSE.AXEL ? p.airYaw : 0);
    p.pitch = Math.cos(p.a) * this.tilt + 0.16 * this.omega / OMEGA_MAX + p.airPitch;
    p.roll = -Math.sin(p.a) * this.tilt - Math.atan(CUP_SLOPE * p.r) + p.airRoll;
    if (p.pose === POSE.ROLL) p.pitch += (ROLL_SECS - this.rollTimer + dt) * ROLY_SPIN;
    if (p.pose === POSE.AXEL || p.pose === POSE.CHARGE) { p.pitch = 0; p.roll = 0; }
    p.squash = p.pose === POSE.RUN ? 1 - (this.omega / OMEGA_MAX) * Math.cos(2 * p.stride) * 0.048 : 1;

    // --- dash ghosts (strictly behind along the arc) ---
    if (this.attack === ATK.DASH && this.tick % 3 === 0) {
      this.ghosts.unshift({ a: p.a + 0.18, r: p.r, h: p.h, yaw: p.yaw, life: 0.25 });
      if (this.ghosts.length > 4) this.ghosts.pop();
    }
    // drift flame point behind the runner
    if (this.driftHot) this.driftPoint = [p.a + 0.66 / p.r, p.r];
    if (this.attack === ATK.CHARGE) {
      const paw = trackPoint(p.a - 0.36 * Math.cos(p.spinYaw) / p.r,
        Math.min(SAUCER_R, p.r - 0.36 * Math.sin(p.spinYaw)), this.tilt);
      this.burst(paw[0], paw[1] + 0.045, paw[2], 2, [[255, 246, 168], [188, 246, 255]], 1.7, 0.36);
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

  _pump(edge) {
    const a = edge.has('A'), w = edge.has('W');
    if (this.omega < OMEGA50) { this.pumpCount = 0; return; }
    if (this.attack !== ATK.DRIFT && this.inputTick - this.pumpTick > 29) this.pumpCount = 0;
    if (a === w) return;                         // none, or an A+W chord
    const k = a ? 'A' : 'W';
    if (this.pumpKey && k !== this.pumpKey && (this.attack === ATK.DRIFT || this.inputTick - this.pumpTick <= 29)) this.pumpCount++;
    else this.pumpCount = 1;
    this.pumpKey = k; this.pumpTick = this.inputTick;
    if (this.attack === ATK.DRIFT) { if (this.pumpCount >= 2) { this.driftTimer = 0.65; this.driftDir = a ? 1 : -1; } return; }
    if (this.pumpCount >= 3) {
      this.attack = ATK.DRIFT; this.p.pose = POSE.DRIFT; this.driftHot = true; this.driftTimer = 0.65;
      this.driftDir = a ? 1 : -1; this.queuedAttack = ATK.DRIFT;
    }
  }
  _endDrift() {
    this.attack = ATK.NONE; this.driftHot = false; this.driftDir = 0; this.driftTimer = 0; this.pumpCount = 0;
    if (this.p.pose === POSE.DRIFT) this.p.pose = POSE.RUN;
  }

  _launch(pose, held, edge) {
    const p = this.p;
    if (this.attack === ATK.DRIFT) this._endDrift();
    // Like physics.asm actions, every launch consumes the ground attack.
    this.attack = ATK.NONE; this.dashSpeed = 0; this.lastDTick = -99; this.chargeT = 0; p.spinYaw = 0;
    this.rollTimer = this.landWindow = this.prelandD = 0;
    this.pumpCount = 0;
    p.pose = pose; p.vy = JUMP_V[pose]; p.h = p.vy / 60; p.airPitch = 0; p.airRoll = 0; p.airYaw = 0;
    if (pose === POSE.SIDE) {
      const dir = edge.has('W') || held.has('W') ? -1 : edge.has('S') || held.has('S') ? 1 : this.wsDir || -1;
      p.vr = 1.65 * dir; p.sideSpin = 20 * dir; this.wsTap = 0;
    }
    const id = { [POSE.JUMP]: TRICK.JUMP, [POSE.FRONT]: TRICK.FRONT, [POSE.BACK]: TRICK.BACK, [POSE.AXEL]: TRICK.AXEL, [POSE.SIDE]: TRICK.SIDE }[pose];
    if (this.mode !== 'tutorial') this._award(id);
    if (pose === POSE.AXEL) this.cut('axel', 0.46);
    this.emit('squeak', { soft: true });
  }

  _land() {
    const p = this.p;
    p.h = 0; p.vy = 0; p.airPitch = 0; p.airRoll = 0; p.airYaw = 0;
    p.pose = POSE.RUN;
    this.landWindow = LAND_SECS;
    this.emit('step');
    if (this.prelandD > 0) this._startRoll();
    else this._dustPuff(3);
  }

  _shockwave() {
    const [x, y, z] = this.playerPos();
    this.shock = { x, y, z, r: 0.35, t: 0.36 };
    this.emit('shock');
  }

  _startRoll() {
    if (this.attack === ATK.DRIFT) this._endDrift();
    this.lastDTick = this.lastATick = -99; this.wsTap = 0;
    this.ring.length = 0; this.pumpCount = 0;
    this.landWindow = this.prelandD = 0;
    this.rollTimer = ROLL_SECS;
    this.attack = ATK.ROLL; this.p.pose = POSE.ROLL;
    this.rollDustT = 0;
    this._award(TRICK.ROLL);
  }

  _award(id) {
    if (!id) return;
    if (!this.hist.length) this.comboTimer = COMBO_TIME;
    else if (!this.hist.includes(id)) { this.combo = Math.min(3, this.combo + 1); this.comboPop = 1; this.comboTimer = COMBO_TIME; }
    this.hist.push(id); if (this.hist.length > 3) this.hist.shift();
    // Native scoring applies the new variety multiplier to this action.
    this.trickPts = TRICK_PTS[id] * (id === TRICK.CHARGE ? 1 : this.combo);
    this.score += this.trickPts;
    this.trick = id; this.trickTimer = 1.2;
  }

  get trickText() { return TRICK_TEXT[this.trick].replace(/\+\d+$/, '+' + this.trickPts); }

  playerPos() {
    const p = this.p, P = trackPoint(p.a, p.r, this.tilt);
    P[1] += p.h; return P;
  }
  surfaceY() { return trackPoint(this.p.a, this.p.r, this.tilt)[1]; }

  // ---------------- failure / ragdoll ----------------
  _failSpinout() {
    const P = this.playerPos();
    this.fail = { kind: 'spinout', t: 0, pos: P, vel: [0, 0, 0], rot: [0, this.p.yaw, 0], spin: [0, 18, 0], a: this.p.a, r: this.p.r };
    this.omega = Math.max(this.omega, 4.55);
    this.setCaption('TOO FAST!! SPINOUT!!', 1.8);
    this.slow(0.30, 0.15);
    this.emit('spinout');
  }
  _failEject(reason = 'mars') {
    const p = this.p, P = this.playerPos();
    const out = [Math.cos(p.a), 0, Math.sin(p.a)], side = [-Math.sin(p.a), 0, Math.cos(p.a)];
    const vel = [out[0] * 8.5 + side[0] * 3.2, 8.2, out[2] * 8.5 + side[2] * 3.2];
    this.fail = { kind: 'eject', t: 0, pos: P, vel, rot: [p.pitch, p.yaw, p.roll], spin: [9, 4, 6], settled: 0 };
    this.attack = ATK.NONE; this.driftHot = false;
    if (reason === 'ko') { this.setCaption('KO!! HAMSTER PILEUP!!', 2.5); this.slow(0.28, 0.19); }
    else { this.setCaption('ON HIS WAY TO MARS!!', 4.5); this.slow(0.32, 0.19); }
    this.emit('squeak'); this.emit('eject');
  }
  _stepFail(dt) {
    const f = this.fail;
    f.t += dt;
    if (f.kind === 'spinout') {
      f.a = wrap2Pi(f.a + this.omega * dt);
      f.pos = trackPoint(f.a, f.r, this.tilt);
      f.rot[1] += f.spin[1] * dt;
      if (f.t >= 1.8) {
        this.p.a = f.a; this.p.r = f.r; this.p.h = 0; this._failEject();
        this.fail.vel = [this.fail.vel[0] * 0.8, 7.5, this.fail.vel[2] * 0.8];
      }
      return;
    }
    this.omega = Math.max(2.2, this.omega - (0.85 + 0.34 * this.omega) * dt);
    f.vel[1] -= 9.81 * dt;
    for (let k = 0; k < 3; k++) { f.pos[k] += f.vel[k] * dt; f.rot[k] += f.spin[k] * dt; }
    if (f.pos[1] <= 0.12 && f.vel[1] < 0) {
      if (!f.landed) { f.landed = true; this.emit('splat'); this.shake = 0.4; }
      f.pos[1] = 0.12; f.vel[1] = -f.vel[1] * 0.32;
      f.vel[0] *= 0.6; f.vel[2] *= 0.6; f.spin = f.spin.map(s => s * 0.5);
      if (Math.abs(f.vel[1]) < 0.5) f.vel[1] = 0;
    }
    const sp = Math.hypot(...f.vel);
    if ((f.t >= 1.75 && f.pos[1] <= 0.26 && sp <= 0.28) || f.t > 4.5) f.over = true;
    if (f.pos[1] <= 0.13) { f.vel[0] *= 0.9; f.vel[2] *= 0.9; f.spin = f.spin.map(s => s * 0.9); }
  }

  // ---------------- seeds ----------------
  _seedClear(a, r) {
    return gap2(a, r, this.p.a, this.p.r) > 0.36 &&
      this.seeds.every(s => gap2(a, r, s.a, s.r) > 0.2025);
  }
  _seedsFill(now) {
    if (this.seeds.length > 12) return;
    if (!now && this.survive < this.seedDue && this.seeds.filter(s => s.state === 1).length >= 3) return;
    const r = [1.45, 2.40, 3.35][this.seedLane];
    // Shift the four seeds together. A blocked arc retries on the next tick.
    for (let tries = 0; tries < 8; tries++) {
      const start = this.p.a - 0.92 - 0.17 * tries;
      const arc = [0, 1, 2, 3].map(i => wrap2Pi(start - i * 0.55));
      if (!arc.every(a => this._seedClear(a, r))) continue;
      for (const a of arc) this.seeds.push({ state: 1, a, r, h: 0.18, vy: 0 });
      this.seedLane = (this.seedLane + 1) % 3;
      this.seedDue = this.survive + 4.5;
      break;
    }
  }
  _dropSeed(fromRun, p = this.p) {
    if (fromRun) { if (this.runSeeds <= 0) return; this.runSeeds--; }
    if (this.seeds.length === 16) {
      const landed = this.seeds.findLastIndex(s => s.state === 1);
      this.seeds.splice(Math.max(0, landed), 1);
    }
    let r = clamp(p.r, 0.95, 3.75), a = p.a - 0.66 / r;
    // On the outer ring each obstacle blocks at most one of 18 sites.
    for (let i = 0; i < 36; i++, a -= TAU / 18) {
      if (i === 18) { r = 3.75; a = p.a; }
      if (this._seedClear(a, r)) break;
    }
    this.seeds.push({ state: 2, a: wrap2Pi(a), r, h: p.h + 0.18, vy: 2.85, lost: fromRun });
  }
  _seedsStep(dt) {
    const p = this.p;
    let picked = false;
    for (const s of this.seeds) {
      s.a = wrap2Pi(s.a + this.omega * dt);
      if (s.state === 2) {
        s.vy -= 9.81 * dt; s.h += s.vy * dt;
        if (s.h <= 0.18 && s.vy < 0) { s.h = 0.18; s.vy = 0; s.state = 1; }
      }
      if (s.state === 1) s.h = 0.18 + 0.048 * Math.sin(5.5 * this.survive + s.a);
      if (!picked && s.vy <= 0 && this._trackGap(s.a, s.r, this.omega, dt) + (p.h + 0.18 - s.h) ** 2 <= 0.28) {
        s.state = 0; picked = true;
        this.runSeeds++; this.score += 50 * this.combo;
        this.emit('seed');
      }
    }
    this.seeds = this.seeds.filter(s => s.state !== 0);
  }

  _laps(dt) {
    this.lapAccum += this.omega * dt;
    while (this.lapAccum >= TAU) {
      this.lapAccum -= TAU; this.laps++; this.score += 50;
      if (!this.caption) this.setCaption('LAP COMPLETE!!', 0.9);
      this._dropSeed(false);
    }
  }

  // ---------------- rivals ----------------
  _spawnRival(v) {
    bindEnemy(v, v.ai);
    const bits = rivalEntry(this.tick, v.i, this.rivalSeed);
    const spec = ENEMIES[v.ai], spread = (bits & 255) * 0.8 / 255;
    Object.assign(v, {
      state: 1, t: 0, r: ENTRY_RADIUS, h: 1.45, vy: -0.1 / ENTRY_TIME, speed: 0, stride: 0, gap: 0, flight: null,
      a: (spec.speed < 0 ? 1.45 : 1.15) + spread,
      lane: MIN_TRACK + ((bits >>> 8) & 255) * 0.010,
      spin: 0, meleeT: 0, hand: 1, invuln: 0, lastWave: null,
      fireCd: spec.fire ? spec.fire + 1.8 : spec.melee || 0, shotsLeft: 0, shotCd: 0,
    });
    this.emit('rivalHop');
  }

  _runRival(v, dt) {
    const spec = ENEMIES[v.ai];
    v.speed = spec.speed;
    if (v.ai === 6) {
      v.r = clamp(v.lane + 0.24 * Math.sin(2.60 * v.t), MIN_TRACK, RIVAL_RIM);
      v.spin = wrap2Pi(v.spin + 14 * dt);
    }
    const stride = 0.28 + 0.39 * Math.abs(v.speed);
    v.stride = wrap2Pi(v.stride + (spec.noScore ? stride * 0.5 : stride));
    v.invuln = countdown(v.invuln, dt);
    v.meleeT = countdown(v.meleeT, dt);
    const period = spec.fire || spec.melee;
    if (period && !this.fail) {
      // Carry fractional ticks between shots, e.g. an SMG round every 8.4 ticks.
      v.fireCd -= dt;
      if (v.fireCd <= 1e-5) {
        v.fireCd += period;
        if (spec.melee) {
          v.meleeT = v.ai === 3 ? 0.20 : 0.32;
          v.hand ^= 1;
        } else {
          v.shotsLeft = spec.burst || 1;
          v.shotCd = 0;
        }
      } else if (v.shotsLeft) v.shotCd -= dt;
      if (v.shotsLeft && v.shotCd <= 1e-5) {
        this._fireEnemy(v);
        v.shotsLeft--;
        v.shotCd += spec.interval || 0;
      }
    }
    v.a = wrap2Pi(v.a + v.speed * dt);
  }

  _fireEnemy(v) {
    if (this.enemyProjs.length >= 16) return;
    const cannon = ENEMIES[v.ai].cannon, p = this.p;
    // Lock the current lane and shortest arc at release. Do not home in on
    // later player motion. The cannon's initial velocity accounts for Euler gravity.
    const da = wrapPi(p.a - v.a), dr = p.r - v.r;
    const flight = cannon ? 1.20 : Math.max(0.60, Math.hypot(da * (v.r + p.r) / 2, dr) / 4.2);
    this.enemyProjs.push({
      kind: cannon ? 'cannon' : 'bullet', a: v.a, r: v.r, av: da / flight, vr: dr / flight,
      h: cannon ? 0.34 : 0.20, vy: cannon ? 4.905 * (flight + 1 / 60) - 0.14 / flight : 0,
      ttl: flight + 0.35,
    });
  }

  _enemyProjectiles(dt) {
    const p = this.p, wave = this.shock;
    let keep = 0;
    for (const q of this.enemyProjs) {
      const cannon = q.kind === 'cannon';
      q.ttl -= dt; q.r += q.vr * dt;
      if (q.ttl <= 1e-5 || q.r <= 0 || q.r > SAUCER_R) continue;
      q.a = wrap2Pi(q.a + q.av * dt);
      if (cannon) { q.vy -= 9.81 * dt; q.h += q.vy * dt; }
      if (this.fail) {
        if (q.h > 0) this.enemyProjs[keep++] = q;
        continue;
      }
      const P = trackPoint(q.a, q.r, this.tilt);
      P[1] += Math.max(0, q.h);
      const shattered = q.h <= 0 || (wave && Math.hypot(P[0] - wave.x, P[2] - wave.z) <= wave.r);
      const d2 = this._trackGap(q.a, q.r, q.av, dt) + (q.h - p.h - 0.20) ** 2;
      if (shattered || d2 <= (cannon ? 0.1024 : 0.0676)) {
        if (shattered || this.attack === ATK.CHARGE) this.burst(...P, 7, [[255, 190, 66]], 1.7, 0.28);
        else if (!this.bonkCd && !this.fail) this._bonk();
        continue;
      }
      this.enemyProjs[keep++] = q;
    }
    this.enemyProjs.length = keep;
  }

  _rivals(dt) {
    const diff = Math.min(this.survive / 45, 1);
    for (const v of this.rivals) {
      if (v.state === 0) {
        if (this.fail) continue;
        if (v.next === null) v.next = this.survive + 4.6 - 2.3 * diff;
        if (this.survive < v.next) continue;
        const unlocked = this.stage === 0 && this.survive < 25 ? 2 :
          this.stage >= 1 && this.stage <= 3 && this.survive < 15 ? 3 : this.roster.length;
        // Wrap only on demand so a newly unlocked entry can be next.
        if (this.rosterCursor >= unlocked) this.rosterCursor = 0;
        v.ai = this.roster[this.rosterCursor++];
        this._spawnRival(v);
      } else if (v.state === 3) {
        v.t -= dt;
        if (v.t <= 0.00001) {
          v.state = 0; v.t = v.h = v.vy = 0; v.next = null;
          continue;
        }
        v.speed *= 0.955; v.spin += 0.31;
        if (v.flight) this._rivalFlight(v, dt);
        else {
          v.r = Math.min(RIVAL_RIM, v.r + 0.018);
          v.vy -= 9.81 * dt; v.h = Math.max(0, v.h + v.vy * dt);
          v.a = wrap2Pi(v.a + v.speed * dt);
        }
        continue;
      } else if (v.state === 1) v.t = Math.min(ENTRY_TIME, v.t + dt);
      else v.t = Math.fround(v.t + Math.fround(dt));

      if (v.state === 1) {
        const u = clamp(v.t / ENTRY_TIME, 0, 1);
        v.r = ENTRY_RADIUS + (v.lane - ENTRY_RADIUS) * u;
        v.h = (1.45 + 1.35 * u) * (1 - u);
        v.vy = (-0.1 - 2.7 * u) / ENTRY_TIME;
        if (u < 1) continue;
        v.state = 2; v.t = 0; v.vy = 0; v.r = v.lane;
      } else if (v.t >= (this.stage === 7 ? 5 : 9.8)) {
        // XMAS cycles through all 17 within 45 s even with no KOs.
        this._knock(v, 2.9, 2.8);
        continue;
      } else this._runRival(v, dt);

      if (this.fail || v.invuln) continue;
      const cars = rivalCars(v);
      if (this.shock && this.shock !== v.lastWave) {
        for (const car of cars) {
          const P = rivalPosition(car, this.tilt);
          const dx = P[0] - this.shock.x, dz = P[2] - this.shock.z, d = Math.hypot(dx, dz);
          if (d > this.shock.r) continue;
          v.lastWave = this.shock;
          if (this._detachCar(v)) break;
          this._knock(v, 0, 5.25);
          const centered = d * d < 0.00001;
          v.flight = { P, vx: centered ? 8.5 : 8.5 * dx / d, vz: centered ? 0 : 8.5 * dz / d };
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
    f.vx *= 0.955; f.vz *= 0.955; v.vy -= 9.81 * dt;
    P[0] += f.vx * dt; P[2] += f.vz * dt;
    const y = trackSurface(P[0], P[2], this.tilt, f);
    P[1] = Math.max(y, P[1] + v.vy * dt);
    v.h = P[1] - y;
  }

  // Closest point of the relative sweep during this tick, as in track_gap.
  _trackGap(a, radius, speed, dt) {
    const p = this.p;
    let da = wrapPi(a - p.a), r = p.r;
    if (p.prevR) {
      const va = speed * dt - wrapPi(p.a - p.prevA), dr = r - p.prevR;
      const den = r * radius * va * va + dr * dr;
      if (den >= 0.00001) {
        const f = clamp((r * radius * va * da + (r - radius) * dr) / den, 0, 1);
        da -= f * va; r -= f * dr;
      }
    }
    return gap2(da, radius, 0, r);
  }

  _attacking() { return this.attack !== ATK.NONE; }
  _rivalContact(v, dt = 1 / 60, cars = rivalCars(v)) {
    if (v.invuln || v.state !== 2) return;
    const p = this.p, spec = ENEMIES[v.ai];
    if (!this._attacking() && this.bonkCd > 0) { v.gap = -1; return; }
    const trail = this.attack === ATK.DRIFT && this.driftHot && this.driftPoint
      ? trackPoint(...this.driftPoint, this.tilt) : null;
    let d2 = Infinity;
    for (const car of cars) {
      if (trail) {
        const P = rivalPosition(car, this.tilt);
        if ((P[0] - trail[0]) ** 2 + (P[1] - trail[1]) ** 2 + (P[2] - trail[2]) ** 2 <= 0.2116) {
          this._smash(v); return;
        }
      }
      d2 = Math.min(d2, this._trackGap(car.a, v.r, v.speed, dt));
    }
    // The extended hit volume follows the glove/blade on the forward tangent.
    if (v.meleeT > 0) d2 = Math.min(d2, this._trackGap(v.a - spec.reach / v.r, v.r, v.speed, dt));
    d2 += (v.h - p.h) ** 2;
    const c = 0.202 * (1 + v.scale), band = (c + 0.23) ** 2;
    if (d2 <= c * c) {
      if (this._attacking()) this._smash(v); else this._bonk(v);
      return;
    }
    if (this._attacking()) v.gap = -1;
    if (v.gap < 0 && d2 <= band + 0.10) return;
    if (v.gap > 0 && v.gap <= band && d2 > v.gap) {
      v.gap = -1; this.nearMisses++; this.score += 100;
      this.combo = Math.min(3, this.combo + 1); this.comboPop = 1; this.comboTimer = COMBO_TIME;
      this.setCaption('CLOSE CALL!! +100', 0.88);
      this.emit('nearmiss');
      if (this.omega > 0.68 * OMEGA_MAX && this.slowCd <= 0) { this.slow(0.35, 0.16); this.slowCd = 3; }
    } else v.gap = d2;
  }
  _knock(v, speed, vy) { v.state = 3; v.t = 1.2; v.speed = speed; v.vy = vy; v.spin = 0.31; }
  _detachCar(v) {
    if (v.hp <= 1) { v.hp = 0; return false; }
    const tail = rivalCars(v).at(-1);
    this.burst(...rivalPosition(tail, this.tilt), 16, [[255, 72, 16]], 2, 0.32);
    v.hp--;
    v.invuln = 0.35; v.gap = -1;
    this._smashFeedback(v);
    return true;
  }
  _smash(v) {
    if (v.invuln || this._detachCar(v)) return;
    this._knock(v, 5.6, 5.25);
    this._smashFeedback(v);
  }
  _smashFeedback(v) {
    const spec = ENEMIES[v.ai];
    if (spec.noScore || spec.train || this.lastKo <= 1) { this.combo = Math.min(3, this.combo + 1); this.comboPop = 1; }
    this.comboTimer = COMBO_TIME; this.lastKo = 0;
    this.setCaption('RIVAL SMASHED!!', 0.88);
    if (!spec.noScore && !(spec.train && v.hp)) this._dropSeed(false, v);
    this.shake = Math.max(this.shake, 0.3);
    this.emit('bump'); this.emit('sting');
  }
  _bonk(v) {
    const p = this.p;
    this.bonkCd = 0.65; this.flash = 0.65; this.shake = 0.45; this.hits++; this.combo = 1; this.hist = []; this.comboTimer = 0;
    this.comboPop = 0; this.lastKo = 2;
    this.score = Math.max(0, this.score - 2500);
    this._dropSeed(true);
    // Match game_tick's recovery gate. The first hit leaves .66, so
    // hit two is always survivable and a rapid third hit ejects.
    p.vr = 4.8; p.stability = p.stability <= .64 ? 0 : p.stability - .34;
    this.omega = Math.max(2.2, this.omega * .70);
    if (v && !ENEMIES[v.ai].train) this._knock(v, 2.9, 2.8);
    this.emit('bump');
    if (p.stability <= 0) { this._failEject('ko'); return; }
    this.setCaption('BONK! -2500', 0.65);
  }

  // ---------------- particles (dust, sparks, confetti) ----------------
  _rollDust(dt) {
    this.rollDustT = countdown(this.rollDustT, dt);
    if (this.rollDustT) return;
    this.rollDustT = 0.125 - 0.055 * Math.min(1, this.omega / OMEGA_MAX);
    // paw_dust: alternate rear paws, then drift along the local chord.
    const p = this.p, paw = this.rollPaw, origin = this.playerPos();
    const [x, y, z] = trackPoint(p.a + 0.49 / p.r, p.r + 0.115 * paw, this.tilt);
    this.dust.push({ paw, x, y: y + 0.09, z, vx: (x - origin[0]) * 5.1, vz: (z - origin[2]) * 5.1,
      vy: paw < 0 ? 0.68 : 0.88, life: paw < 0 ? 0.34 : 0.37 });
    this.rollPaw = -paw;
  }

  _dustPuff(n = 1) {
    const p = this.p;
    for (let i = 0; i < n; i++) this.dust.push({ a: p.a + 0.05 + this.rng.range(-0.04, 0.04), r: p.r + this.rng.range(-0.08, 0.08), life: 0.45, max: 0.45 });
    if (this.dust.length > 40) this.dust.splice(0, this.dust.length - 40);
  }
  burst(x, y, z, n, colors, speed = 3, life = 1.2) {
    for (let i = 0; i < n; i++) {
      const a = this.rng.f() * TAU, up = this.rng.range(0.5, 1.4);
      this.particles.push({ x, y, z, vx: Math.cos(a) * speed * this.rng.f(), vy: up * speed, vz: Math.sin(a) * speed * this.rng.f(), life, max: life, c: colors[i % colors.length] });
    }
    if (this.particles.length > 128) this.particles.splice(0, this.particles.length - 128);
  }
  _stepFx(dt) {
    for (const d of this.dust) {
      d.life -= dt;
      if (d.paw) {
        d.vy -= 2.4 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      } else d.a = wrap2Pi(d.a + this.omega * dt);
    }
    this.dust = this.dust.filter(d => d.life > 0);
    for (const g of this.ghosts) { g.life -= dt; g.a = wrap2Pi(g.a); }
    this.ghosts = this.ghosts.filter(g => g.life > 0);
    for (const q of this.particles) { q.vy -= 9.81 * dt * 0.6; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.life -= dt; if (q.y < 0.05) { q.y = 0.05; q.vy *= -0.3; } }
    this.particles = this.particles.filter(q => q.life > 0);
  }

  // ---------------- tutorial (4 steps) ----------------
  _tutorial(inp, dt) {
    const p = this.p, grounded = p.h <= 0;
    if (inp.edge.has('W')) this.tutSeenW = true;
    if (inp.edge.has('S')) this.tutSeenS = true;
    switch (this.tutStep) {
      case 0: if (grounded && inp.held.has('D') && !inp.held.has('A')) this.tutProg += 1 / 90; break;
      case 1: this.tutProg = (this.tutSeenW ? 0.5 : 0) + (this.tutSeenS ? 0.5 : 0); break;
      case 2: if (grounded && inp.held.has('A')) this.tutProg += dt; break;
      case 3: if (inp.edge.has('SPACE')) this.tutProg = 1; break;
      case 4: this.tutDone += dt; break;
    }
    if (this.tutStep < 4 && this.tutProg >= 1 - 1e-9) {
      this.tutStep++; this.tutProg = 0; this.emit('seed');
      if (this.tutStep === 1) { this.tutSeenW = this.tutSeenS = false; }
      if (this.tutStep === 4) this.emit('fanfare');
    }
  }

  // ---------------- Lord Cheekpuff ----------------
  _bossInit() {
    return { phase: 0, timer: 0, fight: 0, hp: 3, wave: 1, throwCd: 31, laughT: 0, open: false, stun: 0, throwT: 0,
      pattern: 0, dodges: 0, yaw: Math.PI, x: 0, y: 2.56, z: 0, lean: 0, chuckle: 0, cast: 0, bank: 0, orbs: [], result: null, exitT: 0 };
  }
  bossLaugh() { this.boss.laughT = 36; this.emit('laugh'); }
  _bossStep(dt) {
    const B = this.boss, p = this.p;
    B.timer++;
    if (B.laughT > 0) { B.laughT--; B.chuckle = Math.abs(Math.sin(B.laughT * 0.52)); } else B.chuckle *= 0.85;
    if (B.phase === 0) {                                   // 168-tick swivel entrance
      const t = B.timer;
      B.yaw = Math.PI * (1 - smooth((t - 21) / 79));
      if (t === 98) this.bossLaugh();
      const e = smooth((t - 132) / 36);
      B.z = 2.48 * e; B.x = 0;
      B.y = 2.56 + 0.675 * e + (1 - e) * 0.069 * Math.sin(0.061 * t);
      if (t >= 168) { B.phase = 1; B.fight = 0; }
      return;
    }
    if (B.result) { B.exitT++; B.y += 0.03; B.yaw += 0.25; B.bank = 0.4 * Math.sin(B.exitT * 0.3); this._bossOrbs(dt); return; }
    B.fight++;
    this.survive = B.fight / 60;
    // waves at 0 / 15 / 30 s
    const wave = B.fight >= 1800 ? 3 : B.fight >= 900 ? 2 : 1;
    if (wave !== B.wave) { B.wave = wave; B.phase = 2; this.bossLaugh(); }
    // hover / perch with a periodic low vulnerable pass
    const t = B.fight;
    let X = 1.13 * Math.sin(0.019 * t), Z = 2.48 + 0.22 * Math.sin(0.038 * t), Y = 3.235 + 0.069 * Math.sin(0.061 * t);
    const u = (t % 450) - 240;
    B.open = false;
    if (u >= 0 && u <= 162) {
      const d = Math.min(u, 162 - u), e = smooth(d / 36);
      X *= 1 - e; Y += (2.045 - Y) * e; Z += (0.26 - Z) * e;
      B.open = d >= 36 && B.stun <= 0;
    }
    B.x = X; B.y = Y; B.z = Z;
    B.yaw = clamp(0.24 * (X - this.playerPos()[0]), -0.53, 0.53);
    if (B.stun > 0) { B.stun--; B.bank = 0.21 * Math.sin(0.236 * B.stun); } else B.bank *= 0.9;
    B.lean = B.open ? 0.25 : 0;
    // The low pass can open partway through a charge or landing wave.
    this.bossShockCheck();
    // throws
    const W = BOSS_WAVES[B.wave];
    if (B.stun <= 0) {
      B.throwCd--;
      B.cast = B.throwCd <= 22 ? 1 - B.throwCd / 22 : Math.max(0, B.cast - 0.07);
      if (B.throwCd <= 0) { this._bossThrow(W); B.throwCd = W.every; B.throwT = 14; }
    } else B.cast = Math.max(0, B.cast - 0.07);
    if (B.throwT > 0) B.throwT--;
    this._bossOrbs(dt);
    // timeout / victory
    if (B.hp <= 0) this._bossEnd(true);
    else if (B.fight >= 2700) this._bossEnd(false);
  }
  _bossThrow(W) {
    const B = this.boss, p = this.p;
    const row = BOSS_PATTERN[B.pattern++ % 8];
    const c = Math.cos(B.yaw), s = Math.sin(B.yaw);
    const hx = -0.72, hy = 0.85, hz = -0.82;
    const from = [B.x + c * hx + s * hz, B.y + hy, B.z - s * hx + c * hz];
    // _bossOrbs runs in this same step. The release frame is age zero.
    B.orbs.push({ active: true, phase: 0, a: wrap2Pi(p.a - row[2]), r: row[0], av: row[1] * W.speed, age: -1, ttl: W.ttl, from, pos: from.slice(), pass: true });
    if (B.orbs.length > 8) B.orbs.shift();
    this.emit('throw');
  }
  orbTarget(o) { const P = trackPoint(o.a, o.r, this.tilt); P[1] += 0.235; return P; }
  _bossOrbs(dt) {
    const B = this.boss, p = this.p;
    for (const o of B.orbs) {
      o.age++;
      if (o.phase === 0) {
        const t = Math.min(1, o.age / 54), T = this.orbTarget(o);
        o.pos = [o.from[0] + (T[0] - o.from[0]) * t, o.from[1] + (T[1] - o.from[1]) * t + 4.8 * t * (1 - t), o.from[2] + (T[2] - o.from[2]) * t];
        if (o.age >= 54) { o.phase = 1; o.pass = true; this.emit('orbLand'); }
        continue;
      }
      o.a = wrap2Pi(o.a + o.av * dt);                  // own polar orbit, NOT the saucer angle
      o.pos = this.orbTarget(o);
      if (o.age >= o.ttl) { o.active = false; continue; }
      if (this.fail || B.result) continue;
      const g = gap2(o.a, o.r, p.a, p.r);
      if (g >= 0.36) o.pass = false;
      if (g <= 0.1764 && !o.pass) {
        o.pass = true;
        if (p.h >= 0.34) {
          B.dodges++; this.score += 500; this.setCaption('CLOSE CALL! +500', 0.88); this.emit('nearmiss');
        } else if (this.bonkCd <= 0) {
          this.score = Math.max(0, this.score - 2000); this.comboTimer = this.comboPop = 0; this.hits++; this.combo = 1; this.hist = [];
          p.vr = 3.10; this.bonkCd = 0.65; this.flash = 0.65; this.shake = 0.42; o.active = false;
          this.setCaption('BONK! -2000', 0.72); this.emit('bump');
        }
      }
    }
    B.orbs = B.orbs.filter(o => o.active);
  }
  bossShockCheck() {
    const B = this.boss;
    if (!(this.ownedSkills & SKILL.SPIN_CHARGE) || !B || !B.open || B.result) return;
    if (!this.shock) {
      if (this.attack !== ATK.CHARGE) return;
      this._shockwave();
    }
    const S = this.shock;
    // Match boss_counter: hit only when the expanding ring reaches the chair.
    if (Math.hypot(S.x - B.x, S.z - B.z) <= S.r + 0.61) {
      B.hp--; B.stun = 105; B.throwCd = 36; B.open = false; this.score += 3000;
      this.setCaption('HIT!', 0.9); this.shake = 0.5; this.emit('bossHit');
    }
  }
  _bossEnd(win) {
    const B = this.boss;
    // Survival and a KO both clear the fight. Only the KO guarantees rank S.
    B.result = win ? 'win' : 'timeout';
    B.open = false; B.stun = 0;
    this.flash = this.shake = 0;
    this.score += 9000 + (win ? 35000 : 0);
    B.orbs.forEach(o => { o.ttl = Math.min(o.ttl, o.age + 1); });
    this.setCaption('BOSS CLEAR!!', 99);
    this.emit('fanfare');
  }
}

export function rankFor(score, hits) {
  if (score >= 38000 && hits === 0) return 'S';
  if (score >= 28000 && hits <= 1) return 'A';
  if (score >= 11000 && hits <= 3) return 'B';
  return 'C';
}
