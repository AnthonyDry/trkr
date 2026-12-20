import { describe, expect, it } from 'vitest';
import { createDemoSong } from '../src/core/demo';
import {
  autosaveFilePath,
  decodePcm16,
  encodePcm16,
  floatToInt16,
  parseSong,
  serializeSong,
  SONG_EXTENSION,
  songFilePath,
  SongFormatError,
  stripSongExtension,
} from '../src/core/serialize';
import { createEmptySong } from '../src/core/song';

function withChange(change: (raw: Record<string, unknown>) => void): string {
  const raw = JSON.parse(serializeSong(createEmptySong())) as Record<string, unknown>;
  change(raw);
  return JSON.stringify(raw);
}

describe('serializeSong and parseSong', () => {
  it('round-trips the demo song', () => {
    const song = createDemoSong();
    expect(parseSong(serializeSong(song))).toEqual(song);
  });

  it('embeds samples as base64 16-bit PCM', () => {
    const song = createEmptySong();
    song.samples = [{ name: 'click', rate: 22050, data: new Float32Array([0, 0.5, -0.5, 1, -1]) }];
    const text = serializeSong(song);
    expect(JSON.parse(text).samples[0].data).toBeTypeOf('string');
    const data = parseSong(text).samples[0]!.data;
    expect(data).toBeInstanceOf(Float32Array);
    [0, 0.5, -0.5, 1, -1].forEach((v, i) => expect(data[i]).toBeCloseTo(v, 4));
  });

  it('opens a version 1 song, which has 4 tracks, with empty tracks 5 and 6 added', () => {
    const v1 = withChange((raw) => {
      raw.version = 1;
      raw.tracks = (raw.tracks as { pan: number }[]).slice(0, 4).map((t, i) => ({ ...t, name: `v1 ${i}`, pan: i }));
      const rows = (raw.patterns as { rows: unknown[][] }[])[0]!.rows;
      rows.forEach((row, r) => (rows[r] = row.slice(0, 4)));
      rows[0]![3] = { note: 60, inst: 1, vol: 32, fx: null };
    });
    const song = parseSong(v1);
    expect(song.version).toBe(2);
    expect(song.tracks.map((t) => t.name)).toEqual(['v1 0', 'v1 1', 'v1 2', 'v1 3', 'Track 5', 'Track 6']);
    expect(song.tracks[3]!.pan).toBe(3);
    expect(song.patterns[0]!.rows.every((row) => row.length === 6)).toBe(true);
    expect(song.patterns[0]!.rows[0]![3]).toEqual({ note: 60, inst: 1, vol: 32, fx: null });
    expect(song.patterns[0]!.rows[0]![5]).toEqual({ note: null, inst: null, vol: null, fx: null });
    expect(JSON.parse(serializeSong(song)).version).toBe(2);
  });

  it('wants 4 tracks in a version 1 song and 6 in a version 2 one', () => {
    expect(() => parseSong(withChange((raw) => (raw.version = 1)))).toThrow(/tracks must have 4 entries/);
    const five = withChange((raw) => (raw.tracks = (raw.tracks as unknown[]).slice(1)));
    expect(() => parseSong(five)).toThrow(/tracks must have 6 entries/);
  });

  it('pads a short instrument list to 256 slots', () => {
    const song = parseSong(withChange((raw) => (raw.instruments = [null, null])));
    expect(song.instruments).toHaveLength(256);
  });

  it.each([
    ['bad JSON', '{', /valid JSON/],
    ['a newer version', withChange((r) => (r.version = 3)), /version/],
    ['bpm out of range', withChange((r) => (r.bpm = 400)), /bpm/],
    ['a fractional bpm', withChange((r) => (r.bpm = 120.5)), /bpm/],
    ['3 tracks', withChange((r) => (r.tracks = (r.tracks as unknown[]).slice(1))), /tracks/],
    ['an order entry with no pattern', withChange((r) => (r.order = [0, 1])), /order\[1\]/],
    ['a loop past the order list', withChange((r) => (r.loop = [0, 1])), /loop\[1\]/],
    ['a backwards loop', withChange((r) => { r.order = [0, 0]; r.loop = [1, 0]; }), /loop\[1\]/],
    ['a row count that does not match the length', withChange((r) => ((r.patterns as { length: number }[])[0]!.length = 32)), /64|32/],
    ['a null cell', withChange((r) => ((r.patterns as { rows: unknown[][] }[])[0]!.rows[3]![2] = null)), /rows\[3\]\[2\]/],
    ['a note above 127', withChange((r) => ((r.patterns as { rows: { note: number }[][] }[])[0]!.rows[0]![0]!.note = 128)), /note/],
    ['a volume above 40', withChange((r) => ((r.patterns as { rows: { vol: number }[][] }[])[0]!.rows[0]![0]!.vol = 0x41)), /vol/],
    ['ducking under a track that is not there', withChange((r) => ((r.tracks as { duckFrom: number }[])[0]!.duckFrom = 6)), /tracks\[0\]\.duckFrom/],
    ['a track ducking under itself', withChange((r) => ((r.tracks as { duckFrom: number }[])[2]!.duckFrom = 2)), /itself/],
    ['a duck depth above 40', withChange((r) => ((r.tracks as { duckDepth: number }[])[0]!.duckDepth = 0x41)), /duckDepth/],
    ['a duck release of 0 rows', withChange((r) => ((r.tracks as { duckRelease: number }[])[0]!.duckRelease = 0)), /duckRelease/],
  ])('rejects %s', (_, text, message) => {
    expect(() => parseSong(text)).toThrow(SongFormatError);
    expect(() => parseSong(text)).toThrow(message);
  });

  it('keeps a track\'s ducking, and opens files without it', () => {
    const song = createEmptySong();
    Object.assign(song.tracks[1]!, { duckFrom: 0, duckDepth: 0x28, duckRelease: 6 });
    const back = parseSong(serializeSong(song));
    expect(back.tracks[1]).toMatchObject({ duckFrom: 0, duckDepth: 0x28, duckRelease: 6 });
    expect(back.tracks[0]!.duckFrom).toBeUndefined();
  });

  it('accepts note-off cells', () => {
    const text = withChange((r) => ((r.patterns as { rows: { note: number }[][] }[])[0]!.rows[0]![0]!.note = -1));
    expect(parseSong(text).patterns[0]!.rows[0]![0]!.note).toBe(-1);
  });
});

