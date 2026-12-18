import { describe, expect, it } from 'vitest';
import { createDemoSong } from '../src/core/demo';
import { createEmptyPattern, createEmptySong, NOTE_OFF, type Cell, type Song } from '../src/core/song';
import { Engine, panGains, renderSong } from '../src/engine/engine';
import { LIMIT_CEILING, Limiter } from '../src/engine/limiter';
import { SYNTH_LEVEL } from '../src/engine/voices/synth';
import { songLengthFrames, tickBoundary } from '../src/engine/sequencer';
import { channel, firstDifference, peak, rms, songWithSquare } from './helpers';

const RATE = 44100;

function setCell(song: Song, row: number, track: number, cell: Partial<Cell>): void {
  Object.assign(song.patterns[0]!.rows[row]![track]!, cell);
}

function rowFrame(song: Song, row: number): number {
  return tickBoundary(row * song.ticksPerRow, song, RATE);
}

describe('firstDifference (test helper)', () => {
  it('finds the first changed sample, a length mismatch or none', () => {
    const a = Float32Array.from([0, 1, 2, 3]);
    expect(firstDifference(a, Float32Array.from([0, 1, 2, 3]))).toBe(-1);
    expect(firstDifference(a, Float32Array.from([0, 1, 2.5, 3]))).toBe(2);
    expect(firstDifference(a, Float32Array.from([0, 1, 2]))).toBe(3);
    expect(firstDifference(Float32Array.from([NaN]), Float32Array.from([NaN]))).toBe(-1);
  });
});

describe('renderSong', () => {
  it('renders exactly the song length', () => {
    for (const bpm of [32, 97, 125, 128, 133, 300]) {
      const song = createDemoSong();
      song.bpm = bpm;
      expect(renderSong(song, RATE).length / 2).toBe(songLengthFrames(song, RATE));
    }
  });

  it('renders silence for an empty song', () => {
    expect(peak(renderSong(createEmptySong(), RATE))).toBe(0);
  });

  it('gives the same output whatever the buffer size', () => {
    const song = createDemoSong();
    song.order = [0];
    const whole = renderSong(song, RATE);
    const engine = new Engine(song, { sampleRate: RATE });
    const pieces = new Float32Array(whole.length);
    const sizes = [1, 7, 128, 300, 1024, 4096, 13];
    let done = 0;
    for (let i = 0; done < whole.length / 2; i++) {
      const size = sizes[i % sizes.length]!;
      const buf = new Float32Array(size * 2);
      const n = engine.render(buf, size);
      pieces.set(buf.subarray(0, n * 2), done * 2);
      done += n;
    }
    expect(firstDifference(pieces, whole)).toBe(-1);
  });
});

