// Ready-made sounds for each synth kind, picked on the Instruments screen's
// PRESET field. A preset is a full instrument of its kind: picking one
// replaces every setting, so what you hear is the same whatever the
// instrument was before. A sample keeps its sample, root note and loop;
// its presets set only the envelope and effects. Kits have none: the KIT
// field picks a kit.
//
// Values sit on the steps the Instruments screen's controls use (envelope
// stages and most amounts as 00–40), so nudging a slider moves from the
// preset's value rather than snapping to a step first.

import { createInstrument, WAVE_PRESETS, type SynthInstrument, type SynthKind } from './instruments';
import { MAX_VOLUME, type AnalogOsc, type Envelope } from './song';

export interface Preset {
  /** At most MAX_NAME characters (test/presets.test.ts checks): it becomes the instrument's name unless the user named it. */
  name: string;
  /** One short line on what it sounds like, shown when it is picked. */
  about: string;
  /** Settings over a new instrument of the kind. `undefined` removes one (a filter, say). */
  settings: Record<string, unknown>;
}

/** Seconds at the longest envelope stage; matches MAX_ENV_SECONDS on the Instruments screen. */
const ENV_SECONDS = 4;

/** An envelope from the 00–40 values the screen shows: A, D and R on a square curve, S as a level. */
function adsr(a: number, d: number, s: number, r: number): Envelope {
  const time = (v: number) => (v / MAX_VOLUME) ** 2 * ENV_SECONDS;
  return { attack: time(a), decay: time(d), sustain: s / MAX_VOLUME, release: time(r) };
}

const table = (name: string) => [...WAVE_PRESETS.find((p) => p.name === name)!.table];
const osc = (wave: AnalogOsc['wave'], pitch: number, fine: number, level: number): AnalogOsc => ({ wave, pitch, fine, level });

