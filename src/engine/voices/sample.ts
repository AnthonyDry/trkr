// Sample playback with linear interpolation. The root note plays the sample
// at its own rate; other notes resample it. Without a loop the voice stops
// at the end of the sample.

import { noteFrequency } from '../../core/notes';
import type { Sample, SampleInstrument } from '../../core/song';
import { SynthVoice } from './synth';

export class SampleVoice extends SynthVoice {
  /** A sample plays at the level it was recorded at. */
  protected override level(): number {
    return 1;
  }

  private readonly data: Float32Array;
  private readonly loop: [number, number] | null;
  private readonly rootFreq: number;
  private readonly rateRatio: number;
  private pos = 0;
  private ended = false;

  constructor(inst: SampleInstrument, sample: Sample, sampleRate: number) {
    super(inst, sampleRate);
    this.data = sample.data;
    const [start, end] = inst.loop ?? [0, 0];
    this.loop = inst.loop && end > start && end <= sample.data.length ? [start, end] : null;
    this.rootFreq = noteFrequency(inst.rootNote);
    this.rateRatio = sample.rate / sampleRate;
  }

  override get active(): boolean {
    return !this.ended && super.active;
  }

  protected start(): void {
    this.pos = 0;
    this.ended = this.data.length === 0;
  }

  protected oscillate(dt: number): number {
    if (this.ended) return 0;
    const i = Math.floor(this.pos);
    const frac = this.pos - i;
    const a = this.data[i] ?? 0;
    const b = this.data[i + 1] ?? (this.loop && i + 1 >= this.loop[1] ? this.data[this.loop[0]] ?? 0 : 0);
    // dt is the note's frequency over the output rate; relative to the root it is the speed.
    this.pos += ((dt * this.sampleRate) / this.rootFreq) * this.rateRatio;
    if (this.loop) {
      const [start, end] = this.loop;
      while (this.pos >= end) this.pos -= end - start;
    } else if (this.pos >= this.data.length) {
      this.ended = true;
    }
    return a + (b - a) * frac;
  }
}
