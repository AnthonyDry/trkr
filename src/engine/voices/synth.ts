// What every synth voice shares: the volume envelope, the instrument's
// volume, transpose, detune, vibrato and effects. Subclasses produce one
// sample of raw waveform at a time.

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

  constructor(
    settings: SynthSettings & { env: Envelope },
    protected readonly sampleRate: number,
  ) {
    this.env = new EnvelopeGenerator(settings.env, sampleRate);
    this.gain = ((settings.volume ?? MAX_VOLUME) / MAX_VOLUME) * this.level();
    this.pitchOffset = (settings.transpose ?? 0) + (settings.detune ?? 0) / 100;
    this.vibratoDepth = (settings.vibrato ?? 0) * VIBRATO_STEP;
    this.vibratoStep = VIBRATO_HZ / sampleRate;
    this.maxFreq = sampleRate * 0.45;
    this.fx = new InstrumentFx(settings, sampleRate);
  }

  get active(): boolean {
    return this.env.active;
  }

  noteOn(note: number): void {
    this.freq = noteFrequency(note + this.pitchOffset);
    this.vibratoPhase = 0;
    this.start(note + this.pitchOffset);
    this.env.gateOn();
  }

  noteOff(): void {
    this.env.gateOff();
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
      const level = this.env.next();
      let v = this.oscillate(Math.min(freq, this.maxFreq) / this.sampleRate);
      if (pre) v = this.fx.before(v, level);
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
