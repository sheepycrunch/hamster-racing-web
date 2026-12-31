// Platform duties of main.asm. Use exactly one instance for a play session,
// including the previous-frame buffers used by motion blur and hit stop.
import { abi as A, createCore } from './core.js?v=adffc2dc';

import { currentStorage, loadSave, saveRecord, SAVE_KEY } from './save.js?v=adffc2dc';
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
const practiceKey = k => /^[1-5QI]$/.test(k);

export class Controls {
  constructor() {
    this.sources = new Map();
    this.padPresses = [];
    this.held = this.edge = this.rel = 0;
    this.primary = this.primaryEdge = this.primaryRel = 0;
    this.pick = this.point = 0;
    this.activity = false;
    this.v37Held = this.v37Edge = this.v37Rel = 0;
    this.v37Dx = this.v37Dy = 0;
    this.v37Locked = 0;
  }

  fold() {
    let next = 0, primary = 0;
    for (const [source, k] of this.sources) {
      const bit = A['KEY_' + k] || 0;
      next |= bit;
      if (typeof source !== 'string' || !source.startsWith('Arrow')) primary |= bit;
    }
    // As in Win64, filter arrow aliases before latching transitions. Even a
    // complete press and release between two 60 Hz samples must reach the UI.
    this.primaryEdge |= primary & ~this.primary;
    this.primaryRel |= this.primary & ~primary;
    this.primary = primary;
    this.edge |= next & ~this.held;
    this.rel |= this.held & ~next;
    this.held = next;
  }

  down(k, source = k, fromPad = false) {
    // main.js forwards the physical code even for keys outside its control map.
    if (source === 'KeyL') k = 'L';
    if (source === 'KeyQ' || source === 'KeyI') k = source[3];
    if (/^(Digit|Numpad)[1-5]$/.test(source)) k = source.at(-1);
    if (!this.sources.has(source)) {
      const bit = A['KEY_' + k];
      if (/^[1-5]$/.test(k)) this.pick = +k;
      if (fromPad && bit && !(this.held & bit)) this.padPresses.push(bit);
      this.sources.set(source, k);
      if (!practiceKey(k)) this.activity = true;
      this.fold();
    }
  }

  up(source) { this.sources.delete(source); this.fold(); }
  clear() {
    this.sources.clear();
    this.primaryEdge = this.primaryRel = 0;
    this.pick = this.point = this.edge = this.padPresses.length = 0;
    this.activity = false;
    this.v37Held = this.v37Edge = this.v37Rel = this.v37Dx = this.v37Dy = 0;
    this.fold();
  }
  v37Down(bit) {
    if (!(this.v37Held & bit)) { this.v37Held |= bit; this.v37Edge |= bit; }
  }
  v37Up(bit) {
    if (this.v37Held & bit) { this.v37Held &= ~bit; this.v37Rel |= bit; }
  }
  v37Move(dx, dy) {
    this.v37Dx += Math.trunc(dx);
    this.v37Dy += Math.trunc(dy);
  }
  click(x, y) {
    this.point = 0;
    if (x !== undefined) {
      if (!(x >= 0 && y >= 0 && x < A.FB_WIDTH && y < A.FB_HEIGHT)) return;
      this.point = 1 + Math.floor(x) + (Math.floor(y) << 16);
    }
    this.edge |= A.KEY_CLICK;
  }
  any() { this.activity = true; }

  setHeld(keys) {
    this.padPresses.length = 0;
    const next = new Map(Array.from(keys, k => [k, k]));
    for (const key of next.keys()) if (/^[1-5]$/.test(key) && !this.sources.has(key)) this.pick = +key;
    this.sources = next;
    this.fold();
  }

