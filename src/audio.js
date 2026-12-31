// Mono PCM port of src/asm/audio.asm. Only the final signed 16-bit mix goes to WebAudio.
import { bossAudio } from './engine_data.js?v=4d5c704c';
import { parseSfx } from './hpk.js?v=4d5c704c';
import { impact } from './reveal_impact.js?v=4d5c704c';
import { tuning } from './tuning.js?v=4d5c704c';
export const SFX = {
  WHIRR: 0, STEP: 1, SQUEAK: 2, BUMP: 3, SPINOUT: 4, SPLAT: 5, BGM_LOOP: 6, HAND_GRAB: 7,
  FANFARE: 8, VOICE_TITLE: 9, BGM_TITLE: 10, BGM_TUTORIAL: 11, FAIL_RISER: 12, BGM_SHOP: 13,
  BGM_CLEAR: 14, SEED: 15, LEGEND1: 16, LEGEND2: 17, LEGEND3: 18, TALK: 19, STING: 20,
  SPRAY_PAINT: 21, DRILLY_RISER: 22, CURTAIN_SWAP: 23,
  STAGE1: 24, STAGE2: 25, STAGE3: 26, STAGE4: 27, STAGE5: 28, STAGE6: 29, STAGE7: 30,
  CIRCUS: 31, BEACH: 32, CONSTRUCTION: 33, FINAL_AI: 34, SNOW: 35, NINJA: 36,
};
export const campaignBgm = Object.freeze([24,25,31,26,27,32,28,33,35,29,30,36,34]);
export const stageMusic = campaign => campaignBgm[campaign - 1] ?? SFX.BGM_LOOP;

export const AUDIO_RATE = 22050;
const BLOCK = 512, Q16 = 65536, STRIDE = AUDIO_RATE / 5, SLICES = 14;
const NPC = 9, CLERK = 10, REPLY = 11;
const STATE = { PLAY: 1, OVER: 4, TITLE: 5, GRAB: 6, CLEAR: 7, LEGEND: 8, SHOP: 9, TUTORIAL: 10, ARENA_TALK: 11, MAP: 12, V37: 13 };
const dialogueState = state => state === STATE.SHOP || state === STATE.ARENA_TALK;
const SHOP_TALK = 2, SHOP_FILM = 4, SHOP_BRANCH = 6, SHOP_JUMP = 7, REACT = 2, DIALOG_CUT = -2;
const SHOP_RATES = [49097, 52016, 55109, 58386, 61858, 65536, 69433, 73562, 77936, 82570, 87480, 92682];

// In GS_AUDIO_EVENTS bit order. Each row is [HSFX slot, priority, Q12 gain, Q16 rate].
const EVENTS = [
  [SFX.STEP,         1, 2048, 61440],
  [SFX.SQUEAK,       2, 1510, 61440],
  [SFX.BUMP,         3, 2220, 61440],
  [SFX.SPINOUT,      4, 2000, 61440],
  [SFX.SPLAT,        5, 2660, 61440],
  [SFX.SQUEAK,       2, 1450, 73728],  // near miss
  [SFX.HAND_GRAB,    6, 3020, Q16],
  [SFX.FANFARE,      7, 2400, Q16],
  [SFX.VOICE_TITLE,  7, 3840, Q16],
  [SFX.FAIL_RISER,   8, 2400, Q16],
  [SFX.SEED,         4, 2304, Q16],
  [SFX.LEGEND1,    NPC, 3840, Q16],
  [SFX.LEGEND2,    NPC, 3840, Q16],
  [SFX.LEGEND3,    NPC, 3840, Q16],
  [SFX.TALK,     CLERK, 2528, Q16],
  [SFX.STING,        7, 2224, Q16],
  [SFX.LEGEND2,      6, 3520, 104032], // boss laugh
  [SFX.HAND_GRAB,    3, 1344, 147123], // boss throw
  [SFX.SPRAY_PAINT,  7, 3000, Q16],
  [SFX.DRILLY_RISER, 7, 3000, Q16],
  [SFX.CURTAIN_SWAP, 7, 3000, Q16],
  [255, 7, 3328, Q16], // embedded chair turn
  [254, 7, 1920, Q16], // headphones
  [SFX.CURTAIN_SWAP, 4, 1650, 32768], // first swell, from impact to wave arrival
];
const STEP = 1, SQUEAK = 2, NEAR = 1 << 5, TITLE = 1 << 8, LEGEND = 7 << 11;
const TALK = 1 << 14, LAUGH = 1 << 16, THROW = 1 << 17, BREAKER = 1 << 23;
const MASK = (1 << EVENTS.length) - 1;
const f32 = Math.fround;

