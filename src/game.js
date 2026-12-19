// THE HAMSTER DUMPSTER web port: state machine (gameplay.asm game_tick), cameras, HUD
// (hud_font.asm layout) and audio routing. DOM-free: main.js owns the canvas & events.
import { W, H, m4, lerp } from './renderer.js';
import { Sim, CRUISE_RADIUS, CUP_SLOPE, OMEGA100, OMEGA_MAX, POSE, ATK, SKILL, SKILL_MASK, clamp, smooth, trackPoint, trackSurface, rankFor, Rng, TAU } from './sim.js';
import { Dialogue, SHOT } from './dialogue.js';
import { SFX } from './audio.js';
import { HUD_FONT } from './font.js';
import { STAGES, TUTORIAL_STAGE, WARDROBE, drawStage, drawDishActors, drawTitleScene, drawHand, drawShop, drawBoss, drawOrbs,
  hamsterRig, hamsterModel, drawHamster, drawGameOver, TEX } from './scene.js';

const C = { INK: [0x10, 0x0f, 0x1b], CREAM: [0xff, 0xf4, 0xd1], MINT: [0x67, 0xff, 0xac], GOLD: [0xff, 0xdb, 0x56],
  AMBER: [0xff, 0xb7, 0x69],
  ORANGE: [0xff, 0x8a, 0x37], CORAL: [0xff, 0x4e, 0x45], LILAC: [0xca, 0xb9, 0xef], ICE: [0x8d, 0xe4, 0xff], WHITE: [255, 255, 255] };
const LEGEND = ['LONG AGO, IN THE PLASTIC VOID...', 'A TINY BEAST DEFIED CENTRIFUGAL LAW...', '...WE CALLED HIM...'];
const HUD_WAVE = [0, 0, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 0, 0, 0, -1, -1, -1, -2, -2, -2, -2, -2, -2, -2, -1, -1, -1, 0];
const HUD_JITTER = [0, 1, 0, -1, 0, 1, 1, 0, -1, 0, -1, -1, 0, 1, 0, -1];
const HUD_BURST = [-2, 0, 1, -1, 2, 0, -1, 1, 0, -2, 1, 0, 2, -1, 1, -1];
const CHEVRON = ['**          **  ', '**          **  ', '  **      **  ##', '  **      **  ##', '    **  **  ##  ',
  '    **  **  ##  ', '      **  ##    ', '      **  ##    ', '        ##      ', '        ##      '];
const SAVE_KEY = 'hamster_dumpster_save_v11';
const SHOP_ROOT = ['TALK', 'CUSTOMIZE', 'UPGRADE', 'EXIT'];
const UPGRADES = [
  { bit: SKILL.DASH, name: 'HYPER DASH', short: 'DASH', price: 5, cmd: 'CMD: D + D (DOUBLE TAP)', effect: '5X SPEED BURST + SMASH RIVALS' },
  { bit: SKILL.ROLL, name: 'FORWARD ROLL', price: 12, cmd: 'CMD: LAND + D (0.15S)', effect: 'CURLED LANDING ROLL + SMASH (+160)' },
  { bit: SKILL.BACKFLIP, name: 'BACK FLIP', price: 25, cmd: 'CMD: A + SPACE', effect: 'REVERSE FLIP DODGE (+220)' },
  { bit: SKILL.BARREL_ROLL, name: 'BARREL ROLL', price: 40, cmd: 'CMD: W/S TAP + SPACE', effect: 'LATERAL LANE ROLL JUMP (+200)' },
  { bit: SKILL.FRONTFLIP, req: SKILL.DASH, name: 'FRONT FLIP', price: 65, cmd: 'CMD: DASH + SPACE', effect: 'CHAIN: DASH -> FRONT FLIP (+250)' },
  { bit: SKILL.DRIFT, name: 'HOT DRIFT', price: 100, cmd: 'CMD: A-W-A / W-A-W PUMP', effect: 'FLAME SLIDE + SMASH RIVALS (+180)' },
  { bit: SKILL.SPIN_CHARGE, name: 'SPIN CHARGE', short: 'SPIN', price: 160, cmd: 'CMD: WASD CIRCLE', effect: 'GROUND SPARK SPIN ATTACK (+120)' },
  { bit: SKILL.AXEL, req: SKILL.SPIN_CHARGE, name: 'TRIPLE AXEL', price: 300, cmd: 'CMD: SPIN CHARGE + SPACE', effect: 'CHAIN: SPIN -> SHOCKWAVE (+600)' },
];
function missingSkill(skill, skills) {
  if (!skill.req || (skills & skill.req)) return null;
  return UPGRADES.find(parent => parent.bit === skill.req);
}
const STATE = { LEGEND: 'legend', TITLE: 'title', GRAB: 'grab', INTRO: 'intro', PLAY: 'playing', FAIL: 'fail', OVER: 'gameover',
  CLEAR: 'clear', SHOP: 'shop', BOSS: 'boss' };

// ---------------- input: held set + per-tick rising/falling edges ----------------
export class Input {
  constructor() { this.held = new Set(); this.downQ = new Set(); this.upQ = new Set(); this.clicked = false; this.anyQ = false; }
  down(k) { this.downQ.add(k); this.held.add(k); this.anyQ = true; }
  up(k) { this.held.delete(k); this.upQ.add(k); }
  click() { this.clicked = true; this.anyQ = true; }
  any() { this.anyQ = true; }
  clear() { for (const k of this.held) this.upQ.add(k); this.held.clear(); }
  setHeld(set) {                       // test helper: replace the held set, derive edges
    for (const k of set) if (!this.held.has(k)) this.downQ.add(k);
    for (const k of this.held) if (!set.has(k)) this.upQ.add(k);
    this.held = new Set(set);
  }
  frame() {
    const f = { held: new Set([...this.held, ...this.downQ]), edge: this.downQ, rel: this.upQ, click: this.clicked, any: this.anyQ };
    this.downQ = new Set(); this.upQ = new Set(); this.clicked = false; this.anyQ = false;
    return f;
  }
}

function loadSave() {
  const def = { coat: 0, costume: 0, coats: 1, costumes: 1, seeds: 0, owned: 0, equip: 0, skills: 0, tutDone: false, best: 0, stage: 0, unlocked: 0 };
  try {
    const save = { ...def, ...JSON.parse(globalThis.localStorage?.getItem(SAVE_KEY) || '{}') };
    save.skills &= SKILL_MASK;
    for (const key of ['stage', 'unlocked']) {
      save[key] = Number.isFinite(save[key]) ? Math.max(0, Math.min(STAGES.length - 1, Math.trunc(save[key]))) : 0;
    }
    for (const [key, max] of [['coat', 16], ['costume', 18]]) {
      const id = save[key], mask = save[key+'s'] = (save[key+'s'] & ((2 << max)-1)) | 1;
      if (!Number.isInteger(id) || id < 0 || id > max || !(mask & (1 << id))) save[key] = 0;
    }
    return save;
  } catch { return def; }
}

export class Game {
  constructor(pack, raster, audio) {
    this.pack = pack; this.r = raster; this.audio = audio;
    this.input = new Input();
    this.save = loadSave();
    this.rng = new Rng(0xC0FFEE);
    this.ticks = 0;
    this.cam = { eye: [0, 3, -6], tgt: [0, 1, 0], fov: 1.08, shake: 0, snap: true };
    this.dialogue = new Dialogue({
      onTalk: (s, p) => this.audio?.talk(s, p),
      onSqueak: () => {
        this.audio?.stopTalk();
        this.emitSfx(SFX.SQUEAK, 1510 / 4096, this.dialogue.idx === 5 ? 73562 / 65536 : 1);
      },
      onRest: () => this.audio?.stopTalk(),
    });
    this.logoMask = buildLogoMask();
    this.enter(STATE.LEGEND);
  }

  stateName() { return this.state; }
  persist() { try { globalThis.localStorage?.setItem(SAVE_KEY, JSON.stringify(this.save)); } catch { /* private mode */ } }

