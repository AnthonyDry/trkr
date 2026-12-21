// The song format from the design doc. A song is one plain object that the
// UI edits and the engine reads; nothing in core/ knows about terminals or
// audio devices.

export const SONG_FORMAT_VERSION = 2;
export const TRACK_COUNT = 6;
/** Version 1 songs had 4 tracks; they open with empty tracks added. */
export const V1_TRACK_COUNT = 4;
export const INSTRUMENT_SLOTS = 256;
export const MAX_PATTERN_LENGTH = 256;
export const DEFAULT_PATTERN_LENGTH = 64;
export const MIN_BPM = 32;
export const MAX_BPM = 300;
export const MAX_VOLUME = 0x40;
export const MIN_PAN = -64;
export const MAX_PAN = 63;
export const NOTE_OFF = -1;

export interface Song {
  version: typeof SONG_FORMAT_VERSION;
  name: string;
  bpm: number; // 32–300
  rowsPerBeat: number; // 4 = each row is a 16th note
  ticksPerRow: number; // 6, the resolution effects run at
  tracks: TrackSettings[]; // always TRACK_COUNT (6)
  order: number[]; // pattern indices, top to bottom
  loop: [number, number] | null; // order range to loop, e.g. [2, 5]
  patterns: Pattern[];
  instruments: (Instrument | null)[]; // 256 slots, 00–FF
  samples: Sample[]; // only for sample instruments
}

export interface TrackSettings {
  name: string;
  volume: number; // 00–40
  pan: number; // -64..63
  mute: boolean;
  solo: boolean;
  // Sidechain ducking: the track gets quieter while another track sounds,
  // as with the pad pumping under the kick. Optional, so older files stay
  // valid; off when duckFrom is missing or duckDepth is 0.
  duckFrom?: number; // the track it listens to, 0–5 (shown as 1–6)
  duckDepth?: number; // 00–40: how far it dips at full key level; 40 is silence
  duckRelease?: number; // 1–10 (hex): rows it takes to come back up; default 4
}

export const MAX_DUCK_DEPTH = 0x40;
export const MAX_DUCK_RELEASE = 0x10;
export const DEFAULT_DUCK_RELEASE = 4;
/** The depth a track gets when it starts listening to one with none set yet. */
export const DEFAULT_DUCK_DEPTH = 0x20;

/** The track `track` ducks under, or null when it doesn't duck. */
export function duckSource(song: Song, track: number): number | null {
  const t = song.tracks[track];
  const from = t?.duckFrom;
  if (from === undefined || from === track || !song.tracks[from] || (t?.duckDepth ?? 0) <= 0) return null;
  return from;
}

export interface Pattern {
  name: string;
  length: number; // 1–256 rows
  rows: Cell[][]; // rows[row][track]
}

export interface Cell {
  note: number | null; // MIDI 0–127, NOTE_OFF = -1, null = empty
  inst: number | null; // 00–FF; null = keep the track's last instrument
  vol: number | null; // 00–40
  fx: Effect | null;
}

export interface Effect {
  cmd: string;
  arg: number;
} // e.g. { cmd: 'A', arg: 0x04 } = volume slide

export interface Envelope {
  attack: number; // seconds
  decay: number; // seconds
  sustain: number; // level, 0–1
  release: number; // seconds
}

/**
 * Settings every synth instrument (all kinds but kit) can have. They are
 * optional, so older song files stay valid; a missing one has its default.
 */
