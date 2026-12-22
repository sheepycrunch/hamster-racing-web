// Inspectable JS state machine for component tests. main.js, preview.mjs
// and the comparison tools use the shared ASM implementation in runtime.js.
import { W, H, m4, lerp } from './renderer.js?v=2e0cc4da';
import { abi as A, prepareCore } from './core.js?v=2e0cc4da';
import { Sim, CUP_SLOPE, OMEGA100, OMEGA_MAX, POSE, ATK, SKILL, LESSON, clamp, smooth, trackPoint, trackSurface, rivalPosition, rankFor, Rng, TAU,
  BOSS_FIGHT_TICKS, CLAW_CENTER_SPIN, CLAW_MULTI_SLAM, CLAW_WEAK_TICKS } from './sim.js?v=2e0cc4da';
import { currentStorage, loadSave, SAVE_KEY } from './save.js?v=2e0cc4da';
import { Dialogue, SHOT } from './dialogue.js?v=2e0cc4da';
import { STORY } from './story_data.js?v=2e0cc4da';
import { SFX } from './audio.js?v=2e0cc4da';
import { buildLogoMask, LOGO_INK } from './font.js?v=2e0cc4da';
import { STAGES, TUTORIAL_STAGE, WARDROBE, shopScale, drawStage, drawDishActors, drawTitleScene, drawHand, drawShop, drawBoss, drawOrbs,
  hamsterRig, hamsterModel, drawHamster, drawGameOver, tutorialSpot, TEX } from './scene.js?v=2e0cc4da';

const makePreview = await prepareCore();
const C = { INK: [0x10, 0x0f, 0x1b], CREAM: [0xff, 0xf4, 0xd1], MINT: [0x67, 0xff, 0xac], GOLD: [0xff, 0xdb, 0x56],
  AMBER: [0xff, 0xb7, 0x69],
  ORANGE: [0xff, 0x8a, 0x37], CORAL: [0xff, 0x4e, 0x45], LILAC: [0xca, 0xb9, 0xef], ICE: [0x8d, 0xe4, 0xff], WHITE: [255, 255, 255] };
const LEGEND = ['LONG AGO, IN THE PLASTIC VOID...', 'A TINY BEAST DEFIED CENTRIFUGAL LAW...', '...WE CALLED HIM...'];
const HUD_WAVE = [0, 0, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 0, 0, 0, -1, -1, -1, -2, -2, -2, -2, -2, -2, -2, -1, -1, -1, 0];
const HUD_JITTER = [0, 1, 0, -1, 0, 1, 1, 0, -1, 0, -1, -1, 0, 1, 0, -1];
const HUD_BURST = [-2, 0, 1, -1, 2, 0, -1, 1, 0, -2, 1, 0, 2, -1, 1, -1];
const CHEVRON = ['**          **  ', '**          **  ', '  **      **  ##', '  **      **  ##', '    **  **  ##  ',
  '    **  **  ##  ', '      **  ##    ', '      **  ##    ', '        ##      ', '        ##      '];
const HZ = 60, ROUND_SECONDS = 30;
const SHUTTER_TICKS = 33, SWAP_TICK = 17;
const BOSS_VIEW = { eye: [0, 5.45, -8.10], tgt: [0, 1.95, 0], fov: 1.05, shake: 0 };
const SLAM_AT = 372, SHINE_AT = 411, HOLD_AT = 444, PAN_AT = 504, TITLE_AT = 576;
const SHOP_ROOT = ['TALK', 'CUSTOMIZE', 'UPGRADE', 'EXIT'];
const UPGRADES = [
  { bit: SKILL.DASH, name: 'HYPER DASH', short: 'DASH', price: 6, effect: '5X SPEED + SMASH RIVALS' },
  { bit: SKILL.BACKFLIP, name: 'BACK FLIP', price: 8, effect: 'DODGE BACKWARD (+220)' },
  { bit: SKILL.BARREL_ROLL, name: 'BARREL ROLL', price: 10, effect: 'ROLL SIDEWAYS (+200)' },
  { bit: SKILL.FRONTFLIP, req: SKILL.DASH, name: 'FRONT FLIP', price: 12, effect: 'FLIP AFTER DASH (+250)' },
  { bit: SKILL.DRIFT, name: 'HOT DRIFT', price: 15, effect: 'FLAME SLIDE + SMASH (+180)' },
  { bit: SKILL.SPIN_CHARGE, name: 'SPIN CHARGE', short: 'SPIN', price: 18, effect: 'SPIN ATTACK (+120)' },
  { bit: SKILL.AXEL, req: SKILL.SPIN_CHARGE, name: 'TRIPLE AXEL', price: 24, effect: 'LANDING SHOCKWAVE (+600)' },
];
function missingSkill(skill, skills) {
  if (!skill.req || (skills & skill.req)) return null;
  return UPGRADES.find(parent => parent.bit === skill.req);
}
const STATE = { LEGEND: 'legend', TITLE: 'title', GRAB: 'grab', INTRO: 'intro', PLAY: 'playing', FAIL: 'fail', OVER: 'gameover',
  CLEAR: 'clear', SHOP: 'shop', BOSS: 'boss' };

// audio.asm events, in AEV bit order. Gains are Q12 and variable base rates are Q16.
const CUES = {
  step: [SFX.STEP, 2048, 61440], squeak: [SFX.SQUEAK, 1510, 61440], bump: [SFX.BUMP, 2220, 61440],
  spinout: [SFX.SPINOUT, 2000, 61440], splat: [SFX.SPLAT, 2660, 61440], nearmiss: [SFX.SQUEAK, 1450, 73728],
  grab: [SFX.HAND_GRAB, 3020], fanfare: [SFX.FANFARE, 2400], title: [SFX.VOICE_TITLE, 3840],
  fail: [SFX.FAIL_RISER, 2400], seed: [SFX.SEED, 2304], legend1: [SFX.LEGEND1, 3840],
  legend2: [SFX.LEGEND2, 3840], legend3: [SFX.LEGEND3, 3840], sting: [SFX.STING, 2224],
  spray: [SFX.SPRAY_PAINT, 3000], riser: [SFX.DRILLY_RISER, 3000], curtain: [SFX.CURTAIN_SWAP, 3000],
};
const LAUGH = [[104032, 3520], [87480, 3072], [73562, 3200]];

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

export class Game {
  constructor(pack, raster, audio) {
    this.pack = pack; this.r = raster; this.audio = audio;
    this.input = new Input();
    this.save = loadSave(currentStorage());
    this.rng = new Rng((Math.random() * 0x100000000) | 1);
    this.audioSeed = 0x51c0ffee;
    this.ticks = 0;
    this.bestTime = 0; // GS_BEST_TIME is session-local, measured in seconds.
    this.introVariant = 0;
    this.cam = { eye: [0, 3, -6], tgt: [0, 1, 0], fov: 1.08, shake: 0, snap: true };
    this.dialogue = new Dialogue({
      onTalk: (s, p) => this.audio?.talk(s, p),
      onSqueak: () => {
        this.stopDialogue(false);
        const pip = this.dialogue.scene === 'shop_talk' && this.dialogue.idx === 5;
        this.reply = this.emitSfx(SFX.SQUEAK, 1510 / 4096, pip ? 73562 / 65536 : 1);
      },
      onRest: (skip = false) => this.stopDialogue(skip),
    }, STORY); // English reference renderer. The browser uses the bilingual Wasm HUD.
    this.logoMask = buildLogoMask();
    this.enter(STATE.LEGEND);
  }

  stateName() { return this.state; }
  persist() { try { currentStorage()?.setItem(SAVE_KEY, JSON.stringify(this.save)); } catch { /* private mode */ } }

  enter(state, opts = {}) {
    this.state = state; this.t = 0; this.st = 0; // seconds / ticks in state
    this.storyWipe = this.transition = null;
    this.chase = null;
    this.playView = null;
    this.rimReveal = null;
    this.motionFrom = null;
    this.cam.snap = true;
    switch (state) {
      case STATE.LEGEND:
        this.leg = { spoken: 0, slammed: false };
        this.title = newTitle();
        break;
      case STATE.TITLE:
        this.sim = null; this.mode = 'stage'; this.introVariant = 0;
        this.title ??= newTitle();
        interruptMeal(this.title);
        stepTitleLook(this.title, this.rng);
        break;
      case STATE.GRAB: this.cue('grab'); break;
      case STATE.INTRO:
      case STATE.BOSS: {
        this.title = null;
        this.mode = state === STATE.BOSS ? 'boss' : opts.mode || 'stage';
        this.sim = new Sim(this.mode, { stage: this.save.stage, seed: (Math.random() * 1e9) | 0, skills: this.save.skills,
          rimSweatSeen: this.rimSweatSeen });
        this.stage = this.mode === 'tutorial' ? TUTORIAL_STAGE : STAGES[this.save.stage];
        this.slowAcc = 0;
        if (state === STATE.BOSS) this.cue('sting');
        break;
      }
      case STATE.SHOP:
        this.sim = null;
        this.title ??= newTitle();
        this.shop = { menu: 'root', cur: 0, item: 0, upgrade: 0, trans: opts.trans ?? 0, exiting: false,
          tab: 0, angle: .10, revealType: 0, revealTimer: 0, revealPendingId: 0, revealPrevId: 0,
          revealApplied: false, musicStart: this.ticks, title: this.title };
        this.dialogue.reset();
        stepTitleLook(this.title, this.rng);
        break;
      case STATE.CLEAR: {
        const s = this.sim;
        const { stage, unlocked } = this.save;
        if (s.mode === 'stage' && stage >= unlocked && stage < STAGES.length - 1) {
          this.save.unlocked = stage + 1; // bankRun persists this alongside seeds and score.
        }
        this.beginVictory();
        break;
      }
      case STATE.OVER: this.bankRun(); this.cue('fail'); break;
    }
  }

  // GS_SEEDS is live. Persist pickups and lost seeds even when the run is interrupted.
  syncSeeds() {
    const s = this.sim;
    if (s.mode !== 'stage') return false;
    const delta = s.runSeeds - (s.savedSeeds || 0);
    if (!delta) return false;
    this.save.seeds = Math.max(0, this.save.seeds + delta) >>> 0;
    s.savedSeeds = s.runSeeds;
    return true;
  }

  bankRun() {
    const s = this.sim;
    if (!s || s.banked) return;
    s.banked = true;
    this.syncSeeds();
    if (s.boss?.result === 'win' && !s.boss.hp) this.save.seeds = (this.save.seeds + 25) >>> 0;
    if (!s.boss) this.bestTime = Math.max(this.bestTime, s.survive);
    this.save.best = Math.max(this.save.best, s.score); // legacy web high score, separate from the BEST clock
    this.persist();
  }

