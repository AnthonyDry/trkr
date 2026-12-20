// New instruments, changing an instrument's kind, wave presets, and checks
// for instruments read from song files.

import { FX_NAMES, isSynth, type AnalogOsc, type AnalogWave, type Envelope, type FxName, type Instrument, type KitInstrument, type KitRef, type PluginInstrument, type PluginSettings, type Song, type SynthInstrument, type SynthSettings } from './song';

// Super and analog come last of the synths so stepping through the types
// from pulse reaches them just before kit, which keeps none of their
// filter settings.
export const SYNTH_KINDS = ['pulse', 'wave', 'noise', 'fm', 'sample', 'super', 'analog'] as const;
export type SynthKind = (typeof SYNTH_KINDS)[number];
export const INSTRUMENT_KINDS = [...SYNTH_KINDS, 'kit'] as const;
export type InstrumentKind = (typeof INSTRUMENT_KINDS)[number];

export type { SynthInstrument } from './song';

export const WAVE_STEPS = 32;
export const WAVE_MAX = 15;
export const MAX_TRANSPOSE = 24;
export const MAX_DETUNE = 50;
export const MAX_VIBRATO = 15;
export const MAX_DRIVE = 0x40;
/** Tone settings (drive, reverb) run 00–40; at 40 the sound is left open. */
export const MAX_TONE = 0x40;
export const FILTER_TYPES = ['lowpass', 'highpass', 'bandpass', 'ladder'] as const;
export const MAX_CUTOFF = 0x40;
export const DEFAULT_CUTOFF = 0x30;
export const MAX_RESONANCE = 0x40;
export const DEFAULT_RESONANCE = 0x10;
export const MAX_FILTER_ENV = 0x40;
export const MAX_CRUSH = 15;
export const MAX_DECIMATE = 15;
export const MAX_CRUSH_MIX = 0x40;
export const MAX_CHORUS = 0x40;
export const MAX_CHORUS_RATE = 0x40;
export const DEFAULT_CHORUS_RATE = 8;
/** Deeper would sweep the copy past the sound it copies. */
export const MAX_CHORUS_DEPTH = 0x28;
export const DEFAULT_CHORUS_DEPTH = 0x10;
export const MAX_DELAY = 0x40;
export const MAX_DELAY_ROWS = 0x10;
export const DEFAULT_DELAY_ROWS = 3;
export const MAX_FEEDBACK = 0x40;
export const DEFAULT_FEEDBACK = 0x20;
export const MAX_REVERB = 0x40;
export const ANALOG_WAVES: readonly AnalogWave[] = ['triangle', 'shark', 'saw', 'ramp', 'square', 'wide', 'narrow'];
export const ANALOG_OSCS = 3;
export const MAX_OSC_PITCH = 24;
export const MAX_OSC_FINE = 50;
export const MAX_OSC_LEVEL = 0x40;
export const MAX_NOISE = 0x40;
export const MAX_GLIDE = 0x40;
export const MAX_LFO_RATE = 0x40;
export const DEFAULT_LFO_RATE = 0x20;
export const MAX_LFO_PITCH = 0x40;
export const MAX_LFO_CUTOFF = 0x40;
/** Super SHAPE: sine at 00, triangle at 10, saw at 20, square at 30, a thin pulse at 40. */
export const MAX_SHAPE = 0x40;
export const SAW_SHAPE = 0x20;
export const MAX_UNISON = 7;
export const MAX_SPREAD = 0x40;
export const MAX_SUB = 0x40;
/** Synth settings every kind shares; they carry over when the kind changes. */
const COMMON_SETTINGS = ['volume', 'transpose', 'detune', 'vibrato', 'drive', 'driveTone', 'filter', 'cutoff', 'resonance', 'filterEnv', 'cutoffEnv', 'crush', 'decimate', 'crushMix', 'chorus', 'chorusRate', 'chorusDepth', 'delay', 'delayRows', 'feedback', 'pingPong', 'reverb', 'reverbTone', 'fxOff'] as const;

