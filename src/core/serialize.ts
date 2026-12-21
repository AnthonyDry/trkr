// Song files are one JSON document. Samples are embedded as base64 16-bit
// PCM so a song can be shared as a single file.

import { instrumentProblem } from './instruments';
import {
  createEmptyCell,
  createEmptySong,
  INSTRUMENT_SLOTS,
  MAX_BPM,
  MAX_DUCK_DEPTH,
  MAX_DUCK_RELEASE,
  MAX_PATTERN_LENGTH,
  MAX_VOLUME,
  MIN_BPM,
  NOTE_OFF,
  SONG_FORMAT_VERSION,
  TRACK_COUNT,
  V1_TRACK_COUNT,
  type Instrument,
  type Sample,
  type Song,
} from './song';

/** What trkr names song files. The contents are still JSON. */
export const SONG_EXTENSION = '.trkr';

// Songs saved before .trkr used .json, and those files keep their name.
const SONG_FILE = /\.(trkr|json)$/i;

/** The path without its song extension (.trkr or .json), if it has one. */
export function stripSongExtension(path: string): string {
  return path.replace(SONG_FILE, '');
}

/** The path a song is saved to: as given if it ends in .trkr or .json, else with .trkr added. */
export function songFilePath(path: string): string {
  return SONG_FILE.test(path) ? path : path + SONG_EXTENSION;
}

/**
 * Where autosave writes for a song file: `tune.trkr` gives
 * `tune.autosave.trkr`. An old `.json` song keeps `.json`, so the
 * autosave sits next to it under the name it had before.
 */
export function autosaveFilePath(path: string): string {
  const extension = SONG_FILE.exec(path)?.[0] ?? SONG_EXTENSION;
  return `${stripSongExtension(path)}.autosave${extension}`;
}

export class SongFormatError extends Error {
  override name = 'SongFormatError';
}

export function serializeSong(song: Song): string {
  const file = {
    ...song,
    samples: song.samples.map((s) => ({ ...s, data: encodePcm16(s.data) })),
  };
  return `${JSON.stringify(file)}\n`;
}