  sample(core) {
    const state = core.u32(A.GS_STATE);
    let held = this.held, edge = this.edge, rel = this.rel;
    // One browser dispatch can contain a whole pad sweep or both D taps.
    // Keep the live held mask and simultaneous JUMP, but feed ordered presses
    // to the native combo recognizer one per tick. Never replay them in menus.
    if (state !== A.STATE_PLAYING) this.padPresses.length = 0;
    if (state !== A.STATE_V37) this.primaryEdge = this.primaryRel = 0;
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
      for (const k of this.sources.values()) if (!practiceKey(k)) { held |= A.KEY_ANY; break; }
      if (this.activity) edge |= A.KEY_ANY;
    }
    const practice = core.u32(A.GS_SPARRING);
    if (!practice) {
      const normal = ~(A.KEY_Q | A.KEY_I);
      held &= normal;
      edge &= normal;
      rel &= normal;
    } else if (this.pick) core.set(A.GS_SPAR_PICK, this.pick);
    if (edge & A.KEY_CLICK) {
      const menu = core.u32(A.GS_SHOP_MENU);
      const speech = (state === A.STATE_SHOP || state === A.STATE_ARENA_TALK) &&
        (menu === A.SHOP_MENU_TALK || menu === A.SHOP_MENU_ASK || menu === A.SHOP_MENU_ROOT ||
         menu === A.SHOP_MENU_BRANCH || core.u32(A.GS_YT_HOLD));
      const pointable = this.point && (state === A.STATE_TITLE || practice);
      if (core.u32(A.GS_SHOP_TRANS_MODE) || (!speech && state !== A.STATE_MAP && !pointable)) edge &= ~A.KEY_CLICK;
      else core.set(A.GS_POINTER, this.point);
    }
    if (state === A.STATE_V37) {
      core.setV37(A.V37_IN_HELD, this.v37Held);
      core.setV37(A.V37_IN_EDGE, this.v37Edge);
      core.setV37(A.V37_IN_REL, this.v37Rel);
      core.setV37i32(A.V37_IN_DX, this.v37Dx);
      core.setV37i32(A.V37_IN_DY, this.v37Dy);
      core.setV37(A.V37_MOUSE_LOCKED, this.v37Locked);
      this.v37Edge = this.v37Rel = this.v37Dx = this.v37Dy = 0;
      this.pick = this.point = 0;
      core.step(this.primary, this.primaryEdge, this.primaryRel);
      this.primaryEdge = this.primaryRel = 0;
      this.edge = this.rel = 0;
      this.activity = false;
      return;
    }
    this.pick = this.point = 0;
    core.step(held, edge, rel);
    this.edge = this.rel = 0;
    this.activity = false;
  }
}

export async function createGame(pack, audio, { storage, seed } = {}) {
  if (storage === undefined) storage = currentStorage();
  return new Runtime(await createCore(pack, seed), audio, storage);
}

const states = ['intro','playing','fail','fail','gameover','title','grab','clear','legend','shop','playing','arena_talk','map','v37'];

class Runtime {
  constructor(core, audio, storage) {
    this.core = core;
    this.r = core;
    this.input = new Controls();
    this.audio = audio;
    this.storage = storage;
    this.save = loadSave(storage);
    this.applySave();
  }

  applySave() {
    const { core } = this;
    for (const [key, offset] of fields) core.set(offset, this.save[key]);
    core.set(A.GS_STAGE_CLEARS, this.save.clears | (this.save.sparTip ? A.SPAR_TIP_SEEN : 0) |
      (this.save.endingSeen ? A.LEGACY_ENDING_SEEN : 0) |
      (this.save.finalEndingSeen ? A.FINAL_ENDING_SEEN : 0));
    if (this.save.needsMigration) core.set(A.GS_SAVE_DIRTY, 1);
  }