/** The settings a plugin instrument has (see PluginSettings in song.ts); they carry over to and from synths. */
export const PLUGIN_SETTINGS = ['volume', 'transpose', 'chorus', 'chorusRate', 'chorusDepth', 'delay', 'delayRows', 'feedback', 'pingPong', 'reverb', 'reverbTone', 'fxOff'] as const;

/** A new instrument of a plugin's type, keeping the level, pitch and sends of `from`. */
export function createPluginInstrument(
  plugin: string,
  instrument: string,
  name: string,
  params: Record<string, number | string>,
  from?: Instrument | null,
): PluginInstrument {
  const kept: Record<string, unknown> = {};
  if (from && from.kind !== 'kit') {
    const old = from as unknown as Record<string, unknown>;
    for (const key of PLUGIN_SETTINGS) if (old[key] !== undefined) kept[key] = structuredClone(old[key]);
  }
  return { kind: 'plugin', name, plugin, instrument, params: { ...params }, ...(kept as PluginSettings) };
}

/** Drums in a kit instrument, on notes C-1 to B-1. */
export const KIT_DRUMS = 12;
export const MAX_DRUM_PITCH = 24;
export const MAX_CHOKE_GROUP = 4;

/** A kit instrument using a built-in kit, with no tweaks. */
/**
 * The longest name you can type for an instrument, so it fits the slot
 * list beside its type. Names in older files may be longer; they are
 * cut short where they are drawn.
 */
export const MAX_NAME = 10;

/** The name a kit instrument gets until the user names it: "808 kit", or the kit's name alone when that would be too long. */
export function kitInstrumentName(kit: { name: string }): string {
  const name = `${kit.name} kit`;
  return name.length <= MAX_NAME ? name : kit.name.slice(0, MAX_NAME);
}

/** True for a name trkr gave a kit instrument itself, now or (as "Lo-fi Dust kit") in older versions. */
export function isKitInstrumentName(name: string, kits: readonly { name: string }[]): boolean {
  return kits.some((k) => name === kitInstrumentName(k) || name === `${k.name} kit`);
}

export function createKitInstrument(kit: KitRef, name: string): KitInstrument {
  return { kind: 'kit', name, kit: { id: kit.id, version: kit.version }, tweaks: new Array<null>(KIT_DRUMS).fill(null) };
}

export const DEFAULT_ENVELOPE: Envelope = { attack: 0, decay: 0.25, sustain: 0.6, release: 0.1 };

function wave(fn: (x: number) => number): number[] {
  // Math.max also turns a -0 (rounded from just under zero) into 0, which is what a saved file reads back as.
  return Array.from({ length: WAVE_STEPS }, (_, i) => Math.max(0, Math.round(((fn((i + 0.5) / WAVE_STEPS) + 1) / 2) * WAVE_MAX)));
}

/** Starting points for wave tables, in the order the SHAPE control steps through them. */
export const WAVE_PRESETS: { name: string; table: number[] }[] = [
  { name: 'sine', table: wave((x) => Math.sin(2 * Math.PI * x)) },
  { name: 'triangle', table: wave((x) => (x < 0.5 ? 4 * x - 1 : 3 - 4 * x)) },
  { name: 'saw', table: wave((x) => 2 * x - 1) },
  { name: 'square', table: wave((x) => (x < 0.5 ? 1 : -1)) },
  { name: 'pulse 25', table: wave((x) => (x < 0.25 ? 1 : -1)) },
  { name: 'organ', table: wave((x) => (Math.sin(2 * Math.PI * x) + 0.5 * Math.sin(4 * Math.PI * x) + 0.3 * Math.sin(6 * Math.PI * x)) / 1.4) },
];

