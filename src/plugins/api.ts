// The plugin API: what a plugin's module gets and gives back. Plain data
// types only, so this file depends on nothing but the song model, and
// `@termtrkr/plugin-api` can publish it as types for plugin authors.
//
// A plugin never sees the song, the player or the UI. A pattern tool gets
// a copy of the cells it works on and returns new ones; trkr checks them
// and turns them into one undoable edit.

import type { Cell, Effect } from '../core/song';

export type { Cell, Effect };

/**
 * The plugin API version this trkr speaks. A plugin's manifest names the
 * one it was built for; trkr loads anything from MIN_PLUGIN_API up.
 * 2 added instruments.
 */
export const PLUGIN_API_VERSION = 2;
export const MIN_PLUGIN_API = 1;

/** What a plugin's main module exports, as its default export or as named `activate`. */
export interface TrkrPlugin {
  activate(host: PluginHost): void;
}

/** What trkr passes to `activate()`. */
export interface PluginHost {
  readonly apiVersion: typeof PLUGIN_API_VERSION;
  registerPatternTool(tool: PatternTool): void;
  /** Since API 2. Needs an audio module ("trkr.audio" in package.json) that makes the sound. */
  registerInstrument(type: InstrumentType): void;
}

export interface NumberParam {
  kind: 'number';
  id: string;
  name: string;
  min: number;
  max: number;
  default: number;
  /** Shift+←→ steps this much; ←→ steps 1. Missing means 4. */
  bigStep?: number;
}

export interface ChoiceParam {
  kind: 'choice';
  id: string;
  name: string;
  options: string[];
  /** One of `options`. Missing means the first. */
  default?: string;
}

export type ToolParam = NumberParam | ChoiceParam;

export type ToolParams = Record<string, number | string>;

export interface PatternToolInput {
  /** The block the tool works on: `cells[row][track]`, a copy it may change. */
  cells: Cell[][];
  /** The song's rows per beat, for tools that think in beats. */
  rowsPerBeat: number;
  bpm: number;
  /** A value for every param the tool declares, by id. */
  params: ToolParams;
}

/**
 * A tool on the Pattern screen (Ctrl+T). It runs on the selection, or on
 * the current track of the pattern when nothing is selected, and returns
 * a block of the same shape. It must not keep state between runs: the
 * same input gives the same output.
 */
export interface PatternTool {
  /** Unique within the plugin, such as 'euclid'. */
  id: string;
  name: string;
  /** One line, shown in the tools overlay. */
  description: string;
  params?: ToolParam[];
  run(input: PatternToolInput): Cell[][];
}

// --- Instruments (API 2) -----------------------------------------------------

export interface InstrumentSource {
  id: string;
  name: string;
  vendor: string;
  format: string;
  params?: ToolParam[];
}

export interface InstrumentCatalog {
  /** A native editor can return opaque state when its window closes. */
  edit?(instrument: PluginInstrumentData, signal: AbortSignal, slot: number): Promise<string>;
  entries: InstrumentSource[];
  scan(): Promise<{ entries: InstrumentSource[]; failed?: number }>;
}

/**
 * An instrument type a plugin adds to the Instr screen's TYPE row. Its
 * params are edited there and saved in the song; the audio module gets
 * them for each note.
 */
export interface InstrumentType {
  /** Optional picker on TYPE. The selected source ID is stored in params.id. */
  catalog?: InstrumentCatalog;
  /** Former IDs to recognize in songs, without extra choices on TYPE. */
  aliases?: string[];
  /** Unique within the plugin, such as 'sine'. Saved in songs, so never change it. */
  id: string;
  /** Shown on the TYPE row: at most 8 characters. */
  name: string;
  description: string;
  params?: ToolParam[];
}

/** What the audio module gets about the instrument a note plays. */
export interface PluginInstrumentData {
  /** The InstrumentType id. */
  instrument: string;
  /** The param values saved in the song, by id. One the plugin added in a later version may be missing: use its default. */
  params: ToolParams;
  /** What the plugin saved for this instrument, if anything. */
  state?: string;
}

export interface VoiceContext {
  sampleRate: number;
  /** The track, 0–5, or -1 for a preview from the Instr screen. */
  track: number;
  /** The instrument slot, 00–FF. */
  slot: number;
}

/**
 * One note on one track. trkr applies the volume column, the track's
 * volume and pan, and the effects with tails afterwards.
 */
export interface PluginVoice {
  /** False once the note has died away; trkr then stops rendering it. */
  readonly active: boolean;
  /** Semitones added to the note by slides, vibrato and arpeggio; set between renders. */
  bend: number;
  /** Starts `note` (MIDI 0–127, with the instrument's transpose added). `from` is the track's previous note, for glides. */
  noteOn(note: number, from?: number): void;
  noteOff(): void;
  /** Writes `frames` samples into each channel from index 0, replacing what is there. */
  render(left: Float32Array, right: Float32Array, frames: number): void;
}

/**
 * The audio module's default export. It runs on the audio thread and in
 * exports, so it must not touch the terminal, files or timers, must not
 * allocate much while rendering, and must give the same output for the
 * same input, so an export sounds like playback.
 */
export interface PluginAudio {
  /** Optional live setup before playback. Tracks are hints from the song at load time. */
  prepareLive?(context: { sampleRate: number; tracks: number[]; sources: { track: number; slot?: number; id: string; state?: string }[]; warn: (message: string) => void }): void | Promise<void>;
  /** Release live resources on song replacement or worker shutdown, even during setup. */
  closeLive?(): void;
  createVoice(inst: PluginInstrumentData, ctx: VoiceContext): PluginVoice | null;
}