  enter(state, opts = {}) {
    this.state = state; this.t = 0; this.st = 0; // seconds / ticks in state
    switch (state) {
      case STATE.LEGEND: this.leg = { spoken: 0, slammed: false }; break;
      case STATE.TITLE: this.sim = null; this.mode = 'stage'; this.title = this.title || newTitle(this.rng); this.cam.snap = true; break;
      case STATE.GRAB: this.emitSfx(SFX.HAND_GRAB, 0.74); break;
      case STATE.INTRO: {
        this.mode = opts.mode || 'stage';
        this.sim = new Sim(this.mode, { stage: this.save.stage, seed: (Math.random() * 1e9) | 0, skills: this.save.skills });
        this.stage = this.mode === 'tutorial' ? TUTORIAL_STAGE : STAGES[this.save.stage];
        this.cam.snap = true; this.slowAcc = 0;
        break;
      }
      case STATE.BOSS: {
        this.mode = 'boss';
        this.sim = new Sim('boss', { seed: (Math.random() * 1e9) | 0, skills: this.save.skills });
        this.stage = STAGES[this.save.stage];
        this.cam.snap = true; this.slowAcc = 0;
        break;
      }
      case STATE.SHOP: this.shop = { menu: 'root', cur: 0, item: 0, upgrade: 0, trans: opts.trans ?? 0, exiting: false, tab: 0, angle: .10, revealType: 0, revealTimer: 0, revealPendingId: 0, revealPrevId: 0, revealApplied: false }; this.dialogue.reset(); this.cam.snap = true; break;
      case STATE.CLEAR: {
        const s = this.sim;
        const { stage, unlocked } = this.save;
        if (s.mode === 'stage' && stage >= unlocked && stage < STAGES.length - 1) {
          this.save.unlocked = stage + 1; // bankRun persists this alongside seeds and score.
        }
        s.trickTimer = 0;
        this.rank = rankFor(s.score, s.hits);
        const P = s.playerPos();
        s.burst(P[0], P[1] + 0.4, P[2], 32, [C.GOLD, C.MINT, C.CORAL, C.ICE, C.LILAC], 4.5, 2.2);
        s.enemyProjs.length = 0;
        s.rivals.forEach(v => { v.state = 0; v.next = 1e9; });
        this.bankRun();
        this.emitSfx(SFX.FANFARE, 0.59);
        break;
      }
      case STATE.OVER: this.bankRun(); this.emitSfx(SFX.FAIL_RISER, 0.59); break;
    }
  }

  bankRun() {
    if (!this.sim || this.sim.banked) return;
    this.sim.banked = true;
    if (this.sim.mode === 'stage') this.save.seeds += this.sim.runSeeds;
    if (this.sim.boss?.result) this.save.seeds += 25;
    this.save.best = Math.max(this.save.best, this.sim.score);
    this.persist();
  }

  emitSfx(slot, gain = 1, rate = 1) { this.audio?.play(slot, { gain, rate }); }

  startRun() {
    if (!this.save.tutDone) this.enter(STATE.INTRO, { mode: 'tutorial' });
    else this.enter(STATE.INTRO, { mode: 'stage' });
  }

  // ======================= 60 Hz tick =======================
  tick(dt = 1 / 60) {
    const inp = this.input.frame();
    this.ticks++;
    this.t += dt; this.st++;
    const e = inp.edge;
    // Keep the victory camera and music until the shutter covers the screen.
    if (this.storyWipe) {
      const wipe = this.storyWipe;
      if (e.has('ESC')) this.finishStory(wipe.scene);
      else if (++wipe.tick === 17) {
        this.storyWipe = null;
        this.enter(STATE.SHOP, { trans: .0001 + 17 / 33 });
        this.shop.musicStart = this.ticks;
        this.shop.menu = 'talk';
        this.dialogue.start(wipe.scene);
      }
      this.music();
      return;
    }
    // global hotkeys
    if (e.has('ESC') && [STATE.INTRO, STATE.PLAY, STATE.FAIL, STATE.OVER, STATE.CLEAR, STATE.BOSS].includes(this.state)) {
      this.bankRun(); this.enter(STATE.TITLE); this.music(); return;
    }
    switch (this.state) {
      case STATE.LEGEND: this.tickLegend(inp); break;
      case STATE.TITLE: this.tickTitle(inp, dt); break;
      case STATE.GRAB: if (this.t >= 1.35) this.startRun(); break;
      case STATE.INTRO: this.tickIntro(inp, dt); break;
      case STATE.PLAY: case STATE.FAIL: this.tickPlay(inp, dt); break;
      case STATE.OVER: this.tickOver(inp, dt); break;
      case STATE.CLEAR: this.tickClear(inp, dt); break;
      case STATE.SHOP: this.tickShop(inp, dt); break;
      case STATE.BOSS: this.tickBoss(inp, dt); break;
    }
    this.music();
  }

  music() {
    const a = this.audio;
    if (!a) return;
    const s = this.state;
    let slot = -1;
    if (s === STATE.TITLE) slot = SFX.BGM_TITLE;
    else if (s === STATE.SHOP) slot = this.shop && this.shop.trans > 0 && this.shop.trans < 0.5 && !this.shop.exiting ? SFX.BGM_TITLE : SFX.BGM_SHOP;
    else if (s === STATE.CLEAR || (s === STATE.BOSS && this.sim?.boss?.result)) slot = SFX.BGM_CLEAR;
    else if ([STATE.INTRO, STATE.PLAY, STATE.FAIL, STATE.OVER, STATE.BOSS].includes(s)) slot = this.mode === 'tutorial' ? SFX.BGM_TUTORIAL : SFX.BGM_LOOP;
    a.playBgm(slot);
    a.setMusicGain(s === STATE.OVER ? 0.17 : (s === STATE.TITLE || s === STATE.SHOP ? 0.82 : 0.95));
    const stageLike = [STATE.PLAY, STATE.FAIL, STATE.OVER, STATE.CLEAR, STATE.INTRO, STATE.BOSS].includes(s) && this.sim;
    const slow = stageLike && this.sim.slowmo < 0.95 ? Math.max(this.sim.slowmo, 0.45) : 1;
    a.setWhirr(stageLike ? this.sim.omega / OMEGA100 : 0, slow);
  }

  routeSim() {
    const a = this.audio, s = this.sim;
    for (const ev of s.events) {
      const jitter = 1 + this.rng.f() * 0.125;
      switch (ev.type) {
        case 'step': a?.play(SFX.STEP, { gain: 0.5, rate: 0.9375 * jitter, minGap: 0.05 }); break;
        case 'squeak': a?.play(SFX.SQUEAK, { gain: ev.soft ? 0.25 : 0.37, rate: 0.9375 * jitter }); break;
        case 'nearmiss': a?.play(SFX.SQUEAK, { gain: 0.35, rate: 1.125 * jitter }); break;
        case 'bump': a?.play(SFX.BUMP, { gain: 0.54, rate: 0.9375 * jitter }); break;
        case 'spinout': a?.play(SFX.SPINOUT, { gain: 0.49, rate: 0.9375 * jitter }); break;
        case 'splat': a?.play(SFX.SPLAT, { gain: 0.65, rate: 0.9375 * jitter }); break;
        case 'seed': a?.play(SFX.SEED, { gain: 0.56 }); break;
        case 'fanfare': a?.play(SFX.FANFARE, { gain: 0.59 }); break;
        case 'sting': a?.play(SFX.STING, { gain: 0.54 }); break;
        case 'shock': a?.play(SFX.STING, { gain: 0.4, rate: 0.8 }); break;
        case 'bossHit': a?.play(SFX.STING, { gain: 0.6 }); a?.play(SFX.BUMP, { gain: 0.6, rate: 0.8 }); break;
        case 'orbLand': a?.play(SFX.STEP, { gain: 0.4, rate: 0.6 }); break;
        case 'rivalHop': a?.play(SFX.SQUEAK, { gain: 0.18, rate: 1.3 }); break;
        case 'laugh':     // three-syllable laugh: isolated /a/ of legend_line2 at +8, +5, +2 st
          [104032, 87480, 73562].forEach((q, i) => a?.clip(SFX.LEGEND2, 573, 2953, { rate: q / 65536, gain: 0.86, delay: i * 10 / 60 }));
          break;
        case 'throw': a?.clip(SFX.HAND_GRAB, 3258, 9373, { rate: 147123 / 65536, gain: 0.33, glideFrom: 278528 / 65536 }); break;
      }
    }
  }