describe('PCM helpers', () => {
  it('clamps and scales floats to 16-bit', () => {
    expect(floatToInt16(1)).toBe(32767);
    expect(floatToInt16(-1)).toBe(-32768);
    expect(floatToInt16(2)).toBe(32767);
    expect(floatToInt16(-2)).toBe(-32768);
    expect(floatToInt16(0)).toBe(0);
    expect(floatToInt16(NaN)).toBe(0);
  });

  it('round-trips within half a 16-bit step', () => {
    const data = new Float32Array(100).map((_, i) => Math.sin(i / 5) * 0.9);
    const back = decodePcm16(encodePcm16(data));
    data.forEach((v, i) => expect(Math.abs(back[i]! - v)).toBeLessThanOrEqual(0.5 / 32768 + 1e-7));
  });
});

describe('song file names', () => {
  it('saves as .trkr', () => {
    expect(SONG_EXTENSION).toBe('.trkr');
  });

  it('adds .trkr to a name without a song extension, and keeps .trkr or .json', () => {
    expect(songFilePath('/songs/tune')).toBe('/songs/tune.trkr');
    expect(songFilePath('/songs/tune.trkr')).toBe('/songs/tune.trkr');
    expect(songFilePath('/songs/tune.json')).toBe('/songs/tune.json');
    expect(songFilePath('/songs/TUNE.TRKR')).toBe('/songs/TUNE.TRKR');
    expect(songFilePath('/songs/v1.2')).toBe('/songs/v1.2.trkr');
    expect(songFilePath('/songs/tune.trk')).toBe('/songs/tune.trk.trkr');
  });

  it('strips only a song extension', () => {
    expect(stripSongExtension('/songs/tune.trkr')).toBe('/songs/tune');
    expect(stripSongExtension('/songs/tune.json')).toBe('/songs/tune');
    expect(stripSongExtension('/songs/tune.wav')).toBe('/songs/tune.wav');
  });

  it('names the autosave after the song, keeping its extension', () => {
    expect(autosaveFilePath('/songs/tune.trkr')).toBe('/songs/tune.autosave.trkr');
    expect(autosaveFilePath('/songs/tune.json')).toBe('/songs/tune.autosave.json');
    expect(autosaveFilePath('/songs/untitled')).toBe('/songs/untitled.autosave.trkr');
  });
});