/** A new analog instrument's oscillators: two saws a few cents apart, and a square an octave down, silent until turned up. */
function analogOscs(): [AnalogOsc, AnalogOsc, AnalogOsc] {
  return [
    { wave: 'saw', pitch: 0, fine: 0, level: MAX_OSC_LEVEL },
    { wave: 'saw', pitch: 0, fine: 7, level: 0x30 },
    { wave: 'square', pitch: -12, fine: -5, level: 0 },
  ];
}

/**
 * The filter a new analog instrument starts with: the ladder, half closed,
 * opened on each note by its own short envelope.
 */
const SUPER_FILTER: SynthSettings = {
  filter: 'lowpass',
  cutoff: 0x14,
  resonance: 0x14,
  filterEnv: 0x18,
  cutoffEnv: { attack: 0, decay: 0.25, sustain: 0.1, release: 0.15 },
};

const ANALOG_FILTER: SynthSettings = {
  filter: 'ladder',
  cutoff: 0x20,
  resonance: 0x18,
  filterEnv: 0x18,
  cutoffEnv: { attack: 0, decay: 0.35, sustain: 0.15, release: 0.2 },
};

/**
 * A new instrument of `kind`. When `from` is given, its name, envelope and
 * synth settings carry over, so switching kind keeps what still applies.
 */
export function createInstrument<K extends SynthKind>(kind: K, name: string, from?: Instrument | null): Extract<Instrument, { kind: K }> {
  return makeInstrument(kind, name, from) as Extract<Instrument, { kind: K }>;
}

function makeInstrument(kind: SynthKind, name: string, from?: Instrument | null): SynthInstrument {
  const env = isSynth(from) ? { ...from.env } : { ...DEFAULT_ENVELOPE };
  const common: Record<string, unknown> = {};
  // A plugin instrument has some of these (volume, the sends), a kit none.
  if (from && from.kind !== 'kit') {
    const old = from as unknown as Record<string, unknown>;
    for (const key of COMMON_SETTINGS) {
      if (old[key] !== undefined) common[key] = old[key];
    }
  }
  switch (kind) {
    case 'pulse':
      return { kind, name, env, width: 0.5, sweep: 0, ...(common as SynthSettings) };
    case 'wave':
      return { kind, name, env, table: [...WAVE_PRESETS[0]!.table], ...(common as SynthSettings) };
    case 'noise':
      return { kind, name, env, short: false, ...(common as SynthSettings) };
    case 'fm':
      return { kind, name, env, ratio: 2, index: 2, modEnv: { attack: 0, decay: 0.3, sustain: 0.25, release: 0.2 }, ...(common as SynthSettings) };
    case 'analog': {
      // The filter is half of this sound, so it comes with one unless the old instrument had its own.
      const filter = isSynth(from) && from.filter !== undefined ? {} : structuredClone(ANALOG_FILTER);
      return {
        kind,
        name,
        env,
        osc: analogOscs(),
        noise: 0,
        glide: 0,
        lfo: false,
        lfoRate: DEFAULT_LFO_RATE,
        lfoPitch: 0,
        lfoCutoff: 0,
        ...filter,
        ...(common as SynthSettings),
      };
    }
    case 'super': {
      // A bass that works at once: a low-pass filter that opens on each note
      // and closes over a quarter of a second, unless the old instrument
      // had a filter of its own.
      const filter = isSynth(from) && from.filter !== undefined ? {} : structuredClone(SUPER_FILTER);
      return {
        kind,
        name,
        env,
        shape: SAW_SHAPE,
        unison: 3,
        spread: 0x10,
        sub: 0x20,
        ...filter,
        ...(common as SynthSettings),
      };
    }
    case 'sample':
      return {
        kind,
        name,
        env: isSynth(from) ? env : { attack: 0, decay: 0, sustain: 1, release: 0.05 },
        sample: -1,
        rootNote: 60,
        ...(common as SynthSettings),
      };
  }
}

