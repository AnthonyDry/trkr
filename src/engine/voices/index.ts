import type { Instrument, Sample } from '../../core/song';
import { AnalogVoice } from './analog';
import { SuperVoice } from './super';
import { FmVoice } from './fm';
import { NoiseVoice } from './noise';
import { PulseVoice } from './pulse';
import { SampleVoice } from './sample';
import type { PluginVoices, VoiceContext } from './plugin';
import type { Voice } from './voice';
import { WaveVoice } from './wave';

export type { Voice } from './voice';
export type { PluginVoices, VoiceContext } from './plugin';

/**
 * Returns null for an empty slot, a sample instrument with no sample, a
 * plugin instrument whose plugin isn't loaded, or a kind the engine can't
 * play yet.
 */
export function createVoice(
  inst: Instrument | null | undefined,
  sampleRate: number,
  samples: readonly Sample[] = [],
  plugins?: PluginVoices,
  where: { track: number; slot: number } = { track: -1, slot: -1 },
): Voice | null {
  switch (inst?.kind) {
    case 'plugin': {
      const ctx: VoiceContext = { sampleRate, ...where };
      return plugins?.createVoice(inst, ctx) ?? null;
    }
    case 'pulse':
      return new PulseVoice(inst, sampleRate);
    case 'wave':
      return new WaveVoice(inst, sampleRate);
    case 'noise':
      return new NoiseVoice(inst, sampleRate);
    case 'fm':
      return new FmVoice(inst, sampleRate);
    case 'analog':
      return new AnalogVoice(inst, sampleRate);
    case 'super':
      return new SuperVoice(inst, sampleRate);
    case 'sample': {
      const sample = samples[inst.sample];
      return sample ? new SampleVoice(inst, sample, sampleRate) : null;
    }
    default:
      return null;
  }
}
