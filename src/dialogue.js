import { STORY } from './story_data.js';

export const SHOT = { WIDE_COUNTER: 0, CLERK_CLOSE: 1, HAMSTER_REACT: 2, CUSTOMIZE_ORBIT: 3 };
export const SHOP_DIALOG = STORY.shop_talk;

/** One (delay ticks, cue) pair per visible byte. H lets a vowel ring, R closes it. */
export class Dialogue {
  constructor(hooks = {}) { this.hooks = hooks; this.reset(); }
  reset() {
    this.scene = 'shop_talk'; this.idx = 0; this.active = false; this.chars = 0;
    this.done = false; this.wait = 0; this.bob = 0; this.shot = SHOT.WIDE_COUNTER;
  }
  start(scene = 'shop_talk') { this.scene = scene; this.active = true; this._line(0); }
  get line() { return STORY[this.scene][this.idx]; }
  get text() { return this.active ? this.line.text.slice(0, this.chars) : ''; }
  _line(i) {
    this.idx = i; this.chars = 0; this.done = false; this.wait = 0; this.bob = 0;
    this.age = 0;
    this.shot = this.line.shot;
    this.hooks.onRest?.();
  }
  /** Advance one 60 Hz tick. `advance` = Space/click rising edge. Returns false when the talk ended. */
  tick(advance) {
    if (!this.active) return false;
    this.age++;
    if (advance) {
      if (!this.done) { this._complete(); return true; }       // first press: reveal the full line
      if (this.idx + 1 >= STORY[this.scene].length) { this.active = false; this.hooks.onRest?.(); return false; }
      this._line(this.idx + 1);
      return true;
    }
    if (this.done) { this.bob = (this.bob + 1) % 60; return true; }
    const L = this.line, cue = L.cues[this.chars];
    this.wait++;
    if (!cue) { // Let an attack on the last glyph ring before stopping TALK.
      if (this.wait >= 9) this._complete();
      return true;
    }
    if (this.wait < cue[0]) return true;
    this.wait = 0;
    this.chars++;
    const k = cue[1];
    if (k === 'Q') this.hooks.onSqueak?.();
    else if (typeof k === 'object' && L.speaker === 'clerk') this.hooks.onTalk?.(k.s, k.p);
    if (this.chars === L.text.length && (k === 'R' || k === 'H')) this._complete();
    else if (k === 'R') this.hooks.onRest?.();
    return true;
  }
  _complete() {
    this.chars = this.line.text.length; this.done = true; this.wait = 0;
    this.hooks.onRest?.();
  }
}