/** The settings each effect tab turns off, and what its amount is. */
const FX_AMOUNTS: Record<FxName, ('drive' | 'crush' | 'decimate' | 'chorus' | 'delay' | 'reverb')[]> = {
  drive: ['drive'],
  crush: ['crush', 'decimate'],
  chorus: ['chorus'],
  delay: ['delay'],
  reverb: ['reverb'],
};

/** Where an effect starts when it is switched on with its amount at zero. */
export const FX_START: Record<FxName, Partial<SynthSettings>> = {
  drive: { drive: 0x10 },
  crush: { crush: 8 },
  chorus: { chorus: 0x20 },
  delay: { delay: 0x18 },
  reverb: { reverb: 0x18 },
};

/** Whether an effect tab is switched off, whatever its amount. */
export function fxSwitchedOff(s: SynthSettings, fx: FxName): boolean {
  return s.fxOff?.includes(fx) ?? false;
}

/** Whether an effect is heard: switched on, with an amount above zero. */
export function fxOn(s: SynthSettings, fx: FxName): boolean {
  return !fxSwitchedOff(s, fx) && FX_AMOUNTS[fx].some((key) => (s[key] ?? 0) > 0);
}

/**
 * The settings as the engine should hear them: each effect that is
 * switched off has its amount at zero. Returns `s` itself when none are
 * off, so the common case costs nothing.
 */
export function audibleSettings<S extends SynthSettings>(s: S): S {
  if (!s.fxOff?.length) return s;
  const out = { ...s };
  for (const fx of s.fxOff) for (const key of FX_AMOUNTS[fx]) delete out[key];
  return out;
}

/**
 * Enter on an effect tab: switches a heard effect off, and anything else
 * on, starting from FX_START when its amount is zero.
 */
export function toggleFx<S extends SynthSettings>(s: S, fx: FxName): S {
  const rest = (s.fxOff ?? []).filter((f) => f !== fx);
  const out: S = { ...s };
  delete out.fxOff;
  if (fxOn(s, fx)) {
    out.fxOff = [...rest, fx];
    return out;
  }
  if (rest.length) out.fxOff = rest;
  return FX_AMOUNTS[fx].some((key) => (s[key] ?? 0) > 0) ? out : { ...out, ...FX_START[fx] };
}

/** How many patterns play the instrument in `slot`. */
export function patternsUsing(song: Song, slot: number): number {
  return song.patterns.filter((p) => p.rows.some((row) => row.some((cell) => cell.inst === slot))).length;
}

/** The first empty slot at or after `from`, wrapping around, or null if all 256 are used. */
export function firstFreeSlot(song: Song, from = 0): number | null {
  const n = song.instruments.length;
  for (let i = 0; i < n; i++) {
    const slot = (from + i) % n;
    if (!song.instruments[slot]) return slot;
  }
  return null;
}

