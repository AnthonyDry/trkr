import type { DrumTweak } from '../../core/song';

// What every kit shares: the 12 roles in their fixed order, how a drum is
// defined, and the mix the 808 established, which the other kits start from.

export const DRUM_ROLES = ['kick', 'rim', 'snare', 'clap', 'tom low', 'tom high', 'hat closed', 'cowbell', 'hat pedal', 'conga', 'hat open', 'cymbal'] as const;
export type DrumRole = (typeof DRUM_ROLES)[number];
/** Short names for the pads. */
export const PAD_LABELS = ['kick', 'rim', 'snare', 'clap', 'tom lo', 'tom hi', 'hat cl', 'cowbell', 'hat ped', 'conga', 'hat op', 'cymbal'];
export type DrumCategory = 'kick' | 'snare' | 'hat' | 'perc' | 'cymbal';
export const ROLE_CATEGORY: DrumCategory[] = ['kick', 'perc', 'snare', 'snare', 'kick', 'kick', 'hat', 'perc', 'hat', 'perc', 'hat', 'cymbal'];
export const DRUM_COUNT = DRUM_ROLES.length;
/** The note of the first drum, C-1. */
export const FIRST_DRUM_NOTE = 24;

export interface DrumDefinition {
  volume: number; // 00–40
  pan: number; // -64..63
  choke: number | null; // drums in the same group cut each other
  /** Renders the drum at `rate` Hz, mono, peaking at about 0.9. */
  render(rate: number): Float32Array;
}

export interface KitDefinition {
  id: string;
  version: number;
  name: string;
  /** One per role, in DRUM_ROLES order; null where the kit has no such drum. */
  drums: (DrumDefinition | null)[];
}

/** The mix defaults the 808 established, which the other kits start from. */
export const STANDARD_MIX: Pick<DrumDefinition, 'volume' | 'pan' | 'choke'>[] = [
  { volume: 0x40, pan: 0, choke: null },
  { volume: 0x30, pan: -8, choke: null },
  { volume: 0x38, pan: 0, choke: null },
  { volume: 0x34, pan: 4, choke: null },
  { volume: 0x36, pan: -16, choke: null },
  { volume: 0x34, pan: 16, choke: null },
  { volume: 0x28, pan: 8, choke: 1 },
  { volume: 0x26, pan: -8, choke: null },
  { volume: 0x24, pan: 8, choke: 1 },
  { volume: 0x30, pan: 16, choke: null },
  { volume: 0x28, pan: 8, choke: 1 },
  { volume: 0x24, pan: 0, choke: null },
];

/** Pairs each render function with the standard mix for its role. */
export function standardDrums(renders: (((rate: number) => Float32Array) | null)[]): (DrumDefinition | null)[] {
  return renders.map((render, i) => (render ? { ...STANDARD_MIX[i]!, render } : null));
}

/** A drum's pitch, volume, pan and choke group: the song's tweak if it has one, else the kit's own. */
export function drumSettings(drum: DrumDefinition, tweak: DrumTweak | null | undefined): DrumTweak {
  return tweak ?? { pitch: 0, volume: drum.volume, pan: drum.pan, choke: drum.choke };
}

/** The drum a note plays: notes repeat every octave, C is always the kick. */
export function drumIndex(note: number): number {
  return ((note % DRUM_COUNT) + DRUM_COUNT) % DRUM_COUNT;
}
