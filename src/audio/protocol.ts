// Messages between the UI thread and the audio worker.

import type { MessagePort } from 'node:worker_threads';
import type { SongEdit } from '../core/edits';
import type { Instrument, Song } from '../core/song';
import type { SongPosition } from '../engine/sequencer';

export type ToEngine =
  | { type: 'load'; song: Song }
  | { type: 'edit'; edit: SongEdit }
  | { type: 'play'; from?: SongPosition; loop?: boolean; patternLoop?: boolean }
  /** Stops the song and any preview note. */
  | { type: 'stop' }
  /**
   * Plays one note on an instrument, on top of whatever is playing: the one
   * in `slot`, or `instrument` if given (to hear a kit before using it).
   */
  | { type: 'preview'; slot: number; note: number; instrument?: Instrument }
  /** Drums rendered by the UI thread, sent before the edits that use the kit. */
  | { type: 'kit'; id: string; version: number; drums: (Float32Array | null)[] }
  | { type: 'seek'; to: SongPosition }
  | { type: 'close' };

export interface EngineStatus {
  playing: boolean;
  /** The row being heard now, allowing for the output buffer. */
  position: SongPosition | null;
  /** Peak level per track since the last status, 0–1. */
  levels: number[];
  /** Each track's lowest duck gain since the last status, 0–1: 1 when it didn't duck. */
  ducks: number[];
  /** Times the output ran short of audio from the engine. */
  underruns: number;
  /**
   * A picture of the final output, after the master limiter: the last
   * SCOPE_FRAMES frames as mono (L+R)/2, cut down to SCOPE_POINTS points,
   * -1 to 1, oldest first. It is recently rendered audio, slightly ahead of
   * what is heard, which is fine for a picture.
   */
  wave: number[];
  /** Peak of the final left and right output since the last status, 0–1. */
  peakLeft: number;
  peakRight: number;
  /** The master limiter's lowest gain since the last status: 1 when it did nothing. */
  limiterGain: number;
}

export type FromEngine =
  | { type: 'ready'; output: string }
  | ({ type: 'status' } & EngineStatus)
  | { type: 'error'; message: string }
  /** Something went wrong that doesn't stop playback, such as a plugin that threw. */
  | { type: 'warning'; message: string };

/** How the worker sends audio out. */
export type SinkConfig =
  | { kind: 'ring'; buffer: SharedArrayBuffer }
  | { kind: 'pipe'; commands: PipeCommand[]; bufferFrames: number }
  | { kind: 'clock'; bufferFrames: number };

export interface PipeCommand {
  name: string;
  file: string;
  args: string[];
}

export interface WorkerData {
  sampleRate: number;
  sink: SinkConfig;
  /** Commands from the UI thread (ToEngine). */
  commands: MessagePort;
  /** One Int32 the UI thread bumps and notifies after each command, to wake the worker at once. */
  wake: SharedArrayBuffer;
  /** Plugins' audio modules, for plugin instruments. */
  pluginAudio?: { plugin: string; url: string }[];
}

export const STATUS_INTERVAL_MS = 33; // about 30 times a second

/** Frames of output the scope picture covers: about 12 ms at 44.1 kHz. */
export const SCOPE_FRAMES = 512;
/** Points in the scope picture sent with each status. */
export const SCOPE_POINTS = 128;

/** The name the AudioWorklet processor registers under. */
export const RING_PROCESSOR = 'trkr-ring';