// V37A follows the v36 bank. Its FIFO is contiguous, its embedded IDs are not.
const bossCues = (() => {
  const raw = Uint8Array.from(atob(bossAudio), c => c.charCodeAt(0));
  const view = new DataView(raw.buffer), table = 10 * 8;
  const list = Array.from({ length: 10 }, (_, i) => {
    const p = i * 8, off = table + view.getUint32(table + i * 4, true);
    const sound = parseSfx(raw.buffer, off, 16 + 2 * view.getUint32(off + 8, true));
    if (view.getUint8(p) !== 240 + i || sound.loop) throw new Error('Bad boss cue ' + i);
    return [sound, view.getUint8(p + 1), view.getUint16(p + 2, true), view.getUint32(p + 4, true)];
  });
  let end = table + 10 * 4;
  for (let i = 0; i < 10; i++) {
    const off = table + view.getUint32(table + i * 4, true);
    end = Math.max(end, off + 16 + 2 * view.getUint32(off + 8, true));
  }
  const v37Off = (end + 15) & ~15;
  if (v37Off + 8 <= raw.length &&
      raw[v37Off] === 0x56 && raw[v37Off + 1] === 0x33 && raw[v37Off + 2] === 0x37 && raw[v37Off + 3] === 0x41) {
    const n = view.getUint32(v37Off + 4, true);
    const evBase = v37Off + 8;
    const directory = evBase + n * 8;
    const split = view.getUint32(directory, true);
    const first = (directory + 8 + 15) & ~15;
    const second = first + view.getUint32(directory + 4, true);
    if (n !== 20 || split !== 4 || second % 16 || second <= first) throw new Error('Bad V37A directory');
    for (let i = 0; i < n; i++) {
      const p = evBase + i * 8;
      const table = i < split ? first : second, j = i < split ? i : i - split;
      const off = table + view.getUint32(table + j * 4, true);
      const sound = parseSfx(raw.buffer, off, 16 + 2 * view.getUint32(off + 8, true));
      if (view.getUint8(p) !== (i < split ? 250 : 224) + j || sound.loop || sound.rate !== AUDIO_RATE)
        throw new Error('Bad v37 cue ' + i);
      list.push([sound, view.getUint8(p + 1), view.getUint16(p + 2, true), view.getUint32(p + 4, true)]);
    }
  }
  return list;
})();

// The reference Game adapter uses the same reserved IDs and Q12 gains.
export const BOSS_CUE_BASE = 240;
export const bossGain = id => bossCues[id][2] / 4096;

// CVTSS2SI uses nearest-even. The short-block ramp below uses truncation instead.
function roundEven(x) {
  const i = Math.floor(x);
  return x - i === 0.5 ? i + (i & 1) : Math.round(x);
}

function voice() {
  return { pcm: null, cursor: 0, limit: 0, rate: 0, gain: 0, nextRate: 0, nextGain: 0, priority: 0 };
}

export class PcmMixer {
  constructor(pack) {
    this.sfx = pack.sfx;
    this.voices = Array.from({ length: 16 }, voice);
    this.tail = voice();
    this.accum = new Int32Array(BLOCK);
    this.seed = 0x51c0ffee;
  }

  // bind_voice / bind_clip. A rejected shot must not disturb the voice it would steal.
  bind(v, slot, rate, gain, priority = 0, first = 0, end = 0, glide = 0) {
    const s = typeof slot === 'object' ? slot : slot === 255 ? impact : slot === 254 ? tuning : this.sfx[slot];
    if (!s?.pcm?.length || (s.rate !== AUDIO_RATE && s.rate !== AUDIO_RATE * 2) ||
        Number(s.loop) !== (priority ? 0 : 1) || s.pcm.length < end ||
        (priority === CLERK && s.pcm.length !== STRIDE * SLICES)) {
      if (!priority) v.pcm = null;
      return;
    }
    if (s.rate === AUDIO_RATE * 2) rate *= 2;
    const pcm = end ? s.pcm.subarray(first, end) : s.pcm;
    if (!priority) {
      if (v.pcm === pcm && v.limit === pcm.length * Q16) {
        v.nextRate = rate;
        v.nextGain = gain;
        return;
      }
      // Preserve the playing music across multiple switches before the next submission.
      if (v === this.voices[1] && v.gain && v.cursor < v.limit) {
        Object.assign(this.tail, v, { nextRate: v.rate, nextGain: 0 });
      }
    }
    v.pcm = pcm;
    v.cursor = 0;
    v.limit = pcm.length * Q16;
    v.rate = glide || rate;
    v.nextRate = rate;
    v.gain = priority ? gain : 0;
    v.nextGain = gain;
    v.priority = priority;
  }