  // ---------------- legend intro ----------------
  tickLegend(inp) {
    const k = this.st, L = this.leg;
    const sp = inp.edge.has('SPACE') || inp.click;
    if (sp && k < 372) { this.st = 372; this.t = 372 / 60; }
    else if (sp && k >= 444) { this.enter(STATE.TITLE); return; }
    const k2 = this.st;
    [0, 132, 264].forEach((s, i) => {
      if (k2 >= s && k2 < 372 && !(L.spoken & (1 << i))) { L.spoken |= 1 << i; this.emitSfx(SFX.LEGEND1 + i, 0.94); }
    });
    if (k2 >= 372 && !L.slammed) { L.slammed = true; L.spoken = 7; this.emitSfx(SFX.VOICE_TITLE, 0.94); }
    if (k2 >= 576) this.enter(STATE.TITLE);
  }

  // ---------------- title ----------------
  tickTitle(inp, dt) {
    const e = inp.edge, T = this.title;
    if (e.has('A')) { this.save.stage = (this.save.stage + 7) % 8; this.persist(); T.idle = 0; this.emitSfx(SFX.STEP, 0.5); }
    if (e.has('D')) { this.save.stage = (this.save.stage + 1) % 8; this.persist(); T.idle = 0; this.emitSfx(SFX.STEP, 0.5); }
    if (e.has('SPACE') && this.save.stage <= this.save.unlocked) { T.eat = 0; this.enter(STATE.GRAB); return; }
    if (e.has('C')) { this.enter(STATE.SHOP, { trans: 0.0001 }); return; }
    if (e.has('T')) { this.enter(STATE.INTRO, { mode: 'tutorial' }); return; }
    if (inp.any) T.idle = 0;
    stepTitleLife(T, this.rng, this.save, () => { this.persist(); this.audio?.play(SFX.SQUEAK, { gain: 0.3, rate: 1.1 }); });
  }

  // ---------------- stage intro (hand lowers the hamster) ----------------
  tickIntro(inp) {
    const s = this.sim;
    s._spin(1 / 60);
    if (this.t >= 3.4 || (inp.edge.has('SPACE') && this.t > 0.2)) {
      this.state = STATE.PLAY; this.t = 0;
      s.omega = 2.2;
      if (this.mode !== 'tutorial') s.cut('whip', 0.45);
      this.emitSfx(SFX.SQUEAK, 0.37);
    }
    if (this.st === Math.round(3.05 * 60)) this.emitSfx(SFX.STEP, 0.6);
  }

  stepSim(inp) {
    const s = this.sim;
    // Slow-mo: accumulate fractional simulation steps (GS_SLOWMO_SCALE)
    this.slowAcc += s.slowmo;
    if (this.slowAcc < 1) {
      s.bufferInput(inp);
      return;
    }
    let first = true;
    while (this.slowAcc >= 1) {
      this.slowAcc -= 1;
      s.step(first ? inp : { held: inp.held, edge: new Set(), rel: new Set() });
      first = false;
      this.routeSim();
    }
  }

  tickPlay(inp) {
    const s = this.sim;
    if (inp.edge.has('R') && this.mode !== 'tutorial') { this.bankRun(); this.enter(STATE.INTRO, { mode: this.mode }); return; }
    this.stepSim(inp);
    if (s.fail) { this.state = STATE.FAIL; if (s.fail.over) this.enter(STATE.OVER); return; }
    if (this.mode === 'tutorial') {
      if (s.tutStep >= 4 && (s.tutDone >= 2.2 || (inp.edge.has('SPACE') && s.tutDone > 0.3))) {
        this.save.tutDone = true;
        this.save.stage = Math.min(this.save.stage, this.save.unlocked);
        this.persist();
        this.enter(STATE.INTRO, { mode: 'stage' });
      }
      return;
    }
    if (s.survive >= 45) this.enter(STATE.CLEAR);
  }

  tickOver(inp) {
    const s = this.sim;
    s.omega *= 0.96;
    s._spin(1 / 60); s._stepFx(1 / 60);
    if (inp.edge.has('R') || (inp.edge.has('SPACE') && this.t >= 0.6)) {
      if (this.mode === 'boss') this.enter(STATE.BOSS); else this.enter(STATE.INTRO, { mode: this.mode });
    }
  }

  tickClear(inp, dt) {
    const s = this.sim, p = s.p;
    // victory lap: no input, release decay, jog back to the centre lane
    s.omega = Math.max(2.2, s.omega - (0.85 + 0.34 * s.omega) * dt);
    s._spin(dt);
    p.a -= s.omega * 0.26 * dt; p.r += (CRUISE_RADIUS - p.r) * 0.065; p.h = 0; p.pose = POSE.RUN;
    p.strideRate = 6; p.stride += p.strideRate * TAU * dt * 0.5;
    p.yaw = Math.PI - p.a; p.pitch = 0; p.roll = -Math.sin(p.a) * s.tilt - Math.atan(CUP_SLOPE * p.r);
    s._stepFx(dt);
    if (this.st % 40 === 0 && this.t < 6) { const P = s.playerPos(); s.burst(P[0], P[1] + 0.5, P[2], 24, [C.GOLD, C.MINT, C.CORAL, C.ICE], 4, 1.8); }
    if (inp.edge.has('R')) this.enter(STATE.INTRO);
    else if (inp.edge.has('SPACE') && this.st >= 60) this.storyWipe = { scene: 'stage_' + this.save.stage, tick: 0 };
  }

  finishStory(scene) {
    this.storyWipe = null;
    this.dialogue.reset();
    if (this.shop) this.shop.menu = 'root';
    if (scene === 'boss_clear') this.enter(STATE.TITLE);
    else if (scene !== 'shop_talk') {
      if (this.save.stage === STAGES.length - 1) this.enter(STATE.BOSS);
      else { this.save.stage++; this.persist(); this.enter(STATE.INTRO); }
    }
  }

  // ---------------- boss ----------------
  tickBoss(inp) {
    const s = this.sim, B = s.boss;
    if (inp.edge.has('R')) { this.enter(STATE.BOSS); return; }
    if (B.result) {
      s.step({ held: new Set(), edge: new Set(), rel: new Set() }); this.routeSim();
      if (inp.edge.has('SPACE')) this.storyWipe = { scene: 'boss_clear', tick: 0 };
      return;
    }
    if (B.phase === 0) {
      s.step({ held: new Set(), edge: new Set(), rel: new Set() });
      this.routeSim();
      return;
    }
    this.stepSim(inp);
    if (B.result) this.bankRun();
    if (s.fail && s.fail.over) { this.mode = 'boss'; this.enter(STATE.OVER); }
  }

  // ---------------- shop ----------------
  tickShop(inp, dt) {
    const S = this.shop, e = inp.edge;
    if (S.menu === 'talk' && e.has('ESC')) {
      this.audio?.stopTalk();
      this.finishStory(this.dialogue.scene);
      return;
    }
    if (S.trans > 0) {                       // 33-tick diagonal shutter wipe, swap on tick 17
      if (!S.exiting && S.trans < .5 && S.trans + .0303030303 >= .5) S.musicStart = this.ticks;
      S.trans += 0.0303030303;
      if (S.trans >= 1) { S.trans = 0; if (S.exiting) { this.enter(STATE.TITLE); return; } }
      return;
    }
    if (S.revealType) {
      const t = ++S.revealTimer, coat = S.revealType === 1;
      S.angle += (.10 - S.angle) * .25;
      if (t === (coat ? 36 : 39)) {
        this.save[coat ? 'coat' : 'costume'] = S.revealPendingId;
        S.revealApplied = true;
        this.persist();
      }
      if (!coat && t >= 21 && t < 57 && (t - 21) % 6 === 0) this.emitSfx(SFX.SQUEAK, .68);
      if (t === (coat ? 41 : 57)) this.emitSfx(coat ? SFX.DRILLY_RISER : SFX.SQUEAK, .73);
      if (t === (coat ? 93 : 90)) S.revealType = 0;
      return;
    }
    if (S.menu === 'customize') {
      S.angle += .007;
      if (S.angle > Math.PI+.1) S.angle -= 2*Math.PI;
      if (e.has('A') || e.has('D')) {
        S.tab ^= 1;
        S.item = S.tab ? this.save.costume : this.save.coat;
        this.emitSfx(SFX.STEP, .5);
        return;
      }
    }
    if (S.menu === 'talk') {
      const alive = this.dialogue.tick(e.has('SPACE') || inp.click);
      if (!alive) this.finishStory(this.dialogue.scene);
      return;
    }
    if (e.has('ESC') || e.has('C')) {
      if (S.menu === 'root') { S.exiting = true; S.trans = 0.0001; }
      else S.menu = 'root';
      return;
    }
    const cursor = S.menu === 'root' ? 'cur' : S.menu === 'upgrade' ? 'upgrade' : 'item';
    const rows = S.menu === 'root' ? SHOP_ROOT.length : S.menu === 'upgrade' ? UPGRADES.length : WARDROBE[S.tab].length;
    const dir = Number(e.has('S') || e.has('D')) - Number(e.has('W') || e.has('A'));
    if (dir) { S[cursor] = (S[cursor] + dir + rows) % rows; this.emitSfx(SFX.STEP, 0.5, 0.9375); }
    if (!e.has('SPACE')) return;
    if (S.menu === 'root') {
      if (S.cur === 3) { S.exiting = true; S.trans = 0.0001; return; }
      S.menu = SHOP_ROOT[S.cur].toLowerCase();
      if (S.menu === 'talk') this.dialogue.start();
      return;
    }
    const sv = this.save;
    if (S.menu === 'upgrade') {
      const skill = UPGRADES[S.upgrade];
      if ((sv.skills & skill.bit) || missingSkill(skill, sv.skills) || sv.seeds < skill.price) {
        this.emitSfx(SFX.BUMP, 2220 / 4096, 0.9375);
        return;
      }
      sv.seeds -= skill.price; sv.skills |= skill.bit; this.emitSfx(SFX.FANFARE, 2400 / 4096);
    } else {
      const key = S.tab ? 'costume' : 'coat', mask = 1 << S.item;
      const cost = sv[key+'s'] & mask ? 0 : wardPrice(S.tab, S.item);
      if (sv[key] === S.item || sv.seeds < cost) { this.emitSfx(SFX.BUMP, .4); return; }
      sv.seeds -= cost;
      sv[key+'s'] |= mask;
      Object.assign(S, { revealType: S.tab + 1, revealTimer: 0, revealPendingId: S.item,
        revealPrevId: S.tab ? this.save.costume : 0, revealApplied: false });
      S.angle += (.10 - S.angle) * .25;
      this.emitSfx(S.tab ? SFX.CURTAIN_SWAP : SFX.SPRAY_PAINT, .73);
    }
    this.persist();
  }