describe('Engine', () => {
  it('starts a note on the exact frame of its row', () => {
    const song = songWithSquare();
    setCell(song, 3, 0, { note: 69, inst: 1 });
    const left = channel(renderSong(song, RATE), 0);
    const start = rowFrame(song, 3);
    expect(peak(left, 0, start)).toBe(0);
    expect(peak(left, start, start + 10)).toBeGreaterThan(0);
  });

  it('stops a note at a note-off', () => {
    const song = songWithSquare();
    setCell(song, 0, 0, { note: 60, inst: 1 });
    setCell(song, 8, 0, { note: NOTE_OFF });
    const left = channel(renderSong(song, RATE), 0);
    expect(peak(left, 0, rowFrame(song, 8))).toBeGreaterThan(0.1);
    expect(peak(left, rowFrame(song, 8) + 1)).toBe(0); // SQUARE has zero release
  });

  it('keeps the last instrument when a cell has none', () => {
    const song = songWithSquare();
    setCell(song, 0, 0, { note: 60, inst: 1 });
    setCell(song, 4, 0, { note: NOTE_OFF });
    setCell(song, 8, 0, { note: 64 });
    const left = channel(renderSong(song, RATE), 0);
    expect(peak(left, rowFrame(song, 8))).toBeGreaterThan(0.1);
  });

  it('stays silent for an empty instrument slot', () => {
    const song = songWithSquare();
    setCell(song, 0, 0, { note: 60, inst: 2 });
    expect(peak(renderSong(song, RATE))).toBe(0);
  });

  it('scales by the volume column and the track volume', () => {
    const level = (cell: Partial<Cell>, trackVolume = 0x40): number => {
      const song = songWithSquare();
      song.tracks[0]!.volume = trackVolume;
      setCell(song, 0, 0, { note: 60, inst: 1, ...cell });
      return rms(renderSong(song, RATE));
    };
    const full = level({});
    expect(level({ vol: 0x20 }) / full).toBeCloseTo(0.5, 2);
    expect(level({}, 0x10) / full).toBeCloseTo(0.25, 2);
    expect(level({ vol: 0 })).toBe(0);
  });

  it('changes the volume of a playing note from a cell with only a volume', () => {
    const song = songWithSquare();
    setCell(song, 0, 0, { note: 60, inst: 1 });
    setCell(song, 32, 0, { vol: 0x10 });
    const left = channel(renderSong(song, RATE), 0);
    const split = rowFrame(song, 32);
    const before = rms(left.subarray(0, split));
    const after = rms(left.subarray(split));
    expect(after / before).toBeCloseTo(0.25, 2);
  });

  it('pans with equal power', () => {
    const [l, r] = panGains(0);
    expect(l).toBeCloseTo(Math.SQRT1_2, 10);
    expect(r).toBeCloseTo(Math.SQRT1_2, 10);
    expect(panGains(-64)).toEqual([1, 0]);

    const song = songWithSquare();
    song.tracks[0]!.pan = -64;
    setCell(song, 0, 0, { note: 60, inst: 1 });
    const out = renderSong(song, RATE);
    expect(peak(channel(out, 1))).toBe(0);
    expect(peak(channel(out, 0))).toBeGreaterThan(0.1);
  });

  it('silences muted tracks and plays only soloed tracks when any is soloed', () => {
    const song = songWithSquare();
    setCell(song, 0, 0, { note: 60, inst: 1 });
    setCell(song, 0, 1, { note: 67, inst: 1 });
    const alone = (s: Song) => rms(renderSong(s, RATE));
    const both = alone(song);

    song.tracks[0]!.mute = true;
    const muted = alone(song);
    song.tracks[0]!.mute = false;
    song.tracks[1]!.solo = true;
    const soloed = alone(song);

    expect(muted).toBeGreaterThan(0);
    expect(muted).toBeLessThan(both);
    expect(soloed).toBeCloseTo(muted, 6);
  });

  it('keeps a muted voice running so unmuting comes back in time', () => {
    const song = songWithSquare();
    setCell(song, 0, 0, { note: 60, inst: 1 });
    const reference = renderSong(song, RATE);

    song.tracks[0]!.mute = true;
    const engine = new Engine(song, { sampleRate: RATE });
    const buf = new Float32Array(reference.length);
    engine.render(buf, 1000);
    song.tracks[0]!.mute = false;
    engine.render(buf.subarray(2000), reference.length / 2 - 1000);
    expect(firstDifference(buf.subarray(2000), reference.subarray(2000))).toBe(-1);
  });

  it('never goes past the limiter’s ceiling with 6 loud tracks', () => {
    const song = songWithSquare();
    for (let t = 0; t < 6; t++) setCell(song, 0, t, { note: 48 + t, inst: 1 });
    const out = renderSong(song, RATE);
    expect(peak(out)).toBeLessThanOrEqual(LIMIT_CEILING + 1e-6);
    expect(peak(out)).toBeGreaterThan(0.8);
  });

  it('can leave the limiting to the caller', () => {
    const song = songWithSquare();
    for (let t = 0; t < 6; t++) setCell(song, 0, t, { note: 48 + t, inst: 1 });
    const buf = new Float32Array(4096);
    new Engine(song, { sampleRate: RATE, limit: false }).render(buf, 2048);
    expect(peak(buf)).toBeGreaterThan(1);
  });

  it('reports the playing position', () => {
    const song = songWithSquare();
    const engine = new Engine(song, { sampleRate: RATE });
    expect(engine.position).toBeNull();
    const buf = new Float32Array(2 * rowFrame(song, 5) + 2);
    engine.render(buf, rowFrame(song, 5) + 1);
    expect(engine.position).toEqual({ order: 0, row: 5 });
  });

  it('keeps playing past the end when looping', () => {
    const song = songWithSquare();
    setCell(song, 0, 0, { note: 60, inst: 1 });
    setCell(song, 1, 0, { note: NOTE_OFF });
    const length = songLengthFrames(song, RATE);
    const engine = new Engine(song, { sampleRate: RATE, loop: true });
    const buf = new Float32Array(2 * (length + 1000));
    expect(engine.render(buf, length + 1000)).toBe(length + 1000);
    expect(engine.ended).toBe(false);
    expect(peak(buf, 2 * length, 2 * length + 200)).toBeGreaterThan(0); // row 0 again
  });

  it('stops and pads with silence when the song ends mid-buffer', () => {
    const song = songWithSquare();
    const length = songLengthFrames(song, RATE);
    const engine = new Engine(song, { sampleRate: RATE });
    const buf = new Float32Array(2 * (length + 500)).fill(9);
    expect(engine.render(buf, length + 500)).toBe(length);
    expect(engine.ended).toBe(true);
    expect(peak(buf)).toBe(0);
  });
});

