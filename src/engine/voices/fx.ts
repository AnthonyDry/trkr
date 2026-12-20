// An instrument's effects, run on each sample of a synth voice: drive and
// the filter before the volume envelope, bitcrush and decimate after it.
// Settings arrive in the song's on-screen units (00–40, 0–F); this file
// turns them into gains, frequencies and step sizes.

import { audibleSettings, DEFAULT_CUTOFF, DEFAULT_RESONANCE, MAX_CRUSH_MIX, MAX_CUTOFF, MAX_DRIVE, MAX_FILTER_ENV, MAX_RESONANCE, MAX_TONE } from '../../core/instruments';
import type { Envelope, SynthSettings } from '../../core/song';
import { EnvelopeGenerator } from '../envelope';

/** Drive at 40 multiplies the signal by this before clipping. */
export const MAX_DRIVE_GAIN = 32;
export const MIN_CUTOFF_HZ = 20;
export const MAX_CUTOFF_HZ = 20000;
/** Filter envelope at ±40 moves the cutoff this many octaves. */
export const FILTER_ENV_OCTAVES = 8;
/** The filter's coefficients are worked out again every this many samples while the envelope moves it. */
const FILTER_UPDATE = 16;

export function cutoffHz(cutoff: number): number {
  return MIN_CUTOFF_HZ * (MAX_CUTOFF_HZ / MIN_CUTOFF_HZ) ** (cutoff / MAX_CUTOFF);
}

/** Q from 0.7 (no peak) at 00 to about 23 (a ringing peak) at 40. */
export function resonanceQ(resonance: number): number {
  return Math.SQRT1_2 * 2 ** ((resonance / MAX_RESONANCE) * 5);
}

export function driveGain(drive: number): number {
  return 1 + (drive / MAX_DRIVE) * (MAX_DRIVE_GAIN - 1);
}

/** A tone setting's low-pass cutoff: 400 Hz at 00, up to 20 kHz at 40, evenly in pitch. */
export function toneHz(tone: number): number {
  return 400 * 50 ** (tone / MAX_TONE);
}

/** How far a one-pole low-pass at `hz` moves toward its input each sample. */
export function onePole(hz: number, sampleRate: number): number {
  return 1 - Math.exp((-2 * Math.PI * hz) / sampleRate);
}

/**
 * The ladder's feedback, from 0 at resonance 00 to a little past 4 at 40,
 * where it rings on its own at the cutoff.
 */
export function ladderFeedback(resonance: number): number {
  return (resonance / MAX_RESONANCE) * MAX_LADDER_FEEDBACK;
}
export const MAX_LADDER_FEEDBACK = 4.2;

/** Bit depth for crush 1–F: 15 bits down to 1. */
export function crushBits(crush: number): number {
  return 16 - crush;
}

/** How many output samples each held sample lasts, for decimate 1–F: up to 32. */
export function decimateHold(decimate: number): number {
  return 2 ** (decimate / 3);
}

interface Filter {
  tune(hz: number): void;
  process(x: number): number;
}

/**
 * A state-variable filter (the trapezoidal form), which stays stable while
 * its cutoff moves every few samples.
 */
class StateVariableFilter implements Filter {
  private ic1 = 0;
  private ic2 = 0;
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;
  private k = 0;

  constructor(
    private readonly type: 'lowpass' | 'highpass' | 'bandpass',
    private readonly q: number,
    private readonly sampleRate: number,
  ) {}

  tune(hz: number): void {
    const g = prewarp(hz, this.sampleRate);
    this.k = 1 / this.q;
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }

  process(x: number): number {
    const v3 = x - this.ic2;
    const v1 = this.a1 * this.ic1 + this.a2 * v3;
    const v2 = this.ic2 + this.a2 * this.ic1 + this.a3 * v3;
    this.ic1 = 2 * v1 - this.ic1;
    this.ic2 = 2 * v2 - this.ic2;
    if (this.type === 'lowpass') return v2;
    if (this.type === 'bandpass') return v1;
    return x - this.k * v1 - v2;
  }
}

function prewarp(hz: number, sampleRate: number): number {
  return Math.tan((Math.PI * Math.min(Math.max(hz, MIN_CUTOFF_HZ), sampleRate * 0.45)) / sampleRate);
}

/**
 * A 4-pole transistor-ladder low-pass: four one-pole stages with the output
 * fed back to the input. The feedback is solved in the same sample (the
 * zero-delay form), so it stays in tune and stable while the cutoff moves.
 * A soft clipper at the input keeps the resonance from running away and
 * gives the loud-into-the-filter growl.
 */
export class LadderFilter implements Filter {
  private readonly s = [0, 0, 0, 0];
  private G = 0;
  private g1 = 1;
  /** Feedback eats the pass band; this gives some of it back, as the hardware's makeup gain does. */
  private readonly makeup: number;

  constructor(
    private readonly k: number,
    private readonly sampleRate: number,
  ) {
    this.makeup = 1 + k * 0.5;
  }

  tune(hz: number): void {
    const g = prewarp(hz, this.sampleRate);
    this.G = g / (1 + g);
    this.g1 = 1 / (1 + g);
  }