  get state() { return this.stateName(); }
  get ticks() { return this.core.u32(A.GS_TICK_COUNT); }
  get sparring() {
    const g = this.core;
    return g.u32(A.GS_SPARRING) ? {
      preset: g.u32(A.GS_SPAR_PRESET), count: g.u32(A.GS_SPAR_COUNT), guard: !!g.u32(A.GS_SPAR_GUARD),
    } : null;
  }
  get inCommandDemo() {
    return this.core.u32(A.GS_STATE) === A.STATE_SHOP && this.core.u32(A.GS_SHOP_MENU) === A.SHOP_MENU_DEMO;
  }
  get inTalkBranch() {
    return this.core.u32(A.GS_STATE) === A.STATE_SHOP && this.core.u32(A.GS_SHOP_MENU) === A.SHOP_MENU_BRANCH;
  }
  get inPracticeJump() {
    return this.core.u32(A.GS_STATE) === A.STATE_SHOP && this.core.u32(A.GS_SHOP_MENU) === A.SHOP_MENU_JUMP;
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
    if (g.u32(A.GS_SPARRING)) this.save.stage = g.u32(A.GS_SPAR_STAGE_SAVE);
    const progress = g.u32(A.GS_STAGE_CLEARS);
    this.save.clears = progress & A.CLEAR_MASK;
    this.save.sparTip = !!(progress & A.SPAR_TIP_SEEN);
    this.save.endingSeen = !!(progress & A.LEGACY_ENDING_SEEN);
    this.save.finalEndingSeen = !!(progress & A.FINAL_ENDING_SEEN);
    this.save.stage13 = this.save.stage;
    this.save.clears13 = this.save.clears;
    this.save.unlocked13 = this.save.unlocked;
    this.save.tutDone = !!this.save.tutDone;
    this.save.bonusUnlocked = !!this.save.bonusUnlocked;
    this.save.introSeen = !!this.save.introSeen;
    this.save.epilogueSeen = !!this.save.epilogueSeen;
    if (g.u32(A.GS_STATE) === A.STATE_STAGE_CLEAR || g.u32(A.GS_STATE) === A.STATE_GAMEOVER) {
      this.save.best = Math.max(this.save.best, g.u32(A.GS_SCORE));
    }
    if (dirty) {
      try {
        this.storage?.setItem(SAVE_KEY, JSON.stringify(saveRecord(this.save)));
        this.save.needsMigration = false;
        g.set(A.GS_SAVE_DIRTY, 0);
      } catch { /* Keep the dirty bit for the next successful write. */ }
    }
    if (!deferAudio) this.pumpAudio();
  }

  render() { return this.core.render(); }
  renderRaw() { return this.core.renderRaw(); }

  debugEnter(scene) {
    // Reuse real transitions and their camera initialization, also for CLI previews.
    const g = this.core;
    this.storage = null;
    if (scene === 'legend' && this.state === 'legend') return;
    this.input.clear();
    if (g.u32(A.GS_SPARRING)) g.step(A.KEY_ESC, A.KEY_ESC);
    if (scene === 'legend') {
      g.set(A.GS_TICK_COUNT, 0);
      g.api.game_init();
      this.applySave();
      return;
    }
    g.set(A.GS_AUDIO_EVENTS, 0);
    g.set(A.GS_YT_HOLD, 0);
    g.set(A.GS_SHOP_TRANS_MODE, 0);
    g.set(A.GS_CAMPAIGN, 0);
    g.set(A.GS_KIT, 0);
    g.set(A.GS_MECH_WAVE, 0);
    g.set(A.GS_BOSS_ACTIVE, 0);
    g.set(A.GS_STORY_ENTRY, 0);
    g.set(A.GS_STORY_SCENE, 0);
    g.set(A.GS_SHOP_MENU, A.SHOP_MENU_ROOT);
    if (scene === 'v37') return g.api.v37_enter();
    if (scene === 'tutorial') return g.api.game_start_tutorial();
    if (scene === 'boss') return g.api.game_start_boss();
    if (/^stage(?:[0-9]|1[0-5])?$/.test(scene)) {
      g.set(A.GS_TICK_COUNT, 1);
      g.set(A.GS_TUT_COMPLETED, 1);
      g.set(A.GS_STAGE_ID, Number(scene.slice(5)));
      return g.api.game_init();
    }
    g.api.begin_title();
    if (scene === 'map') {
      g.set(A.GS_INTRO_SEEN, 1);
      g.set(A.GS_TUT_COMPLETED, 1);
      g.step(A.KEY_SPACE, A.KEY_SPACE);
      while (g.u32(A.GS_STATE) === A.STATE_TITLE_GRAB) g.step();
      return g.step();
    }
    const cur = { shop: 0, branch: 0, talk: 0, advice: 0, customize: 1, upgrade: 2, spar: 0 }[scene];
    if (cur === undefined) return;
    g.step(A.KEY_C, A.KEY_C);
    for (let i = 0; i < 33; ++i) g.step();
    if (scene !== 'shop') {
      g.set(A.GS_SHOP_ROOT_CUR, cur);
      g.step(A.KEY_SPACE);
      g.step();
      if (this.inTalkBranch && scene !== 'branch') {
        g.set(A.GS_SHOP_BRANCH_CUR, { talk: 0, advice: 1, spar: 2 }[scene]);
        g.step(A.KEY_SPACE);
        if (scene === 'spar') for (let i = 0; i < A.SHOP_JUMP_TICKS; ++i) g.step();
        else g.step();
      }
    }
  }
}
