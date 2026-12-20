// Effects with tails: chorus, delay and reverb. They can't live in a voice,
// because a voice ends with its note and these keep sounding after it. So
// each instrument that uses them gets a stereo bus: its tracks mix into the
// bus (after track volume and pan) instead of straight into the output, and
// the bus runs chorus, then delay, then sends to one reverb that the whole
// song shares. Instruments without them never get a bus and mix straight
// into the output, exactly as before.

import { audibleSettings, DEFAULT_CHORUS_DEPTH, DEFAULT_CHORUS_RATE, DEFAULT_DELAY_ROWS, DEFAULT_FEEDBACK, MAX_CHORUS, MAX_CHORUS_DEPTH, MAX_DELAY, MAX_FEEDBACK, MAX_REVERB, MAX_TONE } from '../core/instruments';
import { onePole, toneHz } from './voices/fx';
import type { SynthSettings } from '../core/song';

/** The longest delay line, in seconds; longer delay times are cut to this. */
export const MAX_DELAY_SECONDS = 4;
/** Feedback at its highest; below 1, so echoes always die away. */
export const MAX_FEEDBACK_GAIN = 0.85;
// The chorus: one delayed copy per side, swept by a slow sine, the right
// side a quarter turn behind the left for width.
const CHORUS_BASE_SECONDS = 0.012;
/** How far the sweep reaches at depth 10, either side of the base. */
const CHORUS_DEPTH_UNIT = 0.004;
/** How loud the reverb comes back, against what was sent. */
export const REVERB_LEVEL = 0.8;

/** Whether an instrument's settings need a bus: a tail effect is up and not switched off. */
export function hasTails(settings: SynthSettings | null | undefined): settings is SynthSettings {
  if (!settings) return false;
  const s = audibleSettings(settings);
  return (s.chorus ?? 0) > 0 || (s.delay ?? 0) > 0 || (s.reverb ?? 0) > 0;
}

export const chorusMix = (v: number) => v / MAX_CHORUS;
export const delayMix = (v: number) => v / MAX_DELAY;
export const feedbackGain = (v: number) => (v / MAX_FEEDBACK) * MAX_FEEDBACK_GAIN;
export const reverbSend = (v: number) => v / MAX_REVERB;
export const chorusHz = (v: number) => v / 10;
export const chorusDepthSeconds = (v: number) => (v / DEFAULT_CHORUS_DEPTH) * CHORUS_DEPTH_UNIT;

/** Delay time in frames: `rows` rows at the song's tempo, at most MAX_DELAY_SECONDS. */
export function delayFrames(rows: number, bpm: number, rowsPerBeat: number, sampleRate: number): number {
  const frames = Math.round((rows * sampleRate * 60) / (bpm * rowsPerBeat));
  return Math.max(1, Math.min(frames, Math.floor(MAX_DELAY_SECONDS * sampleRate) - 1));
}

/** One instrument's bus: its input for the current block, and its chorus and delay lines. */
export class Bus {
  /** The block's input, from index 0; tracks add into these. */
  left = new Float32Array(0);
  right = new Float32Array(0);
  private delayLeft: Float32Array | null = null;
  private delayRight: Float32Array | null = null;
  private delayAt = 0;
  private readonly chorusLeft: Float32Array;
  private readonly chorusRight: Float32Array;
  private chorusAt = 0;
  private phase = 0;
  /** The reverb tone's low-pass, on what this bus sends. */
  private sendState = 0;

  constructor(private readonly sampleRate: number) {
    const size = Math.ceil((CHORUS_BASE_SECONDS + chorusDepthSeconds(MAX_CHORUS_DEPTH)) * sampleRate) + 2;
    this.chorusLeft = new Float32Array(size);
    this.chorusRight = new Float32Array(size);
  }

  /** Clears the input for a block of `frames`. */
  begin(frames: number): void {
    if (this.left.length < frames) {
      this.left = new Float32Array(frames);
      this.right = new Float32Array(frames);
    } else {
      this.left.fill(0, 0, frames);
      this.right.fill(0, 0, frames);
    }
  }