export interface SynthSettings {
  volume?: number; // 00–40, default 40
  transpose?: number; // semitones, -24..24, default 0
  detune?: number; // cents, -50..50, default 0
  vibrato?: number; // depth 0–F in eighths of a semitone, at 6 Hz; default 0
  // Effects, in the order they run: drive, filter, the volume envelope,
  // then bitcrush and decimate. All are off when missing.
  drive?: number; // 00–40: gain into a soft clipper, before the filter
  driveTone?: number; // 00–40: a low-pass after the clipper, 400 Hz at 00; default 40, open
  filter?: FilterType; // missing: no filter
  cutoff?: number; // 00–40: 20 Hz to 20 kHz, evenly in pitch; default 30
  resonance?: number; // 00–40; default 10
  filterEnv?: number; // -40..40: how far the envelope moves the cutoff, up to 8 octaves; default 0
  cutoffEnv?: Envelope; // the filter's own envelope; missing: the volume envelope moves the cutoff
  crush?: number; // 0–F: fewer bits as it rises, 15 bits at 1 down to 1 bit at F
  decimate?: number; // 0–F: holds each sample longer as it rises, up to 32 samples at F
  crushMix?: number; // 00–40: how much of the crushed sound against the clean one; default 40, all crushed
  // Effects with tails, which keep sounding after the note ends. They run on
  // everything the instrument plays, after the track's volume and pan:
  // chorus, then delay, then a send to the song's one reverb. Off when
  // missing or 0.
  chorus?: number; // 00–40: how much of the chorus is mixed in
  chorusRate?: number; // 01–40: sweep speed in tenths of a hertz; default 08, 0.8 Hz
  chorusDepth?: number; // 00–28: sweep depth, 4 ms at 10; default 10
  delay?: number; // 00–40: how loud the echoes are
  delayRows?: number; // 1–10 (hex): rows between echoes, at the song's tempo; default 3
  feedback?: number; // 00–40: how much of each echo comes back; default 20
  pingPong?: boolean; // echoes bounce left, right, left...; default false
  reverb?: number; // 00–40: how much goes to the reverb
  reverbTone?: number; // 00–40: a low-pass on what goes to the reverb, 400 Hz at 00; default 40, open
  // Effects switched off on the EFFECTS tabs. Their settings stay, so
  // switching one back on brings back the sound it had. Missing: none off.
  fxOff?: FxName[];
}

/** The tabs of the EFFECTS box; 'crush' is bitcrush and decimate together. */
export const FX_NAMES = ['drive', 'crush', 'chorus', 'delay', 'reverb'] as const;
export type FxName = (typeof FX_NAMES)[number];

// 'ladder' is a 4-pole (24 dB) low-pass in the style of classic analog
// mono synths, whose resonance can ring on its own at the top.
export type FilterType = 'lowpass' | 'highpass' | 'bandpass' | 'ladder';

export interface PulseInstrument extends SynthSettings {
  kind: 'pulse';
  name: string;
  env: Envelope;
  width: number; // duty cycle, 0–1; 0.5 is a square wave
  sweep: number; // pitch change in semitones per second; 0 = none
}

export interface WaveInstrument extends SynthSettings {
  kind: 'wave';
  name: string;
  env: Envelope;
  table: number[]; // 32 steps, 0–15, Game Boy style
}

export interface NoiseInstrument extends SynthSettings {
  kind: 'noise';
  name: string;
  env: Envelope;
  short: boolean; // LFSR noise, 7- or 15-bit
}

export interface FmInstrument extends SynthSettings {
  kind: 'fm';
  name: string;
  env: Envelope;
  ratio: number;
  index: number;
  modEnv: Envelope;
}

/** Oscillator shapes of the analog instrument, also the LFO's shape. */
export type AnalogWave = 'triangle' | 'shark' | 'saw' | 'ramp' | 'square' | 'wide' | 'narrow';

export interface AnalogOsc {
  wave: AnalogWave;
  pitch: number; // semitones from the note, -24..24
  fine: number; // cents, -50..50
  level: number; // 00–40 in the mix; 0 = off
}

/**
 * Three oscillators and noise mixed into the filter, in the style of a
 * classic analog mono synth. With `lfo` on, oscillator 3 stops sounding and
 * runs slowly instead, bending the pitch and moving the cutoff.
 */
export interface AnalogInstrument extends SynthSettings {
  kind: 'analog';
  name: string;
  env: Envelope;
  osc: [AnalogOsc, AnalogOsc, AnalogOsc];
  noise: number; // 00–40: white noise in the mix
  glide: number; // 00–40: how long a note takes to slide from the one before; 0 = no glide
  lfo: boolean; // oscillator 3 is an LFO
  lfoRate: number; // 00–40: 0.1 Hz to 20 Hz
  lfoPitch: number; // 00–40: how far the LFO bends the pitch, up to 12 semitones
  lfoCutoff: number; // 00–40: how far the LFO moves the cutoff, up to 4 octaves
}

/**
 * A subtractive synth for fat basses and leads: a stack of detuned
 * oscillators whose shape morphs from sine to saw to a thin pulse, a sine
 * an octave below, into the filter.
 */
