import { describe, expect, it } from 'vitest';
import { applyEdit } from '../src/core/edits';
import { createEmptySong } from '../src/core/song';
import { SQUARE } from './helpers';

describe('applyEdit', () => {
  it('sets a cell, filling in missing fields', () => {
    const song = createEmptySong();
    applyEdit(song, { kind: 'setCell', pattern: 0, row: 2, track: 3, cell: { note: 60, inst: 1, vol: null, fx: null } });
    expect(song.patterns[0]!.rows[2]![3]).toEqual({ note: 60, inst: 1, vol: null, fx: null });
  });

  it('does not share the cell object it was given', () => {
    const song = createEmptySong();
    const cell = { note: 60, inst: 1, vol: null, fx: null };
    applyEdit(song, { kind: 'setCell', pattern: 0, row: 0, track: 0, cell });
    cell.note = 61;
    expect(song.patterns[0]!.rows[0]![0]!.note).toBe(60);
  });

  it('ignores cells outside the song', () => {
    const song = createEmptySong();
    const before = structuredClone(song);
    const cell = { note: 60, inst: 1, vol: null, fx: null };
    applyEdit(song, { kind: 'setCell', pattern: 5, row: 0, track: 0, cell });
    applyEdit(song, { kind: 'setCell', pattern: 0, row: 999, track: 0, cell });
    applyEdit(song, { kind: 'setCell', pattern: 0, row: 0, track: 6, cell });
    expect(song).toEqual(before);
  });

  it('changes only the given track settings', () => {
    const song = createEmptySong();
    applyEdit(song, { kind: 'setTrack', track: 1, settings: { mute: true, pan: -20 } });
    expect(song.tracks[1]).toMatchObject({ mute: true, pan: -20, volume: 0x40, solo: false });
    expect(song.tracks[0]!.mute).toBe(false);
  });

  it('sets and clears instruments, and sets the tempo', () => {
    const song = createEmptySong();
    applyEdit(song, { kind: 'setInstrument', slot: 0x10, instrument: SQUARE });
    expect(song.instruments[0x10]).toBe(SQUARE);
    applyEdit(song, { kind: 'setInstrument', slot: 0x10, instrument: null });
    expect(song.instruments[0x10]).toBeNull();
    applyEdit(song, { kind: 'setBpm', bpm: 140 });
    expect(song.bpm).toBe(140);
  });
});