describe('Limiter', () => {
  const stereo = (frames: number, fn: (f: number) => [number, number]) => {
    const buf = new Float32Array(frames * 2);
    for (let f = 0; f < frames; f++) [buf[f * 2], buf[f * 2 + 1]] = fn(f);
    return buf;
  };

  it('leaves anything under -1 dBFS alone', () => {
    const buf = stereo(1000, (f) => [0.8 * Math.sin(f / 10), -0.5]);
    const before = buf.slice();
    new Limiter(RATE).process(buf, 1000);
    expect(LIMIT_CEILING).toBeCloseTo(0.891, 3);
    expect(buf).toEqual(before);
  });

  it('holds every sample under the ceiling, from the first one, on both channels together', () => {
    const buf = stereo(2000, (f) => [4 * Math.sin(f / 5), 0.5 * Math.sin(f / 5)]);
    const limiter = new Limiter(RATE);
    limiter.process(buf, 2000);
    expect(peak(buf)).toBeLessThanOrEqual(LIMIT_CEILING + 1e-6);
    expect(Math.abs(buf[2]!)).toBeGreaterThan(0); // the quiet channel is turned down by the same amount, not cut
    expect(buf[3]! / buf[2]!).toBeCloseTo(0.125, 5);
    expect(limiter.gain).toBeLessThan(0.3);
  });

  it('recovers smoothly after a peak, over about 150 ms', () => {
    const frames = RATE;
    const buf = stereo(frames, (f) => (f === 0 ? [2, 2] : [0.5, 0.5]));
    const limiter = new Limiter(RATE);
    limiter.process(buf, frames);
    expect(buf[0]).toBeCloseTo(LIMIT_CEILING, 5);
    expect(buf[2]!).toBeLessThan(0.3); // still held down just after
    const at = (s: number) => buf[Math.round(s * RATE) * 2]!;
    expect(at(0.15)).toBeGreaterThan(at(0.05));
    expect(at(0.9)).toBeCloseTo(0.5, 2);
  });

  it('turns samples that are not numbers into silence', () => {
    const buf = stereo(3, (f) => (f === 1 ? [NaN, Infinity] : [0.1, 0.1]));
    new Limiter(RATE).process(buf, 3);
    expect([...buf]).toEqual([0.1, 0.1, 0, 0, 0.1, 0.1].map((v) => Math.fround(v)));
  });
});

describe('Engine start position and levels', () => {
  it('starts at the given order entry and row', () => {
    const song = songWithSquare();
    setCell(song, 10, 0, { note: 60, inst: 1 });
    const engine = new Engine(song, { sampleRate: RATE, start: { order: 0, row: 10 } });
    const buf = new Float32Array(256);
    engine.render(buf, 128);
    expect(engine.position).toEqual({ order: 0, row: 10 });
    expect(peak(buf)).toBeGreaterThan(0);
  });

  it('reports each track\u2019s peak since the last call, after its volume', () => {
    const song = songWithSquare();
    setCell(song, 0, 1, { note: 60, inst: 1, vol: 0x20 });
    const engine = new Engine(song, { sampleRate: RATE });
    engine.render(new Float32Array(2048), 1024);
    const levels = engine.takeLevels();
    expect(levels[0]).toBe(0);
    expect(levels[1]).toBeGreaterThan(0.45 * SYNTH_LEVEL);
    expect(levels[1]).toBeLessThanOrEqual(0.5 * SYNTH_LEVEL + 1e-6);
    expect(engine.takeLevels()).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('reports no level for muted tracks', () => {
    const song = songWithSquare();
    setCell(song, 0, 0, { note: 60, inst: 1 });
    song.tracks[0]!.mute = true;
    const engine = new Engine(song, { sampleRate: RATE });
    engine.render(new Float32Array(2048), 1024);
    expect(engine.takeLevels()[0]).toBe(0);
  });
});

describe('Engine pattern loop', () => {
  it('repeats the starting pattern instead of moving on through the order list', () => {
    const song = songWithSquare();
    song.patterns = [createEmptyPattern(2), createEmptyPattern(2)];
    song.order = [0, 1];
    const engine = new Engine(song, { sampleRate: RATE, start: { order: 1, row: 0 }, patternLoop: true });
    const rowFrames = tickBoundary(song.ticksPerRow, song, RATE);
    const out = new Float32Array(rowFrames * 2);
    const seen = [];
    for (let i = 0; i < 5; i++) {
      expect(engine.render(out, rowFrames)).toBe(rowFrames);
      seen.push(engine.position);
    }
    expect(engine.ended).toBe(false);
    expect(seen.every((p) => p?.order === 1)).toBe(true);
    expect(seen.map((p) => p?.row)).toEqual([0, 1, 0, 1, 0]);
  });
});