  /**
   * Runs chorus and delay over the block's input, adds the result to `out`
   * (interleaved, from frame `offset`) and the reverb's share to `reverb`
   * (mono, from 0).
   */
  process(s: SynthSettings, out: Float32Array, offset: number, frames: number, delayLength: number, reverb: Float32Array | null): void {
    const chorus = chorusMix(s.chorus ?? 0);
    const delay = delayMix(s.delay ?? 0);
    const feedback = feedbackGain(s.feedback ?? DEFAULT_FEEDBACK);
    const send = reverb ? reverbSend(s.reverb ?? 0) : 0;
    const pingPong = s.pingPong ?? false;
    const toneSetting = s.reverbTone ?? MAX_TONE;
    const tone = toneSetting < MAX_TONE ? onePole(toneHz(toneSetting), this.sampleRate) : 0;
    if (delay > 0 && !this.delayLeft) {
      const size = Math.floor(MAX_DELAY_SECONDS * this.sampleRate);
      this.delayLeft = new Float32Array(size);
      this.delayRight = new Float32Array(size);
    }
    const dl = this.delayLeft;
    const dr = this.delayRight;
    const cl = this.chorusLeft;
    const cr = this.chorusRight;
    const csize = cl.length;
    const base = CHORUS_BASE_SECONDS * this.sampleRate;
    const depth = chorusDepthSeconds(s.chorusDepth ?? DEFAULT_CHORUS_DEPTH) * this.sampleRate;
    const step = chorusHz(s.chorusRate ?? DEFAULT_CHORUS_RATE) / this.sampleRate;
    for (let i = 0; i < frames; i++) {
      let l = this.left[i]!;
      let r = this.right[i]!;
      // The chorus lines always run, so turning it up mid-note has history.
      cl[this.chorusAt] = l;
      cr[this.chorusAt] = r;
      if (chorus > 0) {
        const lag = (p: number) => base + depth * Math.sin(2 * Math.PI * p);
        l += chorus * readBack(cl, this.chorusAt, lag(this.phase), csize);
        r += chorus * readBack(cr, this.chorusAt, lag(this.phase + 0.25), csize);
      }
      this.chorusAt = (this.chorusAt + 1) % csize;
      this.phase = (this.phase + step) % 1;
      if (dl && dr) {
        const size = dl.length;
        const back = (this.delayAt - delayLength + size) % size;
        const el = dl[back]!;
        const er = dr[back]!;
        // Feed silence in once the delay is off, so the line empties.
        const inL = delay > 0 ? l : 0;
        const inR = delay > 0 ? r : 0;
        if (pingPong) {
          // Both sides go in on the left, and each echo crosses over, so
          // they bounce from side to side.
          dl[this.delayAt] = flush((inL + inR) * 0.5 + er * feedback);
          dr[this.delayAt] = flush(el * feedback);
        } else {
          dl[this.delayAt] = flush(inL + el * feedback);
          dr[this.delayAt] = flush(inR + er * feedback);
        }
        this.delayAt = (this.delayAt + 1) % size;
        l += el * delay;
        r += er * delay;
      }
      const o = (offset + i) * 2;
      out[o] = out[o]! + l;
      out[o + 1] = out[o + 1]! + r;
      if (send > 0) {
        let wet = (l + r) * 0.5 * send;
        if (tone > 0) {
          this.sendState = flush(this.sendState + (wet - this.sendState) * tone);
          wet = this.sendState;
        }
        reverb![i] = reverb![i]! + wet;
      }
    }
  }
}

/** The sample `lag` frames (fractional) behind `at` in a ring, read with straight-line interpolation. */
function readBack(ring: Float32Array, at: number, lag: number, size: number): number {
  const whole = Math.floor(lag);
  const frac = lag - whole;
  const a = ring[(at - whole + size) % size]!;
  const b = ring[(at - whole - 1 + size) % size]!;
  return a + (b - a) * frac;
}

/** Tiny values become 0, so decaying tails don't crawl through denormal numbers. */
const flush = (v: number) => (Math.abs(v) < 1e-20 ? 0 : v);

// Freeverb (Jezar at Dreampoint, public domain): 8 parallel damped comb
// filters into 4 allpass filters per side. Line lengths are for 44.1 kHz
// and scaled to the rate; the right side's are a little longer for width.
const COMBS = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
const ALLPASSES = [556, 441, 341, 225];
const SPREAD = 23;
const INPUT_GAIN = 0.015;
const ROOM = 0.88; // comb feedback: a big room, about 2 seconds to fade away
const DAMP = 0.2; // how much the highs fade faster than the lows