/** Describes what is wrong with an instrument from a song file, or returns null if it is fine. */
export function instrumentProblem(inst: unknown, sampleCount: number): string | null {
  if (inst === null) return null;
  if (typeof inst !== 'object' || Array.isArray(inst)) return 'must be an object or null';
  const i = inst as Record<string, unknown>;
  if (typeof i.name !== 'string') return 'name must be a string';
  if (!(INSTRUMENT_KINDS as readonly unknown[]).includes(i.kind) && i.kind !== 'plugin') return `kind must be one of ${INSTRUMENT_KINDS.join(', ')}, plugin`;
  if (i.kind === 'kit') {
    const kit = i.kit as Record<string, unknown> | undefined;
    if (typeof kit?.id !== 'string' || !Number.isInteger(kit.version)) return 'kit must have an id and a version';
    if (!Array.isArray(i.tweaks) || i.tweaks.length !== KIT_DRUMS) return `tweaks must have ${KIT_DRUMS} entries`;
    for (const [d, tweak] of i.tweaks.entries()) {
      const problem = tweakProblem(tweak);
      if (problem) return `tweaks[${d}] ${problem}`;
    }
    return null;
  }
  if (i.kind === 'plugin') {
    if (typeof i.plugin !== 'string' || !i.plugin) return 'plugin must be the name of the plugin package';
    if (typeof i.instrument !== 'string' || !i.instrument) return "instrument must name one of the plugin's instruments";
    const params = i.params;
    if (typeof params !== 'object' || params === null || Array.isArray(params)) return 'params must be an object';
    for (const [key, v] of Object.entries(params)) {
      if (typeof v !== 'string' && !(typeof v === 'number' && Number.isFinite(v))) return `params.${key} must be a number or text`;
    }
    if (i.state !== undefined && typeof i.state !== 'string') return 'state must be text';
  } else {
    const env = envelopeProblem(i.env);
    if (env) return `env ${env}`;
  }
  const range = (key: string, min: number, max: number, integer = true) => {
    const v = i[key];
    if (v === undefined && [...COMMON_SETTINGS, 'loop'].includes(key as (typeof COMMON_SETTINGS)[number])) return null;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max || (integer && !Number.isInteger(v))) {
      return `${key} must be ${integer ? 'a whole number' : 'a number'} from ${min} to ${max}`;
    }
    return null;
  };
  const common =
    range('volume', 0, 0x40) ??
    range('transpose', -MAX_TRANSPOSE, MAX_TRANSPOSE) ??
    range('detune', -MAX_DETUNE, MAX_DETUNE) ??
    range('vibrato', 0, MAX_VIBRATO) ??
    range('drive', 0, MAX_DRIVE) ??
    range('driveTone', 0, MAX_TONE) ??
    range('cutoff', 0, MAX_CUTOFF) ??
    range('resonance', 0, MAX_RESONANCE) ??
    range('filterEnv', -MAX_FILTER_ENV, MAX_FILTER_ENV) ??
    range('crush', 0, MAX_CRUSH) ??
    range('decimate', 0, MAX_DECIMATE) ??
    range('crushMix', 0, MAX_CRUSH_MIX) ??
    range('chorus', 0, MAX_CHORUS) ??
    range('chorusRate', 1, MAX_CHORUS_RATE) ??
    range('chorusDepth', 0, MAX_CHORUS_DEPTH) ??
    range('delay', 0, MAX_DELAY) ??
    range('delayRows', 1, MAX_DELAY_ROWS) ??
    range('feedback', 0, MAX_FEEDBACK) ??
    range('reverb', 0, MAX_REVERB) ??
    range('reverbTone', 0, MAX_TONE);
  if (common) return common;
  if (i.pingPong !== undefined && typeof i.pingPong !== 'boolean') return 'pingPong must be true or false';
  const off = i.fxOff;
  if (off !== undefined && (!Array.isArray(off) || off.some((f, k) => !(FX_NAMES as readonly unknown[]).includes(f) || off.indexOf(f) !== k))) {
    return `fxOff must list each of ${FX_NAMES.join(', ')} at most once`;
  }
  if (i.filter !== undefined && !(FILTER_TYPES as readonly unknown[]).includes(i.filter)) return `filter must be one of ${FILTER_TYPES.join(', ')}`;
  if (i.cutoffEnv !== undefined) {
    const cutoffEnv = envelopeProblem(i.cutoffEnv);
    if (cutoffEnv) return `cutoffEnv ${cutoffEnv}`;
  }
  switch (i.kind) {
    case 'plugin':
      return null;
    case 'pulse':
      return range('width', 0, 1, false) ?? range('sweep', -1000, 1000, false);
    case 'wave': {
      const t = i.table;
      if (!Array.isArray(t) || t.length !== WAVE_STEPS || t.some((v) => !Number.isInteger(v) || v < 0 || v > WAVE_MAX)) {
        return `table must be ${WAVE_STEPS} whole numbers from 0 to ${WAVE_MAX}`;
      }
      return null;
    }
    case 'noise':
      return typeof i.short === 'boolean' ? null : 'short must be true or false';
    case 'fm': {
      const mod = envelopeProblem(i.modEnv);
      return range('ratio', 0.125, 32, false) ?? range('index', 0, 32, false) ?? (mod ? `modEnv ${mod}` : null);
    }
    case 'analog': {
      if (!Array.isArray(i.osc) || i.osc.length !== ANALOG_OSCS) return `osc must have ${ANALOG_OSCS} oscillators`;
      for (const [n, osc] of i.osc.entries()) {
        const problem = oscProblem(osc);
        if (problem) return `osc[${n}] ${problem}`;
      }
      if (typeof i.lfo !== 'boolean') return 'lfo must be true or false';
      return range('noise', 0, MAX_NOISE) ?? range('glide', 0, MAX_GLIDE) ?? range('lfoRate', 0, MAX_LFO_RATE) ?? range('lfoPitch', 0, MAX_LFO_PITCH) ?? range('lfoCutoff', 0, MAX_LFO_CUTOFF);
    }
    case 'super':
      return range('shape', 0, MAX_SHAPE) ?? range('unison', 1, MAX_UNISON) ?? range('spread', 0, MAX_SPREAD) ?? range('sub', 0, MAX_SUB);
    case 'sample': {
      const problem = range('sample', -1, sampleCount - 1) ?? range('rootNote', 0, 127);
      if (problem) return problem;
      const loop = i.loop;
      if (loop !== undefined && (!Array.isArray(loop) || loop.length !== 2 || !loop.every((v) => Number.isInteger(v) && v >= 0) || loop[0] >= loop[1])) {
        return 'loop must be [start, end] with start before end';
      }
      return null;
    }
  }
  return null;
}