  loops({ state, slow, rpm, panic, menu, fx, dance, victory, campaign, sparring }) {
    // The previous impact may still be ringing when TALK reopens.
    const counter = state === STATE.SHOP && (menu === SHOP_BRANCH || menu === SHOP_JUMP);
    this.campaignMix = !!(campaign || sparring || counter);
    const [bearing, music] = this.voices;
    if (state === STATE.LEGEND || state === STATE.GRAB) {
      bearing.nextGain = music.nextGain = 0;
      return;
    }
    if (state === STATE.V37) {
      bearing.nextGain = 0;
      this.bind(music, SFX.STAGE1, Q16, 1320);
      return;
    }
    if (state === STATE.TITLE || state === STATE.MAP || dialogueState(state)) {
      bearing.nextGain = 0;
      let gain = 1248;
      if (dialogueState(state) && (menu === SHOP_TALK || menu === SHOP_FILM)) {
        if (menu === SHOP_FILM && dance) {
          this.bind(music, SFX.BGM_CLEAR, Q16, 1516);
          return;
        }
        const bgm = (fx || 0) & 3;
        if (bgm === 1) gain = 320;
        else if (bgm >= 2) gain = 0;
      }
      const slot = state === STATE.ARENA_TALK ? (victory ? SFX.BGM_CLEAR : stageMusic(campaign)) :
        state === STATE.SHOP ? SFX.BGM_SHOP : SFX.BGM_TITLE;
      this.bind(music, slot, Q16, gain);
      return;
    }
    slow = f32(slow);
    const pitch = (slow >= f32(0.95) ? 1 : Math.max(f32(0.45), slow || 0)) * Q16;
    const n = Math.max(0, Math.min(2, f32(rpm) || 0));
    this.bind(bearing, SFX.WHIRR, roundEven(f32(f32(n + f32(0.4)) * pitch)), 192 + roundEven(f32(n * 432)));
    if (state === STATE.TUTORIAL || state === STATE.CLEAR) {
      this.bind(music, state === STATE.CLEAR ? SFX.BGM_CLEAR : SFX.BGM_TUTORIAL, Q16, 1516);
    } else {
      const rate = f32(panic) > 0.5 ? f32(pitch * f32(1.28)) : pitch;
      this.bind(music, stageMusic(campaign), roundEven(rate), state === STATE.OVER ? 256 : 1516);
    }
  }

  trigger(bit, gs, cue = null) {
    let [slot, priority, gain, rate] = cue ?? EVENTS[31 - Math.clz32(bit)];
    if (bit === SQUEAK && dialogueState(gs.state) && gs.menu === SHOP_TALK) {
      priority = REPLY;
      rate = gs.line === 5 ? 73562 : Q16;
    }
    let v = null, lowest = priority;
    for (let i = 2; i < this.voices.length; i++) {
      const candidate = this.voices[i];
      if (!candidate.pcm) { v = candidate; break; }
      if (candidate.priority < lowest) {
        lowest = candidate.priority;
        v = candidate;
      }
    }
    if (!v) return;
    if (bit === LAUGH) {
      if (gs.laugh < 17) { rate = 73562; gain = 3200; }
      else if (gs.laugh < 26) { rate = 87480; gain = 3072; }
      this.bind(v, slot, rate, gain, priority, 573, 2953);
    } else if (bit === BREAKER) {
      this.bind(v, slot, rate, gain, priority, 0, 16000);
    } else if (bit === THROW) {
      this.bind(v, slot, rate, gain, priority, 3258, 9373, 278528);
    } else if (bit === TALK) {
      rate = SHOP_RATES[gs.pitch + 5];
      if (!rate || (gs.syllable >>> 0) >= SLICES) return;
      const fx = gs.fx || 0;
      if (fx & 0x80) rate = (rate * 3) >>> 2;
      const bgm = fx & 3;
      if (bgm === 1 || bgm === 2) gain = 1792;
      const first = gs.syllable * STRIDE;
      this.bind(v, slot, rate, gain, CLERK, first, first + STRIDE);
    } else {
      if (rate !== Q16 && priority !== REPLY) {
        this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
        rate += this.seed >>> 19;
      }
      this.bind(v, slot, rate, gain, priority);
    }
  }