  beginVictory() {
    const s = this.sim;
    this.rank = s.boss?.counters ? 'S' : rankFor(s.score, s.hits);
    Object.assign(s.p, { panic: 0, vr: 0, vy: 0, h: 0, pose: POSE.RUN, running: true, spinYaw: 0 });
    Object.assign(s, { attack: ATK.NONE, coast: 0, dashSpeed: 0, chargeT: 0, driftDir: 0,
      driftHot: false, trickTimer: 0, flash: 0, shake: 0, slowmo: 1, slowT: 0, cine: null, shock: null });
    s.ghosts.length = s.enemyProjs.length = s.cases.length = s.muzzles.length = 0;
    s.rivals.forEach(v => { v.state = 0; v.next = Infinity; });
    if (s.boss) {
      this.st = this.t = 0;
      Object.assign(s.boss, { phase: 3, timer: 0, cast: 0, open: false, stun: 0, laughAge: null });
      s.boss.orbs.length = 0;
    }
    if (!s.finished) s._finish();
    this.victoryPose();
    this.bankRun();
  }

  emitSfx(slot, gain = 1, rate = 1) { return this.audio?.play(slot, { gain, rate, minGap: 0 }); }

  stopDialogue(stopReply = true) {
    this.audio?.stopTalk(stopReply);
    if (!stopReply) return;
    this.reply?.stop?.();
    this.reply = null;
  }

  cue(name) {
    const [slot, gain, base] = CUES[name];
    let rate = 1;
    if (base) {
      this.audioSeed = (Math.imul(this.audioSeed, 1664525) + 1013904223) >>> 0;
      rate = (base + (this.audioSeed >>> 19)) / 65536;
    }
    return this.emitSfx(slot, gain / 4096, rate);
  }

  startRun() {
    if (!this.save.tutDone) this.enter(STATE.INTRO, { mode: 'tutorial' });
    else this.enter(STATE.INTRO, { mode: 'stage' });
  }

  // ======================= 60 Hz tick =======================
  tick(dt = 1 / 60) {
    const inp = this.input.frame();
    this.ticks++;
    if (this.state === STATE.SHOP && this.shop.menu === 'demo') {
      const s = this.shop;
      s.demoTick = (s.demoTick + 1) % A.DEMO_TICKS;
      if (s.guard) --s.guard;
      if ((!s.guard && inp.edge.has('SPACE')) ||
          (s.guard <= A.DEMO_GUARD_TICKS - A.DEMO_ESC_TICKS && inp.edge.has('ESC'))) {
        s.menu = 'upgrade';
        this.cue('step');
      }
      this.music();
      return;
    }
    if (this.sim?.rimFocus && !inp.edge.has('ESC') && !inp.edge.has('R')) {
      this.sim.step(inp);
      this.music();
      return;
    }
    this.st++;
    this.t = dt === 1 / HZ ? this.st / HZ : this.t + dt;
    const e = inp.edge;
    if (this.transition) this.tickWipe(e);
    else if (e.has('ESC') && ![STATE.LEGEND, STATE.TITLE, STATE.SHOP].includes(this.state)) {
      this.bankRun();
      this.enter(STATE.TITLE);
    } else switch (this.state) {
      case STATE.LEGEND: this.tickLegend(inp); break;
      case STATE.TITLE: this.tickTitle(inp); break;
      case STATE.GRAB:
        if (this.st === 36) this.cue('squeak');
        if (this.st >= 81) this.startRun();
        break;
      case STATE.INTRO: this.tickIntro(inp); break;
      case STATE.PLAY: case STATE.FAIL: this.tickPlay(inp); break;
      case STATE.OVER: this.tickOver(inp); break;
      case STATE.CLEAR: this.tickClear(inp, dt); break;
      case STATE.SHOP:
        this.tickShop(inp);
        if (this.state === STATE.SHOP && this.st > 0) {
          const S = this.shop;
          if (S.menu === 'customize') {
            S.angle += S.revealType ? (.10 - S.angle) * .25 : .007;
            if (S.angle >= Math.PI + .1) S.angle -= TAU;
          }
          stepTitleLook(this.title, this.rng);
        }
        break;
      case STATE.BOSS: this.tickBoss(inp); break;
    }
    if (this.state === STATE.PLAY || this.state === STATE.FAIL) this.trackCamera();
    this.music();
  }

  beginWipe(scene = null, exiting = false) {
    this.transition = { scene, exiting, tick: 0 };
    if (scene) this.storyWipe = this.transition;
    if (exiting) this.shop.exiting = true;
  }

  // Keep the current scene and BGM until the screen is fully black. Both sides lock input.
  tickWipe(edge) {
    const wipe = this.transition;
    if (wipe.scene && edge.has('ESC')) { this.finishStory(wipe.scene); return; }
    const tick = ++wipe.tick;
    if (tick === SWAP_TICK) {
      this.enter(wipe.exiting ? STATE.TITLE : STATE.SHOP);
      this.transition = wipe;
      if (wipe.scene) {
        this.shop.menu = 'talk';
        this.dialogue.start(wipe.scene);
      }
    } else if (this.state === STATE.TITLE || this.state === STATE.SHOP) {
      stepTitleLook(this.title, this.rng);
    }
    if (tick >= SHUTTER_TICKS) {
      this.transition = null;
      if (wipe.exiting) this.shop.exiting = false;
    }
    if (this.shop) this.shop.trans = this.transition ? tick / SHUTTER_TICKS : 0;
  }

  music() {
    const a = this.audio;
    if (!a) return;
    const state = this.state, s = this.sim;
    let slot = -1;
    if (state === STATE.TITLE) slot = SFX.BGM_TITLE;
    else if (state === STATE.SHOP) slot = SFX.BGM_SHOP;
    else if (state === STATE.CLEAR || (state === STATE.BOSS && s.boss.result === 'win')) slot = SFX.BGM_CLEAR;
    else if (s) slot = this.mode === 'tutorial' ? SFX.BGM_TUTORIAL : SFX.BGM_LOOP;
    const slow = s && s.slowmo < .95 ? Math.max(s.slowmo, .45) : 1;
    const rate = slot === SFX.BGM_LOOP ? slow * (s.p.panic > .5 ? 1.28 : 1) : 1;
    const gain = slot < 0 ? 0 : !s ? 1248 : state === STATE.OVER ? 256 : 1516;
    a.playBgm(slot, 512 / 22050);
    a.setMusicGain(gain / 4096);
    const pitch = roundEven(rate * 65536) / 65536;
    if (a.setMusicRate) a.setMusicRate(pitch);
    else {
      // Older WebAudio mixers expose only the active source.
      const param = a.bgm?.src?.playbackRate;
      if (param && (this.musicParam !== param || this.musicPitch !== pitch)) {
        param.linearRampToValueAtTime(pitch, a.ctx.currentTime + 512 / 22050);
        this.musicParam = param; this.musicPitch = pitch;
      }
    }
    a.setWhirr(s && state !== STATE.INTRO ? clamp(s.omega / OMEGA100, 0, 2) : 0, slow);
  }

  routeSim() {
    const a = this.audio, s = this.sim, B = s.boss;
    const events = new Set(s.events.map(ev => ev.type));
    // Native dispatch is a bitmask. The counter, final hit and defeat share one SPLAT.
    if (events.has('bossHit') || B?.result === 'win') events.add('splat');
    if (events.has('shock') && (!B || s.attack !== ATK.CHARGE)) { events.add('bump'); events.add('squeak'); }
    if (events.has('eject')) {
      events.delete('squeak');
      if (this.state !== STATE.FAIL && !s.caption?.text.startsWith('KO!!')) events.add('spinout');
    }
    if (events.has('squeak') && s.p.pose === POSE.AXEL && !B) events.add('sting');
    for (const name of ['step', 'squeak', 'bump', 'spinout', 'splat', 'nearmiss', 'fanfare', 'seed', 'sting']) {
      if (!events.has(name)) continue;
      if (name === 'step' && (B?.result || this.state === STATE.CLEAR)) continue;
      if (name === 'seed' && s.mode !== 'stage') continue;
      if (name === 'fanfare' && s.mode !== 'tutorial') continue;
      if (name === 'sting' && (B || (!s.tutFocus && s.p.pose !== POSE.AXEL))) continue;
      this.cue(name);
    }
    if (B && !B.result && !s.fail) {
      // Count boss steps, so a rematch or an early exit cancels the rest of the laugh.
      if (events.has('laugh') && B.laughAge == null) B.laughAge = 0;
      if (B.laughAge != null) {
        const age = B.laughAge++;
        if (age % 9 === 0) {
          const [q, gain] = LAUGH[age / 9];
          a?.clip(SFX.LEGEND2, 573, 2953, { rate: q / 65536, gain: gain / 4096 });
          if (age === 18) B.laughAge = null;
        }
      }
    }
    if (events.has('throw')) a?.clip(SFX.HAND_GRAB, 3258, 9373, { rate: 147123 / 65536, gain: 1344 / 4096, glideFrom: 278528 / 65536 });
  }

  // ---------------- legend intro ----------------
  tickLegend(inp) {
    const L = this.leg;
    // Poll the previous phase. A Space edge on the last shine tick cannot skip its hold.
    if (inp.edge.has('SPACE')) {
      if (this.st <= SLAM_AT) { this.st = SLAM_AT; this.t = this.st / HZ; }
      else if (this.st > HOLD_AT) { this.enter(STATE.TITLE); return; }
    }
    if (this.st < SLAM_AT) {
      const i = Math.floor(this.st / 132);
      if (!(L.spoken & (1 << i))) {
        L.spoken |= 1 << i;
        L.voice?.stop?.();
        L.voice = this.cue('legend' + (i + 1));
      }
    } else if (!L.slammed) {
      L.slammed = true;
      L.voice?.stop?.();
      this.cue('title');
    }
    if (this.st >= TITLE_AT) this.enter(STATE.TITLE);
    else if (this.st >= PAN_AT) stepTitleLook(this.title, this.rng);
  }

  // ---------------- title ----------------
  tickTitle(inp) {
    const e = inp.edge;
    if (this.idleMeal(inp)) {
      const dir = Number(e.has('D')) - Number(e.has('A'));
      if (dir) {
        this.save.stage = (this.save.stage + dir + STAGES.length) % STAGES.length;
        this.persist();
        this.cue('step');
      }
      if (e.has('C')) this.beginWipe();
      else if (e.has('SPACE') && this.save.stage <= this.save.unlocked) { this.enter(STATE.GRAB); return; }
    }
    stepTitleLook(this.title, this.rng);
  }

  // Only the two idle menus can spend seeds. Held keys and quick taps both interrupt a meal.
  idleMeal(inp) {
    const T = this.title;
    if (inp.any || inp.held.size || inp.edge.size) { interruptMeal(T); return true; }
    if (T.eat) {
      if (--T.eat === 0) { T.chew = T.regrip = 0; return false; }
    } else {
      T.waitTicks ||= randomTicks(this.rng, 280, 455);
      if (++T.idle < T.waitTicks || !this.save.seeds) return false;
      this.save.seeds--;
      this.persist();
      T.waitTicks = T.idle = T.dwell = T.turn = T.chewMode = T.chewLeft = 0;
      T.eat = T.eatTotal = randomTicks(this.rng, 110, 313);
      this.cue('squeak');
    }
    if (stepChew(T, this.rng)) this.cue('step');
    return false;
  }