function oscProblem(osc: unknown): string | null {
  if (typeof osc !== 'object' || osc === null) return 'must be an object';
  const o = osc as Record<string, unknown>;
  const whole = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
  if (!(ANALOG_WAVES as readonly unknown[]).includes(o.wave)) return `wave must be one of ${ANALOG_WAVES.join(', ')}`;
  if (!whole(o.pitch, -MAX_OSC_PITCH, MAX_OSC_PITCH)) return `pitch must be a whole number from -${MAX_OSC_PITCH} to ${MAX_OSC_PITCH}`;
  if (!whole(o.fine, -MAX_OSC_FINE, MAX_OSC_FINE)) return `fine must be a whole number from -${MAX_OSC_FINE} to ${MAX_OSC_FINE}`;
  if (!whole(o.level, 0, MAX_OSC_LEVEL)) return `level must be a whole number from 0 to ${MAX_OSC_LEVEL}`;
  return null;
}

function tweakProblem(tweak: unknown): string | null {
  if (tweak === null) return null;
  if (typeof tweak !== 'object') return 'must be an object or null';
  const t = tweak as Record<string, unknown>;
  const whole = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
  if (!whole(t.pitch, -MAX_DRUM_PITCH, MAX_DRUM_PITCH)) return `pitch must be a whole number from -${MAX_DRUM_PITCH} to ${MAX_DRUM_PITCH}`;
  if (!whole(t.volume, 0, 0x40)) return 'volume must be a whole number from 0 to 64';
  if (!whole(t.pan, -64, 63)) return 'pan must be a whole number from -64 to 63';
  if (t.choke !== null && !whole(t.choke, 1, MAX_CHOKE_GROUP)) return `choke must be null or 1 to ${MAX_CHOKE_GROUP}`;
  return null;
}

function envelopeProblem(env: unknown): string | null {
  if (typeof env !== 'object' || env === null) return 'must be an object';
  const e = env as Record<string, unknown>;
  for (const key of ['attack', 'decay', 'release']) {
    const v = e[key];
    if (typeof v !== 'number' || !(v >= 0) || v > 60) return `${key} must be 0 to 60 seconds`;
  }
  if (typeof e.sustain !== 'number' || !(e.sustain >= 0) || e.sustain > 1) return 'sustain must be from 0 to 1';
  return null;
}
