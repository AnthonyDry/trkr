import type { Instrument } from '../../core/song';
import { PulseVoice } from './pulse';
import type { Voice } from './voice';

export type { Voice } from './voice';

/** Returns null for an empty slot or an instrument kind the engine can't play yet. */
export function createVoice(inst: Instrument | null | undefined, sampleRate: number): Voice | null {
  switch (inst?.kind) {
    case 'pulse':
      return new PulseVoice(inst, sampleRate);
    default:
      return null;
  }
}
