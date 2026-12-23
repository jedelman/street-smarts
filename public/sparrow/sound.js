// Little sounds, synthesized: no audio files. Starts on the first tap or key
// (browsers allow sound only after a gesture). M mutes; remembered on this
// device. After Dream of the Earth's sound.js.

import { TONE } from "./murmur.js";

let ctx = null, master = null, voiceBus = null, noiseBuf = null, unlocked = false, muted = false;
try { muted = localStorage.getItem("street-smarts-muted") === "1"; } catch { /* not remembered */ }

function audio() {
  if (muted || !unlocked) return null;
  if (!ctx) {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.28;
    // Nothing gets past this level, however many sounds land at once.
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -12; limit.knee.value = 6; limit.ratio.value = 12; limit.attack.value = 0.003; limit.release.value = 0.15;
    master.connect(limit).connect(ctx.destination);
    // People talking, all on one fader.
    voiceBus = ctx.createGain();
    voiceBus.gain.value = VOICES;
    voiceBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    let x = 12345;
    for (let k = 0; k < d.length; k++) { x = (x * 1103515245 + 12345) >>> 0; d[k] = (x / 2 ** 31) - 1; }
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}
function env(g, t, peak, attack, release) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + release);
}
function tone(type, f0, f1, t, dur, peak) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, peak, 0.006, dur);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur + 0.05);
}
function noise(t, dur, peak, type, f0, f1, q = 1) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; s.loop = true;
  f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, peak, 0.01, dur);
  s.connect(f).connect(g).connect(master);
  s.start(t); s.stop(t + dur + 0.1);
}
/** The voices' fader: a person talking sits level with the sparrow's chirp. */
const VOICES = 0.6;
/** Each kind of note's peak in a bird's song. */
const SONG = { w: 0.16, b: 0.13, t: 0.13, n: 0.22, h: 0.1 };
const PENTA = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];