class Comb {
  private readonly line: Float32Array;
  private at = 0;
  private store = 0;
  constructor(length: number) {
    this.line = new Float32Array(length);
  }
  next(input: number): number {
    const out = this.line[this.at]!;
    this.store = flush(out * (1 - DAMP) + this.store * DAMP);
    this.line[this.at] = input + this.store * ROOM;
    this.at = (this.at + 1) % this.line.length;
    return out;
  }
}

class Allpass {
  private readonly line: Float32Array;
  private at = 0;
  constructor(length: number) {
    this.line = new Float32Array(length);
  }
  next(input: number): number {
    const held = this.line[this.at]!;
    this.line[this.at] = flush(input + held * 0.5);
    this.at = (this.at + 1) % this.line.length;
    return held - input;
  }
}

/** The shared reverb: mono in, stereo out. */
export class Reverb {
  private readonly combs: [Comb[], Comb[]];
  private readonly allpasses: [Allpass[], Allpass[]];

  constructor(sampleRate: number) {
    const scale = (n: number) => Math.max(1, Math.round((n * sampleRate) / 44100));
    this.combs = [COMBS.map((n) => new Comb(scale(n))), COMBS.map((n) => new Comb(scale(n + SPREAD)))];
    this.allpasses = [ALLPASSES.map((n) => new Allpass(scale(n))), ALLPASSES.map((n) => new Allpass(scale(n + SPREAD)))];
  }

  /** Adds the reverb of `input` (mono, from 0) to `out` (interleaved, from frame `offset`). */
  process(input: Float32Array, out: Float32Array, offset: number, frames: number): void {
    for (let i = 0; i < frames; i++) {
      const x = input[i]! * INPUT_GAIN;
      for (let side = 0; side < 2; side++) {
        let v = 0;
        for (const comb of this.combs[side]!) v += comb.next(x);
        for (const allpass of this.allpasses[side]!) v = allpass.next(v);
        const o = (offset + i) * 2 + side;
        out[o] = out[o]! + v * REVERB_LEVEL;
      }
    }
  }
}

/**
 * The buses and the shared reverb. Per block: begin(), then bus() for each
 * voice that needs one (and add into its left and right), then finish().
 */
export class Sends {
  private readonly buses = new Map<number, Bus>();
  private reverb: Reverb | null = null;
  private reverbIn = new Float32Array(0);
  private frames = 0;

  constructor(private readonly sampleRate: number) {}

  /** Starts a block of `frames`. */
  begin(frames: number): void {
    this.frames = frames;
    for (const bus of this.buses.values()) bus.begin(frames);
  }

  /** The bus for `key` (an instrument slot), made when first needed. */
  bus(key: number): Bus {
    let bus = this.buses.get(key);
    if (!bus) {
      bus = new Bus(this.sampleRate);
      bus.begin(this.frames);
      this.buses.set(key, bus);
    }
    return bus;
  }

  /**
   * Runs every bus, fed this block or only ringing, and the reverb, and adds
   * them to `out` from frame `offset`. `settings` gives each key's current
   * instrument; a bus whose instrument no longer has tails is dropped.
   * `delayFramesFor` gives the delay length for a number of rows.
   */
  finish(out: Float32Array, offset: number, settings: (key: number) => SynthSettings | null, delayFramesFor: (rows: number) => number): void {
    const frames = this.frames;
    if (this.buses.size === 0 && !this.reverb) return;
    if (this.reverbIn.length < frames) this.reverbIn = new Float32Array(frames);
    else this.reverbIn.fill(0, 0, frames);
    for (const [key, bus] of this.buses) {
      const given = settings(key);
      if (!hasTails(given)) {
        this.buses.delete(key);
        continue;
      }
      const s = audibleSettings(given);
      if ((s.reverb ?? 0) > 0) this.reverb ??= new Reverb(this.sampleRate);
      bus.process(s, out, offset, frames, delayFramesFor(s.delayRows ?? DEFAULT_DELAY_ROWS), this.reverb && this.reverbIn);
    }
    this.reverb?.process(this.reverbIn, out, offset, frames);
  }

  /** Silences every tail. */
  reset(): void {
    this.buses.clear();
    this.reverb = null;
  }
}
