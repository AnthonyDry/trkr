// Band-limited pulse wave (polyBLEP), Game Boy style.

import type { PulseInstrument } from '../../core/song';
import { SynthVoice } from './synth';

const MIN_WIDTH = 0.01;
const MIN_FREQ = 1;

export class PulseVoice extends SynthVoice {
  private readonly width: number;
  private readonly sweepFactor: number;
  private phase = 0;

  constructor(inst: PulseInstrument, sampleRate: number) {
    super(inst, sampleRate);
    this.width = Math.max(MIN_WIDTH, Math.min(1 - MIN_WIDTH, inst.width));
    this.sweepFactor = 2 ** (inst.sweep / 12 / sampleRate);
  }

  protected start(): void {
    this.phase = 0;
  }

  protected oscillate(dt: number): number {
    const w = this.width;
    const t = this.phase;
    let v = t < w ? 1 : -1;
    v += polyBlep(t, dt); // rising edge at phase 0
    v -= polyBlep((t + 1 - w) % 1, dt); // falling edge at phase w
    this.phase += dt;
    if (this.phase >= 1) this.phase -= 1;
    if (this.sweepFactor !== 1) {
      this.freq = Math.max(MIN_FREQ, Math.min(this.maxFreq, this.freq * this.sweepFactor));
    }
    return v - (2 * w - 1); // the mean of a naive pulse, removed so narrow widths stay centred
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