  // pump (audio.asm:199-274). Events are latched even when no header has returned.
  update(gs) {
    this.loops(gs);
    let bits = gs.events & MASK;
    if (gs.state === STATE.CLEAR) bits &= ~STEP;
    if (gs.state !== STATE.SHOP) {
      for (const v of this.voices) {
        if (v.pcm === tuning.pcm || v.pcm === impact.pcm) v.nextGain = 0;
      }
    }
    if (bits & TITLE) bits &= ~LEGEND;
    let fade, keepReply = false;
    if (dialogueState(gs.state) && gs.menu === SHOP_TALK) {
      // Q is a latched one-shot, even if the typewriter has already reached DONE.
      keepReply = !gs.skip && gs.syllable !== DIALOG_CUT;
      const rest = !keepReply || gs.done || gs.shot === REACT || (gs.syllable >>> 0) >= SLICES;
      if (rest) bits &= ~TALK;
      fade = rest || (bits & (SQUEAK | TALK));
    } else {
      bits &= ~TALK;
      fade = dialogueState(gs.state) || gs.state === STATE.TITLE || gs.state === STATE.MAP || gs.syllable === DIALOG_CUT || (bits & (TITLE | LEGEND));
    }
    if (fade) {
      for (const v of this.voices) {
        if (v.priority >= NPC && !(keepReply && v.priority === REPLY)) v.nextGain = 0;
      }
    }
    for (; bits; bits &= bits - 1) this.trigger(bits & -bits, gs);
    if (gs.cues) for (const id of gs.cues) {
      if (id < bossCues.length) this.trigger(0, gs, bossCues[id]);
    }
  }

  mixVoice(v, count, factor) {
    const pcm = v.pcm;
    if (!pcm) return;
    // parseSfx stores exact multiples of 1/32768. Raw Int16Array banks work too.
    const scale = pcm instanceof Int16Array ? 1 : 32768;
    const loop = v.priority === 0;
    let cursor = v.cursor;
    let rate = v.rate << 9, gain = v.gain << 9;
    let dr = v.nextRate - v.rate, dg = v.nextGain - v.gain;
    v.rate = v.nextRate;
    v.gain = v.nextGain;
    if (v.priority >= CLERK) {
      if (!v.gain) {
        count = 128;
        dr <<= 2;
        dg <<= 2;
      }
    } else {
      dr = Math.trunc(f32(dr * factor));
      dg = Math.trunc(f32(dg * factor));
    }

    for (let i = 0; i < count; i++) {
      // The 64-bit Q16 cursor outgrows 32 bits. The signed lerp product can too.
      const j = Math.floor(cursor / Q16);
      const a = pcm[j] * scale;
      const b = (j + 1 < pcm.length ? pcm[j + 1] : loop ? pcm[0] : 0) * scale;
      const sample = a + Math.floor((b - a) * (cursor & 65535) / Q16);
      rate += dr;
      gain += dg;
      this.accum[i] += sample * (gain >>> 9);
      cursor += rate >>> 9;
      if (cursor >= v.limit) {
        if (!loop) { v.pcm = null; return; }
        cursor %= v.limit;
      }
    }
    if (!v.gain && !loop) v.pcm = null;
    else v.cursor = cursor;
  }

  // One mix_submit, before user volume and any device resampling.
  mixBlock(count = BLOCK) {
    if (count !== BLOCK && count !== 367 && count !== 368) throw new RangeError('invalid PCM block size');
    this.accum.fill(2048);
    const factor = f32(BLOCK / count);
    this.mixVoice(this.tail, count, factor);
    this.tail.pcm = null;
    for (const v of this.voices) this.mixVoice(v, count, factor);
    const out = new Int16Array(count);
    for (let i = 0; i < count; i++) {
      const x = this.accum[i] >> 12, excess = Math.abs(x) - 24576;
      out[i] = this.campaignMix && excess > 0
        ? Math.sign(x) * (24576 + Math.trunc(8192 * excess / (8192 + excess)))
        : Math.max(-32768, Math.min(32767, x));
    }
    return out;
  }
}