export function parseSong(text: string): Song {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new SongFormatError(`Not valid JSON: ${(err as Error).message}`);
  }
  if (!isObject(raw)) throw new SongFormatError('A song file must hold a JSON object');
  if (raw.version !== SONG_FORMAT_VERSION && raw.version !== 1) {
    throw new SongFormatError(`Unsupported song version: ${String(raw.version)}`);
  }
  const tracks = raw.version === 1 ? V1_TRACK_COUNT : TRACK_COUNT;

  const song = raw as unknown as Song & { samples: { name: string; rate: number; data: unknown }[] };
  check(typeof song.name === 'string', 'name must be a string');
  checkInt(song.bpm, MIN_BPM, MAX_BPM, 'bpm');
  checkInt(song.rowsPerBeat, 1, 32, 'rowsPerBeat');
  checkInt(song.ticksPerRow, 1, 32, 'ticksPerRow');

  check(Array.isArray(song.tracks) && song.tracks.length === tracks, `tracks must have ${tracks} entries`);
  song.tracks.forEach((t, i) => {
    check(isObject(t), `tracks[${i}] must be an object`);
    checkInt(t.volume, 0, MAX_VOLUME, `tracks[${i}].volume`);
    checkInt(t.pan, -64, 63, `tracks[${i}].pan`);
    if (t.duckFrom !== undefined) {
      checkInt(t.duckFrom, 0, tracks - 1, `tracks[${i}].duckFrom`);
      check(t.duckFrom !== i, `tracks[${i}].duckFrom can't be the track itself`);
    }
    if (t.duckDepth !== undefined) checkInt(t.duckDepth, 0, MAX_DUCK_DEPTH, `tracks[${i}].duckDepth`);
    if (t.duckRelease !== undefined) checkInt(t.duckRelease, 1, MAX_DUCK_RELEASE, `tracks[${i}].duckRelease`);
  });

  check(Array.isArray(song.patterns) && song.patterns.length > 0, 'patterns must be a non-empty array');
  song.patterns.forEach((p, i) => {
    check(isObject(p), `patterns[${i}] must be an object`);
    checkInt(p.length, 1, MAX_PATTERN_LENGTH, `patterns[${i}].length`);
    check(Array.isArray(p.rows) && p.rows.length === p.length, `patterns[${i}] must have ${p.length} rows`);
    p.rows.forEach((row, r) => {
      check(Array.isArray(row) && row.length === tracks, `patterns[${i}].rows[${r}] must have ${tracks} cells`);
      row.forEach((cell, t) => {
        const where = `patterns[${i}].rows[${r}][${t}]`;
        check(isObject(cell), `${where} must be an object`);
        if (cell.note !== null && cell.note !== NOTE_OFF) checkInt(cell.note, 0, 127, `${where}.note`);
        if (cell.inst !== null) checkInt(cell.inst, 0, INSTRUMENT_SLOTS - 1, `${where}.inst`);
        if (cell.vol !== null) checkInt(cell.vol, 0, MAX_VOLUME, `${where}.vol`);
      });
    });
  });

  check(Array.isArray(song.order), 'order must be an array');
  song.order.forEach((p, i) => checkInt(p, 0, song.patterns.length - 1, `order[${i}]`));
  if (song.loop !== null) {
    const [start, end] = song.loop;
    checkInt(start, 0, song.order.length - 1, 'loop[0]');
    checkInt(end, start, song.order.length - 1, 'loop[1]');
  }

  // Hand-written files may list fewer than 256 instrument slots.
  check(Array.isArray(song.instruments) && song.instruments.length <= INSTRUMENT_SLOTS, `instruments must have at most ${INSTRUMENT_SLOTS} slots`);
  const instruments: (Instrument | null)[] = [...song.instruments];
  while (instruments.length < INSTRUMENT_SLOTS) instruments.push(null);

  check(Array.isArray(song.samples), 'samples must be an array');
  instruments.forEach((inst, i) => {
    const problem = instrumentProblem(inst, song.samples.length);
    check(problem === null, `instruments[${i}]: ${problem}`);
  });
  const samples: Sample[] = song.samples.map((s, i) => {
    check(isObject(s), `samples[${i}] must be an object`);
    check(typeof s.data === 'string', `samples[${i}].data must be a base64 string`);
    check(typeof s.name === 'string', `samples[${i}].name must be a string`);
    checkInt(s.rate, 1000, 384000, `samples[${i}].rate`);
    return { name: s.name, rate: s.rate, data: decodePcm16(s.data as string) };
  });

  return upgrade({ ...song, instruments, samples });
}

/** Brings an older song up to the current version: version 1 gets empty tracks 5 and 6. */
function upgrade(song: Song): Song {
  // Early Virtual builds used a format-specific package name.
  for (const inst of song.instruments) {
    if (inst?.kind === 'plugin' && inst.plugin === '@termtrkr/plugin-vst' && (inst.instrument === 'virtual' || inst.instrument === 'clap')) {
      inst.plugin = '@termtrkr/plugin-virtual';
    }
  }
  if (song.tracks.length === TRACK_COUNT) return { ...song, version: SONG_FORMAT_VERSION };
  const added = createEmptySong().tracks.slice(song.tracks.length);
  return {
    ...song,
    version: SONG_FORMAT_VERSION,
    tracks: [...song.tracks, ...added],
    patterns: song.patterns.map((p) => ({
      ...p,
      rows: p.rows.map((row) => [...row, ...Array.from({ length: TRACK_COUNT - row.length }, createEmptyCell)]),
    })),
  };
}

export function encodePcm16(data: Float32Array): string {
  const buf = Buffer.alloc(data.length * 2);
  data.forEach((v, i) => buf.writeInt16LE(floatToInt16(v), i * 2));
  return buf.toString('base64');
}

export function decodePcm16(base64: string): Float32Array {
  const buf = Buffer.from(base64, 'base64');
  const out = new Float32Array(buf.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = buf.readInt16LE(i * 2) / 32768;
  return out;
}

/** Scales by 32768 to match decodePcm16, so +1.0 clips to 32767. */
export function floatToInt16(v: number): number {
  if (Number.isNaN(v)) return 0;
  return Math.max(-32768, Math.min(32767, Math.round(v * 32768)));
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function check(ok: boolean, message: string): asserts ok {
  if (!ok) throw new SongFormatError(message);
}

function checkInt(v: unknown, min: number, max: number, field: string): void {
  check(
    typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max,
    `${field} must be a whole number from ${min} to ${max}, got ${JSON.stringify(v)}`,
  );
}
