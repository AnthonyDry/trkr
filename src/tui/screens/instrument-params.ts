// The controls on the Instruments screen for each kind of instrument, and
// how their on-screen values map to the song's units.

import {
  ANALOG_WAVES,
  DEFAULT_CUTOFF,
  DEFAULT_DELAY_ROWS,
  DEFAULT_FEEDBACK,
  DEFAULT_RESONANCE,
  FILTER_TYPES,
  MAX_CHORUS,
  MAX_CHORUS_DEPTH,
  MAX_CHORUS_RATE,
  DEFAULT_CHORUS_DEPTH,
  DEFAULT_CHORUS_RATE,
  MAX_CRUSH,
  MAX_CRUSH_MIX,
  MAX_CUTOFF,
  MAX_DECIMATE,
  MAX_DELAY,
  MAX_DELAY_ROWS,
  MAX_DETUNE,
  MAX_DRIVE,
  MAX_FEEDBACK,
  MAX_FILTER_ENV,
  MAX_GLIDE,
  MAX_LFO_CUTOFF,
  MAX_LFO_PITCH,
  MAX_LFO_RATE,
  MAX_NOISE,
  MAX_OSC_FINE,
  MAX_OSC_LEVEL,
  MAX_OSC_PITCH,
  MAX_RESONANCE,
  MAX_REVERB,
  MAX_SHAPE,
  MAX_SPREAD,
  MAX_SUB,
  MAX_TONE,
  MAX_TRANSPOSE,
  MAX_UNISON,
  MAX_VIBRATO,
  WAVE_PRESETS,
} from '../../core/instruments';
import { noteName } from '../../core/notes';
import type { ToolParam } from '../../plugins/api';
import { FX_NAMES, MAX_VOLUME, type AnalogInstrument, type AnalogOsc, type Envelope, type FxName, type Instrument, type SynthInstrument } from '../../core/song';

export interface Control {
  id: string;
  label: string;
  /** What the value column shows. Sliders show 3 characters; others up to 16. */
  value(inst: Instrument): string;
  /** 0–1 for a slider's bar; absent for controls without one. */
  fraction?(inst: Instrument): number;
  /** The instrument after one step left or right, or null if nothing changes. */
  adjust?(inst: Instrument, dir: -1 | 1, fine: boolean): Instrument | null;
}

/** The sweep slider's unit, in semitones per second. */
export const SWEEP_UNIT = 15;
export const MAX_SWEEP_STEPS = 12;
/** Envelope times: a value of 40 is this many seconds; smaller values fall off with the square. */
export const MAX_ENV_SECONDS = 4;
export const FM_RATIOS = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16];
const INDEX_UNIT = 8; // FM index = value / 8, so 40 is an index of 8

export function hex2(n: number): string {
  return Math.round(n).toString(16).toUpperCase().padStart(2, '0');
}