export interface SuperInstrument extends SynthSettings {
  kind: 'super';
  name: string;
  env: Envelope;
  shape: number; // 00–40: sine 00, triangle 10, saw 20, square 30, thin pulse 40
  unison: number; // 1–7 oscillators in the stack
  spread: number; // 00–40: how far apart they are tuned, up to ±50 cents at the edges
  sub: number; // 00–40: level of the sine an octave below
}

export interface SampleInstrument extends SynthSettings {
  kind: 'sample';
  name: string;
  env: Envelope;
  sample: number; // index into song.samples; -1 = none loaded yet
  rootNote: number; // the note that plays the sample at its own speed
  loop?: [number, number]; // start and end frame of a loop
}

export interface KitInstrument {
  kind: 'kit';
  name: string;
  kit: KitRef;
  tweaks: (DrumTweak | null)[]; // 12 entries, C-1 to B-1
}

/** The settings trkr applies after a plugin's sound: level, pitch and the effects with tails. */
export type PluginSettings = Pick<
  SynthSettings,
  'volume' | 'transpose' | 'chorus' | 'chorusRate' | 'chorusDepth' | 'delay' | 'delayRows' | 'feedback' | 'pingPong' | 'reverb' | 'reverbTone' | 'fxOff'
>;

/**
 * An instrument a plugin plays (see src/plugins). The song keeps what is
 * needed to play it again: which plugin and which of its instrument types,
 * the type's settings, and any state the plugin saves. A song opened
 * without the plugin keeps all of it, and the instrument is silent.
 */
export interface PluginInstrument extends PluginSettings {
  kind: 'plugin';
  name: string;
  plugin: string; // npm package name, e.g. '@termtrkr/plugin-virtual'
  instrument: string; // the plugin's instrument type id
  params: Record<string, number | string>;
  state?: string; // opaque to trkr, e.g. base64
}

export type Instrument =
  | PulseInstrument
  | WaveInstrument
  | NoiseInstrument
  | FmInstrument
  | SuperInstrument
  | SampleInstrument
  | AnalogInstrument
  | KitInstrument
  | PluginInstrument;

/** The instruments trkr synthesizes itself: every kind but kit and plugin. */
export type SynthInstrument = Exclude<Instrument, KitInstrument | PluginInstrument>;

export function isSynth(inst: Instrument | null | undefined): inst is SynthInstrument {
  return !!inst && inst.kind !== 'kit' && inst.kind !== 'plugin';
}

/** Instruments with the effects with tails (chorus, delay, reverb): synths and plugins. */
export function hasSendSettings(inst: Instrument | null | undefined): inst is Exclude<Instrument, KitInstrument> {
  return !!inst && inst.kind !== 'kit';
}

/** The plugin packages a song's instruments need. */
export function requiredPlugins(song: Pick<Song, 'instruments'>): string[] {
  return [...new Set(song.instruments.flatMap((i) => (i?.kind === 'plugin' ? [i.plugin] : [])))].sort();
}

// v1: built-in kits only. Later, a KitRef can point to user samples instead.
export interface KitRef {
  id: string;
  version: number;
} // e.g. { id: '808', version: 1 }

export interface DrumTweak {
  pitch: number; // semitones, added to the kit's own tuning
  volume: number;
  pan: number;
  choke: number | null; // drums in the same group cut each other
}

export interface Sample {
  name: string;
  rate: number; // Hz
  data: Float32Array; // mono; stored as base64 16-bit PCM on disk
}

export function createEmptyCell(): Cell {
  return { note: null, inst: null, vol: null, fx: null };
}

export function createEmptyPattern(length = DEFAULT_PATTERN_LENGTH, name = ''): Pattern {
  const rows = Array.from({ length }, () =>
    Array.from({ length: TRACK_COUNT }, createEmptyCell),
  );
  return { name, length, rows };
}

export function createEmptySong(): Song {
  return {
    version: SONG_FORMAT_VERSION,
    name: 'untitled',
    bpm: 125,
    rowsPerBeat: 4,
    ticksPerRow: 6,
    tracks: Array.from({ length: TRACK_COUNT }, (_, i) => ({
      name: `Track ${i + 1}`,
      volume: MAX_VOLUME,
      pan: 0,
      mute: false,
      solo: false,
    })),
    order: [0],
    loop: null,
    patterns: [createEmptyPattern()],
    instruments: new Array<Instrument | null>(INSTRUMENT_SLOTS).fill(null),
    samples: [],
  };
}