// Offsets are the GS_* constants from engine_abi.inc. Respect a DataView into a larger
// allocation (e.g. a persistent view over a WASM game state), not its buffer origin.
function readState(view, o) {
  const u = k => view.getUint32(k, true);
  let events;
  if (typeof SharedArrayBuffer !== 'undefined' && view.buffer instanceof SharedArrayBuffer) {
    events = Atomics.exchange(new Uint32Array(view.buffer, view.byteOffset + o.GS_AUDIO_EVENTS, 1), 0, 0);
  } else {
    events = u(o.GS_AUDIO_EVENTS);
    view.setUint32(o.GS_AUDIO_EVENTS, 0, true);
  }
  const count = o.GS_BOSS_SFX_COUNT && Math.min(u(o.GS_BOSS_SFX_COUNT), o.MAX_BOSS_SFX);
  const cues = count ? new Uint8Array(view.buffer, view.byteOffset + o.GS_BOSS_SFX_IDS, count) : null;
  if (count) view.setUint32(o.GS_BOSS_SFX_COUNT, 0, true);
  return {
    cues, events, state: u(o.GS_STATE), rpm: view.getFloat32(o.GS_AUDIO_RPM_NORM, true),
    slow: view.getFloat32(o.GS_SLOWMO_SCALE, true), panic: view.getFloat32(o.GS_PLR_PANIC, true),
    dance: !!o.GS_FILM_TICK && u(o.GS_STORY_SCENE) === o.STORY_ENDING && u(o.GS_FILM_TICK) < o.DANCE_LENGTH,
    victory: !u(o.GS_BOSS_HP), campaign: o.GS_CAMPAIGN ? u(o.GS_CAMPAIGN) : 0, sparring: o.GS_SPARRING ? u(o.GS_SPARRING) : 0,
    menu: u(o.GS_SHOP_MENU), shot: u(o.GS_SHOP_CAM_SHOT), line: u(o.GS_SHOP_DIALOG_IDX),
    // Older packaged engines expose the edge alone. New ones retain DIALOG_CUT
    // across catch-up ticks even after the input edge has been released.
    done: u(o.GS_DIALOG_DONE), skip: u(o.GS_INPUT_EDGE) & (o.KEY_SPACE | o.KEY_CLICK),
    syllable: view.getInt32(o.GS_DIALOG_SYLLABLE, true),
    pitch: view.getInt32(o.GS_DIALOG_PITCH, true), laugh: u(o.GS_BOSS_LAUGH_T),
    fx: o.GS_DIALOG_FX ? u(o.GS_DIALOG_FX) : 0,
  };
}

// Anchor a new ramp at the current level even if a slider drag interrupted the
// last one. A finite ramp reaches digital silence before a source is stopped.
function fadeTo(param, target, now) {
  const end = now + 0.012;
  const current = param.value;
  param.cancelScheduledValues(now);
  param.setValueAtTime(current, now);
  param.linearRampToValueAtTime(target, end);
  return end;
}

const PREVIEW_FRAMES = 15750; // Two beats at 168 BPM.

function chimePreview(ctx) {
  const buffer = ctx.createBuffer(1, PREVIEW_FRAMES, AUDIO_RATE);
  const out = buffer.getChannelData(0);
  // E4 B4 C#5 G4 over two soft E3 pulses. Sixteenth, MIDI note, level, decay (s).
  const notes = [
    [0, 64, 1, 0.125], [0, 52, 0.5, 0.15],
    [2, 71, 0.85, 0.115], [3, 73, 0.48, 0.094],
    [4, 67, 0.91, 0.18], [4, 52, 0.43, 0.128],
  ];
  for (const [step, note, level, decay] of notes) {
    const first = Math.round(step * PREVIEW_FRAMES / 8);
    const omega = 2 * Math.PI * 440 * 2 ** ((note - 69) / 12);
    for (let i = first; i < out.length; i++) {
      const t = (i - first) / AUDIO_RATE;
      const p = omega * t + 0.24 * (1 - Math.exp(-170 * t));
      const body = Math.exp(-t / decay);
      // Round off the pulse with just four partials. The bright attack dies first.
      const pulse = Math.sin(p) + body * (0.18 * Math.sin(2 * p) + 0.125 * Math.sin(3 * p)
        + 0.095 * body * Math.sin(4.015 * p));
      const edge = Math.min(1, t * 240, (out.length - 1 - i) / 550);
      const window = 0.5 - 0.5 * Math.cos(Math.PI * edge);
      out[i] += 0.479 * level * body * window * pulse; // -15.2 LUFS, looped mono
    }
  }
  return buffer;
}

