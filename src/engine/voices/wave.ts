// A 32-step, 4-bit wavetable, played stepped like the Game Boy's wave channel.

import { WAVE_MAX } from '../../core/instruments';
import type { WaveInstrument } from '../../core/song';
import { SynthVoice } from './synth';

export class WaveVoice extends SynthVoice {
  private readonly table: Float32Array;
  private phase = 0;

  constructor(inst: WaveInstrument, sampleRate: number) {
    super(inst, sampleRate);
    // Centre the table on zero, so a lopsided shape adds no DC offset.
    const mean = inst.table.reduce((a, b) => a + b, 0) / Math.max(1, inst.table.length);
    this.table = Float32Array.from(inst.table, (v) => (v - mean) / (WAVE_MAX / 2));
  }

  protected start(): void {
    this.phase = 0;
  }

  protected oscillate(dt: number): number {
    const n = this.table.length;
    const v = n === 0 ? 0 : this.table[Math.floor(this.phase * n)] ?? 0;
    this.phase += dt;
    if (this.phase >= 1) this.phase -= Math.floor(this.phase);
    return v;
  }
}