export const sound = {
  get muted() { return muted; },
  unlock() { unlocked = true; audio(); },
  toggle() {
    muted = !muted;
    try { localStorage.setItem("street-smarts-muted", muted ? "1" : "0"); } catch { /* not remembered */ }
    if (muted && ctx) ctx.suspend(); else audio();
    return muted;
  },
  /** Someone talking (murmur.js decides the syllables). Returns what stops it. */
  murmur(syllables, volume = 1) {
    if (!audio() || !syllables.length) return null;
    const out = ctx.createGain(), start = ctx.currentTime;
    out.gain.value = volume;
    out.connect(voiceBus);
    for (const s of syllables) {
      const t = start + s.t, o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(s.from, t);
      o.frequency.linearRampToValueAtTime(s.to, t + s.dur);
      const attack = Math.min(0.03, s.dur * 0.25), release = Math.min(0.07, s.dur * 0.4);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(s.gain, t + attack);
      g.gain.setValueAtTime(s.gain, t + s.dur - release);
      g.gain.linearRampToValueAtTime(0, t + s.dur);
      for (const [type, hz, q, level] of [["bandpass", s.vowel[0], TONE.q1, 1], ["bandpass", s.vowel[1], TONE.q2, TONE.second], ["lowpass", TONE.chestHz, -3, TONE.chest]]) {
        const f = ctx.createBiquadFilter(), l = ctx.createGain();
        f.type = type; f.frequency.value = hz; f.Q.value = q; l.gain.value = level;
        o.connect(f).connect(l).connect(g);
      }
      g.connect(out);
      o.start(t); o.stop(t + s.dur + 0.02);
    }
    return () => {
      const t = ctx.currentTime;
      out.gain.cancelScheduledValues(t);
      out.gain.setValueAtTime(out.gain.value, t);
      out.gain.linearRampToValueAtTime(0, t + 0.05);
      setTimeout(() => out.disconnect(), 120);
    };
  },
  /** Two or three quick rising-falling notes. */
  chirp() {
    if (!audio()) return;
    const t = ctx.currentTime, n = 2 + (Math.random() < 0.4 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const f = 3200 + Math.random() * 1400;
      tone("sine", f, f * 1.35, t + i * 0.09, 0.06, 0.18);
      tone("sine", f * 1.3, f * 0.9, t + i * 0.09 + 0.035, 0.05, 0.1);
    }
  },
  /**
   * A bird's voice, from its notes: [kind, from Hz, to Hz, seconds, gap after] (birdlist.js; the synthesis is after Dawn Chorus's).
   * At `volume` 1 it's level with the sparrow's own chirp.
   */
  song(notes, volume = 1) {
    if (!audio()) return;
    let t = ctx.currentTime + 0.02;
    for (const [kind, f0, f1, dur, gap] of notes) {
      const peak = SONG[kind] * volume, end = t + dur + 0.05;
      if (kind === "n") noise(t, dur, peak, "bandpass", f0, f1, 2.5);
      else {
        const o = ctx.createOscillator(), g = ctx.createGain(), am = ctx.createGain();
        o.type = kind === "h" ? "sawtooth" : "sine";
        o.frequency.setValueAtTime(f0, t);
        o.frequency.exponentialRampToValueAtTime(f1, t + dur);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak, t + Math.min(0.02, dur * 0.25));
        g.gain.setValueAtTime(peak, t + dur * 0.7);
        g.gain.linearRampToValueAtTime(0.0001, t + dur);
        if (kind === "b" || kind === "t") { // a buzz beats fast; a trill beats slower and wavers in pitch
          const l = ctx.createOscillator(), deep = ctx.createGain();
          l.type = kind === "b" ? "square" : "triangle";
          l.frequency.value = kind === "b" ? 85 + (f0 % 40) : 24 + (f0 % 13);
          am.gain.value = 0.6; deep.gain.value = 0.4;
          l.connect(deep).connect(am.gain);
          if (kind === "t") { const waver = ctx.createGain(); waver.gain.value = f0 * 0.07; l.connect(waver).connect(o.frequency); }
          l.start(t); l.stop(end);
        }
        if (kind === "h") { const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = Math.min(9000, f0 * 2.2); f.Q.value = 1.4; o.connect(f).connect(am); }
        else o.connect(am);
        am.connect(g).connect(master);
        o.start(t); o.stop(end);
      }
      t += dur + gap;
    }
  },
  hop() { if (audio()) noise(ctx.currentTime, 0.03, 0.05, "highpass", 2500, 4000, 0.7); },
  flap() { if (audio()) noise(ctx.currentTime, 0.12, 0.09, "bandpass", 600, 1400, 1.2); },
  land() { if (audio()) noise(ctx.currentTime, 0.06, 0.08, "lowpass", 900, 300, 0.8); },
  /** A soft bell: markers answer in pentatonic notes. */
  chime(i = 0) {
    if (!audio()) return;
    const t = ctx.currentTime, f = PENTA[((i % PENTA.length) + PENTA.length) % PENTA.length];
    tone("sine", f, f * 0.998, t, 1.4, 0.14);
    tone("sine", f * 2.01, f * 2, t, 0.7, 0.04);
  },
  rustle() { if (audio()) noise(ctx.currentTime, 0.35, 0.07, "bandpass", 3000, 1800, 0.6); },
  /** A tram's bell, twice: a bright struck tone with its overtone. */
  bell(gain = 1) {
    if (!audio()) return;
    for (const dt of [0, 0.32]) {
      const t = ctx.currentTime + dt;
      tone("sine", 1318, 1310, t, 0.9, 0.09 * gain);
      tone("sine", 3296, 3280, t, 0.4, 0.025 * gain);
    }
  },
  /** Wheels on rail, a low hiss rising and falling with the tram's speed. */
  rumble(speed01) { if (audio() && speed01 > 0.05) noise(ctx.currentTime, 0.25, 0.02 * speed01, "lowpass", 220, 160, 0.7); },
  coo() {
    if (!audio()) return;
    const t = ctx.currentTime;
    tone("sine", 330, 280, t, 0.22, 0.08);
    tone("sine", 300, 260, t + 0.25, 0.3, 0.06);
  },
  flutter() { if (audio()) for (let i = 0; i < 4; i++) noise(ctx.currentTime + i * 0.05, 0.06, 0.06, "bandpass", 900, 1600, 1.5); },
  sit() { if (audio()) tone("sine", 900, 700, ctx.currentTime, 0.12, 0.05); },
};