  // ---------------- stage intro (hand lowers the hamster) ----------------
  tickIntro(inp) {
    const s = this.sim;
    if (this.st >= 204 || inp.edge.has('SPACE')) {
      this.enter(STATE.PLAY);
      s.omega = 2.2;
      s.p.strideRate = 4;
      if (this.mode !== 'tutorial') {
        s.cut('whip', 0.45);
        s.cine.param = s.omega / OMEGA_MAX;
      }
    } else if (this.mode !== 'tutorial' && this.st === 183) this.cue('squeak');
  }

  stepSim(inp) {
    const s = this.sim, boss = s.boss;
    const live = !s.fail && s.mode !== 'tutorial';
    // Sim._frame owns the clock, crossing priority, awards, input buffering
    // and end-of-round freeze on both moving and held frames.
    this.slowAcc += s.slowmo;
    const advance = this.slowAcc >= 1;
    const cut = s.cine;
    if (advance) {
      this.slowAcc--;
      if (live) this.motionFrom = s.playerPos();
      s.step(inp);
    } else s.bufferInput(inp);
    if (s.rimSweatSeen) this.rimSweatSeen = true;
    if (s.cine && s.cine !== cut) {
      if (boss) s.cine = null;
      else s.cine.param = s.omega / OMEGA_MAX;
    }
    if (advance || s.events.length || s.finished) this.routeSim();
    if (this.syncSeeds()) this.persist();
    if (!boss) this.bestTime = Math.max(this.bestTime, s.survive);
  }

  restart() {
    this.bankRun();
    if (this.mode === 'boss') this.enter(STATE.BOSS);
    else {
      this.introVariant = (this.introVariant + 1) % 3;
      this.enter(STATE.INTRO);
    }
  }

  tickPlay(inp) {
    const s = this.sim;
    if (inp.edge.has('R') && this.mode !== 'tutorial') { this.restart(); return; }
    const finishingLesson = this.mode === 'tutorial' && s.tutStep === LESSON.COMPLETE;
    if (finishingLesson && (s.tutDone >= 131 / HZ - 1e-6 || inp.edge.has('SPACE'))) {
      this.save.tutDone = true;
      this.save.stage = 0;
      this.persist();
      this.enter(STATE.INTRO);
      return;
    }
    this.stepSim(inp);
    if (s.fail) this.updateFailure();
    else if (this.mode === 'stage' && s.survive >= ROUND_SECONDS) this.enter(STATE.CLEAR);
  }

  updateFailure() {
    const s = this.sim;
    if (this.state === STATE.BOSS) {
      // The first flight frame must ease from the fixed arena view, even headless.
      this.chase = BOSS_VIEW;
      this.cam.snap = false;
    }
    if (this.state !== STATE.FAIL || this.failureKind !== s.fail.kind) {
      this.state = STATE.FAIL;
      this.failureKind = s.fail.kind;
      this.st = this.t = 0;
      s.ghosts.length = 0;
    }
    if (s.fail.over) this.enter(STATE.OVER);
  }

  tickOver(inp) {
    const s = this.sim;
    s.omega *= .96;
    if (s.omega <= .005) s.omega = 0;
    s._spin(1 / HZ); s._stepFx(1 / HZ);
    if (inp.edge.has('R') || (inp.edge.has('SPACE') && this.st >= 36)) this.restart();
  }

  tickClear(inp, dt) {
    if (inp.edge.has('R')) this.restart();
    else if (inp.edge.has('SPACE') && this.st >= HZ) this.beginWipe('stage_' + (this.save.stage + 1));
    else this.victoryLap(dt);
  }

  victoryLap(dt) {
    this.sim._jog(dt);
    this.sim._stepFx(dt);
    this.victoryPose();
  }

  victoryPose() {
    const s = this.sim, p = s.p;
    p.yaw = Math.PI - p.a;
    p.pitch = Math.cos(p.a) * s.tilt + .16 * s.omega / OMEGA_MAX;
    p.roll = -Math.sin(p.a) * s.tilt - Math.atan(CUP_SLOPE * p.r);
    p.squash = 1 - .048 * (s.omega / OMEGA_MAX) * Math.cos(2 * p.stride);
  }

  finishStory(scene) {
    this.storyWipe = this.transition = null;
    this.stopDialogue();
    this.dialogue.reset();
    if (this.shop) { this.shop.menu = 'root'; this.shop.trans = 0; }
    if (scene === 'shop_talk') return;
    if (scene === 'boss_clear') { this.enter(STATE.TITLE); return; }
    if (scene === 'stage_' + STAGES.length) { this.enter(STATE.BOSS); return; }
    this.save.stage = Math.min(this.save.stage + 1, STAGES.length - 1);
    this.persist();
    this.enter(STATE.SHOP);
  }

  // ---------------- boss ----------------
  tickBoss(inp) {
    const s = this.sim, B = s.boss;
    if (inp.edge.has('R')) { this.restart(); return; }
    const won = B.result === 'win' && !B.hp;
    if (won && inp.edge.has('SPACE')) { this.beginWipe('boss_clear'); return; }
    if (B.phase === 0 || won) {
      s.step({ held: new Set(), edge: new Set(), rel: new Set() });
      if (won) this.victoryPose();
      else {
        if (B.phase) this.st = this.t = 0;
        this.routeSim();
      }
      return;
    }
    this.stepSim(inp);
    if (s.fail) this.updateFailure();
    else if (B.result === 'win') this.beginVictory();
  }