  // ======================= rendering =======================
  render() {
    const r = this.r;
    switch (this.state) {
      case STATE.LEGEND: this.renderLegend(); break;
      case STATE.TITLE: case STATE.GRAB: this.renderTitle(); break;
      case STATE.SHOP: this.renderShop(); break;
      case STATE.BOSS: this.renderBoss(); break;
      default: this.renderStage(); break;
    }
    if (this.storyWipe) this.wipe(this.storyWipe.tick / 33);
  }

  applyCam(eye, tgt, fov, ease, shake = 0, cy = 0) {
    const c = this.cam;
    if (c.snap) { c.eye = eye.slice(); c.tgt = tgt.slice(); c.fov = fov; c.snap = false; }
    else {
      for (let k = 0; k < 3; k++) { c.eye[k] += (eye[k] - c.eye[k]) * ease; c.tgt[k] += (tgt[k] - c.tgt[k]) * ease; }
      c.fov += (fov - c.fov) * ease;
    }
    const h = Math.sin(this.ticks * 12.9898) * 43758.5453, j = h - Math.floor(h);
    const sx = shake ? (j - 0.5) * shake * 14 : 0, sy = shake ? (((j * 7.13) % 1) - 0.5) * shake * 14 : 0;
    this.r.setCamera(c.eye, c.tgt, c.fov, 0, sx, sy + cy);
  }

  renderLegend() {
    const r = this.r, k = this.st;
    r.clear(0, 0, 0);
    if (k < 372) {
      const starts = [0, 132, 264], durs = [132, 132, 108];
      for (let i = 0; i < 3; i++) {
        const t = k - starts[i];
        if (t < 0 || t >= durs[i]) continue;
        const a = smooth(Math.min(t, durs[i] - t) / 24), v = (255 * a) | 0;
        r.center(LEGEND[i], 116, [v, v, (v * 0.94) | 0], 1, { shadow: false });
      }
      return;
    }
    // pan down reveals the title scene under the logo
    if (k >= 504) this.renderTitle(true);
    const t = k - 372;
    const steps = [2.0, 1.65, 1.32, 1.0];
    const idx = Math.min(3, Math.floor(t / 12));
    const scale = t < 48 ? lerp(steps[idx], steps[Math.min(3, idx + 1)], Math.min(1, (t % 12) / 12) ** 0.5) : 1;
    const ghosts = Math.min(3, idx);
    const shine = k >= 411 && k < 444 ? -0.2 + 1.4 * (k - 411) / 33 : -1;
    const y = k >= 504 ? 76 : 76 + 25 * (1 - smooth((k - 444) / 40)) * (k >= 444 ? 1 : 1);
    for (let g = ghosts; g >= 1 && t < 60; g--) this.drawLogo(steps[g - 1], y, shine, 0.25 + 0.15 * (3 - g), true);
    this.drawLogo(scale, y, shine, 1, false);
    if (k >= 444 && (k >> 5) & 1) r.center('PRESS [SPACE]', 200, C.CREAM);
  }

  // Logo: 152x38 mask built from hud_font, ink gradient, dark-red drop, diagonal shine.
  drawLogo(scale, cyTop, shine, alpha = 1, ghost = false) {
    const r = this.r, M = this.logoMask, w = 152, h = 38;
    const sw = Math.round(w * scale), sh = Math.round(h * scale);
    const x0 = ((W - sw) / 2) | 0, y0 = Math.round(cyTop + h / 2 - sh / 2);
    const inks = [[0xff, 0xfd, 0xeb], [0xff, 0xf5, 0xcd], [0xff, 0xdf, 0x9a], [0xff, 0xc0, 0x6d], [0xff, 0xed, 0x72], [0xff, 0xc5, 0x34], [0xff, 0x9a, 0x29], [0xff, 0x65, 0x36]];
    for (let yy = -2; yy < sh + 3; yy++) for (let xx = -2; xx < sw + 3; xx++) {
      const mx = Math.floor(xx / scale), my = Math.floor(yy / scale);
      const inside = mx >= 0 && my >= 0 && mx < w && my < h && M[my * w + mx];
      const px = x0 + xx, py = y0 + yy;
      if (px < 0 || py < 0 || px >= W || py >= H) continue;
      if (inside) {
        let c = ghost ? [0x98, 0x38, 0x45] : inks[Math.min(7, (my / h * 8) | 0)];
        if (!ghost && shine > -0.5) {
          const d = (mx / w) + (my / h) * 0.35 - shine * 1.35;
          if (d > -0.06 && d < 0.04) c = C.WHITE;
        }
        if (alpha < 1) r._blend(py * W + px, c, alpha); else r.fb[py * W + px] = r.rgb(c[0], c[1], c[2]);
      } else if (!ghost) {
        // dark-red drop shadow (+2,+2) and ink outline
        const sx = Math.floor((xx - 2) / scale), sy = Math.floor((yy - 2) / scale);
        if (sx >= 0 && sy >= 0 && sx < w && sy < h && M[sy * w + sx]) r.fb[py * W + px] = r.rgb(0x87, 0x33, 0x45);
      }
    }
  }

  titleCamera(panY = 0) {
    this.r.setLight('title');
    this.cam.snap = true;
    this.applyCam([0, 0.6 + panY, -3.0], [0, 0.5 + panY, 0], 1.0, 1, 0, 30);
  }

  renderTitle(fromLegend = false) {
    const r = this.r, T = this.title || (this.title = newTitle(this.rng));
    r.clearGradient([22, 18, 30], [44, 34, 40]);
    let panY = 0;
    if (fromLegend) panY = 2.2 * (1 - smooth((this.st - 504) / 72));
    this.titleCamera(panY);
    let lift = 0;
    const grab = this.state === STATE.GRAB ? this.t : -1;
    if (grab >= 0) lift = grab < 0.55 ? 0 : (grab - 0.55) ** 2 * 6;
    const M = drawTitleScene(r, this.pack, this.ticks / 60, [T.pitch + T.sniff, T.yaw, T.roll], T.chew, T.eat > 0, this.save, { lift });
    if (grab >= 0) {
      const handY = grab < 0.45 ? 2.2 - smooth(grab / 0.45) * 1.45 : 0.75 + lift;
      drawHand(r, this.pack, [0, handY, 0.05], grab < 0.45 ? 1 : 0, Math.PI);
    }
    r.postGain();
    if (fromLegend) return;
    this.drawLogo(1, 76, -1);
    const locked = this.save.stage > this.save.unlocked;
    const label = STAGES[this.save.stage].name;
    const lw = r.textW(label) + (locked ? r.textW('  LOCKED') : 0);
    const left = (W - lw) >> 1;
    r.text(label, left, 183, locked ? [0xb4, 0xbc, 0xc5] : C.MINT);
    if (locked) r.text('LOCKED', left + r.textW(label + '  '), 183, C.CORAL);
    r.text('[A] <', ((W - lw) / 2 | 0) - 40, 183, C.CREAM);
    r.text('> [D]', ((W + lw) / 2 | 0) + 10, 183, C.CREAM);
    if (locked) r.center('CLEAR PREV STAGE', 197, C.CREAM, 2);
    else r.text('PRESS [SPACE] TO START', 29, 197, ((this.ticks >> 5) & 1) ? C.GOLD : C.CREAM, 2);
    r.center('[C] SHOP', 220, C.ICE);
    if (!this.save.tutDone) r.text('[T] TUTORIAL', 4, 4, C.LILAC);
  }

