// Platform duties of main.asm. Use exactly one instance for a play session,
// including the previous-frame buffers used by motion blur and hit stop.
import { abi as A, createCore } from './core.js?v=09c4065f';

import { currentStorage, loadSave, SAVE_KEY } from './save.js?v=09c4065f';
export { SAVE_KEY };

const fields = Object.entries({
  seeds: A.GS_SEEDS, owned: A.GS_OWNED_HATS, equip: A.GS_EQUIP_HATS,
  coats: A.GS_OWNED_COATS, costumes: A.GS_OWNED_COSTUMES,
  coat: A.GS_EQUIP_COAT, costume: A.GS_EQUIP_COSTUME,
  skills: A.GS_OWNED_SKILLS, stage: A.GS_STAGE_ID,
  unlocked: A.GS_UNLOCKED_STAGES, tutDone: A.GS_TUT_COMPLETED,
  bonusUnlocked: A.GS_BONUS_UNLOCKED, bonusBest: A.GS_BONUS_BEST,
  lang: A.GS_LANG, introSeen: A.GS_INTRO_SEEN, epilogueSeen: A.GS_EPILOGUE_SEEN,
});

// Track physical keys separately. Releasing Right while holding D must
// neither release D nor arm another double tap (main.asm:98-118, 623-658).
export class Controls {
  constructor() {
    this.sources = new Map();
    this.padPresses = [];
    this.held = this.edge = this.rel = 0;
    this.activity = false;
  }

  fold() {
    let next = 0;
    for (const k of this.sources.values()) next |= A['KEY_'+k] || 0;
    this.edge |= next & ~this.held;
    this.rel |= this.held & ~next;
    this.held = next;
  }

  down(k, source = k, fromPad = false) {
    // main.js forwards the physical code even for keys outside its control map.
    if (source === 'KeyL') k = 'L';
    if (!this.sources.has(source)) {
      const bit = A['KEY_' + k];
      if (fromPad && !(this.held & bit)) this.padPresses.push(bit);
      this.sources.set(source, k);
      this.activity = true;
      this.fold();
    }
  }

  up(source) { this.sources.delete(source); this.fold(); }
  clear() { this.sources.clear(); this.padPresses.length = 0; this.fold(); }
  click() { this.edge |= A.KEY_CLICK; }
  any() { this.activity = true; }

  setHeld(keys) {
    this.padPresses.length = 0;
    this.sources = new Map(Array.from(keys, k => [k, k]));
    this.fold();
  }

  sample(core) {
    const state = core.u32(A.GS_STATE);
    let held = this.held, edge = this.edge, rel = this.rel;
    // One browser dispatch can contain a whole pad sweep or both D taps.
    // Keep the live held mask and simultaneous JUMP, but feed ordered presses
    // to the native combo recognizer one per tick. Never replay them in menus.
    if (state !== A.STATE_PLAYING) this.padPresses.length = 0;
    if (this.padPresses.length) {
      const press = this.padPresses.shift();
      for (const later of this.padPresses) {
        edge &= ~later;
        // A held key with a release bit was lifted and pressed again.
        // Preserve that lift now so the steering timer resets on time.
        if (!(held & later)) rel &= ~later;
      }
      edge |= press;
      if (!(held & press)) rel |= press;
    }
    if (state === A.STATE_TITLE) {
      if (this.sources.size) held |= A.KEY_ANY;
      if (this.activity) edge |= A.KEY_ANY;
    }
    if (edge & A.KEY_CLICK) {
      const menu = core.u32(A.GS_SHOP_MENU);
      if ((state !== A.STATE_SHOP && state !== A.STATE_ARENA_TALK) || core.u32(A.GS_SHOP_TRANS_MODE) ||
          (menu !== A.SHOP_MENU_TALK && menu !== A.SHOP_MENU_ROOT)) edge &= ~A.KEY_CLICK;
    }
    core.step(held, edge, rel);
    this.edge = this.rel = 0;
    this.activity = false;
  }
}

export async function createGame(pack, audio, { storage, seed } = {}) {
  if (storage === undefined) storage = currentStorage();
  return new Runtime(await createCore(pack, seed), audio, storage);
}

const states = ['intro','playing','fail','fail','gameover','title','grab','clear','legend','shop','playing','arena_talk'];

class Runtime {
  constructor(core, audio, storage) {
    this.core = core;
    this.r = core;
    this.input = new Controls();
    this.audio = audio;
    this.storage = storage;
    this.save = loadSave(storage);
    for (const [key, offset] of fields) core.set(offset, this.save[key]);
  }

  get state() { return this.stateName(); }
  get ticks() { return this.core.u32(A.GS_TICK_COUNT); }
  get inCommandDemo() {
    return this.core.u32(A.GS_STATE) === A.STATE_SHOP && this.core.u32(A.GS_SHOP_MENU) === A.SHOP_MENU_DEMO;
  }
  get st() { return Math.round(60 * this.core.f32(A.GS_STATE_TIMER)); }
  stateName() {
    return states[this.core.u32(A.GS_STATE)];
  }

  pumpAudio() {
    if (this.audio) this.audio.tickState(this.core.view, A);
    else {
      this.core.set(A.GS_AUDIO_EVENTS, 0);
      this.core.set(A.GS_BOSS_SFX_COUNT, 0);
    }
  }

  tick({ deferAudio = false } = {}) {
    const g = this.core;
    // audio_init primes five buffers before the first input edge.
    if (!this.started) { this.started = true; this.pumpAudio(); }
    this.input.sample(g);
    const dirty = g.u32(A.GS_SAVE_DIRTY);
    for (const [key, offset] of fields) this.save[key] = g.u32(offset);
    this.save.tutDone = !!this.save.tutDone;
    this.save.bonusUnlocked = !!this.save.bonusUnlocked;
    this.save.introSeen = !!this.save.introSeen;
    this.save.epilogueSeen = !!this.save.epilogueSeen;
    if (g.u32(A.GS_STATE) === A.STATE_STAGE_CLEAR || g.u32(A.GS_STATE) === A.STATE_GAMEOVER) {
      this.save.best = Math.max(this.save.best, g.u32(A.GS_SCORE));
    }
    if (dirty) {
      try {
        this.storage?.setItem(SAVE_KEY, JSON.stringify(this.save));
        g.set(A.GS_SAVE_DIRTY, 0);
      } catch { /* Keep the dirty bit for the next successful write. */ }
    }
    if (!deferAudio) this.pumpAudio();
  }

  render() { return this.core.render(); }

  debugEnter(scene) {
    // Reuse real transitions and their camera initialization, also for CLI previews.
    const g = this.core;
    this.storage = null;
    if (scene === 'legend') return;
    g.set(A.GS_AUDIO_EVENTS, 0);
    if (scene === 'tutorial') return g.api.game_start_tutorial();
    if (scene === 'boss') return g.api.game_start_boss();
    if (/^stage(?:[0-9]|1[0-5])?$/.test(scene)) {
      g.set(A.GS_TICK_COUNT, 1);
      g.set(A.GS_TUT_COMPLETED, 1);
      g.set(A.GS_STAGE_ID, Number(scene.slice(5)));
      return g.api.game_init();
    }
    g.api.begin_title();
    const cur = { shop: 0, talk: 0, customize: 1, upgrade: 2 }[scene];
    if (cur === undefined) return;
    g.step(A.KEY_C);
    for (let i = 0; i < 33; ++i) g.step();
    if (scene !== 'shop') {
      g.set(A.GS_SHOP_ROOT_CUR, cur);
      g.step(A.KEY_SPACE);
      g.step();
    }
  }
}