function titlePreview(ctx, sound) {
  // Leave 517 samples before the downbeat at 252000.
  const first = 251483, length = PREVIEW_FRAMES, overlap = 441;
  if (!sound?.loop || sound.rate !== AUDIO_RATE || !sound.pcm || sound.pcm.length < first + length) return null;
  const pcm = sound.pcm;
  // At unity this passage measures -15.23 LUFS, matching the loud title
  // announcement (-15.18 LUFS after its 3840/4096 mix gain).
  const scale = pcm instanceof Int16Array ? 1 / 32768 : 1;
  const buffer = ctx.createBuffer(1, length, AUDIO_RATE);
  const out = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) out[i] = pcm[first + i] * scale;
  // Crossfade the last 20 ms into the original lead-in, keeping the beat
  // period intact and making the two samples at the wrap actual neighbours.
  for (let i = 0; i < overlap; i++) {
    const j = length - overlap + i;
    const w = (1 - Math.cos(Math.PI * i / (overlap - 1))) / 2;
    out[j] = (pcm[first + j] * (1 - w) + pcm[first - overlap + i] * w) * scale;
  }
  return buffer;
}

function releasePreview({ source, envelope, start }, now, running) {
  if (!running || start > now) {
    // A queued restart has no audible tail and a suspended clock cannot fade.
    source.stop(now);
    source.onended?.();
    return now;
  }
  const end = fadeTo(envelope.gain, 0, now);
  source.stop(end);
  return end;
}

export class AudioEngine {
  constructor(pack = null) {
    this.pack = pack;
    this.mixer = pack ? new PcmMixer(pack) : null;
    this.ctx = null;
    this.resumeAttempt = null;
    this.onStateChange = null;
    this.previewRequested = false;
    this.volume = 1;
    this.muted = false;
    this.preview = null;
    this.previewBuffer = null;
    this.previewEnd = 0;
    this.ends = [];
    this.prime = true;
    this.half = 0;
    this.tick = 0;
    this.bgmSlot = -1;
    this.legacy = { events: 0, menu: 0 };
    this.laughs = [];
  }

  get ready() { return this.ctx?.state === 'running'; }
  get resuming() { return this.resumeAttempt !== null; }
  get masterGain() { return this.volume; }

  attachPack(pack) {
    if (!pack?.sfx) return false;
    if (this.pack === pack) return true;
    this.pack = pack;
    this.mixer = new PcmMixer(pack);
    this.previewBuffer = null;
    if (this.preview) this.startPreview();
    return true;
  }

  // The state event can precede the resume promise, arrive twice or never fire.
  // Publish running only after the requested loop is available to the guide.
  syncDevice(settled = false) {
    const state = this.ctx.state;
    if (!settled && state === this.deviceState) return;
    this.deviceState = state;
    if (this.ready || state === 'closed') {
      this.resumeAttempt = null;
      if (!this.ready) this.stopPreview();
      else if (this.previewRequested) this.startPreview();
    }
    this.onStateChange?.();
  }