  stageCamera() {
    const s = this.sim, p = s.p, P = s.playerPos();
    const tut = this.mode === 'tutorial';
    const follow = [P[0] * 0.08, P[1] * 0.04 + 3.65, P[2] * 0.04 - 7.25 - 0.34 * s.surfaceY()];
    const center = [P[0] * 0.18, P[1] * 0.06 + (tut ? 1.30 : 1.35), P[2] * 0.04 + (tut ? 2.70 : 3.10)];
    let eye, tgt, fov, ease = 0.115, shake = 0;
    if (this.state === STATE.INTRO) {
      // Native opening_view uses absolute shot time, even on a skipped frame.
      const t = this.t, crane = t < 1.5;
      const dollyEnd = [0.4, 3.35, -7.48];
      if (t < 2.7) {
        const k = smooth(crane ? t / 1.5 : (t - 1.5) / 1.2);
        const from = crane ? [-7.5, 6.25, -8.30] : [5.5, 2.20, -3.50];
        const to = crane ? [7, 5.50, -8.05] : dollyEnd;
        const curve = crane ? [0, 0.40, -1.20] : [2.1, -0.2, -2.45];
        eye = from.map((v,i) => lerp(v, to[i], k) + curve[i]*k*(1-k));
        tgt = crane ? [0, 2.85, 10] : [0, lerp(1.60, 1.75, k), lerp(1.05, 0.55, k)];
        fov = crane ? lerp(1.20, 1.16, k) : lerp(1.06, 1.10, k);
      } else {
        const k = smooth((t - 2.7) / 0.7);
        eye = dollyEnd.map((v, i) => lerp(v, follow[i], k));
        tgt = [0, 1.75, 0.55].map((v, i) => lerp(v, center[i], k));
        fov = lerp(1.10, 1.12, k);
      }
      ease = 1;
    } else if (s.fail && s.fail.kind === 'spinout') {
      const F = s.fail.pos;
      eye = [F[0] * 0.24 - 0.25, 7.20, F[2] * 0.25 - 4.85]; tgt = [F[0] * 0.7, F[1] * 0.82 + 0.22, F[2] * 0.7]; fov = 0.96; ease = 0.32;
    } else if (s.fail) {
      const F = s.fail.pos, v = s.fail.vel;
      eye = [F[0] + 0.93 - v[0] * 0.075, F[1] + 2.75, F[2] - 5.55 - v[2] * 0.075]; ease = 0.29; fov = 1.23; shake = 0.072 * Math.max(0, 1 - s.fail.t);
      tgt = [F[0] + 0.04 * v[0], F[1] + 0.26, F[2] + 0.04 * v[2]];
    } else if (this.state === STATE.CLEAR) {
      const cut = Math.floor(this.t / 2.2) % 4, ct = (this.t % 2.2) / 2.2;
      const [start, sweep, distance, height, aim, lens] = [
        [-0.78, 0.31, 2.30, 0.81, 0.25, 0.72], [-1.36, -0.42, 2.65, 0.76, 0.28, 0.86],
        [0, TAU, 8, 7.15, 1.56, 1.08], [-2.42, -0.26, 2.36, 0.85, 0.30, 0.84],
      ][cut];
      const a = start + (cut === 2 ? sweep * ct : p.a + sweep * smooth(ct));
      const [x,y,z] = cut === 2 ? [0,0,0] : P;
      eye = [x + Math.sin(a)*distance, y + height, z - Math.cos(a)*distance];
      eye[1] = Math.max(eye[1], trackSurface(eye[0], eye[2], s.tilt) + 0.24);
      tgt = [x, y + aim, z]; fov = lens; ease = 1;
    } else {
      eye = follow; tgt = center;
      fov = tut ? 1.12 : Math.min(1.36, 1.12 + 0.13 * p.panic + -0.05 * Math.min(P[2], 0) * p.h);
      if (s.attack === ATK.DASH) ease = 0.66;
      shake = 0.11 * p.panic + 0.078 * (1 - p.stability) + s.shake * 0.6;
      // Tokusatsu cut-ins
      if (s.cine) {
        const k = s.cine.t / s.cine.dur, pulse = Math.sin(k * Math.PI);
        if (s.cine.id === 'axel') { eye = [P[0] * 0.3, P[1] + 1.6 + pulse, P[2] - 3.2]; tgt = [P[0], P[1] + 0.5, P[2]]; ease = 0.3; }
        else if (s.cine.id === 'whip') { eye = [eye[0] - 2.5 * k, eye[1] - 1.2 * k, eye[2]]; ease = 0.35; }
      }
    }
    if (this.save.stage === 0) eye[2] = Math.max(-8.50, eye[2]);
    this.applyCam(eye, tgt, fov, ease, shake);
  }

  renderStage() {
    const r = this.r, s = this.sim;
    r.setLight('arena');
    r.clear(16, 15, 27);
    r.fog = { near: 14, rate: 0.018, max: 0.55, color: [32, 33, 26] };
    if (this.state === STATE.OVER) {
      if (this.save.costume) this.applyCam([0, .70, -7.65], [0, .545, -5.30], .86, 1);
      else this.applyCam([0, .63, -6.85], [0, .40, -5.30], .84, 1);
      drawGameOver(r, this.pack, this.stage, s, this.save, this.st);
      r.fog = null;
      r.postGain();
      r.center('GAME OVER', 14, C.CORAL, 3);
      r.center(`SCORE ${s.score}   BEST ${this.save.best}`, 43, C.CREAM);
      r.center('[R] RETRY  [ESC] TITLE', 223, C.CREAM);
      return;
    }
    this.stageCamera();
    drawStage(r, this.pack, this.stage, s);
    const hide = !!s.fail || this.state === STATE.INTRO;
    drawDishActors(r, this.pack, s, this.save, hide);
    if (this.state === STATE.INTRO) this.drawIntroDrop();
    if (s.fail) this.drawRagdoll();
    for (const q of s.particles) r.billboard([q.x, q.y, q.z], 0.05, q.c);
    r.fog = null;
    r.postGain();
    this.speedLines();
    if (s.flash > 0.4) r.rect(0, 0, W, H, [255, 35, 24], (s.flash - 0.4) * 0.85);
    this.hudStage();
  }

  drawIntroDrop() {
    const s = this.sim, t = this.t, p = s.p;
    if (t < 2.7) return;
    const S = trackPoint(p.a, p.r, s.tilt);
    const drop = t < 3.05 ? 2.6 * (1 - smooth((t - 2.7) / 0.35)) : 0;
    const handUp = t > 3.2 ? (t - 3.2) * 6 : 0;
    const P = [S[0], S[1] + drop, S[2]];
    const rig = hamsterRig({ pose: t < 3.05 ? POSE.JUMP : POSE.RUN, stride: 0, strideRate: 0, head: [0, Math.sin(t * 3) * 0.3, 0] });
    drawHamster(this.r, this.pack, hamsterModel(P, Math.PI - p.a, 0, 0, 1 + 0.03 * Math.sin(t * 9)), rig, TEX.PLAYER, this.save);
    drawHand(this.r, this.pack, [P[0], P[1] + 0.75 + handUp, P[2]], t > 3.2 ? 1 : 0, Math.PI);
  }

