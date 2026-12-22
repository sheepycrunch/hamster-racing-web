import { STORY_KR, JOKES } from './story_data.js?v=5c33cd05';

export const SHOT = { WIDE_COUNTER: 0, CLERK_CLOSE: 1, HAMSTER_REACT: 2, CUSTOMIZE_ORBIT: 3 };

/** One (delay ticks, cue) pair per glyph. H lets a vowel ring, R closes it. */
export class Dialogue {
  constructor(hooks = {}, score = STORY_KR) {
    this.hooks = hooks;
    this.score = score;
    this.previous = null;
    this.reset();
  }
  reset() {
    this.lines = null;
    this.scene = 'shop_talk'; this.idx = 0; this.active = false; this.chars = 0;
    this.done = false; this.wait = 0; this.bob = 0; this.shot = SHOT.WIDE_COUNTER;
  }
  start(scene = 'shop_talk', lines = this.score[scene]) {
    if (scene === 'shop_talk' && !lines) {
      const choices = JOKES.filter(name => name !== this.previous);
      this.previous = choices[Math.floor(Math.random() * choices.length)];
      lines = this.score[this.previous];
    }
    this.lines = lines;
    this.scene = scene;
    this.active = true;
    this._line(0);
  }
  get line() { return this.lines?.[this.idx]; }
  get text() { return this.active ? this.line.text.slice(0, this.chars) : ''; }
  _line(i) {
    this.idx = i; this.chars = 0; this.done = false; this.wait = 0; this.bob = 0;
    this.age = 0;
    this.shot = this.line.shot;
    this.hooks.onRest?.(i > 0);
  }
  /** Advance one 60 Hz tick. `advance` = Space/click rising edge. Returns false when the talk ended. */
  tick(advance) {
    if (!this.active) return false;
    this.age++;
    if (advance) {
      if (!this.done) { this._complete(true); return true; }   // first press: reveal the full line
      if (this.idx + 1 >= this.lines.length) { this.active = false; this.hooks.onRest?.(true); return false; }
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
  _complete(skip = false) {
    this.chars = this.line.text.length; this.done = true; this.wait = 0;
    this.hooks.onRest?.(skip);
  }
}
