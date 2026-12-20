// What every synth voice shares: the volume envelope, the instrument's
// volume, transpose, detune, vibrato, glide and effects. Subclasses produce
// one sample of raw waveform at a time.

import { noteFrequency } from '../../core/notes';
import { MAX_VOLUME, type Envelope, type SynthSettings } from '../../core/song';
import { EnvelopeGenerator } from '../envelope';
import { InstrumentFx } from './fx';
import type { Voice } from './voice';

/**
 * Synth waveforms run at full scale, which is loud next to drums and
 * samples, so they play 6 dB down. Sample voices keep their recorded level.
 */
export const SYNTH_LEVEL = 0.5;
export const VIBRATO_HZ = 6;
/** Vibrato depth per step, in semitones. */
export const VIBRATO_STEP = 1 / 8;
/** Glide at 40 takes about this many seconds; smaller values fall off with the square, like envelope times. */
export const MAX_GLIDE_SECONDS = 1;

/** Seconds a glide setting (00–40) takes to get most of the way to the new note. */
export function glideSeconds(glide: number): number {
  return (glide / 0x40) ** 2 * MAX_GLIDE_SECONDS;
}

export abstract class SynthVoice implements Voice {
  protected readonly env: EnvelopeGenerator;
  protected readonly maxFreq: number;
  /** The note's frequency before vibrato; subclasses may move it (pulse sweep). */
  protected freq = 0;
  bend = 0;
  private readonly gain: number;
  private readonly pitchOffset: number;
  private readonly vibratoDepth: number;
  private readonly vibratoStep: number;
  private vibratoPhase = 0;
  private readonly fx: InstrumentFx;
  /** Each sample the glide's distance left is multiplied by this; 0 means no glide. */
  private readonly glideKeep: number;
  /** Semitones still to go before the glide reaches the note. */
  private glideLeft = 0;
  /** Octaves to move the filter's cutoff, set by a subclass as it oscillates. */
  protected cutoffShift = 0;

  constructor(
    settings: SynthSettings & { env: Envelope; glide?: number },
    protected readonly sampleRate: number,
  ) {
    this.env = new EnvelopeGenerator(settings.env, sampleRate);
    this.gain = ((settings.volume ?? MAX_VOLUME) / MAX_VOLUME) * this.level();
    this.pitchOffset = (settings.transpose ?? 0) + (settings.detune ?? 0) / 100;
    this.vibratoDepth = (settings.vibrato ?? 0) * VIBRATO_STEP;
    this.vibratoStep = VIBRATO_HZ / sampleRate;
    this.maxFreq = sampleRate * 0.45;
    this.fx = new InstrumentFx(settings, sampleRate);
    const glide = glideSeconds(settings.glide ?? 0);
    // Three time constants get 95% of the way, which is what the ear takes for arriving.
    this.glideKeep = glide > 0 ? Math.exp(-3 / (glide * sampleRate)) : 0;
  }

  get active(): boolean {
    return this.env.active;
  }

  noteOn(note: number, from?: number): void {
    this.freq = noteFrequency(note + this.pitchOffset);
    this.vibratoPhase = 0;
    this.glideLeft = from !== undefined && this.glideKeep > 0 ? from - note : 0;
    this.start(note + this.pitchOffset);
    this.env.gateOn();
    this.fx.gateOn();
  }

  noteOff(): void {
    this.env.gateOff();
    this.fx.gateOff();
  }

  render(out: Float32Array, offset: number, frames: number): void {
    const vibrato = this.vibratoDepth > 0;
    const bend = this.bend === 0 ? 1 : 2 ** (this.bend / 12);
    const { pre, post } = this.fx;
    for (let i = 0; i < frames; i++) {
      let freq = this.freq * bend;
      if (vibrato) {
        freq *= 2 ** ((this.vibratoDepth * Math.sin(2 * Math.PI * this.vibratoPhase)) / 12);
        this.vibratoPhase = (this.vibratoPhase + this.vibratoStep) % 1;
      }
      if (this.glideLeft !== 0) {
        freq *= 2 ** (this.glideLeft / 12);
        this.glideLeft *= this.glideKeep;
        if (Math.abs(this.glideLeft) < 1e-4) this.glideLeft = 0;
      }
      const level = this.env.next();
      let v = this.oscillate(Math.min(freq, this.maxFreq) / this.sampleRate);
      if (pre) v = this.fx.before(v, level, this.cutoffShift);
      v *= level * this.gain;
      out[offset + i] = post ? this.fx.after(v) : v;
    }
  }

  /** How loud this kind plays at full volume; called from the constructor. */
  protected level(): number {
    return SYNTH_LEVEL;
  }

  /** Called on each note before the first sample; `pitch` is in semitones and may be fractional. */
  protected abstract start(pitch: number): void;

  /** The next sample of the waveform, at `dt` cycles per sample. */
  protected abstract oscillate(dt: number): number;
}