  drawRagdoll() {
    const f = this.sim.fail, r = this.r;
    const rig = hamsterRig({ pose: POSE.JUMP, stride: 0, strideRate: 0, head: [Math.sin(f.t * 9) * 0.4, 0, 0] });
    const model = hamsterModel([f.pos[0], f.pos[1] - 0.3, f.pos[2]], f.rot[1], f.rot[0], f.rot[2], 1, 1);
    if (f.pos[1] < 1.5) r.disc(f.pos[0], 0.02, f.pos[2], 0.25, [0, 0, 0], 0.4, 10, 0.02);
    drawHamster(r, this.pack, model, rig, TEX.PLAYER, this.save);
  }

  speedLines() {
    const s = this.sim, r = this.r;
    if (!s || !s.p.running || s.fail || this.state !== STATE.PLAY) return;
    const k = clamp((s.omega - 7) / 12, 0, 1);
    if (k <= 0) return;
    const n = (4 + 10 * k) | 0, rng = new Rng((this.ticks * 2654435761) >>> 0);
    for (let i = 0; i < n; i++) {
      const y = 20 + rng.u32() % 200, len = 20 + rng.u32() % (40 + 80 * k), x = rng.u32() % W;
      for (let xx = x; xx < Math.min(W, x + len); xx++) r._blend(y * W + xx, C.CREAM, 0.28 * k);
    }
  }

  // ---------------- stage HUD (hud_font.asm layout) ----------------
  hudStage() {
    const r = this.r, s = this.sim;
    if (this.mode === 'tutorial') { this.hudTutorial(); return; }
    const rpm = Math.round(s.omega * 9.549296586);
    const rc = rpm < 25 ? C.ICE : rpm < 75 ? C.MINT : rpm < 100 ? C.GOLD : rpm < 150 ? C.ORANGE : C.CORAL;
    r.text('RPM', 11, 9, C.CREAM); r.right(String(rpm).padStart(3, '0'), 106, 9, rc);
    r.rect(11, 18, 95, 4, C.INK);
    r.rect(11, 18, Math.min(95, rpm * 0.48), 4, rc);
    for (let x = 6; x < 95; x += 6) r.rect(11 + x, 18, 1, 4, C.INK);
    const progress = clamp(s.survive / 45, 0, 1);
    const tenths = Math.ceil(Math.round(2700 * (1 - progress)) / 6);
    r.text('TIME', 11, 25, C.ICE);
    r.right((tenths / 10).toFixed(1).padStart(4, '0'), 106, 25, C.CREAM);
    r.rect(11, 34, 95, 4, C.INK); r.rect(11, 34, Math.round(95 * progress), 4, C.ICE);
    r.text('SCORE', 214, 9, C.GOLD); r.right(String(s.score).padStart(6, '0'), 309, 9, C.CREAM);
    r.text('SEEDS', 214, 20, C.MINT); r.right(String(this.save.seeds + (s.banked ? 0 : s.runSeeds)).padStart(3, '0'), 309, 20, C.CREAM);
    if (s.hits) { r.text('HITS', 214, 31, C.CORAL); r.right(String(s.hits).padStart(2, '0'), 309, 31, C.CREAM); }
    if (s.combo >= 2 && s.comboTimer > 0) {
      const txt = `COMBO x${s.combo}`, sc = 2;
      const pop = s.comboPop > 0 ? -Math.round(s.comboPop * 3) : 0;
      r.right(txt, 310, 52 + pop, C.GOLD, sc);
      r.rect(310 - r.textW(txt, sc), 70, r.textW(txt, sc) * (s.comboTimer / 3.2), 2, [0xff, 0xc5, 0x34]);
    }
    if (s.slowmo < 0.95) r.center('SLOW-MO', 5, C.ICE);
    if (s.trickTimer > 0 && s.trick) r.center(s.trickText, 201, C.GOLD, 2);
    if (s.caption && this.state !== STATE.CLEAR) {
      const cap = s.caption.text, bad = /SPINOUT|MARS|KO|BONK/.test(cap);
      r.center(cap, 219, bad ? C.CORAL : C.CREAM, 1, bad ? { jit: (i) => HUD_JITTER[(i + this.ticks) & 15] } : undefined);
    }
    if (this.state === STATE.CLEAR) {
      r.center('STAGE CLEAR!!', 178, C.GOLD, 2);
      r.center(`RANK ${this.rank}`, 197, this.rank === 'S' ? C.GOLD : C.MINT, 2);
      r.center(`[SPACE] ${this.save.stage === STAGES.length - 1 ? 'FINAL BOSS!!' : 'NEXT STAGE'}  [R] RETRY  [ESC] TITLE`, 223, C.CREAM);
    }
  }

  hudTutorial() {
    const r = this.r, s = this.sim;
    r.text('[ESC] TITLE', 244, 223, C.CREAM);
    if (this.state === STATE.INTRO) {
      r.text('TUTORIAL', 11, 10, C.GOLD);
      r.text('[SPACE] SKIP', 11, 223, C.MINT);
      return;
    }
    const step = Math.min(4, s.tutStep + 1);
    r.text(`STEP ${step}/4`, 71, 184, C.ICE);
    const prompts = ['HOLD [D] TO RUN', 'PRESS [W] / [S] TO STEER', 'HOLD [A] TO BRAKE', 'PRESS [SPACE] TO JUMP', 'TUTORIAL COMPLETE!!'];
    r.rect(128, 185, 122, 5, C.INK); r.rect(128, 185, 122 * clamp(s.tutProg, 0, 1), 5, C.MINT);
    r.center(prompts[s.tutStep], 200, s.tutStep === 4 ? C.GOLD : C.CREAM, 2);
    if (s.tutStep === 4) r.text('[SPACE] SKIP', 4, 223, C.CREAM);
  }

  // ---------------- boss render ----------------
  renderBoss() {
    const r = this.r, s = this.sim, B = s.boss;
    r.setLight('arena');
    r.clear(16, 15, 27);
    r.fog = { near: 14, rate: 0.018, max: 0.55, color: [32, 33, 26] };
    let eye = [0, 5.45, -8.10], tgt = [0, 1.95, 0], fov = 1.05;
    if (B.phase === 0) {
      const k = smooth((B.timer - 100) / 68);
      eye = [0, lerp(2.21, 5.45, k), lerp(-4.28, -8.10, k)]; tgt = [0, lerp(3.03, 1.95, k), lerp(2.0, 0, k)]; fov = lerp(0.824, 1.05, k);
      this.cam.snap = true;
    }
    if (s.fail) { const F = s.fail.pos; tgt = [F[0] * 0.5, Math.max(1, F[1]), F[2] * 0.5]; }
    this.applyCam(eye, tgt, fov, 0.12, s.shake * 0.6 + (B.stun > 100 ? 0.3 : 0));
    drawStage(r, this.pack, this.stage, s);
    drawDishActors(r, this.pack, s, this.save, !!s.fail);
    if (s.fail) this.drawRagdoll();
    drawOrbs(r, this.pack, s);
    drawBoss(r, this.pack, B, this.ticks);
    for (const q of s.particles) r.billboard([q.x, q.y, q.z], 0.05, q.c);
    r.fog = null;
    r.postGain();
    if (s.flash > 0.4) r.rect(0, 0, W, H, [255, 35, 24], (s.flash - 0.4) * 0.85);
    // letterbox matte during the entrance (hud_boss_matte)
    if (B.phase === 0) {
      const m = B.timer < 140 ? 25 : Math.round(25 * smooth((168 - B.timer) / 28));
      r.rect(0, 0, W, m, [0, 0, 0]); r.rect(0, H - m, W, m, [0, 0, 0]);
      if (B.timer > 60) { r.center('B O S S', 70, C.CORAL, 2); r.center('LORD CHEEKPUFF', 92, C.GOLD, 2); }
      return;
    }
    if (B.result) {
      r.center('BOSS CLEAR!!', 5, C.GOLD, 2);
      r.center('+25 SEEDS', 176, C.MINT, 2);
      r.center(`RANK ${B.result === 'win' ? 'S' : rankFor(s.score, s.hits)}   SCORE ${s.score}`, 197, C.CREAM, 2);
      r.center('[SPACE] ENDING  [R] REMATCH  [ESC] TITLE', 220, C.CREAM);
      return;
    }
    // top row
    r.text('LORD CHEEKPUFF', 9, 4, C.CREAM);
    r.text('HP', 102, 4, C.CREAM);
    for (let i = 0; i < 3; i++) r.rect(117 + 14 * i, 5, 11, 6, i < B.hp ? C.CORAL : C.INK);
    const ticksLeft = Math.max(0, 2700 - B.fight);
    const seconds = Math.ceil(ticksLeft / 60), ink = seconds <= 5 ? C.CORAL : C.GOLD;
    r.rect(226, 5, 62, 5, C.INK); r.rect(227, 6, Math.ceil(ticksLeft / 45), 3, ink);
    r.text(String(seconds).padStart(2, '0') + 'S', 294, 4, ink);
    r.text('SCORE', 9, 227, C.GOLD); r.text(String(s.score).padStart(6, '0'), 45, 227, C.CREAM);
    if (s.hits) { r.text('HITS', 9, 216, C.CORAL); r.right(String(s.hits).padStart(2, '0'), 57, 216, C.CREAM); }
    if (B.stun > 0) r.center('STUN!', 227, C.MINT);
    else if (B.open) {
      const canSpin = s.ownedSkills & SKILL.SPIN_CHARGE;
      r.center(canSpin ? 'SPIN TO HIT!' : 'SURVIVE 45S!', 227, canSpin ? C.GOLD : C.ICE);
    }
    if (s.trickTimer > 0 && s.trick) r.center(s.trickText, 190, C.GOLD, 1);
    if (s.caption) r.center(s.caption.text, 205, /BONK/.test(s.caption.text) ? C.CORAL : C.CREAM, 1);
  }