function signed(n: number, toText: (n: number) => string = (v) => String(v).padStart(2, '0')): string {
  return `${n < 0 ? '-' : '+'}${toText(Math.abs(n))}`;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/** A numeric slider over whole steps from `min` to `max`. */
function slider(
  id: string,
  label: string,
  o: {
    get: (inst: Instrument) => number;
    set: (inst: Instrument, v: number) => Instrument;
    min: number;
    max: number;
    format: (v: number) => string;
    coarse?: number;
  },
): Control {
  return {
    id,
    label,
    value: (inst) => o.format(o.get(inst)),
    fraction: (inst) => (o.get(inst) - o.min) / (o.max - o.min),
    adjust(inst, dir, fine) {
      const step = fine ? 1 : (o.coarse ?? 1);
      const now = o.get(inst);
      const next = clamp(now + dir * step, o.min, o.max);
      return next === now ? null : o.set(inst, next);
    },
  };
}

type Synth = SynthInstrument;
// Controls are only offered for kinds that have their setting; the shared
// ones (volume, transpose, the sends) apply to plugin instruments too.
const synth = (inst: Instrument) => inst as Synth;

const volume = slider('volume', 'VOLUME', {
  get: (i) => synth(i).volume ?? MAX_VOLUME,
  set: (i, v) => ({ ...synth(i), volume: v }),
  min: 0,
  max: MAX_VOLUME,
  coarse: 4,
  format: hex2,
});
const transpose = slider('transpose', 'TRANSPOSE', {
  get: (i) => synth(i).transpose ?? 0,
  set: (i, v) => ({ ...synth(i), transpose: v }),
  min: -MAX_TRANSPOSE,
  max: MAX_TRANSPOSE,
  format: (v) => signed(v),
});
const detune = slider('detune', 'DETUNE', {
  get: (i) => synth(i).detune ?? 0,
  set: (i, v) => ({ ...synth(i), detune: v }),
  min: -MAX_DETUNE,
  max: MAX_DETUNE,
  coarse: 5,
  format: (v) => (v === 0 ? '00' : signed(v)),
});
const vibrato = slider('vibrato', 'VIBRATO', {
  get: (i) => synth(i).vibrato ?? 0,
  set: (i, v) => ({ ...synth(i), vibrato: v }),
  min: 0,
  max: MAX_VIBRATO,
  format: hex2,
});

const width = slider('width', 'WIDTH', {
  get: (i) => clamp(Math.round((i.kind === 'pulse' ? i.width : 0.5) * 64), 1, 63),
  set: (i, v) => ({ ...(i as Extract<Instrument, { kind: 'pulse' }>), width: v / 64 }),
  min: 1,
  max: 63,
  coarse: 4,
  format: hex2,
});
const sweep = slider('sweep', 'SWEEP', {
  get: (i) => clamp(Math.round((i.kind === 'pulse' ? i.sweep : 0) / SWEEP_UNIT), -MAX_SWEEP_STEPS, MAX_SWEEP_STEPS),
  set: (i, v) => ({ ...(i as Extract<Instrument, { kind: 'pulse' }>), sweep: v * SWEEP_UNIT }),
  min: -MAX_SWEEP_STEPS,
  max: MAX_SWEEP_STEPS,
  format: (v) => signed(v, hex2),
});

function presetIndex(table: number[]): number {
  return WAVE_PRESETS.findIndex((p) => p.table.every((v, i) => v === table[i]));
}
const shape: Control = {
  id: 'shape',
  label: 'SHAPE',
  value: (i) => (i.kind === 'wave' ? WAVE_PRESETS[presetIndex(i.table)]?.name ?? 'custom' : ''),
  adjust(i, dir) {
    if (i.kind !== 'wave') return null;
    const at = presetIndex(i.table);
    const next = at < 0 ? (dir > 0 ? 0 : WAVE_PRESETS.length - 1) : (at + dir + WAVE_PRESETS.length) % WAVE_PRESETS.length;
    return { ...i, table: [...WAVE_PRESETS[next]!.table] };
  },
};
const BLOCKS = '▁▂▃▄▅▆▇█';
/** Edited step by step in the graph area; its row shows a small picture of the table. */
const table: Control = {
  id: 'table',
  label: 'TABLE',
  value: (i) => (i.kind === 'wave' ? i.table.filter((_, k) => k % 2 === 0).map((v) => BLOCKS[Math.min(7, Math.floor(v / 2))]).join('') : ''),
};
const mode: Control = {
  id: 'mode',
  label: 'MODE',
  value: (i) => (i.kind === 'noise' ? (i.short ? 'short (metal)' : 'long (hiss)') : ''),
  adjust: (i) => (i.kind === 'noise' ? { ...i, short: !i.short } : null),
};
const ratio = slider('ratio', 'RATIO', {
  get: (i) => {
    const r = i.kind === 'fm' ? i.ratio : 1;
    let best = 0;
    FM_RATIOS.forEach((v, k) => (Math.abs(v - r) < Math.abs(FM_RATIOS[best]! - r) ? (best = k) : 0));
    return best;
  },
  set: (i, k) => ({ ...(i as Extract<Instrument, { kind: 'fm' }>), ratio: FM_RATIOS[k]! }),
  min: 0,
  max: FM_RATIOS.length - 1,
  format: (k) => {
    const r = FM_RATIOS[k]!;
    return (r < 1 ? String(r).slice(1) : String(r)).padStart(3);
  },
});
const index = slider('index', 'INDEX', {
  get: (i) => clamp(Math.round((i.kind === 'fm' ? i.index : 0) * INDEX_UNIT), 0, MAX_VOLUME),
  set: (i, v) => ({ ...(i as Extract<Instrument, { kind: 'fm' }>), index: v / INDEX_UNIT }),
  min: 0,
  max: MAX_VOLUME,
  coarse: 4,
  format: hex2,
});
type Super = Extract<Instrument, { kind: 'super' }>;
const superSynth = (inst: Instrument) => inst as Super;
/** Names for the SHAPE values that land exactly on a waveform. */
const SHAPE_NAMES: Record<number, string> = { 0x00: 'sin', 0x10: 'tri', 0x20: 'saw', 0x30: 'sqr', 0x40: 'pls' };
const superShape = slider('morph', 'SHAPE', {
  get: (i) => (i.kind === 'super' ? i.shape : 0),
  set: (i, v) => ({ ...superSynth(i), shape: v }),
  min: 0,
  max: MAX_SHAPE,
  coarse: 4,
  format: (v) => SHAPE_NAMES[v] ?? hex2(v),
});
const unison = slider('unison', 'UNISON', {
  get: (i) => (i.kind === 'super' ? i.unison : 1),
  set: (i, v) => ({ ...superSynth(i), unison: v }),
  min: 1,
  max: MAX_UNISON,
  format: hex2,
});
const spread = slider('spread', 'SPREAD', {
  get: (i) => (i.kind === 'super' ? i.spread : 0),
  set: (i, v) => ({ ...superSynth(i), spread: v }),
  min: 0,
  max: MAX_SPREAD,
  coarse: 4,
  format: hex2,
});
const sub = slider('sub', 'SUB', {
  get: (i) => (i.kind === 'super' ? i.sub : 0),
  set: (i, v) => ({ ...superSynth(i), sub: v }),
  min: 0,
  max: MAX_SUB,
  coarse: 4,
  format: hex2,
});

/** Activated with Enter, which asks for a WAV file. */
export const sampleFile: Control = {
  id: 'sample',
  label: 'SAMPLE',
  value: () => '',
};
const root = slider('root', 'ROOT', {
  get: (i) => (i.kind === 'sample' ? i.rootNote : 60),
  set: (i, v) => ({ ...(i as Extract<Instrument, { kind: 'sample' }>), rootNote: v }),
  min: 0,
  max: 127,
  coarse: 12,
  format: noteName,
});
const loop: Control = {
  id: 'loop',
  label: 'LOOP',
  value: (i) => (i.kind === 'sample' && i.loop ? 'on' : 'off'),
  adjust: (i) => {
    if (i.kind !== 'sample') return null;
    if (i.loop) {
      const rest = { ...i };
      delete rest.loop;
      return rest;
    }
    return null; // turning it on needs the sample's length; the screen does that
  },
};

// --- Analog --------------------------------------------------------------------

const analog = (inst: Instrument) => inst as AnalogInstrument;

const glide = slider('glide', 'GLIDE', {
  get: (i) => (i.kind === 'analog' ? i.glide : 0),
  set: (i, v) => ({ ...analog(i), glide: v }),
  min: 0,
  max: MAX_GLIDE,
  coarse: 4,
  format: hex2,
});
const noise = slider('noise', 'NOISE', {
  get: (i) => (i.kind === 'analog' ? i.noise : 0),
  set: (i, v) => ({ ...analog(i), noise: v }),
  min: 0,
  max: MAX_NOISE,
  coarse: 4,
  format: hex2,
});

/** A control for one setting of oscillator `n` (0–2). */
function oscSlider(n: number, key: 'pitch' | 'fine' | 'level', label: string, min: number, max: number, coarse: number, format: (v: number) => string): Control {
  return slider(`osc${n + 1}.${key}`, label, {
    get: (i) => (i.kind === 'analog' ? i.osc[n]![key] : 0),
    set: (i, v) => withOsc(analog(i), n, { [key]: v }),
    min,
    max,
    coarse,
    format,
  });
}

function withOsc(inst: AnalogInstrument, n: number, change: Partial<AnalogOsc>): AnalogInstrument {
  const osc = inst.osc.map((o, k) => (k === n ? { ...o, ...change } : { ...o })) as AnalogInstrument['osc'];
  return { ...inst, osc };
}

function oscWave(n: number): Control {
  return {
    id: `osc${n + 1}.wave`,
    label: 'WAVE',
    value: (i) => (i.kind === 'analog' ? i.osc[n]!.wave : ''),
    adjust(i, dir) {
      if (i.kind !== 'analog') return null;
      const at = ANALOG_WAVES.indexOf(i.osc[n]!.wave);
      return withOsc(i, n, { wave: ANALOG_WAVES[(at + dir + ANALOG_WAVES.length) % ANALOG_WAVES.length]! });
    },
  };
}

const OSC_CONTROLS = [0, 1, 2].map((n) => [
  oscWave(n),
  oscSlider(n, 'pitch', 'PITCH', -MAX_OSC_PITCH, MAX_OSC_PITCH, 12, (v) => signed(v)),
  oscSlider(n, 'fine', 'FINE', -MAX_OSC_FINE, MAX_OSC_FINE, 5, (v) => (v === 0 ? '00' : signed(v))),
  oscSlider(n, 'level', 'LEVEL', 0, MAX_OSC_LEVEL, 4, hex2),
]);

const lfo: Control = {
  id: 'lfo',
  label: 'LFO',
  value: (i) => (i.kind === 'analog' && i.lfo ? 'osc 3' : 'off'),
  adjust: (i) => (i.kind === 'analog' ? { ...i, lfo: !i.lfo } : null),
};
const lfoRate = slider('lfoRate', 'RATE', {
  get: (i) => (i.kind === 'analog' ? i.lfoRate : 0),
  set: (i, v) => ({ ...analog(i), lfoRate: v }),
  min: 0,
  max: MAX_LFO_RATE,
  coarse: 4,
  format: hex2,
});
const lfoPitch = slider('lfoPitch', 'PITCH', {
  get: (i) => (i.kind === 'analog' ? i.lfoPitch : 0),
  set: (i, v) => ({ ...analog(i), lfoPitch: v }),
  min: 0,
  max: MAX_LFO_PITCH,
  coarse: 4,
  format: hex2,
});
const lfoCutoff = slider('lfoCutoff', 'CUTOFF', {
  get: (i) => (i.kind === 'analog' ? i.lfoCutoff : 0),
  set: (i, v) => ({ ...analog(i), lfoCutoff: v }),
  min: 0,
  max: MAX_LFO_CUTOFF,
  coarse: 4,
  format: hex2,
});

export interface OscRow {
  label: string;
  /** The wave (or the LFO switch) first, then three numbers. */
  controls: Control[];
  /** Settings on this row that do nothing now (oscillator 3's pitch, fine and level while it is the LFO). */
  idle: boolean;
}

/**
 * The OSCILLATORS section of an analog instrument: a row per oscillator,
 * then the LFO, which takes oscillator 3 (its wave is the LFO's shape).
 */
export function oscRowsFor(inst: Instrument): OscRow[] {
  if (inst.kind !== 'analog') return [];
  return [
    ...OSC_CONTROLS.map((controls, n) => ({ label: `OSC ${n + 1}`, controls, idle: n === 2 && inst.lfo })),
    { label: 'LFO', controls: [lfo, lfoRate, lfoPitch, lfoCutoff], idle: !inst.lfo },
  ];
}

// --- Effects -----------------------------------------------------------------

const drive = slider('drive', 'DRIVE', {
  get: (i) => synth(i).drive ?? 0,
  set: (i, v) => ({ ...synth(i), drive: v }),
  min: 0,
  max: MAX_DRIVE,
  coarse: 4,
  format: hex2,
});
const driveTone = slider('driveTone', 'TONE', {
  get: (i) => synth(i).driveTone ?? MAX_TONE,
  set: (i, v) => ({ ...synth(i), driveTone: v }),
  min: 0,
  max: MAX_TONE,
  coarse: 4,
  format: hex2,
});
const FILTER_NAMES = { lowpass: 'low-pass', highpass: 'high-pass', bandpass: 'band-pass', ladder: 'ladder 24dB' } as const;
/** Off, then each filter type in turn. */
const filterType: Control = {
  id: 'filter',
  label: 'TYPE',
  value: (i) => {
    const type = synth(i).filter;
    return type ? FILTER_NAMES[type] : 'off';
  },
  adjust(i, dir) {
    const options = [undefined, ...FILTER_TYPES];
    const at = options.indexOf(synth(i).filter);
    const next = options[(at + dir + options.length) % options.length];
    const rest = { ...synth(i) };
    delete rest.filter;
    return next ? { ...rest, filter: next } : rest;
  },
};
const cutoff = slider('cutoff', 'CUTOFF', {
  get: (i) => synth(i).cutoff ?? DEFAULT_CUTOFF,
  set: (i, v) => ({ ...synth(i), cutoff: v }),
  min: 0,
  max: MAX_CUTOFF,
  coarse: 4,
  format: hex2,
});
const resonance = slider('resonance', 'RESONANCE', {
  get: (i) => synth(i).resonance ?? DEFAULT_RESONANCE,
  set: (i, v) => ({ ...synth(i), resonance: v }),
  min: 0,
  max: MAX_RESONANCE,
  coarse: 4,
  format: hex2,
});
const filterEnv = slider('filterEnv', 'FILT ENV', {
  get: (i) => synth(i).filterEnv ?? 0,
  set: (i, v) => ({ ...synth(i), filterEnv: v }),
  min: -MAX_FILTER_ENV,
  max: MAX_FILTER_ENV,
  coarse: 4,
  format: (v) => (v === 0 ? '00' : signed(v, hex2)),
});
const crush = slider('crush', 'BITCRUSH', {
  get: (i) => synth(i).crush ?? 0,
  set: (i, v) => ({ ...synth(i), crush: v }),
  min: 0,
  max: MAX_CRUSH,
  format: hex2,
});
const decimate = slider('decimate', 'DECIMATE', {
  get: (i) => synth(i).decimate ?? 0,
  set: (i, v) => ({ ...synth(i), decimate: v }),
  min: 0,
  max: MAX_DECIMATE,
  format: hex2,
});
const crushMix = slider('crushMix', 'MIX', {
  get: (i) => synth(i).crushMix ?? MAX_CRUSH_MIX,
  set: (i, v) => ({ ...synth(i), crushMix: v }),
  min: 0,
  max: MAX_CRUSH_MIX,
  coarse: 4,
  format: hex2,
});

const chorus = slider('chorus', 'CHORUS', {
  get: (i) => synth(i).chorus ?? 0,
  set: (i, v) => ({ ...synth(i), chorus: v }),
  min: 0,
  max: MAX_CHORUS,
  coarse: 4,
  format: hex2,
});
const chorusRate = slider('chorusRate', 'RATE', {
  get: (i) => synth(i).chorusRate ?? DEFAULT_CHORUS_RATE,
  set: (i, v) => ({ ...synth(i), chorusRate: v }),
  min: 1,
  max: MAX_CHORUS_RATE,
  coarse: 4,
  format: hex2,
});
const chorusDepth = slider('chorusDepth', 'DEPTH', {
  get: (i) => synth(i).chorusDepth ?? DEFAULT_CHORUS_DEPTH,
  set: (i, v) => ({ ...synth(i), chorusDepth: v }),
  min: 0,
  max: MAX_CHORUS_DEPTH,
  coarse: 4,
  format: hex2,
});
const delay = slider('delay', 'DELAY', {
  get: (i) => synth(i).delay ?? 0,
  set: (i, v) => ({ ...synth(i), delay: v }),
  min: 0,
  max: MAX_DELAY,
  coarse: 4,
  format: hex2,
});
const delayRows = slider('delayRows', 'DLY ROWS', {
  get: (i) => synth(i).delayRows ?? DEFAULT_DELAY_ROWS,
  set: (i, v) => ({ ...synth(i), delayRows: v }),
  min: 1,
  max: MAX_DELAY_ROWS,
  coarse: 4,
  format: hex2,
});
const feedback = slider('feedback', 'FEEDBACK', {
  get: (i) => synth(i).feedback ?? DEFAULT_FEEDBACK,
  set: (i, v) => ({ ...synth(i), feedback: v }),
  min: 0,
  max: MAX_FEEDBACK,
  coarse: 4,
  format: hex2,
});
/** Echoes bounce from side to side when on. */
const pingPong: Control = {
  id: 'pingPong',
  label: 'PING-PONG',
  value: (i) => (synth(i).pingPong ? 'on' : 'off'),
  adjust(i) {
    const rest = { ...synth(i) };
    delete rest.pingPong;
    return synth(i).pingPong ? rest : { ...rest, pingPong: true };
  },
};
const reverb = slider('reverb', 'REVERB', {
  get: (i) => synth(i).reverb ?? 0,
  set: (i, v) => ({ ...synth(i), reverb: v }),
  min: 0,
  max: MAX_REVERB,
  coarse: 4,
  format: hex2,
});
const reverbTone = slider('reverbTone', 'TONE', {
  get: (i) => synth(i).reverbTone ?? MAX_TONE,
  set: (i, v) => ({ ...synth(i), reverbTone: v }),
  min: 0,
  max: MAX_TONE,
  coarse: 4,
  format: hex2,
});

/**
 * The FILTER section, for every kind but kit: the filter type, cutoff and
 * resonance, and how far the envelope moves the cutoff.
 */
export function filterControlsFor(inst: Instrument): [Control | null, Control | null][] {
  if (inst.kind === 'kit' || inst.kind === 'plugin') return [];
  return [[filterType, cutoff], [resonance, filterEnv]];
}

/** One tab of the EFFECTS box: its chip, its controls and a line on what it does. */
export interface FxTab {
  label: string;
  /** Rows of [left, right], at most FX_CONTROL_ROWS of them. */
  pairs: [Control | null, Control | null][];
  about: string;
}

/** The EFFECTS box keeps this many rows of controls for every tab, so it never changes height. */
export const FX_CONTROL_ROWS = 2;

/**
 * The EFFECTS tabs, in the order the sound goes through them. Per note:
 * drive (before the filter), bitcrush and decimate (after the envelope).
 * Then, with tails that ring on after the note: chorus, delay with its
 * rows and feedback, and the reverb send.
 */
export const FX_TABS: Record<FxName, FxTab> = {
  drive: { label: 'DRIVE', pairs: [[drive, driveTone]], about: 'Soft clipping before the filter, for grit.' },
  crush: { label: 'CRUSH', pairs: [[crush, decimate], [crushMix, null]], about: 'Fewer bits, each sample held longer.' },
  chorus: { label: 'CHORUS', pairs: [[chorus, chorusRate], [chorusDepth, null]], about: 'A slowly swept copy on each side, for width.' },
  delay: { label: 'DELAY', pairs: [[delay, delayRows], [feedback, pingPong]], about: 'Echoes a number of rows apart, so on tempo.' },
  reverb: { label: 'REVERB', pairs: [[reverb, reverbTone]], about: 'Sends to the big room the whole song shares.' },
};

/** The effects a plugin instrument has: the ones with tails, which run after its sound. */
export const PLUGIN_FX: readonly FxName[] = ['chorus', 'delay', 'reverb'];

/** The controls of one EFFECTS tab: every tab for a synth, the tails for a plugin, none for a kit. */
export function fxControlsFor(inst: Instrument, tab: FxName): [Control | null, Control | null][] {
  if (inst.kind === 'kit' || (inst.kind === 'plugin' && !PLUGIN_FX.includes(tab))) return [];
  return FX_TABS[tab].pairs;
}

/** Every effect control, on whichever tab it is. */
export const ALL_FX_CONTROLS: Control[] = FX_NAMES.flatMap((fx) => FX_TABS[fx].pairs.flat().filter((c): c is Control => c !== null));

/** Every control of an instrument, in every section and on every EFFECTS tab. */
export function allControlsFor(inst: Instrument): Control[] {
  if (inst.kind === 'kit') return [];
  return [...controlsFor(inst).flat(), ...oscRowsFor(inst).flatMap((r) => r.controls), ...filterControlsFor(inst).flat(), ...ALL_FX_CONTROLS].filter(
    (c): c is Control => c !== null,
  );
}

/** The slider grid for an instrument: rows of [left, right]. */
export function controlsFor(inst: Instrument): [Control | null, Control | null][] {
  switch (inst.kind) {
    case 'pulse':
      return [[width, volume], [sweep, transpose], [vibrato, detune]];
    case 'wave':
      return [[shape, volume], [table, transpose], [vibrato, detune]];
    case 'noise':
      return [[mode, volume], [null, transpose], [vibrato, detune]];
    case 'fm':
      return [[ratio, volume], [index, transpose], [vibrato, detune]];
    case 'super':
      return [[superShape, volume], [unison, transpose], [spread, detune], [sub, vibrato]];
    case 'sample':
      return [[sampleFile, volume], [root, transpose], [loop, detune]];
    case 'analog':
      return [[glide, volume], [noise, transpose], [vibrato, detune]];
    case 'plugin':
      return [[null, volume], [null, transpose]];
    case 'kit':
      return [];
  }
}

// --- Plugin instruments ------------------------------------------------------

/** The control for one of a plugin instrument type's params: a slider for a number, a stepper for a choice. */
export function pluginParamControl(p: ToolParam): Control {
  const id = `param.${p.id}`;
  const label = p.name.toUpperCase().slice(0, 9);
  const params = (i: Instrument) => (i.kind === 'plugin' ? i.params : {});
  const set = (i: Instrument, v: number | string): Instrument | null => (i.kind === 'plugin' ? { ...i, params: { ...i.params, [p.id]: v } } : null);
  if (p.kind === 'number') {
    const get = (i: Instrument) => {
      const v = params(i)[p.id];
      return typeof v === 'number' ? clamp(v, p.min, p.max) : p.default;
    };
    return {
      id,
      label,
      value: (i) => String(get(i)),
      fraction: (i) => (p.max === p.min ? 1 : (get(i) - p.min) / (p.max - p.min)),
      adjust(i, dir, fine) {
        const now = get(i);
        const next = clamp(now + dir * (fine ? 1 : (p.bigStep ?? 4)), p.min, p.max);
        return next === now ? null : set(i, next);
      },
    };
  }
  const get = (i: Instrument) => {
    const v = params(i)[p.id];
    return typeof v === 'string' && p.options.includes(v) ? v : (p.default ?? p.options[0]!);
  };
  return {
    id,
    label,
    value: get,
    adjust(i, dir) {
      if (p.options.length < 2) return null;
      const at = p.options.indexOf(get(i));
      return set(i, p.options[(at + dir + p.options.length) % p.options.length]!);
    },
  };
}

/** A plugin instrument's SOUND grid: its params down the left, volume and transpose on the right. */
export function pluginControlsFor(params: readonly ToolParam[]): [Control | null, Control | null][] {
  const left = params.map(pluginParamControl);
  const right = [volume, transpose];
  return Array.from({ length: Math.max(left.length, right.length) }, (_, r) => [left[r] ?? null, right[r] ?? null]);
}

// --- Envelopes ---------------------------------------------------------------

export const ENV_STAGES = ['attack', 'decay', 'sustain', 'release'] as const;
export type EnvStage = (typeof ENV_STAGES)[number];

/** The 00–40 value shown for an envelope stage. */
export function envValue(env: Envelope, stage: EnvStage): number {
  if (stage === 'sustain') return clamp(Math.round(env.sustain * MAX_VOLUME), 0, MAX_VOLUME);
  return clamp(Math.round(Math.sqrt(env[stage] / MAX_ENV_SECONDS) * MAX_VOLUME), 0, MAX_VOLUME);
}

export function withEnvValue(env: Envelope, stage: EnvStage, v: number): Envelope {
  const value = stage === 'sustain' ? v / MAX_VOLUME : (v / MAX_VOLUME) ** 2 * MAX_ENV_SECONDS;
  return { ...env, [stage]: value };
}

const GRAPH_LEVELS = 48; // 6 rows of 8

/**
 * Column heights (0–48) of an envelope graph `width` columns wide, and where
 * each stage starts. Attack, decay and release take up to 14 columns each,
 * in proportion to their value; sustain fills the middle.
 */
export function envelopeShape(env: Envelope, width: number): { heights: number[]; marks: Record<'A' | 'D' | 'S' | 'R', number> } {
  const span = (stage: EnvStage) => Math.round((envValue(env, stage) / MAX_VOLUME) * 14);
  const a = span('attack');
  const d = span('decay');
  const r = span('release');
  const tail = 3;
  const s = Math.max(1, width - a - d - r - tail);
  const top = GRAPH_LEVELS;
  const sus = env.sustain * top;
  const heights: number[] = [];
  for (let x = 0; x < width; x++) {
    let h: number;
    if (x < a) h = ((x + 1) / a) * top;
    else if (x < a + d) h = top - ((x - a + 1) / d) * (top - sus);
    else if (x < a + d + s) h = sus;
    else if (x < a + d + s + r) h = sus * (1 - (x - a - d - s + 1) / r);
    else h = 0;
    heights.push(h);
  }
  const marks = { A: 0, D: a, S: a + d, R: a + d + s };
  // Keep the letters apart when stages are too short to show.
  if (marks.D <= marks.A) marks.D = marks.A + 1;
  if (marks.S <= marks.D) marks.S = marks.D + 1;
  if (marks.R <= marks.S) marks.R = marks.S + 1;
  return { heights, marks };
}

/** One text row of a filled graph, from the top (row 0) to the bottom (row rows-1). */
export function graphRow(heights: number[], row: number, rows: number): string {
  const base = (rows - 1 - row) * 8;
  return heights.map((h) => {
    const level = Math.round(Math.max(0, Math.min(8, h - base)));
    return level === 0 ? ' ' : BLOCKS[level - 1];
  }).join('');
}
