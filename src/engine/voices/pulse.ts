// Band-limited pulse wave (polyBLEP), Game Boy style.

import { noteFrequency } from '../../core/notes';
import type { PulseInstrument } from '../../core/song';
import { EnvelopeGenerator } from '../envelope';
import type { Voice } from './voice';

const MIN_WIDTH = 0.01;
const MIN_FREQ = 1;

export class PulseVoice implements Voice {
  private readonly env: EnvelopeGenerator;
  private readonly width: number;
  private readonly sweepFactor: number;
  private readonly maxFreq: number;
  private phase = 0;
  private freq = 0;

  constructor(
    inst: PulseInstrument,
    private readonly sampleRate: number,
  ) {
    this.env = new EnvelopeGenerator(inst.env, sampleRate);
    this.width = Math.max(MIN_WIDTH, Math.min(1 - MIN_WIDTH, inst.width));
    this.sweepFactor = 2 ** (inst.sweep / 12 / sampleRate);
    this.maxFreq = sampleRate * 0.45;
  }

  get active(): boolean {
    return this.env.active;
  }

  noteOn(note: number): void {
    this.freq = noteFrequency(note);
    this.phase = 0;
    this.env.gateOn();
  }

  noteOff(): void {
    this.env.gateOff();
  }

  render(out: Float32Array, offset: number, frames: number): void {
    const w = this.width;
    const dc = 2 * w - 1; // the mean of a naive pulse, removed so narrow widths stay centred
    for (let i = 0; i < frames; i++) {
      const dt = this.freq / this.sampleRate;
      const t = this.phase;
      let v = t < w ? 1 : -1;
      v += polyBlep(t, dt); // rising edge at phase 0
      v -= polyBlep((t + 1 - w) % 1, dt); // falling edge at phase w
      out[offset + i] = (v - dc) * this.env.next();

      this.phase += dt;
      if (this.phase >= 1) this.phase -= 1;
      if (this.sweepFactor !== 1) {
        this.freq = Math.max(MIN_FREQ, Math.min(this.maxFreq, this.freq * this.sweepFactor));
      }
    }
  }
}

/** Correction for a unit step at phase 0, spread over one sample each side. */
export function polyBlep(t: number, dt: number): number {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}