  process(x: number): number {
    const { s, G, g1, k } = this;
    // The output if the input were 0, from the stages' memories alone.
    const sigma = G * G * G * s[0]! * g1 + G * G * s[1]! * g1 + G * s[2]! * g1 + s[3]! * g1;
    const G4 = G * G * G * G;
    const y = (G4 * x * this.makeup + sigma) / (1 + k * G4);
    let u = Math.tanh(x * this.makeup - k * y);
    for (let i = 0; i < 4; i++) {
      const v = (u - s[i]!) * G;
      const out = v + s[i]!;
      s[i] = out + v;
      u = out;
    }
    return u;
  }
}

export class InstrumentFx {
  /** False when every effect is off, so the voice can skip them. */
  readonly pre: boolean;
  readonly post: boolean;
  private readonly drive: number;
  private readonly driveNorm: number;
  /** The drive tone's one-pole coefficient; 0 when it is open. */
  private readonly tone: number;
  private toneState = 0;
  private readonly filter: Filter | null;
  private readonly baseHz: number;
  private readonly envOctaves: number;
  /** The filter's own envelope, or null when the volume envelope moves the cutoff. */
  private readonly cutoffEnv: EnvelopeGenerator | null;
  /** True while the cutoff sits away from where the envelope alone would put it. */
  private shifted = false;
  private countdown = 0;
  private readonly step: number;
  private readonly hold: number;
  private phase = 1;
  private held = 0;
  /** How much of the crushed sound is heard, 0–1. */
  private readonly wet: number;

  constructor(given: SynthSettings, sampleRate: number) {
    const settings = audibleSettings(given);
    const drive = settings.drive ?? 0;
    this.drive = drive > 0 ? driveGain(drive) : 0;
    this.driveNorm = this.drive > 0 ? 1 / Math.tanh(this.drive) : 1;
    const tone = settings.driveTone ?? MAX_TONE;
    this.tone = this.drive > 0 && tone < MAX_TONE ? onePole(toneHz(tone), sampleRate) : 0;
    const resonance = settings.resonance ?? DEFAULT_RESONANCE;
    this.filter = !settings.filter
      ? null
      : settings.filter === 'ladder'
        ? new LadderFilter(ladderFeedback(resonance), sampleRate)
        : new StateVariableFilter(settings.filter, resonanceQ(resonance), sampleRate);
    this.baseHz = cutoffHz(settings.cutoff ?? DEFAULT_CUTOFF);
    this.envOctaves = ((settings.filterEnv ?? 0) / MAX_FILTER_ENV) * FILTER_ENV_OCTAVES;
    this.filter?.tune(this.baseHz);
    const own: Envelope | undefined = settings.cutoffEnv;
    this.cutoffEnv = own && this.filter && this.envOctaves !== 0 ? new EnvelopeGenerator(own, sampleRate) : null;
    const crush = settings.crush ?? 0;
    this.step = crush > 0 ? 2 / 2 ** crushBits(crush) : 0;
    const decimate = settings.decimate ?? 0;
    this.hold = decimate > 0 ? decimateHold(decimate) : 1;
    this.wet = (settings.crushMix ?? MAX_CRUSH_MIX) / MAX_CRUSH_MIX;
    this.pre = this.drive > 0 || this.filter !== null;
    this.post = this.step > 0 || this.hold > 1;
  }

  /** Starts the filter's own envelope, if it has one, with the note. */
  gateOn(): void {
    this.cutoffEnv?.gateOn();
  }

  gateOff(): void {
    this.cutoffEnv?.gateOff();
  }

  /**
   * Drive, then the filter. `env` is the volume envelope's level now, 0–1,
   * which moves the cutoff unless the filter has an envelope of its own.
   * `shift` moves the cutoff too, in octaves (the analog instrument's LFO).
   */
  before(x: number, env: number, shift = 0): number {
    let v = x;
    if (this.drive > 0) {
      v = Math.tanh(v * this.drive) * this.driveNorm;
      // The tone takes the fizz off the clipped sound.
      if (this.tone > 0) {
        this.toneState += (v - this.toneState) * this.tone;
        v = this.toneState;
      }
    }
    if (this.filter) {
      const level = this.cutoffEnv ? this.cutoffEnv.next() : env;
      if ((this.envOctaves !== 0 || shift !== 0 || this.shifted) && --this.countdown <= 0) {
        this.countdown = FILTER_UPDATE;
        this.shifted = shift !== 0;
        this.filter.tune(this.baseHz * 2 ** (this.envOctaves * level + shift));
      }
      v = this.filter.process(v);
    }
    return v;
  }

  /** Bitcrush, then decimate, mixed with the clean sound by crushMix. */
  after(x: number): number {
    let v = x;
    if (this.step > 0) v = Math.round(v / this.step) * this.step;
    if (this.hold > 1) {
      this.phase += 1 / this.hold;
      if (this.phase >= 1) {
        this.phase -= 1;
        this.held = v;
      }
      v = this.held;
    }
    return this.wet === 1 ? v : x + (v - x) * this.wet;
  }
}