  // ---------------- shop ----------------
  tickShop(inp) {
    const S = this.shop, e = inp.edge;
    if (S.menu === 'root' && !this.idleMeal(inp)) return;
    if (S.menu === 'talk') {
      const scene = this.dialogue.scene;
      if (e.has('ESC') || (scene === 'shop_talk' && e.has('C')) || !this.dialogue.tick(e.has('SPACE') || inp.click)) {
        this.finishStory(scene);
      }
      return;
    }
    if (S.revealType) {
      const t = ++S.revealTimer, coat = S.revealType === 1;
      if (t === (coat ? 36 : 39)) {
        this.save[coat ? 'coat' : 'costume'] = S.revealPendingId;
        S.revealApplied = true;
        this.persist();
      }
      if (!coat && t >= 21 && t <= 57 && (t - 21) % 6 === 0) this.cue('squeak');
      if (coat && t === 41) this.cue('riser');
      if (t === (coat ? 93 : 90)) S.revealType = 0;
      return;
    }
    if (e.has('ESC') || e.has('C')) {
      if (S.menu === 'root') this.beginWipe(null, true);
      else S.menu = 'root';
      return;
    }
    if (S.menu === 'customize') {
      if (e.has('A') || e.has('D')) {
        S.tab ^= 1;
        S.item = S.tab ? this.save.costume : this.save.coat;
        this.cue('step');
        return;
      }
    }
    const cursor = S.menu === 'root' ? 'cur' : S.menu === 'upgrade' ? 'upgrade' : 'item';
    const rows = S.menu === 'root' ? SHOP_ROOT.length : S.menu === 'upgrade' ? UPGRADES.length : WARDROBE[S.tab].length;
    const dir = Number(e.has('S') || e.has('D')) - Number(e.has('W') || e.has('A'));
    if (dir) { S[cursor] = (S[cursor] + dir + rows) % rows; this.cue('step'); }
    if (!e.has('SPACE')) return;
    if (S.menu === 'root') {
      if (S.cur === 3) { this.beginWipe(null, true); return; }
      S.menu = SHOP_ROOT[S.cur].toLowerCase();
      if (S.menu === 'talk') this.dialogue.start();
      return;
    }
    const sv = this.save;
    if (S.menu === 'upgrade') {
      const skill = UPGRADES[S.upgrade];
      const first = !(sv.skills & skill.bit);
      if (first && (missingSkill(skill, sv.skills) || sv.seeds < skill.price)) {
        this.cue('bump');
        return;
      }
      Object.assign(S, { menu: 'demo', demoSkill: S.upgrade, demoFirst: first, demoTick: 0, guard: A.DEMO_GUARD_TICKS });
      if (!first) { this.cue('step'); return; }
      sv.seeds -= skill.price; sv.skills |= skill.bit; this.cue('fanfare');
    } else {
      const key = S.tab ? 'costume' : 'coat', mask = 1 << S.item;
      const cost = sv[key+'s'] & mask ? 0 : wardPrice(S.tab, S.item);
      if (sv[key] === S.item || sv.seeds < cost) { this.cue('bump'); return; }
      sv.seeds -= cost;
      sv[key+'s'] |= mask;
      Object.assign(S, { revealType: S.tab + 1, revealTimer: 0, revealPendingId: S.item,
        revealPrevId: S.tab ? this.save.costume : 0, revealApplied: false });
      this.cue(S.tab ? 'curtain' : 'spray');
      if (!cost) return; // re-equipping an owned item only writes at the actual swap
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
    if (this.transition) this.wipe(this.transition.tick / SHUTTER_TICKS, this.transition.exiting);
  }

  applyCam(eye, tgt, fov, ease, shake = 0, cy = 0, bank = 0, projection = fov, tick = this.ticks) {
    const c = this.cam;
    if (c.snap || ease === 1) {
      c.eye = eye.slice(); c.tgt = tgt.slice(); c.fov = fov; c.snap = false;
    } else {
      for (let k = 0; k < 3; k++) { c.eye[k] = lerp(c.eye[k], eye[k], ease); c.tgt[k] = lerp(c.tgt[k], tgt[k], ease); }
      c.fov = lerp(c.fov, fov, ease);
    }
    c.shake = shake; c.bank = bank;
    const hash = Math.imul(tick, 0x9e3779b9) + 0x62a9d9ed;
    const sx = -((hash << 16) >> 16) * .000004 * shake * W / 2;
    const sy = (hash >> 16) * .000004 * shake * H / 2;
    // mat4_lookat uses the tilted up-vector (bank,1,0). Raster takes a roll angle.
    const dx = c.tgt[0] - c.eye[0], dy = c.tgt[1] - c.eye[1], dz = c.tgt[2] - c.eye[2];
    const roll = bank ? Math.atan2(bank * dz * Math.hypot(dx, dy, dz), dx*dx + dz*dz - bank*dx*dy) : 0;
    this.r.setCamera(c.eye, c.tgt, ease === 1 ? projection : c.fov, roll, sx, sy + cy);
  }

  renderLegend() {
    const r = this.r, k = this.st;
    r.clear(0, 0, 0);
    if (k < SLAM_AT) {
      const i = Math.floor(k / 132), t = k - i * 132;
      const v = Math.round(255 * smooth(Math.min(t, (i === 2 ? 108 : 132) - t) / 24));
      r.center(LEGEND[i], 116, [v, v, v], 1, { shadow: false });
      return;
    }
    if (k >= PAN_AT) this.renderTitle(true);
    if (k < SHINE_AT) {
      const beat = Math.floor((k - SLAM_AT) / 12), phase = k % 12;
      for (let i = 0; i < beat; i++) {
        const alpha = LOGO_TRAIL[phase] >> (beat - 1 - i);
        this.drawLogo(LOGO_SIZE[i] / 256, 76, -256, alpha / 256, true);
      }
      const q8 = clamp(LOGO_SIZE[beat] + LOGO_ZOOM[phase], 256, 512);
      this.drawLogo(q8 / 256, 76 + LOGO_KICK[phase], phase ? -127 : -128);
    } else {
      const shine = k < HOLD_AT ? roundEven(152 * (-.2 + 1.4 * (k - SHINE_AT) / 33)) : -256;
      this.drawLogo(1, 76, shine);
    }
  }

  // hud_stamp samples the center of each destination pixel using 16.16 coordinates.
  drawLogo(scale, centerY, shine, alpha = 1, ghost = false) {
    const r = this.r, mask = this.logoMask, w = 152, h = 38;
    const sw = Math.floor(w * scale), sh = Math.floor(h * scale);
    const x0 = (W - sw) >> 1, y0 = centerY - Math.ceil(sh / 2);
    const step = Math.floor(65536 / scale), half = step >> 1;
    const slam = shine === -128 || shine === -127;
    for (let y = 0; y < sh; y++) {
      const my = (y * step + half) >> 16;
      for (let x = 0; x < sw; x++) {
        const mx = (x * step + half) >> 16, j = my * w + mx;
        const ink = mask[j], i = (y0 + y) * W + x0 + x;
        if (!ink) {
          if (slam && (mask[j-1] || mask[j+1] || mask[j-w] || mask[j+w])) r.fb[i] = 0xff000000;
          continue;
        }
        if (ghost) { r._blend(i, LOGO_GHOST[ink], alpha); continue; }
        let color = LOGO_INK[ink];
        if (ink >= 3) {
          const d = mx + (my >> 1) - 9 - shine;
          if (Math.abs(d) <= 3 || Math.abs(d + 12) <= 1) color = C.WHITE;
          else if (shine === -128 || Math.abs(d) <= 7) color = LOGO_FLASH[ink];
        }
        r.fb[i] = r.rgb(...color);
      }
    }
  }

  titleCamera(panY = 0) {
    this.r.setLight('title');
    const eye = [0, .58 + panY, -2.55], tgt = [0, .52 + panY, 0];
    // r_title_frame caps magnification and anchors the seated center at row 144.
    const dy = .322 - eye[1], len = Math.hypot(2.55, .06);
    const depth = (2.55 ** 2 - .06 * dy) / len, vertical = (dy + .06) * 2.55 / len;
    const zoom = Math.min(.75 * depth, 1 / Math.tan(.86 / 2));
    let offset = .20 + zoom * vertical / depth;
    if (this.state === STATE.LEGEND) offset = Math.max(0, offset);
    this.applyCam(eye, tgt, .86, 1, 0, offset * H / 2, 0, 2 * Math.atan(1 / zoom));
  }

  renderTitle(fromLegend = false) {
    const r = this.r, T = this.title;
    r.clear(0, 0, 0);
    this.titleCamera(fromLegend ? 2.2 * smooth((TITLE_AT - this.st) / 72) : 0);
    const grab = this.state === STATE.GRAB, t = this.t;
    const squeeze = grab ? smooth((t - .50) * 10) : 0;
    const liftT = grab ? clamp((t - .70) / .35, 0, 1) : 0;
    const lift = 3.88 * liftT ** 4;
    const squash = grab ? 1 - .34 * squeeze + .18 * liftT : 1 + .028 * Math.sin(t * 3.65);
    drawTitleScene(r, this.pack, t, [T.pitch, T.yaw, T.roll], T.chew, T.eat > 0, this.save,
      { lift, squash, yaw: .48869219 - .33, regrip: T.regrip, mealScale: T.eat ? T.eat / T.eatTotal : 0 });
    if (grab && t < 1.05) {
      const handZ = 1.19 - 1.125 * smooth((t - .38) / .12);
      const handY = t <= .45 ? -.73 + 1.98 * smooth((t / .45) ** 3) :
        t <= .7 ? 1.25 - .957 * smooth((t - .45) / .15) : lift + .293 * squash / .66;
      drawHand(r, this.pack, [0, handY, handZ], 1 - squeeze, 3.05432619);
    }
    r.postGain();
    if (fromLegend || grab) return;
    this.drawLogo(1, 76, -256);
    const locked = this.save.stage > this.save.unlocked;
    const label = STAGES[this.save.stage].name;
    const left = ((W - r.textW(label)) >> 1) - (locked ? 24 : 0);
    r.text(label, left, 183, locked ? [0xb4, 0xbc, 0xc5] : C.MINT);
    if (locked) r.text('LOCKED', W - 36 - left, 183, C.CORAL);
    r.text('[A] <', left - 36, 183, C.ICE);
    r.text('> [D]', W + 6 - left, 183, C.ICE);
    if (locked) banner(r, 'CLEAR PREV STAGE', 197, C.CREAM, 2);
    else r.text('PRESS [SPACE] TO START', 29, 197, (this.ticks & 32) ? C.CREAM : C.GOLD, 2);
    r.text('[C] SHOP', 137, 220, C.ICE);
  }

  trackCamera() {
    const s = this.sim, p = s.p, f = s.fail, tut = this.mode === 'tutorial';
    if (s.rimFocus && this.chase) {
      this.rimReveal = this.ticks + s.rimFocus;
      return;
    }
    const P = f ? f.pos : s.playerPos();
    let { eye, tgt } = followView(P, s.surfaceY(), tut);
    if (tut && s.tutFocus) {
      const rival = s.rivals[0], [x,y,z] = rivalPosition(rival, s.tilt);
      const c = Math.cos(rival.a), sn = Math.sin(rival.a), dz = -1.35*sn - 2.35*c;
      const sweat = s.tutStep === LESSON.TIRED;
      this.chase = { eye: [x-1.35*c+2.35*sn, y+(sweat ? 1.85 : 1.95)+s.tilt*dz, z+dz],
        tgt: [x, y+.255, z], fov: sweat ? 1.15 : 1.04, shake: 0, tick: this.ticks, focus: true };
      this.cam.snap = false;
      return;
    }
    if (tut && s.tutStep >= LESSON.RIM) tgt = [.18*P[0], .84+.06*P[1], -.70+.04*P[2]];
    let fov = tut ? 1.12 : Math.min(1.36, 1.12 + .13 * p.panic - .05 * Math.min(P[2], 0) * p.h);
    let ease = s.attack === ATK.DASH ? .66 : .115;
    let shake = .11 * p.panic + .078 * (1 - p.stability);
    if (f?.kind === 'spinout') {
      eye = [P[0] * .24 - .25, 7.20, P[2] * .25 - 4.85];
      tgt = [P[0] * .70, P[1] * .82 + .22, P[2] * .70];
      fov = .96; ease = .32; shake = .11;
    } else if (f) {
      const v = f.vel;
      eye = [P[0] + .93 - .075 * v[0], P[1] + 2.75, P[2] - 5.55 - .075 * v[2]];
      tgt = [P[0] + .04 * v[0], P[1] + .26 + .04 * v[1], P[2] + .04 * v[2]];
      fov = 1.23; ease = .29; shake = .072 * Math.max(0, 1 - this.t);
    }
    // Easing belongs to the simulation tick. Repainting never advances the chase.
    const prev = this.cam.snap || this.chase?.focus ? null : this.chase;
    if (prev) {
      for (let i = 0; i < 3; i++) {
        eye[i] = lerp(prev.eye[i], eye[i], ease);
        tgt[i] = lerp(prev.tgt[i], tgt[i], ease);
      }
      fov = lerp(prev.fov, fov, ease);
      shake = Math.max(shake, prev.shake - .025);
    }
    if (this.save.stage === 0) eye[2] = Math.max(-8.50, eye[2]);
    this.chase = { eye, tgt, fov, shake: Math.max(shake, s.shake), tick: this.ticks };
    if (!tut && this.state === STATE.PLAY) this.playView = this.composePlayView(P);
    this.cam.snap = false;
  }

  composePlayView(P) {
    const s = this.sim;
    let { eye, tgt, fov, shake, tick } = this.chase, bank = 0;
    const cut = this.state === STATE.PLAY && !s.fail && s.cine;
    const shot = cut && CUTS[cut.id];
    if (shot && cut.t > 0 && cut.dur > 0) {
      const rem = clamp(cut.t / cut.dur, 0, 1), u = 1 - rem;
      const weight = (cut.id === 'charge' ? .2 : 1) * smooth(cut.id === 'whip' ? 1.25 * rem : Math.min(3 * rem, 6.5 * u));
      const [from, sweep, aim] = shot;
      const speed = clamp(cut.param ?? s.omega / OMEGA_MAX, 0, 1);
      if (cut.id === 'axel' && u < .25) {
        eye = eye.map((v,i) => lerp(v, P[i] + [0,.94,-2.44][i], .2));
        tgt = tgt.map((v,i) => lerp(v, P[i] + [0,.18,0][i], .2));
        fov = lerp(fov, .85, .2); bank = .076 * .2;
      }
      eye = eye.map((v,i) => {
        const at = P[i] + from[i] + u * sweep[i];
        return lerp(v, i === 1 ? Math.max(1.57, at) : at, weight);
      });
      tgt = tgt.map((v,i) => lerp(v, P[i] + aim[i], weight));
      fov = lerp(fov, from[3] + u * sweep[3] - .075 * speed, weight);
      bank = lerp(bank, aim[3], weight);
    }
    return { eye, tgt, fov, shake, bank, tick };
  }

  stageCamera() {
    const s = this.sim, p = s.p, P = s.playerPos();
    // Hold the last simulation sample even when rendering skipped a tick.
    if (this.playView && !s.boss && (s.rimFocus || this.ticks === this.rimReveal)) {
      const { eye, tgt, fov, shake, bank, tick } = this.playView;
      return this.applyCam(eye, tgt, fov, 1, shake, 0, bank, fov, tick);
    }
    if (s.rimFocus && s.boss) {
      this.applyCam([P[0]-2.12, P[1]+1.32, P[2]+1.42], [P[0], P[1]+.39, P[2]], .98, 1);
      return;
    }
    let eye, tgt, fov, shake = 0, bank = 0;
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
        const k = smooth((t - 2.7) / .7);
        const tut = this.mode === 'tutorial';
        if (!tut) P[1] = dropPose(t, s.surfaceY()).y;
        const target = followView(P, s.surfaceY(), tut);
        eye = dollyEnd.map((v, i) => lerp(v, target.eye[i], k));
        tgt = [0, 1.75, .55].map((v, i) => lerp(v, target.tgt[i], k));
        fov = lerp(1.10, 1.12, k);
      }
    } else if (this.state === STATE.CLEAR) {
      const tick = this.st - (this.storyWipe?.tick || 0);
      const cut = Math.floor(tick / 132) % 4, ct = tick % 132 / 132;
      const [start, sweep, distance, height, aim, lens] = [
        [-0.78, 0.31, 2.30, 0.81, 0.25, 0.72], [-1.36, -0.42, 2.65, 0.76, 0.28, 0.86],
        [0, TAU, 8, 7.15, 1.56, 1.08], [-2.42, -0.26, 2.36, 0.85, 0.30, 0.84],
      ][cut];
      const a = start + (cut === 2 ? sweep * ct : p.a + sweep * smooth(ct));
      const [x,y,z] = cut === 2 ? [0,0,0] : P;
      eye = [x + Math.sin(a)*distance, y + height, z - Math.cos(a)*distance];
      if (cut !== 2) eye[1] = Math.max(eye[1], trackSurface(eye[0], eye[2], s.tilt) + .24);
      // raster.asm r_direct applies the hero turn and the 12-tick lens kick after clearance.
      if (cut === 0) {
        eye[0] = x + Math.sin(a + .31) * distance;
        eye[2] = z - Math.cos(a + .31) * distance;
      }
      const kick = Math.max(0, 1 - ct * 11) ** 2;
      tgt = [x, y + aim - [.026,.025,0,.042][cut], z];
      bank = [-.115,.135,-.065,.105][cut] * kick;
      fov = lens + [0,-.04,-.09,-.025][cut] - .088 * kick;
    } else {
      if (this.cam.snap || this.chase?.tick !== this.ticks) this.trackCamera();
      ({ eye, tgt, fov, shake, bank } = this.playView ?? this.composePlayView(P));
    }
    this.applyCam(eye, tgt, fov, 1, shake, 0, bank);
  }

  renderStage() {
    const r = this.r, s = this.sim;
    r.setLight('arena');
    r.clear(16, 15, 27);
    r.fog = { near: 14, rate: 0.018, max: 0.55, color: [26, 33, 32] };
    if (this.state === STATE.OVER) {
      if (this.save.costume) this.applyCam([0, .70, -7.65], [0, .545, -5.30], .86, 1);
      else this.applyCam([0, .63, -6.85], [0, .40, -5.30], .84, 1);
      drawGameOver(r, this.pack, this.stage, s, this.save, this.st);
      r.fog = null;
      r.postGain();
      if (s.boss?.result === 'timeout') {
        banner(r, 'TIME UP!', 14, C.CORAL, 3);
        banner(r, '[R] RETRY   [ESC] TITLE', 45, C.ICE);
        return;
      }
      banner(r, 'GAME OVER', 14, C.CORAL, 3);
      hudText(r, 'SCORE', 79, 43, C.GOLD);
      hudNumber(r, s.score, 6, 151, 43);
      hudText(r, 'BEST', 169, 43, C.LILAC);
      hudText(r, formatTime(this.bestTime), 199, 43, C.CREAM);
      return;
    }
    this.stageCamera();
    drawStage(r, this.pack, this.stage, s);
    let spot;
    if (this.state === STATE.INTRO) {
      if (this.mode === 'tutorial') drawDishActors(r, this.pack, s, this.save);
      else this.drawIntroDrop();
    } else spot = drawDishActors(r, this.pack, s, this.save, !!s.fail);
    if (s.fail) this.drawRagdoll();
    if (!s.rimFocus) for (const q of s.particles) r.billboard([q.x, q.y, q.z], 0.05, q.c);
    r.fog = null;
    r.postGain();
    if (!s.rimFocus && this.state === STATE.PLAY && this.mode === 'stage') this.speedLines();
    if (s.flash > 0) impactFlash(r, this.ticks, s.flash);
    if (spot) tutorialSpot(r, spot);
    this.hudStage(spot);
  }

  drawIntroDrop() {
    if (this.t < 2.7) return;
    const s = this.sim, p = s.p, P = trackPoint(p.a, p.r, s.tilt);
    const { y, squash, handY, open } = dropPose(this.t, P[1]);
    // Keep the carried actor out of simulation and hide pickups until PLAY.
    const intro = Object.create(s);
    intro.p = { ...p, h: y - P[1], squash, pitch: Math.cos(p.a) * s.tilt,
      roll: -Math.sin(p.a) * s.tilt - Math.atan(CUP_SLOPE * p.r) };
    intro.seeds = [];
    drawDishActors(this.r, this.pack, intro, this.save);
    drawHand(this.r, this.pack, [P[0], handY, P[2]], open, 0);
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
    if (!s || s.fail || s.cine?.id === 'axel' || (!s.p.running && !(s.omega > 5.8 || s.dashSpeed > .5))) return;
    // raster.asm r_screen_motion projects a one-second velocity vector through
    // the current lens. A held frame retains the last physical displacement.
    let speed = 0;
    if (this.motionFrom) {
      const p = s.playerPos(), a = r.project(p);
      const b = r.project(p.map((v, i) => v + HZ * (v - this.motionFrom[i])));
      if (a) speed = b ? Math.min(1, Math.hypot(b[0] - a[0], b[1] - a[1]) / 120) : 1;
    }
    // fx_motion uses fixed lanes and animates only the length of each stroke.
    const gain = 112 + roundEven(108 * speed);
    let seed = 0x41c64e6d;
    for (let lane = 0; lane < H; lane += 14) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const y = lane + ((seed >>> 24) & 7) - 3;
      if (((seed >>> 20) & 15) < 3 || y < 0 || y >= H) continue;
      const phase = (seed + (2 + ((seed >>> 8) & 3)) * this.ticks) & 63;
      let length = 54 + ((seed >>> 16) & 31) + Math.min(phase, 63 - phase);
      if (y >= 58 && y < H - 58) length = (length * 3) >> 2;
      const alpha = ((184 + ((seed >>> 12) & 63)) * gain) >> 8;
      const step = seed & 1 ? -1 : 1;
      for (let j = 0; j < (seed & 8 ? 3 : 1); j++) {
        const row = y + j * j, n = length >> j, fade = Math.floor(65536 / n);
        if (row >= H) break;
        const ink = j ? [111,209,255] : seed & 1024 ? [232,248,255] : C.WHITE;
        let index = row * W + (step < 0 ? W - 1 : 0);
        for (let i = 0; i < n; i++, index += step) {
          const t = (65536 - i * fade) >> 8, curve = (t * (128 + (t >> 1))) >> 8;
          r._blend(index, ink, ((curve * alpha) >> 8) / 256);
        }
      }
    }
  }

  // ---------------- stage HUD (hud_font.asm layout) ----------------
  hudSpeed(height = 4) {
    const r = this.r, s = this.sim;
    const speed = clamp(s.omega * 9.549296586, 0, 200);
    const rpm = roundEven(speed), fill = roundEven(speed * .48);
    const rc = rpm < 25 ? C.ICE : rpm < 75 ? C.MINT : rpm < 100 ? C.GOLD : rpm < 150 ? C.ORANGE : C.CORAL;
    hudText(r, 'RPM', 11, 9, C.CREAM);
    hudNumber(r, rpm, 3, 106, 9, rc);
    r.rect(11, 18, 48, height, [0x34,0x47,0x58]);
    r.rect(59, 18, 47, height, [0x60,0x33,0x3b]);
    for (const [lo, hi, color] of RPM_BANDS) {
      if (fill <= lo) break;
      r.rect(11 + lo, 18, Math.min(hi, fill) - lo, height, color);
    }
    for (let x = 16; x < 106; x += 6) r.rect(x, 18, 1, height, C.INK);
  }

  hudStage(spot) {
    const r = this.r, s = this.sim;
    if (s.rimFocus) {
      const y = spot && spot.y + spot.radius > 196 ? 22 : 204;
      return banner(r, 'TOO FAST! SLOW DOWN [A]', y, C.GOLD, 2);
    }
    if (this.mode === 'tutorial') { this.hudTutorial(); return; }
    if (this.state === STATE.INTRO) {
      r.text(this.stage.name, 11, 10, C.GOLD, 2);
      r.text('[SPACE] SKIP', 11, 223, C.MINT);
      r.text('[ESC] TITLE', 244, 223, C.ICE);
      return;
    }
    const playing = this.state === STATE.PLAY && !s.boss;
    this.hudSpeed(playing ? 2 : 4);
    if (playing) {
      hudDial(r, s.survive);
    } else {
      const progress = clamp(s.survive / ROUND_SECONDS, 0, 1);
      const ticksLeft = Math.max(0, roundEven((ROUND_SECONDS - s.survive) * HZ));
      const tenths = Math.ceil(ticksLeft / 6);
      hudText(r, 'TIME', 11, 25, C.ICE);
      hudText(r, (tenths / 10).toFixed(1).padStart(4, '0'), 82, 25, C.CREAM);
      r.rect(11, 34, 95, 4, BAR_INK);
      r.rect(11, 34, roundEven(95 * progress), 4, C.ICE);
    }
    hudText(r, 'SCORE', 214, 9, C.GOLD);
    hudNumber(r, s.score, 6, 309, 9);
    hudText(r, 'SEEDS', 214, 20, C.MINT);
    hudNumber(r, this.save.seeds, 3, 309, 20);
    if (s.hits) { hudText(r, 'HITS', 214, 31, C.CORAL); hudNumber(r, s.hits, 2, 309, 31); }
    if (this.state === STATE.CLEAR) {
      banner(r, 'STAGE CLEAR!!', 178, C.GOLD, 2);
      banner(r, 'RANK ' + this.rank, 197, C.MINT, 2);
      const next = this.save.stage === STAGES.length - 1 ? 'FINAL BOSS!!' : 'STORY + SHOP';
      banner(r, '[SPACE] ' + next + '  [R] RETRY  [ESC] TITLE', 222, C.ICE);
      return;
    }
    if (s.combo >= 2) hudCombo(r, s);
    if (s.slowmo > 0 && s.slowmo < .85) {
      if (playing) hudText(r, 'SLOW-MO', 11, 25, C.ICE);
      else banner(r, 'SLOW-MO', 5, C.ICE);
    }
    let failure = '';
    if (s.fail?.kind === 'spinout') {
      failure = 'TOO FAST!! SPINOUT!!';
      banner(r, failure, 201, C.CORAL, 2);
    } else if (!s.fail && s.trickTimer > 0 && s.trick) banner(r, s.trickText, 201, C.GOLD, 2);
    if (s.caption && s.caption.text !== failure) {
      const row = !s.fail ? 219 : s.caption.text.startsWith('KO!!') ? 183 : 155;
      banner(r, s.caption.text, row, C.CREAM);
    }
  }

  hudTutorial() {
    const r = this.r, s = this.sim;
    r.text('[ESC] TITLE', 244, 223, C.ICE);
    if (this.state === STATE.INTRO) {
      hudText(r, 'TUTORIAL', 11, 10, C.GOLD);
      r.text('[SPACE] SKIP', 11, 223, C.MINT);
      return;
    }
    const step = Math.min(LESSON.COMPLETE, s.tutStep), advanced = step >= LESSON.RIM;
    if (advanced && !s.tutFocus && step < LESSON.COMPLETE) this.hudSpeed();
    const [x,y] = advanced ? [187,11] : [128,185];
    r.text('STEP ' + Math.min(7, step + 1) + '/7', x-57, y-1, C.ICE);
    r.rect(x+1, y+1, 122, 5, C.INK);
    r.rect(x, y, 122, 5, BAR_INK);
    r.rect(x, y, roundEven(122 * clamp(s.tutProg, 0, 1)), 5, C.MINT);
    const prompts = ['HOLD [D] TO RUN', 'PRESS [W] / [S] TO STEER', 'HOLD [A] TO BRAKE', 'PRESS [SPACE] TO JUMP',
      'HOLD [D] TO SPEED UP', 'DODGE [W/S] OR [SPACE]', 'RUN FAST! HOLD [D]', 'TUTORIAL COMPLETE!!'];
    if (s.tutFall) return banner(r, s.omega >= OMEGA100 ? 'TOO FAST! FELL OFF!' : 'OFF THE RIM!', 25, C.AMBER, 2);
    if (step === LESSON.RIM) {
      if (s.tutProg > .5) return banner(r, 'HOLD STEADY!', 200, C.MINT, 2);
      if (s.tutDanger) {
        const inside = s.omega <= OMEGA100 && s.p.r > 2.95;
        return banner(r, inside ? 'STEER [W] TO THE INSIDE' : 'BRAKE [A] OR STEER [W]', 200, C.GOLD, 2);
      }
      banner(r, 'TOO FAST = FALL!', 27, C.AMBER, 1);
    } else if (step === LESSON.DODGE || step === LESSON.TIRED) {
      if (s.rivals[0].sweat) return banner(r, 'SWEAT! ENEMY IS TIRED!', 200, C.ICE, 2);
      if (s.rivals[0].state === 3) return banner(r, 'EXHAUSTED!', 200, C.GOLD, 2);
      if (step === LESSON.TIRED) banner(r, 'TIRE THE ENEMY!', 27, C.GOLD, 1);
      if (s.bonkCd) return banner(r, 'WATCH OUT! DODGE!', 200, C.AMBER, 2);
      if (s.tutFocus) banner(r, 'ENEMY!', 25, C.GOLD, 2);
    }
    banner(r, prompts[step], 200, step === LESSON.COMPLETE ? C.GOLD : C.CREAM, 2);
  }

  // ---------------- boss render ----------------
  renderBoss() {
    const r = this.r, s = this.sim, B = s.boss;
    r.setLight('arena');
    r.clear(16, 15, 27);
    r.fog = { near: 14, rate: 0.018, max: 0.55, color: [26, 33, 32] };
    const k = B.phase === 0 ? smooth((B.timer - 132) / 36) : 1;
    if (s.rimFocus) this.stageCamera();
    else this.applyCam([0, lerp(2.21, BOSS_VIEW.eye[1], k), lerp(-4.28, BOSS_VIEW.eye[2], k)],
      [0, lerp(3.03, BOSS_VIEW.tgt[1], k), 0], lerp(.824, BOSS_VIEW.fov, k), 1, s.shake);
    drawStage(r, this.pack, this.stage, s);
    const spot = drawDishActors(r, this.pack, s, this.save, !!s.fail);
    if (s.fail) this.drawRagdoll();
    drawOrbs(r, this.pack, s);
    if (B.result !== 'win' || B.timer < 99) drawBoss(r, this.pack, B, s.tick, s.tilt);
    for (const q of s.particles) r.billboard([q.x, q.y, q.z], 0.05, q.c);
    r.fog = null;
    r.postGain();
    if (s.rimFocus) {
      if (spot) tutorialSpot(r, spot);
      return banner(r, 'TOO FAST! SLOW DOWN [A]', 204, C.GOLD, 2);
    }
    if (B.phase && !B.result) this.speedLines();
    if (s.flash > 0) impactFlash(r, this.ticks, s.flash);
    this.hudBoss();
  }

  hudBoss() {
    const r = this.r, s = this.sim, B = s.boss;
    if (B.phase === 0) {
      const m = roundEven(25 * smooth((168 - B.timer) / 28));
      if (!m) return;
      r.rect(0, 0, W, m, [0,0,0]);
      r.rect(0, H - m, W, m, [0,0,0]);
      for (const x of [112, 190]) r.rect(x, m - 13, 18, 1, [0xb8,0x82,0x42]);
      banner(r, 'B O S S', m - 20, C.GOLD);
      banner(r, 'LORD CHEEKPUFF', H - m + 1, C.CREAM, 2);
      return;
    }
    if (B.result === 'win') {
      banner(r, 'BOSS CLEAR!!', 5, C.GOLD, 2);
      banner(r, '+25 SEEDS', 176, C.MINT, 2);
      banner(r, 'SCORE ' + String(s.score).padStart(6, '0') + '   RANK ' + this.rank, 197, C.CREAM, 2);
      banner(r, '[SPACE] ENDING  [R] REMATCH  [ESC] TITLE', 220, C.ICE);
      return;
    }
    hudText(r, 'LORD CHEEKPUFF', 9, 4, C.CREAM);
    hudText(r, 'HP', 102, 4, C.CREAM);
    r.rect(116, 3, 41, 9, C.INK);
    for (let i = 0; i < 3; i++) {
      r.rect(117 + 14 * i, 4, 11, 1, i < B.hp ? [255,176,138] : [117,80,92]);
      r.rect(117 + 14 * i, 5, 11, 6, i < B.hp ? C.CORAL : [73,51,62]);
    }
    hudText(r, 'PHASE', 170, 4, C.GOLD);
    hudNumber(r, B.wave, 1, 212, 4, C.GOLD);
    const ticksLeft = clamp(BOSS_FIGHT_TICKS - B.fight, 0, BOSS_FIGHT_TICKS);
    const seconds = Math.ceil(ticksLeft / HZ), ink = seconds <= 5 ? C.CORAL : C.GOLD;
    r.rect(226, 5, 62, 5, C.INK);
    r.rect(227, 6, 60, 3, [0x47,0x3a,0x48]);
    r.rect(227, 6, Math.ceil(ticksLeft / (BOSS_FIGHT_TICKS / 60)), 3, ink);
    hudText(r, String(seconds).padStart(2, '0') + 'S', 294, 4, ink);
    hudText(r, 'SCORE', 9, 227, C.GOLD);
    hudText(r, String(s.score).padStart(6, '0'), 45, 227, C.CREAM);
    if (s.hits) { hudText(r, 'HITS', 9, 216, C.CORAL); hudNumber(r, s.hits, 2, 57, 216); }
    const rpm = roundEven(clamp(s.omega * 9.549296586, 0, 200)), c = B.claw;
    hudText(r, 'RPM', 269, 227, C.CREAM);
    hudNumber(r, rpm, 3, 311, 227, rpm >= 100 ? C.GOLD : C.ICE);
    if (B.stun > 0) hudText(r, 'STUN!', 145, 227, C.MINT);
    else if (c?.phase === 4) {
      hudText(r, 'STOMP! [SPACE]', 9, 17, C.GOLD);
      hudText(r, 'OR RAM AT 100 RPM', 109, 227, C.ICE);
      r.rect(9, 26, 62, 4, C.INK);
      r.rect(10, 27, Math.ceil((CLAW_WEAK_TICKS + c.warn + c.active - c.age) / 2), 2, C.ICE);
    } else if (c?.phase === 1 || c?.phase === 2) {
      const spin = c.kind === CLAW_CENTER_SPIN;
      const cue = spin ? (B.wave === 3 ? 'FAST SPIN' : 'CENTER SPIN') :
        c.kind === CLAW_MULTI_SLAM ? 'TRIPLE SLAM ' + c.strike + '/3' : 'CLAW SLAM';
      hudText(r, cue, 9, 17, c.age < c.warn - 8 ? C.GOLD : C.CORAL);
      if (spin) hudText(r, '[SPACE] JUMP', 124, 227, C.ICE);
    }
    const feedback = s.caption?.text;
    if (feedback === 'HIT!') hudText(r, feedback, 9, 205, C.MINT);
    else if (feedback === 'BONK! -2000') hudText(r, feedback, 9, 205, C.CORAL);
    else if (feedback === 'CLOSE CALL! +500') hudText(r, feedback, 9, 205, C.GOLD);
  }

  // ---------------- shop render ----------------
  renderShop() {
    const r = this.r, S = this.shop, t = this.ticks / 60;
    if (S.menu === 'demo') {
      // Render the same command tape as the shipping runtime. Keep its
      // throwaway GS independent of the inspector's save and simulation.
      const g = this.preview ??= makePreview(this.pack, () => 1);
      g.set(A.GS_STATE, A.STATE_SHOP);
      g.set(A.GS_SHOP_MENU, A.SHOP_MENU_DEMO);
      g.set(A.GS_SHOP_CAM_SHOT, SHOT.CUSTOMIZE_ORBIT);
      g.set(A.GS_PLR_POSE, A.POSE_TITLE_TWISTED);
      g.setFloat(A.GS_STATE_TIMER, this.t);
      this.cam.eye.forEach((v, i) => g.setFloat(A.GS_CAM_X + 4*i, v));
      this.cam.tgt.forEach((v, i) => g.setFloat(A.GS_CAM_TARGET_X + 4*i, v));
      g.setFloat(A.GS_CAM_FOV, this.cam.fov);
      g.set(A.GS_DEMO_SKILL, S.demoSkill);
      g.set(A.GS_DEMO_FIRST, +S.demoFirst);
      g.set(A.GS_DEMO_TICK, S.demoTick);
      g.set(A.GS_DEMO_GUARD, S.guard);
      g.set(A.GS_EQUIP_COAT, this.save.coat);
      g.set(A.GS_EQUIP_COSTUME, this.save.costume);
      g.set(A.GS_EQUIP_HATS, this.save.equip);
      r.fb.set(g.render());
      return;
    }
    r.setLight('shop');
    const scale = shopScale(S.menu, this.dialogue.scene);
    const shot = S.menu === 'talk' ? this.dialogue.shot : S.menu === 'root' ? SHOT.WIDE_COUNTER : SHOT.CUSTOMIZE_ORBIT;
    let eye, tgt, fov;
    if (S.menu === 'upgrade') {
      const angle = .42 * this.t;
      eye = [1.86 * Math.sin(angle), .86, -1.86 * Math.cos(angle)];
      tgt = [0, .110, 0];
      fov = .90;
    } else if (shot === SHOT.CUSTOMIZE_ORBIT) {
      const booth = S.revealType === 2;
      const remaining = booth ? (90-S.revealTimer)/10 : (93-S.revealTimer)/7;
      const pull = S.revealType ? smooth(Math.min(S.revealTimer/10,remaining)) : 0;
      const [radius, height, aim, lens] = SHOP_FITTING[ORBIT_LENS[this.save.costume] ?? 0];
      const distance = radius*(1-pull) + (booth ? 2.68 : 2.03)*scale*pull;
      const y = height*(1-pull) + (booth ? 1.07 : .93)*scale*pull;
      eye = [distance*Math.sin(S.angle), y, -distance*Math.cos(S.angle)];
      tgt = [0, aim*(1-pull) + (booth ? .71 : .35)*scale*pull, 0];
      fov = lens*(1-pull) + 1.10*pull;
    } else {
      const motion = this.dialogue.active ? this.dialogue.line.motion : 2;
      const reply = shot === SHOT.CLERK_CLOSE && (motion === 1 || motion === 4);
      const lens = scale !== 1 && shot === SHOT.HAMSTER_REACT
        ? SHOP_REACT[REACT_LENS[this.save.costume] ?? 0] : SHOP_SHOTS[reply ? 3 : shot];
      // Clerk, counter and camera share blanket coordinates.
      [eye, tgt] = lens;
      if (scale !== 1 && shot === SHOT.WIDE_COUNTER) tgt = [-.50, 2.85, 1.30];
      const push = shot === SHOT.WIDE_COUNTER ? this.t * .5 : this.dialogue.age / HZ;
      fov = lens[2] - .047 * smooth(push);
    }
    this.applyCam(eye, tgt, fov, 1);
    const D = this.dialogue;
    const slot = D.active ? [0, 1, -1, 2, 3][D.line.motion] : -1;
    S.motion = slot;
    S.motionAge = D.age;
    S.look = [this.title.pitch, this.title.yaw, this.title.roll];
    r.clear(0x53, 0x46, 0x3b);
    const room = this.pack.meshes[STAGES[0].mesh];
    r.drawMesh(room, { tex: this.pack.textures[room.tex], model: SHOP_ROOM, tint: [0.52, 0.52, 0.52] });
    const talking = slot >= 0;
    const pop = [.84,.82,.85,.94,1.06,1.14,1.16,1.12,1.06,1,.96,.95,.97,1,1.02,1.01];
    const squash = (S.revealType ? pop[S.revealTimer - (S.tab ? 67 : 55)] : undefined) ?? (1 + .028 * Math.sin(this.t * 3.65));
    drawShop(r, this.pack, t, talking, this.save, squash, S.menu === 'talk' && shot === SHOT.HAMSTER_REACT, S, scale);
    r.postGain();
    // HUD
    if (S.menu === 'root') {
      shopBand(r, 190, 13);
      SHOP_ROOT.forEach((label, i) => {
        const x = [34, 92, 180, 256][i], selected = i === S.cur;
        if (selected) hudText(r, '>', x - 10, 201, C.GOLD);
        hudText(r, label, x, selected ? 201 : 203, selected ? C.GOLD : C.CREAM);
      });
      hudText(r, '[A/D] SELECT   [SPACE] OK', 85, 222, C.ICE);
    } else if (S.menu === 'upgrade') this.hudUpgrades();
    else if (S.menu === 'customize') {
      if (S.revealType) return;
      const names = WARDROBE[S.tab], key = S.tab ? 'costume' : 'coat';
      const first = Math.max(0, Math.min(names.length - 5, S.item - 2));
      shopBand(r, 148, 23);
      hudText(r, '[A/D]  ' + key.toUpperCase(), 32, 154, C.GOLD);
      const balance = String(this.save.seeds);
      hudText(r, 'SEEDS:', 281 - r.textW(balance) - 42, 154, C.MINT);
      hudText(r, balance, 281 - r.textW(balance), 154, C.CREAM);
      for (let i = first; i < first + 5; i++) {
        const y = 167 + (i-first)*11, own = this.save[key+'s'] & (1 << i), eq = this.save[key] === i;
        if (i === S.item) hudText(r, '>', 22, y, C.GOLD);
        hudText(r, names[i], 34, y, i === S.item ? C.GOLD : C.CREAM);
        const status = eq ? 'EQUIPPED' : own ? 'OWNED' : i ? String(wardPrice(S.tab, i)) : 'FREE';
        hudText(r, status, 281 - r.textW(status), y, eq ? C.MINT : own ? C.ICE : i === S.item ? C.GOLD : C.CREAM);
      }
      hudText(r, '[W/S] SELECT', 20, 226, C.ICE);
      hudText(r, '[SPACE] BUY/EQUIP', 103, 226, C.GOLD);
      hudText(r, '[ESC] BACK', 240, 226, C.ICE);
    } else if (S.menu === 'talk') this.hudTalk();
  }

  hudUpgrades() {
    const r = this.r, { seeds, skills } = this.save, cur = this.shop.upgrade;
    shopBand(r, 173, 29);
    hudText(r, 'UPGRADES', 10, 15, C.CREAM);
    const balance = 'SEEDS: ' + seeds;
    hudText(r, balance, 310 - r.textW(balance), 15, C.GOLD);
    UPGRADES.forEach((skill, i) => {
      const y = 38 + i * 17, owned = skills & skill.bit, need = missingSkill(skill, skills);
      if (i === cur) hudText(r, '>', 10, y, C.GOLD);
      if (skill.req) hudText(r, '+', 22, y, C.ICE);
      hudText(r, skill.name, skill.req ? 34 : 22, y, i === cur ? C.GOLD : [0xe8, 0xe6, 0xe5]);
      if (!owned && need) hudText(r, 'REQ ' + need.short, 202, y, C.AMBER);
      const status = owned ? 'OWNED' : String(skill.price);
      const color = owned ? C.MINT : need ? [0xd7, 0xb6, 0x78] : seeds >= skill.price ? C.GOLD : [0xed, 0x84, 0x7e];
      hudText(r, status, 310 - r.textW(status), y, color);
    });
    const skill = UPGRADES[cur], owned = skills & skill.bit, need = missingSkill(skill, skills);
    r.center(skill.effect, 187, C.CREAM);
    const hint = owned ? '[SPACE] DEMO' : need ? 'NEED ' + need.name : '[SPACE] UNLOCK';
    hudText(r, '[W/S] SELECT', 22, 222, C.ICE);
    hudText(r, hint, (W - r.textW(hint)) / 2, 222, owned ? C.MINT : need ? C.AMBER : C.GOLD);
    hudText(r, '[ESC] BACK', 238, 222, C.ICE);
  }

  hudTalk() {
    const r = this.r, D = this.dialogue;
    shopBand(r, 190, 23);
    const { speaker, mood, text } = D.line;
    hudText(r, speaker.toUpperCase(), 16, 195, speaker === 'clerk' ? C.GOLD : C.MINT);
    const shake = mood === 'shake', fixed = i => i < 3 && text[i] === '.';
    const scale = text.length >= 24 ? 1 : 2;
    hudText(r, D.text, 16, scale === 2 ? 210 : 213, C.CREAM, scale, {
      jit: shake ? i => fixed(i) ? 0 : HUD_JITTER[(i + (this.ticks >> 1)) & 15] : null,
      wave: i => {
        if (fixed(i)) return 0;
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

  wipe(t, exiting = false) {
    if (t <= 0 || t >= 1) return;
    const r = this.r, black = 0xff000000;
    const half = roundEven(Math.abs(2 * t - 1) * 236) - 12;
    if (half <= 0) { r.fb.fill(black); return; }
    const left = r.rgb(0x87,0x63,0x3d), right = r.rgb(0xd7,0xb6,0x78);
    for (let y = 0; y < H; y++) {
      const row = y * W, center = W / 2 + (exiting ? -1 : 1) * ((H / 2 - y) >> 1);
      const lo = row + center - half, hi = row + center + half;
      if (lo > row) { r.fb.fill(black, row, lo - 1); r.fb[lo-1] = left; }
      if (hi < row + W) { r.fb[hi] = right; r.fb.fill(black, hi + 1, row + W); }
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

const SHOP_SHOTS = [
  [[6.80,4.60,-10.10], [-.45,2.85,1.30], 1.07],
  [[-1.80,6.16,-3.66], [1.22,6.96,6.40], .89],
  [[-.41,.55,-1.55], [.04,.235,0], .87],
  [[3.15,4.83,-3.08], [1.34,6.86,6.35], .92],
];
// Costume IDs 0..18, matching r_react_lens and r_orbit_lens in raster.asm.
const REACT_LENS = [0,1,0,2,2,2,2,1,2,1,1,0,2,2,0,1,0,2,2];
const ORBIT_LENS = [0,0,2,1,1,1,1,0,1,0,0,0,1,1,2,2,0,1,2];
const SHOP_REACT = [
  [[-.60,.70,-2.64], [0,.405,0], .578],
  [[-.60,.70,-2.64], [0,.440,0], .645],
  [[-.60,.70,-2.64], [0,.500,0], .720],
];
const SHOP_FITTING = [
  [2.60,1.16,.040,.85],  // low profile
  [3.40,1.32,.055,.73],  // tall hats
  [3.60,.79,.025,.67],   // wings and tails
];

const SHOP_ROOM = m4.mul(m4.trans(0, -8.38, 0), m4.scale(1.24, 2.28, 1.24));

// The three active r_direct rows. Each has eye and vertical FOV, sweep, target and view bank.
const CUTS = {
  charge: [[.64,1.14,-2.90,.94], [-1.28,-.42,.94,-.19], [0,.18,0,.076]],
  axel: [[-1.15,4.25,-1.68,.98], [1.92,-1.92,.84,-.15], [0,.36,0,-.110]],
  whip: [[-3.16,1.06,-1.88,.96], [5.94,.72,-.98,.12], [-.20,.29,.21,.218]],
};

function followView([x,y,z], surfaceY, tut) {
  return { eye: [x * .08, y * .04 + 3.65, z * .04 - 7.25 - .34 * surfaceY],
    tgt: [x * .18, y * .06 + (tut ? 1.30 : 1.35), z * .04 + (tut ? 2.70 : 3.10)] };
}

function dropPose(t, surfaceY) {
  if (t < 3.05) {
    const y = lerp(3.88, surfaceY, smooth((t - 2.7) / .35));
    return { y, squash: .84, handY: y + .32, open: 0 };
  }
  const u = clamp((t - 3.05) / .15, 0, 1), k = u * (1 - u), open = smooth(u);
  return { y: surfaceY + .32 * k, squash: 1 - .18 * (1 - open) + .64 * k,
    handY: lerp(surfaceY + .32, 4.2, smooth((t - 3.2) * 5)), open };
}

const RPM_BANDS = [[0,12,C.ICE], [12,36,C.MINT], [36,48,C.GOLD], [48,72,C.ORANGE], [72,95,C.CORAL]];
const BAR_INK = [0x33,0x44,0x59];

function hudDial(r, elapsed) {
  const cx = W / 2, cy = 22, outer = 17, inner = 13;
  const left = clamp(Math.fround(ROUND_SECONDS - Math.fround(elapsed)), 0, ROUND_SECONDS);
  const seconds = Math.ceil(left), label = String(seconds);
  const ink = r.rgb(...C.INK), track = r.rgb(44, 52, 74), lit = r.rgb(...(seconds <= 5 ? C.CORAL : C.GOLD));
  // Match hud_dial's Q16 ray. The leading edge starts at noon and sweeps clockwise.
  const angle = TAU * left / ROUND_SECONDS, secondHalf = left > ROUND_SECONDS / 2;
  const sin = roundEven(Math.sin(angle) * 65536), cos = roundEven(Math.cos(angle) * 65536);
  for (let y = -outer - 1; y <= outer + 1; y++) {
    for (let x = -outer - 1; x <= outer + 1; x++) {
      const d2 = x * x + y * y;
      if (d2 > (outer + 1) ** 2 + 4) continue;
      const i = (cy + y) * W + cx + x;
      if (d2 <= inner ** 2) {
        // 72% dark blue ink over the live scene. The JS framebuffer is ABGR.
        const c = r.fb[i];
        const red = Math.round((7 * (c & 255) + 18 * 14) / 25);
        const green = Math.round((7 * (c >>> 8 & 255) + 18 * 17) / 25);
        const blue = Math.round((7 * (c >>> 16 & 255) + 18 * 29) / 25);
        r.fb[i] = r.rgb(red, green, blue);
      } else if (d2 < (inner + 1) ** 2 || d2 > outer ** 2) {
        r.fb[i] = ink;
      } else {
        const beforeRay = x * cos + y * sin < 0;
        const active = x > 0 ? secondHalf || beforeRay : x < 0 ? secondHalf && beforeRay
          : y < 0 ? left > 0 : secondHalf;
        r.fb[i] = active ? lit : track;
      }
    }
  }
  const narrow = Number(label.endsWith('1')) - Number(label.startsWith('1'));
  const x = cx + 1 - r.textW(label, 2) / 2 + narrow, y = cy - 6;
  const face = (dx, dy, color) => r.text(label, x + dx, y + dy, color, 2, { shadow: false });
  face(1, 1, C.INK);
  face(-1, 0, C.INK); face(1, 0, C.INK);
  face(0, -1, C.INK); face(0, 1, C.INK);
  face(0, 0, C.CREAM);
}

// shaders_fx.asm fx_impact pulses the edge in sync with the fur, keeping the center readable.
function impactFlash(r, tick, flash) {
  const strength = roundEven(192 * Math.min(1, flash)) >> (tick & 2);
  for (let y = 0; y < H; y++) {
    const row = Math.min(y, H - y - 1);
    for (let x = 0; x < W; x += 4) {
      const edge = Math.min(x, W - x - 4, row);
      const a = strength >> (edge < 4 ? 0 : edge < 12 ? 2 : 4);
      if (!a) continue;
      const scale = 256 - a, start = y * W + x;
      for (let i = start; i < start + 4; i++) {
        const c = r.fb[i];
        r.fb[i] = 0xff000000 | (((c & 0xff00ff) * scale >>> 8) & 0xff00ff) + a |
          (((c & 0x00ff00) * scale >>> 8) & 0x00ff00);
      }
    }
  }
}

// Match CVTSS2SI for even half-pixel ties.
function roundEven(x) {
  const n = Math.floor(x);
  return x - n === .5 ? n + (n & 1) : Math.round(x);
}

function formatTime(seconds) {
  const cs = Math.trunc(clamp(Math.fround(Math.fround(seconds) * 100), 0, 599999));
  const pair = n => String(Math.trunc(n)).padStart(2, '0');
  return pair(cs / 6000) + ':' + pair(cs / 100 % 60) + '.' + pair(cs % 100);
}

function hudNumber(r, value, width, right, y, color = C.CREAM) {
  const digits = String(value).padStart(width, '0');
  hudText(r, digits, right - r.textW(digits), y, color);
}

// HUD_BANNER places the text four pixels below its origin.
function banner(r, label, top, color, scale = 1) {
  r.center(label, top + 4, color, r.textW(label) > (W - 18) / 2 ? 1 : scale);
}

function hudCombo(r, s) {
  const label = 'COMBO x' + Math.min(99, s.combo);
  const width = r.textW(label, 2) + 2, x = 310 - width;
  const y = 52 - Number(s.comboPop > 0) - Number(s.comboPop > .5);
  const bar = y === 50 ? [255,245,205] : y === 51 ? [255,237,114] : [255,197,52];
  const ink = y === 52 ? [255,245,205] : C.WHITE;
  const fill = Math.round(width * clamp(s.comboTimer / 3.2, 0, 1));
  const face = (dx, dy, color) => {
    // The HUD's lowercase multiplier is two rows shorter than the font's capital X.
    r.text(label, dx, dy, color, 2, { shadow: false, jit: i => i === 6 ? W : 0 });
    for (let j = 0; j < 5; j++) for (const i of j === 2 ? [2] : [j, 4-j]) {
      r.rect(dx + 72 + i * 2, dy + 4 + j * 2, 2, 2, color);
    }
  };
  face(x + 3, y + 3, C.INK);
  r.rect(x, y, fill, 18, bar);
  face(x + 2, y + 2, ink);
  const lit = r.rgb(...ink), covered = r.rgb(0x18,0x10,0x20);
  for (let row = y; row < y + 18; row++) {
    const start = row * W + x;
    for (let i = start; i < start + fill; i++) if (r.fb[i] === lit) r.fb[i] = covered;
  }
}

// hud_text_ui's single-pixel keyline over moving scenery.
function hudText(r, text, x, y, color, scale = 1, opts) {
  if (scale === 1) for (let i = 0; i < text.length; i++) {
    const px = x + 6 * i + (opts?.jit?.(i) || 0), py = y + (opts?.wave?.(i) || 0);
    const ch = text[i];
    r.glyph(ch, px - 1, py, C.INK); r.glyph(ch, px + 1, py, C.INK);
    r.glyph(ch, px, py - 1, C.INK); r.glyph(ch, px, py + 1, C.INK);
  }
  r.text(text, x, y, color, scale, opts);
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
// gameplay.asm title_looks, look_holds and bite_trains, measured at 60 Hz.
const LOOKS = [
  [.03, .78, .04], [.12, .62, -.05], [.06, -.67, .06], [.01, -.40, -.03],
  [.31, .45, .16], [.26, -.43, .13], [-.16, .52, -.04], [-.12, -.53, .12],
];
const HOLDS = [[18,2], [30,3], [24,2], [22,3], [24,2], [194,1], [74,0], [16,4], [50,5], [24,4], [26,6], [22,7], [12,6]];
const BITES = [[9,8,9,9,8,9], [9,9,9,9,9,9], [9,10,9], [10,10,10], [8,8,8,8,8],
  [17,17,17,17,17,17,17,17], [15,15,15,15], [14,14,14,14,14,14,14]];

function randomTicks(rng, lo, hi) { return lo + Math.floor(rng.f() * (hi - lo + 1)); }

function newTitle() {
  return { pitch: 0, yaw: 0, roll: 0, sniff: 0, lookIndex: 0, from: [0,0,0], to: [0,0,0],
    turn: 0, turnTicks: 0, dwell: 0, idle: 0, waitTicks: 0, eat: 0, eatTotal: 0, chew: 0,
    chewMode: 0, chewLeft: 0, chewPhase: 0, regrip: 0, tick: 0 };
}

function interruptMeal(T) {
  if (T.eat) T.dwell = T.turn = 0;
  T.eat = T.chew = T.regrip = T.idle = T.waitTicks = 0;
}

function stepTitleLook(T, rng) {
  T.tick++;
  if (!T.turn && !T.dwell && (!T.eat || T.eat === T.eatTotal)) {
    if (T.eat) T.to = T.yaw < 0 ? [.19, -.38, .10] : [.19, .40, .04];
    else {
      const [dwell, index] = HOLDS[randomTicks(rng, 0, HOLDS.length - 1)];
      T.dwell = dwell;
      T.lookIndex = T.lookIndex === index ? index ^ 1 : index;
      T.to = LOOKS[T.lookIndex];
    }
    T.from = [T.pitch, T.yaw, T.roll];
    const first = T.turnTicks === 0;
    T.turnTicks = randomTicks(rng, 8, 20);
    if (first) { [T.pitch, T.yaw, T.roll] = T.to; return; }
    T.turn = T.turnTicks;
  }
  T.sniff = 0;
  if (T.turn) {
    const k = smooth(1 - --T.turn / T.turnTicks);
    T.pitch = lerp(T.from[0], T.to[0], k);
    T.yaw = lerp(T.from[1], T.to[1], k);
    T.roll = lerp(T.from[2], T.to[2], k);
  } else if (T.dwell) {
    T.dwell--;
    [T.pitch, T.yaw, T.roll] = T.to;
    if (T.pitch < 0) {
      T.sniff = .022 * Math.sin(T.dwell * Math.PI / 5);
      T.pitch += T.sniff;
      T.roll += .026 * Math.sin(T.dwell * Math.PI / 10);
    }
  } else {
    T.pitch = T.to[0] - .14 * T.regrip;
    T.yaw = T.to[1] + Math.sign(T.to[1]) * .18 * T.regrip;
    T.roll = T.to[2] + .105 * T.regrip;
  }
}

function stepChew(T, rng) {
  if (T.chewLeft === 0 || --T.chewLeft === 0) {
    if (T.eat === T.eatTotal) T.train = null;
    else if ((T.chewMode & 1) || T.bite === T.train.length) {
      T.chewMode = (T.chewMode + 1) % 4;
      T.train = null;
    }
    if (T.chewMode & 1) T.period = randomTicks(rng, 10, 18);
    else {
      if (!T.train) {
        T.train = BITES[T.chewMode ? randomTicks(rng, 5, 7) : randomTicks(rng, 0, 4)];
        T.bite = 0;
      }
      T.period = T.train[T.bite++];
    }
    T.chewLeft = T.period;
  }
  const pause = T.chewMode & 1;
  const phase = Math.ceil(T.period / 2) - T.chewLeft;
  T.regrip = pause ? Math.sin(Math.PI * T.chewLeft / T.period) : 0;
  T.chewPhase = pause ? Math.PI : TAU * phase / T.period;
  T.chew = (1 + Math.cos(T.chewPhase)) / 2;
  return !pause && phase === 0;
}

function wardPrice(tab, id) {
  return id ? (tab ? id + 9 : (id + 8) >> 1) : 0;
}

// hud_stamp reads an indexed mask. 1 and 2 are the extrusion and keyline.
const LOGO_SIZE = [512, 422, 338, 256];
const LOGO_ZOOM = [0,-7,0,3,1,0,0,0,-2,-6,-14,-31], LOGO_KICK = [2,-1,0,1,0,0,0,0,0,0,0,0];
const LOGO_TRAIL = [112,96,78,63,48,40,32,25,20,16,12,8];
const rgb = color => [color >> 16, (color >> 8) & 255, color & 255];
const LOGO_GHOST = [0,0x6a2235,0xf48445,0x983845,0x86293b,0x742033,0x60192d,0xc14f28,0xad3923,0x942235,0x7d1427].map(rgb);
const LOGO_FLASH = LOGO_INK.map(c => c.map(v => (v + 256) >> 1));
