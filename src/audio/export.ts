// WAV export, shared by `trkr render` and Ctrl+E in the tracker. It renders
// with the same engine as live playback, a second of audio at a time, and
// lets other work run in between so the UI stays responsive.

import type { Song } from '../core/song';
import { SongRenderer } from '../engine/engine';
import type { PluginVoices } from '../engine/voices';
import { encodeWav, type WavBits } from './wav';

export interface ExportOptions {
  sampleRate: number;
  bits: WavBits;
  /** Also write one file per track, next to the mix. */
  stems: boolean;
  /** Voices for plugin instruments, from the same audio modules playback uses. */
  plugins?: PluginVoices;
}

export interface ExportHooks {
  write(path: string, data: Uint8Array): Promise<void>;
  /** 0 to 1, across every file. */
  progress?(fraction: number): void;
  /** Called between pieces; by default waits for pending I/O and timers. */
  pause?(): Promise<void>;
}

export interface ExportResult {
  files: string[];
  frames: number;
}

const yieldToEvents = () => new Promise<void>((resolve) => setImmediate(resolve));

/** `song.wav` → `song-2.wav` for track 2. */
export function stemPath(path: string, track: number): string {
  const dot = path.toLowerCase().endsWith('.wav') ? path.length - 4 : path.length;
  return `${path.slice(0, dot)}-${track + 1}${path.slice(dot)}`;
}

/** A copy of the song with only `track` audible. */
export function soloTrack(song: Song, track: number): Song {
  const copy = structuredClone(song);
  copy.tracks.forEach((t, i) => {
    t.mute = i !== track;
    t.solo = false;
  });
  return copy;
}

/** The tracks that play a note somewhere in the song; only these get a stem. */
export function playingTracks(song: Song): number[] {
  const used = [...new Set(song.order)].map((p) => song.patterns[p]);
  return song.tracks.flatMap((_, t) => (used.some((p) => p?.rows.some((row) => (row[t]?.note ?? -1) >= 0)) ? [t] : []));
}

export async function exportSong(song: Song, path: string, options: ExportOptions, hooks: ExportHooks): Promise<ExportResult> {
  const jobs: { path: string; song: Song }[] = [{ path, song }];
  if (options.stems) playingTracks(song).forEach((t) => jobs.push({ path: stemPath(path, t), song: soloTrack(song, t) }));
  const pause = hooks.pause ?? yieldToEvents;
  let frames = 0;
  for (const [i, job] of jobs.entries()) {
    const renderer = new SongRenderer(job.song, options.sampleRate, options.plugins);
    frames = renderer.frames;
    while (!renderer.finished) {
      renderer.step(options.sampleRate);
      hooks.progress?.((i + renderer.progress) / jobs.length);
      await pause();
    }
    await hooks.write(job.path, encodeWav(renderer.out, 2, options.sampleRate, options.bits));
  }
  return { files: jobs.map((j) => j.path), frames };
}
