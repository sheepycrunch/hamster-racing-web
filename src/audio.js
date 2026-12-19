// WebAudio mixer for the real 22,050 / 44,100 Hz HSFX clips (port of src/asm/audio.asm voices).
// The AudioContext is created lazily on the first user gesture (browser autoplay rule).
export const SFX = {
  WHIRR: 0, STEP: 1, SQUEAK: 2, BUMP: 3, SPINOUT: 4, SPLAT: 5, BGM_LOOP: 6, HAND_GRAB: 7,
  FANFARE: 8, VOICE_TITLE: 9, BGM_TITLE: 10, BGM_TUTORIAL: 11, FAIL_RISER: 12, BGM_SHOP: 13,
  BGM_CLEAR: 14, SEED: 15, LEGEND1: 16, LEGEND2: 17, LEGEND3: 18, TALK: 19, STING: 20,
  SPRAY_PAINT: 21, DRILLY_RISER: 22, CURTAIN_SWAP: 23,
};
const TALK_SLICE = 0.2;        // 14 syllables x 200 ms stride in shopkeeper_talk
const FADE_CUT = 0.0058;       // 5.8 ms declick when a syllable is skipped

export class AudioEngine {
  constructor(pack) {
    this.pack = pack;
    this.ctx = null;
    this.buffers = [];
    this.volume = 0.8;
    this.muted = false;
    this.bgmSlot = -1;
    this.bgm = null;
    this.whirr = null;
    this.talkVoice = null;
    this.lastPlay = new Map();
  }

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }

  unlock() {
    if (!this.ctx) {
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.musicBus = this.ctx.createGain(); this.musicBus.gain.value = 0.7; this.musicBus.connect(this.master);
      this.fxBus = this.ctx.createGain(); this.fxBus.gain.value = 0.9; this.fxBus.connect(this.master);
      this.applyVolume();
      this.buffers = this.pack.sfx.map(s => {
        if (!s) return null;
        const b = this.ctx.createBuffer(1, s.pcm.length, s.rate);
        b.copyToChannel(s.pcm, 0);
        return b;
      });
      if (this.pendingBgm !== undefined) { const p = this.pendingBgm; this.pendingBgm = undefined; this.playBgm(p); }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return true;
  }

  setVolume(v) { this.volume = v; this.applyVolume(); }
  setMuted(m) { this.muted = m; this.applyVolume(); }
  applyVolume() { if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02); }

  play(slot, { rate = 1, gain = 1, minGap = 0.03 } = {}) {
    if (!this.ctx || !this.buffers[slot]) return null;
    const now = this.ctx.currentTime;
    if (now - (this.lastPlay.get(slot) ?? -1) < minGap) return null;
    this.lastPlay.set(slot, now);
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffers[slot];
    src.playbackRate.value = rate;
    const g = this.ctx.createGain(); g.gain.value = gain;
    src.connect(g).connect(this.fxBus);
    src.start();
    return src;
  }

  // Sub-clip playback (audio.asm laugh_clip / throw_clip): sample range at a fixed rate.
  clip(slot, start, end, { rate = 1, gain = 1, delay = 0, glideFrom = 0 } = {}) {
    if (!this.ctx || !this.buffers[slot]) return;
    const sr = this.pack.sfx[slot].rate, t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffers[slot];
    if (glideFrom) { src.playbackRate.setValueAtTime(glideFrom, t); src.playbackRate.linearRampToValueAtTime(rate, t + 0.023); }
    else src.playbackRate.value = rate;
    const g = this.ctx.createGain(); g.gain.value = gain;
    src.connect(g).connect(this.fxBus);
    src.start(t, start / sr, (end - start) / sr);
  }

  setMusicGain(v) { if (this.musicBus) this.musicBus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.08); }

  playBgm(slot, fade = 0.35) {
    if (!this.ctx) { this.pendingBgm = slot; return; }
    if (slot === this.bgmSlot) return;
    const now = this.ctx.currentTime;
    if (this.bgm) {
      const old = this.bgm;
      old.g.gain.setTargetAtTime(0, now, fade / 4);
      old.src.stop(now + fade + 0.05);
    }
    this.bgmSlot = slot;
    this.bgm = null;
    if (slot < 0 || !this.buffers[slot]) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffers[slot];
    src.loop = this.pack.sfx[slot].loop;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(1, now + 0.05);
    src.connect(g).connect(this.musicBus);
    src.start(now);
    this.bgm = { src, g };
  }

  // Bearing whirr loop: pitch & level follow the saucer RPM (norm = RPM/100, 0..2).
  setWhirr(norm, slow = 1) {
    if (!this.ctx || !this.buffers[SFX.WHIRR]) return;
    if (!this.whirr && norm > 0.02) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffers[SFX.WHIRR]; src.loop = true;
      const g = this.ctx.createGain(); g.gain.value = 0;
      src.connect(g).connect(this.fxBus); src.start();
      this.whirr = { src, g };
    }
    if (!this.whirr) return;
    const t = this.ctx.currentTime;
    const n = Math.max(0, Math.min(2, norm));
    // audio.asm: rate = (n + 0.4) * slow, gain = (192 + 432 n) / 4096
    this.whirr.src.playbackRate.setTargetAtTime((n + 0.4) * slow, t, 0.023);
    this.whirr.g.gain.setTargetAtTime(n < 0.02 ? 0 : (192 + 432 * n) / 4096 * 2.2, t, 0.023);
  }

  // Shopkeeper Animalese: one 200 ms syllable slice, shifted by `semis`.
  talk(slice, semis = 0) {
    if (!this.ctx || !this.buffers[SFX.TALK]) return;
    this.stopTalk();
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffers[SFX.TALK];
    src.playbackRate.value = Math.pow(2, semis / 12);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.9, now);
    src.connect(g).connect(this.fxBus);
    const s = Math.max(0, Math.min(13, slice | 0));
    src.start(now, s * TALK_SLICE, TALK_SLICE);
    this.talkVoice = { src, g };
  }

  stopTalk() {
    if (!this.talkVoice || !this.ctx) return;
    const { src, g } = this.talkVoice, now = this.ctx.currentTime;
    g.gain.cancelScheduledValues(now);
    g.gain.setValueAtTime(g.gain.value, now);
    g.gain.linearRampToValueAtTime(0, now + FADE_CUT);
    try { src.stop(now + FADE_CUT + 0.001); } catch { /* already stopped */ }
    this.talkVoice = null;
  }

  // Dispatch the AEV_* bitmask emitted by the simulation each tick.
  events(ev) {
    for (const [slot, opts] of ev) this.play(slot, opts);
  }
}
