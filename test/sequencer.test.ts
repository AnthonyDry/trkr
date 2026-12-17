import { describe, expect, it } from 'vitest';
import { createEmptyPattern, createEmptySong, type Song } from '../src/core/song';
import { samplesPerTick, Sequencer, songLengthFrames, tickBoundary, type TickEvent } from '../src/engine/sequencer';

const RATE = 44100;

function songWith(orderPatternLengths: number[], extra: Partial<Song> = {}): Song {
  const song = createEmptySong();
  song.patterns = orderPatternLengths.map((len) => createEmptyPattern(len));
  song.order = orderPatternLengths.map((_, i) => i);
  return { ...song, ...extra };
}

/** Advances the sequencer `ticks` times, recording each event and the frame it fell on. */
function drive(seq: Sequencer, ticks: number): { frame: number; event: TickEvent }[] {
  const out = [];
  for (let i = 0; i < ticks; i++) {
    const frame = seq.nextTickFrame;
    const event = seq.advance();
    if (!event) break;
    out.push({ frame, event });
  }
  return out;
}

describe('clock', () => {
  it('computes samples per tick from bpm, rows per beat and ticks per row', () => {
    expect(samplesPerTick({ bpm: 125, rowsPerBeat: 4, ticksPerRow: 6 }, RATE)).toBe(882);
    expect(samplesPerTick({ bpm: 128, rowsPerBeat: 4, ticksPerRow: 6 }, RATE)).toBe(861.328125);
  });

  it('places tick boundaries on whole frames without drift', () => {
    const timing = { bpm: 133, rowsPerBeat: 4, ticksPerRow: 6 };
    const spt = samplesPerTick(timing, RATE);
    expect(tickBoundary(0, timing, RATE)).toBe(0);
    // A million ticks in, the boundary is still the exact rounded position.
    expect(tickBoundary(1_000_000, timing, RATE)).toBe(Math.round(1_000_000 * spt));
  });

  it('matches the BPM to the sample for every tempo and grid', () => {
    for (let bpm = 32; bpm <= 300; bpm++) {
      for (const rowsPerBeat of [1, 3, 4, 8]) {
        for (const ticksPerRow of [1, 3, 6, 7]) {
          const song = songWith([64, 48], { bpm, rowsPerBeat, ticksPerRow });
          const beats = 112 / rowsPerBeat;
          const expected = Math.round((beats * 60 * RATE) / bpm);
          expect(songLengthFrames(song, RATE), `bpm ${bpm} rpb ${rowsPerBeat} tpr ${ticksPerRow}`).toBe(expected);
        }
      }
    }
  });

  it('gives a 64-row pattern at 120 BPM exactly 8 seconds', () => {
    expect(songLengthFrames(songWith([64], { bpm: 120 }), RATE)).toBe(8 * RATE);
  });
});

describe('Sequencer', () => {
  it('steps ticks, then rows, then order entries', () => {
    const seq = new Sequencer(songWith([2, 1], { ticksPerRow: 2 }), RATE, false);
    const events = drive(seq, 100).map(({ event: e }) => [e.order, e.row, e.tick]);
    expect(events).toEqual([
      [0, 0, 0], [0, 0, 1], [0, 1, 0], [0, 1, 1],
      [1, 0, 0], [1, 0, 1],
    ]);
    expect(seq.ended).toBe(true);
  });

  it('starts each row on the exact frame for its position in the song', () => {
    const song = songWith([256, 256, 256, 256], { bpm: 133 });
    const seq = new Sequencer(song, RATE, false);
    const rowStarts = drive(seq, 1e6).filter(({ event }) => event.tick === 0);
    expect(rowStarts).toHaveLength(1024);
    rowStarts.forEach(({ frame }, r) => {
      expect(frame).toBe(Math.round((r * RATE * 60) / (133 * 4)));
    });
  });

  it('ends at once with an empty order list', () => {
    const seq = new Sequencer(songWith([], { order: [] }), RATE, false);
    expect(seq.advance()).toBeNull();
    expect(seq.ended).toBe(true);
  });

  it('wraps to the start when looping without a loop range', () => {
    const seq = new Sequencer(songWith([1, 1], { ticksPerRow: 1 }), RATE, true);
    expect(drive(seq, 5).map(({ event }) => event.order)).toEqual([0, 1, 0, 1, 0]);
  });

  it('plays into the loop range, then repeats it', () => {
    const song = songWith([1, 1, 1, 1], { ticksPerRow: 1, loop: [1, 2] });
    const seq = new Sequencer(song, RATE, true);
    expect(drive(seq, 7).map(({ event }) => event.order)).toEqual([0, 1, 2, 1, 2, 1, 2]);
  });

  it('ignores the loop range when not looping', () => {
    const song = songWith([1, 1, 1], { ticksPerRow: 1, loop: [0, 1] });
    const seq = new Sequencer(song, RATE, false);
    expect(drive(seq, 10).map(({ event }) => event.order)).toEqual([0, 1, 2]);
  });

  it('takes a tempo change from the next tick, without jumping', () => {
    const song = songWith([64], { bpm: 125 });
    const seq = new Sequencer(song, RATE, false);
    drive(seq, 10);
    const changeAt = seq.nextTickFrame;
    expect(changeAt).toBe(8820);
    song.bpm = 250;
    const after = drive(seq, 3).map(({ frame }) => frame);
    expect(after).toEqual([changeAt, changeAt + 441, changeAt + 882]);
  });

  it('moves on when a pattern is shortened under the playhead', () => {
    const song = songWith([4, 4], { ticksPerRow: 1 });
    const seq = new Sequencer(song, RATE, false);
    drive(seq, 3); // rows 0–2 of order 0
    song.patterns[0] = createEmptyPattern(2);
    expect(seq.advance()).toMatchObject({ order: 1, row: 0 });
  });

  it('can start partway through the song', () => {
    const seq = new Sequencer(songWith([4, 4], { ticksPerRow: 1 }), RATE, false, { order: 1, row: 2 });
    expect(drive(seq, 10).map(({ event }) => [event.order, event.row])).toEqual([[1, 2], [1, 3]]);
  });
});