  // ---------------- shop render ----------------
  renderShop() {
    const r = this.r, S = this.shop, t = this.ticks / 60;
    // During the first half of the enter wipe the title is still shown.
    if (S.trans > 0 && S.trans < 0.5 && !S.exiting) { this.renderTitle(); this.wipe(S.trans); return; }
    if (S.trans >= 0.5 && S.exiting) { this.renderTitle(); this.wipe(S.trans); return; }
    r.setLight('shop');
    const shot = S.menu === 'talk' ? this.dialogue.shot : S.menu === 'root' ? SHOT.WIDE_COUNTER : SHOT.CUSTOMIZE_ORBIT;
    let eye, tgt, fov = 0.9;
    if (S.menu === 'upgrade') {
      const angle = 0.42 * this.t;
      // Keep the face in the gap between the names and the REQ column.
      const sin = Math.sin(angle), cos = Math.cos(angle);
      eye = [2.16 * sin, 0.86, -0.1 - 2.16 * cos];
      tgt = [-0.06 * cos, 0.02, -0.1 - 0.06 * sin];
      fov = 0.92;
    } else if (shot === SHOT.CUSTOMIZE_ORBIT) {
      const booth = S.revealType === 2;
      const remaining = booth ? (90-S.revealTimer)/10 : (93-S.revealTimer)/7;
      const pull = S.revealType ? smooth(Math.min(S.revealTimer/10,remaining)) : 0;
      const distance = 1.86 + (booth ? .82 : .17)*pull;
      eye = [distance*Math.sin(S.angle), .86+(booth ? .21 : .07)*pull, -distance*Math.cos(S.angle)];
      tgt = [0,.20+(booth ? .51 : .15)*pull,0];
      fov = 1.10;
    }
    else if (shot === SHOT.CLERK_CLOSE) { eye = [0.1, 2.75, -2.3]; tgt = [0.54, 2.55, 2.6]; fov = 0.8; }
    else if (shot === SHOT.HAMSTER_REACT) { eye = [-0.55, 0.55, -1.7]; tgt = [0, 0.3, -0.1]; fov = 0.8; }
    else { eye = [2.4, 1.92, -4.1]; tgt = [-0.16, 1.2, 0.6]; fov = 1.04; }
    if (S.lastShot !== shot) { this.cam.snap = true; S.lastShot = shot; }
    this.applyCam(eye, tgt, fov, shot === SHOT.CUSTOMIZE_ORBIT ? 1 : 0.2);
    // The legacy renderer advances through clips in TALK order. Seed its
    // per-renderer pose cache from the script, even on a direct campaign entry.
    const D = this.dialogue;
    const slot = D.active ? [0, 1, -1, 2, 3][D.line.motion] : -1;
    if (D.active) {
      let pose = drawShop.clerks?.get(r);
      if (!pose || this.ticks - pose.tick > 96 || pose.tick > this.ticks) {
        drawShop(r, this.pack, t - 1 / 60, false, this.save, 1, false, S);
        pose = drawShop.clerks.get(r);
      }
      pose.speaking = slot >= 0 && pose.current === slot;
      pose.next = slot;
      if (slot < 0) pose.current = -1;
      pose.start = this.ticks - D.age;
    }
    r.clearGradient([58, 44, 40], [26, 20, 24]);
    const room = this.pack.meshes[STAGES[0].mesh];
    r.drawMesh(room, { tex: this.pack.textures[room.tex], model: SHOP_ROOM, tint: [0.52, 0.52, 0.52] });
    const talking = slot >= 0;
    const pop = [.84,.82,.85,.94,1.06,1.14,1.16,1.12,1.06,1,.96,.95,.97,1,1.02,1.01];
    const squash = S.revealType ? pop[S.revealTimer - (S.tab ? 67 : 55)] : undefined;
    drawShop(r, this.pack, t, talking, this.save, squash, S.menu === 'talk' && shot === SHOT.HAMSTER_REACT, S);
    r.postGain();
    // HUD
    if (S.menu === 'root') {
      shopBand(r, 190, 13);
      SHOP_ROOT.forEach((label, i) => {
        const x = [34, 92, 180, 256][i], selected = i === S.cur;
        if (selected) shopText(r, '>', x - 10, 201, C.GOLD);
        shopText(r, label, x, selected ? 201 : 203, selected ? C.GOLD : C.CREAM);
      });
      shopText(r, '[A/D] SELECT   [SPACE] OK', 85, 222, C.ICE);
    } else if (S.menu === 'upgrade') this.hudUpgrades();
    else if (S.menu === 'customize') {
      if (S.revealType) return;
      const names = WARDROBE[S.tab], key = S.tab ? 'costume' : 'coat';
      const first = Math.max(0, Math.min(names.length - 5, S.item - 2));
      shopBand(r, 148, 23);
      shopText(r, '[A/D]  ' + key.toUpperCase(), 32, 154, C.GOLD);
      const balance = 'SEEDS: ' + this.save.seeds;
      shopText(r, balance, 281 - r.textW(balance), 154, C.MINT);
      for (let i = first; i < first + 5; i++) {
        const y = 167 + (i-first)*11, own = this.save[key+'s'] & (1 << i), eq = this.save[key] === i;
        if (i === S.item) shopText(r, '>', 22, y, C.GOLD);
        shopText(r, names[i], 34, y, i === S.item ? C.GOLD : C.CREAM);
        const status = eq ? 'EQUIPPED' : own ? 'OWNED' : i ? String(wardPrice(S.tab, i)) : 'FREE';
        shopText(r, status, 281 - r.textW(status), y, eq ? C.MINT : own ? C.ICE : C.CREAM);
      }
      shopText(r, '[W/S] SELECT   [SPACE] BUY/EQUIP   [ESC] BACK', 20, 226, C.ICE);
    } else if (S.menu === 'talk') this.hudTalk();
    if (S.trans > 0) this.wipe(S.trans);
  }

  hudUpgrades() {
    const r = this.r, { seeds, skills } = this.save, cur = this.shop.upgrade;
    shopBand(r, 158, 29);
    shopText(r, 'UPGRADES', 10, 15, C.CREAM);
    const balance = 'SEEDS: ' + seeds;
    shopText(r, balance, 310 - r.textW(balance), 15, C.GOLD);
    UPGRADES.forEach((skill, i) => {
      const y = 38 + i * 15, owned = skills & skill.bit, need = missingSkill(skill, skills);
      if (i === cur) shopText(r, '>', 10, y, C.GOLD);
      if (skill.req) shopText(r, '+', 22, y, C.ICE);
      shopText(r, skill.name, skill.req ? 34 : 22, y, i === cur ? C.GOLD : [0xe8, 0xe6, 0xe5]);
      if (!owned && need) shopText(r, 'REQ ' + need.short, 202, y, C.AMBER);
      const status = owned ? 'OWNED' : String(skill.price);
      const color = owned ? C.MINT : need ? [0xd7, 0xb6, 0x78] : seeds >= skill.price ? C.GOLD : [0xed, 0x84, 0x7e];
      shopText(r, status, 310 - r.textW(status), y, color);
    });
    const skill = UPGRADES[cur], owned = skills & skill.bit, need = missingSkill(skill, skills);
    r.center(skill.cmd, 172, C.ICE, 2);
    r.center(skill.effect, 194, C.CREAM);
    const hint = owned ? '[SPACE] OWNED' : need ? 'NEED ' + need.name : '[SPACE] UNLOCK';
    shopText(r, '[W/S] SELECT', 22, 222, C.ICE);
    shopText(r, hint, (W - r.textW(hint)) / 2, 222, owned ? C.MINT : need ? C.AMBER : C.GOLD);
    shopText(r, '[ESC] BACK', 238, 222, C.ICE);
  }

