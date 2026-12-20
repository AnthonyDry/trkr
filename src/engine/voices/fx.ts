// An instrument's effects, run on each sample of a synth voice: drive and
// the filter before the volume envelope, bitcrush and decimate after it.
// Settings arrive in the song's on-screen units (00–40, 0–F); this file
// turns them into gains, frequencies and step sizes.

import { audibleSettings, DEFAULT_CUTOFF, DEFAULT_RESONANCE, MAX_CRUSH_MIX, MAX_CUTOFF, MAX_DRIVE, MAX_FILTER_ENV, MAX_RESONANCE, MAX_TONE } from '../../core/instruments';
import type { FilterType, SynthSettings } from '../../core/song';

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

/** Bit depth for crush 1–F: 15 bits down to 1. */
export function crushBits(crush: number): number {
  return 16 - crush;
}

/** How many output samples each held sample lasts, for decimate 1–F: up to 32. */
export function decimateHold(decimate: number): number {
  return 2 ** (decimate / 3);
}

/**
 * A state-variable filter (the trapezoidal form), which stays stable while
 * its cutoff moves every few samples.
 */
class StateVariableFilter {
  private ic1 = 0;
  private ic2 = 0;
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;
  private k = 0;

  constructor(
    private readonly type: FilterType,
    private readonly sampleRate: number,
  ) {}

  tune(hz: number, q: number): void {
    const g = Math.tan((Math.PI * Math.min(Math.max(hz, MIN_CUTOFF_HZ), this.sampleRate * 0.45)) / this.sampleRate);
    this.k = 1 / q;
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

export class InstrumentFx {
  /** False when every effect is off, so the voice can skip them. */
  readonly pre: boolean;
  readonly post: boolean;
  private readonly drive: number;
  private readonly driveNorm: number;
  /** The drive tone's one-pole coefficient; 0 when it is open. */
  private readonly tone: number;
  private toneState = 0;
  private readonly filter: StateVariableFilter | null;
  private readonly baseHz: number;
  private readonly q: number;
  private readonly envOctaves: number;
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
    this.filter = settings.filter ? new StateVariableFilter(settings.filter, sampleRate) : null;
    this.baseHz = cutoffHz(settings.cutoff ?? DEFAULT_CUTOFF);
    this.q = resonanceQ(settings.resonance ?? DEFAULT_RESONANCE);
    this.envOctaves = ((settings.filterEnv ?? 0) / MAX_FILTER_ENV) * FILTER_ENV_OCTAVES;
    this.filter?.tune(this.baseHz, this.q);
    const crush = settings.crush ?? 0;
    this.step = crush > 0 ? 2 / 2 ** crushBits(crush) : 0;
    const decimate = settings.decimate ?? 0;
    this.hold = decimate > 0 ? decimateHold(decimate) : 1;
    this.wet = (settings.crushMix ?? MAX_CRUSH_MIX) / MAX_CRUSH_MIX;
    this.pre = this.drive > 0 || this.filter !== null;
    this.post = this.step > 0 || this.hold > 1;
  }

  /** Drive, then the filter; `env` is the volume envelope's level now, 0–1, which moves the cutoff. */
  before(x: number, env: number): number {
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
      if (this.envOctaves !== 0 && --this.countdown <= 0) {
        this.countdown = FILTER_UPDATE;
        this.filter.tune(this.baseHz * 2 ** (this.envOctaves * env), this.q);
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
