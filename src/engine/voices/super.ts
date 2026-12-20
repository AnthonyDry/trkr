// A subtractive synth voice, for fat basses: up to 7 oscillators tuned a
// little apart (unison), each morphing from sine through triangle and saw
// to square and a thin pulse, plus a sine an octave down (sub). The
// instrument's filter then shapes it, like any synth's; a new super
// instrument comes with one whose own envelope closes it on each note.

import { MAX_SHAPE, MAX_SPREAD, MAX_SUB, MAX_UNISON } from '../../core/instruments';
import type { SuperInstrument } from '../../core/song';
import { polyBlep } from './pulse';
import { SynthVoice } from './synth';

const TWO_PI = 2 * Math.PI;
/** Spread at 40 tunes the outermost oscillators this many cents from the note. */
export const MAX_SPREAD_CENTS = 50;
/** SHAPE steps between neighbouring waveforms (sine, triangle, saw, square). */
const SHAPE_SEGMENT = 0x10;
/** The pulse width SHAPE reaches at 40, from a square's 0.5 at 30. */
const THINNEST_PULSE = 0.1;
/** Keeps each oscillator below the point where polyBLEP stops working. */
const MAX_DT = 0.49;
/** Where each oscillator in the stack starts, so notes sound alike but the stack doesn't start in phase. */
const GOLDEN = 0.6180339887;

/** Cents from the note for each of `unison` oscillators, evenly from -spread to +spread. */
export function unisonCents(unison: number, spread: number): number[] {
  const n = Math.max(1, Math.min(MAX_UNISON, Math.round(unison)));
  const cents = (spread / MAX_SPREAD) * MAX_SPREAD_CENTS;
  return Array.from({ length: n }, (_, k) => (n === 1 || cents === 0 ? 0 : cents * ((2 * k) / (n - 1) - 1)));
}

/** One sample of a band-limited saw at phase `t`. */
function saw(t: number, dt: number): number {
  return 2 * t - 1 - polyBlep(t, dt);
}

/** One sample of a band-limited pulse of width `w`, centred on zero. */
function pulse(t: number, dt: number, w: number): number {
  let v = t < w ? 1 : -1;
  v += polyBlep(t, dt);
  v -= polyBlep((t + 1 - w) % 1, dt);
  return v - (2 * w - 1);
}

/** Triangle has so little energy up high that it needs no band limiting. */
function triangle(t: number): number {
  return t < 0.5 ? 4 * t - 1 : 3 - 4 * t;
}

/** The waveform at SHAPE `shape`, crossfading between the two shapes it lies between. */
export function morph(shape: number, t: number, dt: number): number {
  const s = Math.max(0, Math.min(MAX_SHAPE, shape)) / SHAPE_SEGMENT;
  const segment = Math.min(3, Math.floor(s));
  const x = s - segment;
  switch (segment) {
    case 0:
      return (1 - x) * Math.sin(TWO_PI * t) + x * triangle(t);
    case 1:
      return (1 - x) * triangle(t) + x * saw(t, dt);
    case 2:
      return x === 0 ? saw(t, dt) : (1 - x) * saw(t, dt) + x * pulse(t, dt, 0.5);
    default:
      return pulse(t, dt, 0.5 - x * (0.5 - THINNEST_PULSE));
  }
}

export class SuperVoice extends SynthVoice {
  private readonly shape: number;
  private readonly ratios: number[];
  private readonly phases: Float64Array;
  private readonly stackGain: number;
  private readonly sub: number;
  private readonly mixGain: number;
  private subPhase = 0;

  constructor(inst: SuperInstrument, sampleRate: number) {
    super(inst, sampleRate);
    this.shape = inst.shape;
    this.ratios = unisonCents(inst.unison, inst.spread).map((c) => 2 ** (c / 1200));
    this.phases = new Float64Array(this.ratios.length);
    // Detuned oscillators add up like noise, by the square root of how many.
    this.stackGain = 1 / Math.sqrt(this.ratios.length);
    this.sub = Math.max(0, Math.min(MAX_SUB, inst.sub)) / MAX_SUB;
    this.mixGain = 1 / (1 + this.sub / 2);
  }

  protected start(): void {
    // The first oscillator starts at zero, like the sub, so the attack is
    // punchy; the others start spread out, the same way on every note.
    const n = this.phases.length;
    for (let k = 0; k < n; k++) this.phases[k] = n === 1 ? 0 : (k * GOLDEN) % 1;
    this.subPhase = 0;
  }

  protected oscillate(dt: number): number {
    let stack = 0;
    const { phases, ratios } = this;
    for (let k = 0; k < phases.length; k++) {
      const step = Math.min(MAX_DT, dt * ratios[k]!);
      const t = phases[k]!;
      stack += morph(this.shape, t, step);
      const next = t + step;
      phases[k] = next >= 1 ? next - 1 : next;
    }
    let v = stack * this.stackGain;
    if (this.sub > 0) {
      v += this.sub * Math.sin(TWO_PI * this.subPhase);
      this.subPhase = (this.subPhase + dt / 2) % 1;
    }
    return v * this.mixGain;
  }
}