export const PRESETS: Record<SynthKind, readonly Preset[]> = {
  pulse: [
    { name: 'square', about: 'A plain square lead with a little vibrato.', settings: { width: 0.5, env: adsr(0, 0x14, 0x26, 0x0c), vibrato: 2 } },
    { name: 'thin lead', about: 'A narrow, nasal pulse with an echo.', settings: { width: 8 / 64, env: adsr(0, 0x18, 0x20, 0x10), delay: 0x14, delayRows: 3 } },
    { name: 'chip bass', about: 'A punchy pulse bass an octave down.', settings: { width: 16 / 64, env: adsr(0, 0x10, 0x30, 0x06), transpose: -12 } },
    { name: 'arp pluck', about: 'A short pluck for fast arpeggios.', settings: { width: 24 / 64, env: adsr(0, 0x0c, 0, 0x08) } },
    { name: 'kick blip', about: 'A falling blip that works as a chip kick.', settings: { width: 0.5, sweep: -8 * 15, env: adsr(0, 0x0a, 0, 0x04), transpose: -12 } },
    { name: 'soft pad', about: 'A slow pulse pad with chorus and reverb.', settings: { width: 28 / 64, env: adsr(0x18, 0x20, 0x30, 0x20), chorus: 0x20, reverb: 0x20 } },
  ],
  wave: [
    { name: 'sine sub', about: 'A clean sine an octave down, for sub bass.', settings: { table: table('sine'), env: adsr(0, 0x10, 0x38, 0x08), transpose: -12 } },
    { name: 'organ', about: 'A drawbar organ with a slow chorus.', settings: { table: table('organ'), env: adsr(0x02, 0x08, 0x34, 0x0a), chorus: 0x18 } },
    { name: 'soft lead', about: 'A mellow triangle lead with vibrato and echo.', settings: { table: table('triangle'), env: adsr(0x04, 0x14, 0x2c, 0x10), vibrato: 3, delay: 0x10 } },
    { name: 'wave bass', about: 'A filtered saw bass with a short decay.', settings: { table: table('saw'), env: adsr(0, 0x14, 0x20, 0x08), transpose: -12, filter: 'lowpass', cutoff: 0x20 } },
    { name: 'glass', about: 'A hollow, ringing tone with reverb.', settings: { table: table('pulse 25'), env: adsr(0, 0x28, 0, 0x20), reverb: 0x20 } },
  ],
  noise: [
    { name: 'hi-hat', about: 'A short, bright tick.', settings: { short: false, env: adsr(0, 0x08, 0, 0x04), filter: 'highpass', cutoff: 0x30 } },
    { name: 'snare', about: 'A noise snare, band-passed for body.', settings: { short: false, env: adsr(0, 0x12, 0, 0x08), filter: 'bandpass', cutoff: 0x24, resonance: 0x10 } },
    { name: 'crash', about: 'A long, washy cymbal with reverb.', settings: { short: false, env: adsr(0, 0x30, 0, 0x28), filter: 'highpass', cutoff: 0x28, reverb: 0x18 } },
    { name: 'metal', about: 'Short-loop noise: a pitched, metallic buzz.', settings: { short: true, env: adsr(0, 0x10, 0, 0x08) } },
    { name: 'wind', about: 'A slow, resonant swell for effects.', settings: { short: false, env: adsr(0x30, 0x20, 0x30, 0x30), filter: 'bandpass', cutoff: 0x1c, resonance: 0x28, volume: 0x30 } },
  ],
  fm: [
    { name: 'e-piano', about: 'A soft electric piano with chorus.', settings: { ratio: 1, index: 12 / 8, modEnv: adsr(0, 0x18, 0x08, 0x10), env: adsr(0, 0x24, 0x10, 0x14), chorus: 0x14 } },
    { name: 'bell', about: 'A bright bell that rings out.', settings: { ratio: 3.5, index: 4, modEnv: adsr(0, 0x28, 0, 0x20), env: adsr(0, 0x30, 0, 0x28), reverb: 0x20 } },
    { name: 'fm bass', about: 'A growling bass an octave down.', settings: { ratio: 1, index: 3, modEnv: adsr(0, 0x10, 0x04, 0x08), env: adsr(0, 0x14, 0x28, 0x08), transpose: -12 } },
    { name: 'brass', about: 'Brass that brightens as it swells.', settings: { ratio: 1, index: 20 / 8, modEnv: adsr(0x0c, 0x14, 0x20, 0x10), env: adsr(0x08, 0x10, 0x30, 0x0c) } },
    { name: 'mallet', about: 'A short, woody mallet.', settings: { ratio: 4, index: 12 / 8, modEnv: adsr(0, 0x0a, 0, 0x06), env: adsr(0, 0x18, 0, 0x10) } },
    { name: 'clang', about: 'An inharmonic, metallic hit.', settings: { ratio: 1.5, index: 6, modEnv: adsr(0, 0x14, 0, 0x10), env: adsr(0, 0x20, 0, 0x18) } },
  ],
  super: [
    { name: 'fat bass', about: 'Detuned saws and a sub, with a plucky filter.', settings: { transpose: -12 } },
    {
      name: 'supersaw',
      about: 'Seven wide saws for big chords and leads.',
      settings: { unison: 7, spread: 0x28, sub: 0, env: adsr(0x02, 0x14, 0x30, 0x14), filter: 'lowpass', cutoff: 0x30, resonance: 0x08, filterEnv: 0, cutoffEnv: undefined, chorus: 0x10, reverb: 0x18 },
    },
    {
      name: 'reese',
      about: 'Two slowly beating saws through the ladder.',
      settings: { unison: 2, spread: 0x18, sub: 0x18, env: adsr(0, 0x10, 0x38, 0x0c), transpose: -12, filter: 'ladder', cutoff: 0x1c, resonance: 0x10, filterEnv: 0, cutoffEnv: undefined },
    },
    {
      name: 'warm pad',
      about: 'Soft triangles that fade in, with reverb.',
      settings: { shape: 0x10, unison: 5, spread: 0x20, sub: 0, env: adsr(0x20, 0x20, 0x30, 0x28), filter: 'lowpass', cutoff: 0x24, resonance: 0x08, filterEnv: 0, cutoffEnv: undefined, chorus: 0x18, reverb: 0x28 },
    },
    {
      name: 'fat square',
      about: 'A thick square lead with an echo.',
      settings: { shape: 0x30, unison: 3, spread: 0x0c, sub: 0x10, env: adsr(0, 0x14, 0x30, 0x10), filter: 'lowpass', cutoff: 0x2c, resonance: 0x10, filterEnv: 0x10, vibrato: 2, delay: 0x14 },
    },
  ],
  analog: [
    { name: 'mono bass', about: 'Two saws through the ladder, half closed.', settings: { transpose: -12 } },
    {
      name: 'acid',
      about: 'One saw, a squelchy filter and a little glide.',
      settings: {
        osc: [osc('saw', 0, 0, 0x40), osc('saw', 0, 7, 0), osc('square', -12, -5, 0)],
        glide: 0x08,
        env: adsr(0, 0x10, 0x30, 0x06),
        filter: 'ladder',
        cutoff: 0x14,
        resonance: 0x34,
        filterEnv: 0x24,
        cutoffEnv: adsr(0, 0x14, 0, 0x0c),
      },
    },
    {
      name: 'mono lead',
      about: 'A saw and a square an octave up, with glide.',
      settings: {
        osc: [osc('saw', 0, 0, 0x40), osc('square', 12, 5, 0x28), osc('square', -12, -5, 0)],
        glide: 0x06,
        filter: 'ladder',
        cutoff: 0x2c,
        resonance: 0x10,
        filterEnv: 0x0c,
        delay: 0x14,
      },
    },
    {
      name: 'wobble',
      about: 'The LFO sweeps the filter up and down.',
      settings: {
        osc: [osc('saw', 0, 0, 0x40), osc('saw', 0, 9, 0x30), osc('triangle', 0, 0, 0)],
        lfo: true,
        lfoRate: 0x18,
        lfoCutoff: 0x30,
        env: adsr(0, 0x10, 0x38, 0x0a),
        transpose: -12,
        filter: 'ladder',
        cutoff: 0x14,
        resonance: 0x20,
        filterEnv: 0,
        cutoffEnv: undefined,
      },
    },
    {
      name: 'brass',
      about: 'Saws whose filter opens slowly, like brass.',
      settings: {
        osc: [osc('saw', 0, 0, 0x40), osc('saw', 0, 9, 0x38), osc('saw', 12, -4, 0x18)],
        env: adsr(0x08, 0x14, 0x30, 0x10),
        filter: 'lowpass',
        cutoff: 0x18,
        resonance: 0x08,
        filterEnv: 0x18,
        cutoffEnv: adsr(0x10, 0x18, 0x20, 0x10),
      },
    },
  ],
  sample: [
    { name: 'one-shot', about: 'Plays the sample through as it is.', settings: { env: adsr(0, 0, 0x40, 0x06) } },
    { name: 'chop', about: 'A short cut of the start, for stabs.', settings: { env: adsr(0, 0x0c, 0, 0x04) } },
    { name: 'pad', about: 'Fades in and out, with chorus and reverb.', settings: { env: adsr(0x18, 0x10, 0x38, 0x20), chorus: 0x14, reverb: 0x28 } },
    { name: 'lo-fi', about: 'Crushed and dulled, like an old sampler.', settings: { env: adsr(0, 0, 0x40, 0x06), crush: 6, decimate: 3, filter: 'lowpass', cutoff: 0x24 } },
    { name: 'echo', about: 'Bouncing echoes and a little reverb.', settings: { env: adsr(0, 0, 0x40, 0x06), delay: 0x20, delayRows: 3, feedback: 0x24, pingPong: true, reverb: 0x14 } },
  ],
};

/** The settings a sample keeps when a preset is picked: they belong to the sound loaded, not to the preset. */
const SAMPLE_KEEPS = ['sample', 'rootNote', 'loop'] as const;

/** `inst` with `preset`'s sound, keeping its name (and a sample's sample). */
export function applyPreset<I extends SynthInstrument>(inst: I, preset: Preset): I {
  const out: Record<string, unknown> = { ...createInstrument(inst.kind, inst.name), ...preset.settings };
  if (inst.kind === 'sample') for (const key of SAMPLE_KEEPS) out[key] = inst[key];
  for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
  return out as I;
}

/** Which of its kind's presets `inst` sounds like now (whatever its name), or -1 once it has been changed. */
export function presetIndex(inst: SynthInstrument): number {
  return PRESETS[inst.kind].findIndex((p) => sameSettings({ ...applyPreset(inst, p), name: '' }, { ...inst, name: '' }));
}

/** True when `name` is one of the presets' names, which the instrument may drop when another is picked. */
export function isPresetName(name: string): boolean {
  return Object.values(PRESETS).some((presets) => presets.some((p) => p.name === name));
}

function sameSettings(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => sameSettings((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}