  unlock() {
    if (!this.ctx) {
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) return false;
      try { this.ctx = new AC(); }
      catch { return false; }
      this.deviceState = this.ctx.state;
      const changed = () => this.syncDevice();
      if (this.ctx.addEventListener) this.ctx.addEventListener('statechange', changed);
      else this.ctx.onstatechange = changed;
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.masterGain;
      this.master.connect(this.ctx.destination);
      this.ends.length = 0; // the device clock replaces the headless clock
      this.prime = true;
      this.half = 0;
    }
    if (this.ready || this.ctx.state === 'closed') {
      this.syncDevice();
      return this.ready;
    }
    // Each activation gets a chance, even if pointerdown is still pending.
    // Only the newest attempt may fail. A running device wins in either order.
    this.deviceState = this.ctx.state;
    const attempt = this.resumeAttempt = {};
    const finish = accepted => {
      if (!this.resuming || (attempt !== this.resumeAttempt && !this.ready)) return;
      this.resumeAttempt = null;
      if (!accepted && !this.ready) this.stopPreview();
      this.syncDevice(true);
    };
    let pending;
    try { pending = this.ctx.resume(); }
    catch { finish(false); return this.ready; }
    if (pending) pending.then(() => finish(true), () => finish(false));
    else finish(this.ready);
    return this.ready || this.resuming;
  }

  setMasterGain(linear) {
    const gain = Number.isFinite(linear) ? Math.max(0, Math.min(1, linear)) : 0;
    if (gain === this.volume) return;
    this.volume = gain;
    this.applyVolume();
  }
  setVolume(v) { this.setMasterGain(v); }
  setMuted(m) { this.muted = m; this.applyVolume(); }
  applyVolume() {
    if (this.master) fadeTo(this.master.gain, this.muted ? 0 : this.masterGain, this.ctx.currentTime);
    if (this.muted || !this.masterGain) this.stopPreview();
  }

  // Wait for the device, never for the pack. A rejected resume cannot strand a loop.
  startPreview() {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed' || this.muted || !this.masterGain) return false;
    if (!this.ready && !this.preview) {
      if (this.resuming) this.previewRequested = true;
      return this.previewRequested;
    }
    this.previewRequested = false;
    if (this.preview && this.previewBuffer) return true;
    this.previewBuffer ??= this.pack ? titlePreview(ctx, this.pack.sfx[SFX.BGM_TITLE]) : chimePreview(ctx);
    if (!this.previewBuffer) {
      this.stopPreview();
      return false;
    }
    const source = ctx.createBufferSource();
    const envelope = ctx.createGain();
    source.buffer = this.previewBuffer;
    source.loop = true;
    source.connect(envelope);
    envelope.connect(this.master);
    source.onended = () => {
      source.disconnect();
      envelope.disconnect();
      source.onended = null;
      // Chrome can stop advancing a gain ramp when the last queued loop is
      // cancelled before it starts. Latch silence once its release is over.
      if (!this.tick && (this.muted || !this.masterGain) && ctx.currentTime >= this.previewEnd) {
        this.master.gain.cancelScheduledValues(ctx.currentTime);
        this.master.gain.value = 0;
      }
    };
    // Ordinary restarts wait for release. Pack arrival starts both ramps together.
    const now = ctx.currentTime;
    const start = this.preview ? now : Math.max(now, this.previewEnd);
    if (this.preview) releasePreview(this.preview, now, this.ready);
    envelope.gain.value = 0;
    fadeTo(envelope.gain, 1, start);
    source.start(start);
    this.preview = { source, envelope, start, kind: this.pack ? 'title' : 'chime' };
    // A drag can observe the running clock before either device notification.
    // Retire the outstanding attempt before it can tear down this new loop.
    if (this.ready && this.resuming) this.syncDevice();
    return true;
  }

  stopPreview() {
    this.previewRequested = false;
    if (!this.preview) return;
    const end = releasePreview(this.preview, this.ctx.currentTime, this.ready);
    this.previewEnd = Math.max(this.previewEnd, end);
    this.preview = null;
  }

  submit(pcm, first) {
    const buffer = this.ctx.createBuffer(1, pcm.length, AUDIO_RATE);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) channel[i] = pcm[i] / 32768;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.master);
    // One render quantum of lead for the device, independent of the mixer's FIFO clock.
    source.start((first + 128) / AUDIO_RATE);
  }

  // Once per simulation tick. Returns the newly submitted Int16Array blocks (0..5).
  // The first call models audio_init. Without unlock(), the device advances at 60 Hz.
  tickState(view, offsets) {
    return this.pump(readState(view, offsets));
  }

  pump(gs) {
    if (!this.mixer) return [];
    this.mixer.update(gs);
    const now = Math.floor(this.ctx ? this.ctx.currentTime * AUDIO_RATE + 1e-7 : this.tick * AUDIO_RATE / 60);
    this.tick++;
    // Treat queued end frames as WinMM FIFO headers. Entering the shop drains
    // the long queue before refilling, leaving both loop cursors untouched.
    while (this.ends.length && this.ends[0] <= now) this.ends.shift();
    const short = !this.prime && dialogueState(gs.state);
    this.prime = false;
    const blocks = [];
    let first = this.ends.at(-1) ?? now;
    while (this.ends.length < (short ? 2 : 5)) {
      const count = short ? 367 + this.half : BLOCK;
      if (short) this.half ^= 1;
      const pcm = this.mixer.mixBlock(count);
      if (this.ctx) this.submit(pcm, first);
      blocks.push(pcm);
      first += count;
      this.ends.push(first);
    }
    return blocks;
  }

  // Existing Game calls play/clip/talk during the frame and ends every tick with
  // playBgm, setMusicGain, setWhirr. Translate those calls to the same bitmask;
  // the old approximate gains, jitter and wall-clock minGap would double up here.
  play(slot, { gain, rate = 1 } = {}) {
    const gs = this.legacy;
    // 254 and 255 are still the headphones and chair impact in the legacy adapter.
    if (slot >= 224 && slot < 254) {
      (gs.cues ??= []).push(slot < BOSS_CUE_BASE ? 14 + slot - 224 : slot - BOSS_CUE_BASE);
      return;
    }
    if (slot === SFX.SQUEAK && gain === 1510 / 4096) {
      gs.menu = SHOP_TALK;
      gs.shot = REACT;
      gs.line = rate === 73562 / Q16 ? 5 : 0;
    }
    const index = EVENTS.findIndex(e => e[0] === slot);
    if (index >= 0) gs.events |= slot === SFX.SQUEAK && gain === 0.35 ? NEAR : 1 << index;
  }

  events(ev) {
    for (const [slot, opts] of ev) this.play(slot, opts);
  }

  talk(slice, semis = 0) {
    const gs = this.legacy;
    gs.menu = SHOP_TALK;
    gs.shot = 1;
    gs.syllable = slice;
    gs.pitch = semis;
    gs.events |= TALK;
  }

  stopTalk(stopReply = true) {
    const gs = this.legacy;
    if (gs.menu !== SHOP_TALK) return;
    gs.syllable = -1;
    gs.events &= ~TALK;
    if (stopReply) {
      gs.events &= ~SQUEAK;
      gs.menu = 0;
    }
  }

  clip(slot, first, end, { rate = 1, delay = 0 } = {}) {
    if (slot === SFX.HAND_GRAB && first === 3258 && end === 9373) {
      this.legacy.events |= THROW;
    } else if (slot === SFX.CURTAIN_SWAP && first === 0 && end === 16000) {
      this.legacy.events |= BREAKER;
    } else if (slot === SFX.LEGEND2 && first === 573 && end === 2953) {
      // Game batches the three calls. gameplay.asm:2308-2325 fires at 30/21/12.
      const beat = rate === 104032 / Q16 ? 0 : rate === 87480 / Q16 ? 1 : 2;
      this.laughs.push({ tick: this.tick + (delay ? beat * 9 : 0), left: 30 - beat * 9 });
    }
  }

  playBgm(slot) { this.bgmSlot = slot; }
  setMusicGain(v) { this.gameOver = v === 0.17; }

  setWhirr(norm, slow = 1, arena = false, fx = 0) {
    const gs = this.legacy;
    gs.campaign = campaignBgm.indexOf(this.bgmSlot) + 1;
    gs.sparring = 0;
    switch (this.bgmSlot) {
      case SFX.BGM_TITLE: gs.state = STATE.TITLE; break;
      case SFX.BGM_SHOP: gs.state = STATE.SHOP; break;
      case SFX.BGM_CLEAR: gs.state = STATE.CLEAR; break;
      case SFX.BGM_TUTORIAL: gs.state = STATE.TUTORIAL; break;
      case SFX.BGM_LOOP: gs.state = this.gameOver ? STATE.OVER : STATE.PLAY; break;
      default: gs.state = gs.campaign ? (this.gameOver ? STATE.OVER : STATE.PLAY) : STATE.LEGEND;
    }
    if (arena) gs.state = STATE.ARENA_TALK;
    gs.victory = this.bgmSlot === SFX.BGM_CLEAR;
    gs.fx = fx;
    gs.rpm = norm;
    gs.slow = slow;
    gs.panic = norm - 1; // sim.js player.panic threshold
    if (gs.state !== STATE.PLAY) this.laughs.length = 0;
    while (this.laughs.length && this.laughs[0].tick <= this.tick) {
      gs.laugh = this.laughs.shift().left;
      gs.events |= LAUGH;
    }
    const blocks = this.pump(gs);
    gs.events = 0;
    if (gs.cues) gs.cues.length = 0;
    return blocks;
  }
}
