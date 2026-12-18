import { describe, expect, it } from 'vitest';
import { createEmptyPattern, createEmptySong, INSTRUMENT_SLOTS, TRACK_COUNT } from '../src/core/song';

describe('createEmptySong', () => {
  it('has 6 tracks, 256 empty instrument slots and one empty pattern', () => {
    const song = createEmptySong();
    expect(song.version).toBe(2);
    expect(TRACK_COUNT).toBe(6);
    expect(song.tracks).toHaveLength(TRACK_COUNT);
    expect(song.instruments).toHaveLength(INSTRUMENT_SLOTS);
    expect(song.instruments.every((i) => i === null)).toBe(true);
    expect(song.order).toEqual([0]);
    expect(song.loop).toBeNull();
    expect(song.patterns[0]!.length).toBe(64);
    expect(song.rowsPerBeat).toBe(4);
    expect(song.ticksPerRow).toBe(6);
  });

  it('does not share cells between rows or tracks', () => {
    const p = createEmptyPattern(2);
    p.rows[0]![0]!.note = 60;
    expect(p.rows[0]![1]!.note).toBeNull();
    expect(p.rows[1]![0]!.note).toBeNull();
  });
});
