// LFSR noise, as on the Game Boy: a 15-bit shift register, or 7-bit in short
// mode, which repeats quickly and sounds metallic. The note sets how fast the
// register is clocked.

import type { NoiseInstrument } from '../../core/song';
import { SynthVoice } from './synth';

/** Register clocks per cycle of the note's frequency: C-4 clocks at about 8.4 kHz. */
export const NOISE_CLOCKS_PER_CYCLE = 32;

export class NoiseVoice extends SynthVoice {
  private readonly short: boolean;
  private lfsr = 0x7fff;
  private clock = 0;
  private out = 1;

  constructor(inst: NoiseInstrument, sampleRate: number) {
    super(inst, sampleRate);
    this.short = inst.short;
  }

  protected start(): void {
    this.lfsr = 0x7fff;
    this.clock = 0;
  }

  protected oscillate(dt: number): number {
    // The base class caps dt for tonal voices; noise may clock faster than the output.
    this.clock += dt * NOISE_CLOCKS_PER_CYCLE;
    while (this.clock >= 1) {
      this.clock -= 1;
      const bit = (this.lfsr ^ (this.lfsr >> 1)) & 1;
      this.lfsr = (this.lfsr >> 1) | (bit << 14);
      if (this.short) this.lfsr = (this.lfsr & ~0x40) | (bit << 6);
      this.out = this.lfsr & 1 ? -1 : 1;
    }
    return this.out;
  }
}