  hudTalk() {
    const r = this.r, D = this.dialogue;
    shopBand(r, 190, 23);
    const { speaker, mood, text } = D.line;
    r.text(speaker.toUpperCase(), 16, 195, speaker === 'clerk' ? C.GOLD : C.MINT);
    const shake = mood === 'shake', fixed = text.startsWith('...') ? 3 : 0;
    const scale = text.length >= 24 ? 1 : 2;
    r.text(D.text, 16, scale === 2 ? 210 : 213, C.CREAM, scale, {
      jit: shake ? i => i < fixed ? 0 : HUD_JITTER[(i + (this.ticks >> 1)) & 15] : null,
      wave: i => {
        if (i < fixed) return 0;
        if (shake) return HUD_BURST[(5 * i + (this.ticks >> 1)) & 15];
        if (mood === 'wave') return HUD_WAVE[((this.ticks >> 1) - i * 3) & 31];
        if (mood === 'hop') return HUD_WAVE[(this.ticks - i * 3) & 31] >> 1;
        return 0;
      },
    });
    if (D.done) {
      // exact 90-degree rotated 2x '>' with (+2,+2) INK drop, 1 s ping-pong
      const x0 = 292, y0 = 212 + Math.round(Math.min(D.bob, 60 - D.bob) / 10);
      CHEVRON.forEach((row, y) => [...row].forEach((ch, x) => {
        if (ch === '*') r.pset(x0 + x, y0 + y, C.GOLD);
        else if (ch === '#') r.pset(x0 + x, y0 + y, C.INK);
      }));
    }
  }

  wipe(t) {
    // diagonal shutter: blades close then open across the swap point (tick 17 of 33)
    const r = this.r, cover = t < 0.5 ? t * 2 : (1 - t) * 2;
    const band = 24;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const d = ((x + y * 1.4) % band) / band;
      if (d < cover) r.fb[y * W + x] = 0xff1b0f10;
    }
  }

  // ---------------- test / debug hooks ----------------
  debugEnter(scene) {
    if (scene === 'title') this.enter(STATE.TITLE);
    else if (scene === 'legend') this.enter(STATE.LEGEND);
    else if (scene === 'shop') this.enter(STATE.SHOP);
    else if (scene === 'talk') { this.enter(STATE.SHOP); this.shop.menu = 'talk'; this.dialogue.start(); }
    else if (scene === 'customize') { this.enter(STATE.SHOP); this.shop.menu = 'customize'; }
    else if (scene === 'upgrade') { this.enter(STATE.SHOP); this.shop.cur = 2; this.shop.menu = 'upgrade'; }
    else if (scene === 'boss') this.enter(STATE.BOSS);
    else if (scene === 'tutorial') this.enter(STATE.INTRO, { mode: 'tutorial' });
    else if (scene.startsWith('stage')) { this.save.stage = (+scene.slice(5) || 0) % 8; this.save.tutDone = true; this.enter(STATE.INTRO, { mode: 'stage' }); }
  }
}

const SHOP_ROOM = m4.mul(m4.trans(0, -2.82, 0), m4.scale(1.24 * 0.36, 2.28 * 0.36, 1.24 * 0.36));

// Match hud_font.asm's single-pixel keyline against the moving shop background.
function shopText(r, text, x, y, color, scale = 1) {
  for (let i = 0; i < text.length; i++) {
    const px = x + 6 * i * scale, ch = text[i];
    r.glyph(ch, px - 1, y, C.INK, scale); r.glyph(ch, px + 1, y, C.INK, scale);
    r.glyph(ch, px, y - 1, C.INK, scale); r.glyph(ch, px, y + 1, C.INK, scale);
  }
  r.text(text, x, y, color, scale);
}

// hud_band dims the live pixels to half or quarter light, preserving the scene.
const SHOP_BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
function shopBand(r, top, maxLevel) {
  for (let y = top; y < H; y++) {
    const level = Math.min(maxLevel, 2 * (y - top + 1));
    for (let x = 0; x < W; x++) {
      const d = level - SHOP_BAYER[(y & 3) * 4 + (x & 3)];
      if (d <= 0) continue;
      const i = y * W + x, c = r.fb[i];
      r.fb[i] = 0xff100909 + (d > 16 ? (c & 0xfcfcfc) >>> 2 : (c & 0xfefefe) >>> 1);
    }
  }
}

// ---------------- title hamster life (look-around, sniff, seed eating) ----------------
function newTitle(rng) {
  return { pitch: 0, yaw: 0, roll: 0, sniff: 0, from: [0, 0, 0], to: [0, 0, 0], turn: 0, turnTicks: 0, dwell: 30, idle: 0,
    waitTicks: 280 + (rng.u32() % 176), eat: 0, eatTotal: 0, chew: 0, chewPhase: 0, tick: 0 };
}
function stepTitleLife(T, rng, save, onEat) {
  T.tick++; T.idle++;
  // 6 Hz nose sniff while not eating
  T.sniff = T.eat > 0 ? 0 : 0.025 * Math.sin(T.tick / 60 * TAU * 6) * (Math.sin(T.tick * 0.013) > 0 ? 1 : 0.2);
  if (T.turn > 0) {
    T.turn--;
    const k = smooth(1 - T.turn / T.turnTicks);
    T.pitch = lerp(T.from[0], T.to[0], k); T.yaw = lerp(T.from[1], T.to[1], k); T.roll = lerp(T.from[2], T.to[2], k);
  } else if (T.dwell > 0) T.dwell--;
  else {
    // left / right / down glances with a hesitation, rarely straight at the camera
    const looks = [[0.1, 0.55, 0.08], [0.1, -0.5, -0.08], [0.42, 0.15, 0], [0.32, -0.25, 0.05], [-0.05, 0.0, 0.0], [0.2, 0.7, 0.1]];
    const L = looks[rng.u32() % looks.length];
    T.from = [T.pitch, T.yaw, T.roll]; T.to = L.map(v => v * (0.8 + rng.f() * 0.4));
    T.turnTicks = T.turn = 8 + (rng.u32() % 14); T.dwell = 40 + (rng.u32() % 120);
  }
  if (T.eat > 0) {
    T.eat--;
    T.chewPhase += 0.55 + 0.25 * Math.sin(T.tick * 0.05);  // irregular bite rhythm
    T.chew = Math.max(0, Math.sin(T.chewPhase)) * (Math.sin(T.tick * 0.021) > -0.3 ? 1 : 0.1);
    T.to = [0.38, 0.05, 0];
    if (!T.eat) { T.chew = 0; T.waitTicks = 280 + (rng.u32() % 176); T.idle = 0; }
  } else if (T.idle > T.waitTicks && save.seeds > 0) {
    save.seeds--; T.eat = 110 + (rng.u32() % 204); T.idle = 0; onEat();
    T.from = [T.pitch, T.yaw, T.roll]; T.to = [0.38, 0.05, 0]; T.turnTicks = T.turn = 12;
  }
}

function wardPrice(tab, id) {
  return id ? (tab ? id + 9 : (id + 8) >> 1) : 0;
}

function buildLogoMask() {
  const w = 152, h = 38, m = new Uint8Array(w * h);
  const put = (str, x0, y0, s) => {
    for (let i = 0; i < str.length; i++) {
      const g = (str.charCodeAt(i) - 32) * 8;
      for (let r = 0; r < 7; r++) for (let b = 0; b < 6; b++) if (HUD_FONT[g + r] & (0x80 >> b))
        for (let yy = 0; yy < s; yy++) for (let xx = 0; xx < s; xx++) {
          const x = x0 + (i * 6 + b) * s + xx, y = y0 + r * s + yy;
          if (x >= 0 && y >= 0 && x < w && y < h) m[y * w + x] = 1;
        }
    }
  };
  put('THE HAMSTER', 11, 0, 2);
  put('DUMPSTER', 4, 16, 3);
  return m;
}
