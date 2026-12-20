// Three oscillators and noise mixed together, in the style of a classic
// analog mono synth. The mix goes through the instrument's filter like any
// synth's (the ladder filter is made for it). With the LFO on, oscillator 3
// leaves the mix and runs slowly, bending the pitch and moving the cutoff.

import { MAX_LFO_CUTOFF, MAX_LFO_PITCH, MAX_LFO_RATE, MAX_NOISE, MAX_OSC_LEVEL } from '../../core/instruments';
import type { AnalogInstrument, AnalogWave } from '../../core/song';
import { polyBlep } from './pulse';
import { SynthVoice } from './synth';

/**
 * The mix is scaled by this, so two oscillators at full level in unison
 * peak where one pulse wave does. All three and noise together run hotter,
 * into the filter, as on the hardware.
 */
export const MIX_SCALE = 0.5;
export const MIN_LFO_HZ = 0.1;
export const MAX_LFO_HZ = 20;
/** The LFO at full depth bends the pitch this many semitones each way. */
export const LFO_PITCH_SEMITONES = 12;
/** The LFO at full depth moves the cutoff this many octaves each way. */
export const LFO_CUTOFF_OCTAVES = 4;
/** Where each oscillator starts in its cycle, so unison saws don't all jump at once on the first sample. */
const START_PHASES = [0, 1 / 3, 2 / 3];
const MAX_DT = 0.45;

/** The LFO rate in Hz for a setting of 00–40, evenly spaced in pitch. */
export function lfoHz(rate: number): number {
  return MIN_LFO_HZ * (MAX_LFO_HZ / MIN_LFO_HZ) ** (rate / MAX_LFO_RATE);
}

/** Duty cycles of the pulse shapes. */
const WIDTHS: Partial<Record<AnalogWave, number>> = { square: 0.5, wide: 0.25, narrow: 0.1 };
/** The sharktooth rises for this much of the cycle, then falls. */
const SHARK_RISE = 0.75;

/** One sample of `wave` at phase `t` (0–1), with no band-limiting: for the LFO and for shapes with no jumps. */
export function naiveWave(wave: AnalogWave, t: number): number {
  switch (wave) {
    case 'triangle':
      return t < 0.5 ? 4 * t - 1 : 3 - 4 * t;
    case 'shark':
      return t < SHARK_RISE ? -1 + (2 * t) / SHARK_RISE : 1 - (2 * (t - SHARK_RISE)) / (1 - SHARK_RISE);
    case 'saw':
      return 2 * t - 1;
    case 'ramp':
      return 1 - 2 * t;
    default:
      return t < WIDTHS[wave]! ? 1 : -1;
  }
}

/** One sample of `wave` at phase `t`, with its jumps smoothed (polyBLEP) so high notes don't alias. */
function bandLimited(wave: AnalogWave, t: number, dt: number): number {
  switch (wave) {
    case 'saw':
      return 2 * t - 1 - polyBlep(t, dt);
    case 'ramp':
      return 1 - 2 * t + polyBlep(t, dt);
    case 'square':
    case 'wide':
    case 'narrow': {
      const w = WIDTHS[wave]!;
      let v = t < w ? 1 : -1;
      v += polyBlep(t, dt);
      v -= polyBlep((t + 1 - w) % 1, dt);
      return v - (2 * w - 1); // centred, as the pulse voice does
    }
    default:
      return naiveWave(wave, t);
  }
}

export class AnalogVoice extends SynthVoice {
  private readonly waves: AnalogWave[];
  private readonly ratios: number[];
  private readonly levels: number[];
  private readonly phases = [0, 0, 0];
  private readonly noise: number;
  private seed = 1;
  private readonly lfo: boolean;
  private readonly lfoWave: AnalogWave;
  private readonly lfoStep: number;
  private readonly lfoPitch: number;
  private readonly lfoCutoff: number;
  private lfoPhase = 0;

  constructor(inst: AnalogInstrument, sampleRate: number) {
    super(inst, sampleRate);
    this.lfo = inst.lfo;
    // In LFO mode oscillator 3 leaves the mix: its level is then the LFO's business.
    const sounding = inst.osc.map((_, i) => !(this.lfo && i === 2));
    this.waves = inst.osc.map((o) => o.wave);
    this.ratios = inst.osc.map((o) => 2 ** ((o.pitch + o.fine / 100) / 12));
    this.levels = inst.osc.map((o, i) => (sounding[i] ? (o.level / MAX_OSC_LEVEL) * MIX_SCALE : 0));
    this.noise = (inst.noise / MAX_NOISE) * MIX_SCALE;
    this.lfoWave = inst.osc[2].wave;
    this.lfoStep = lfoHz(inst.lfoRate) / sampleRate;
    this.lfoPitch = this.lfo ? (inst.lfoPitch / MAX_LFO_PITCH) * LFO_PITCH_SEMITONES : 0;
    this.lfoCutoff = this.lfo ? (inst.lfoCutoff / MAX_LFO_CUTOFF) * LFO_CUTOFF_OCTAVES : 0;
  }

  protected start(): void {
    START_PHASES.forEach((p, i) => (this.phases[i] = p));
    this.seed = 1;
    this.lfoPhase = 0;
  }

  protected oscillate(dt: number): number {
    let step = dt;
    if (this.lfo) {
      const lfo = naiveWave(this.lfoWave, this.lfoPhase);
      this.lfoPhase = (this.lfoPhase + this.lfoStep) % 1;
      if (this.lfoPitch !== 0) step *= 2 ** ((lfo * this.lfoPitch) / 12);
      this.cutoffShift = lfo * this.lfoCutoff;
    }
    let v = 0;
    for (let i = 0; i < 3; i++) {
      const level = this.levels[i]!;
      if (level === 0) continue;
      const d = Math.min(MAX_DT, step * this.ratios[i]!);
      const t = this.phases[i]!;
      v += level * bandLimited(this.waves[i]!, t, d);
      let next = t + d;
      if (next >= 1) next -= 1;
      this.phases[i] = next;
    }
    if (this.noise > 0) {
      // xorshift32: seeded the same on every note, so renders repeat exactly.
      let x = this.seed;
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      this.seed = x >>> 0;
      v += this.noise * (this.seed / 0x7fffffff - 1);
    }
    return v;
  }
}
