import { describe, expect, it } from 'vitest';
import { History, setCell, setTrack, setTrackMix } from '../src/core/commands';
import { parseSong, serializeSong } from '../src/core/serialize';
import { createEmptyCell, createEmptySong } from '../src/core/song';

const C4 = { note: 60, inst: 1, vol: null, fx: null };
const E4 = { note: 64, inst: 1, vol: 0x20, fx: null };

describe('commands and history', () => {
  it('sets a cell, and undo and redo restore each state', () => {
    const song = createEmptySong();
    const history = new History();
    const edits = history.execute(song, setCell(song, 0, 3, 1, C4));
    expect(edits).toEqual([{ kind: 'setCell', pattern: 0, row: 3, track: 1, cell: C4 }]);
    expect(song.patterns[0]!.rows[3]![1]).toEqual(C4);

    expect(history.undo(song)).toEqual([{ kind: 'setCell', pattern: 0, row: 3, track: 1, cell: createEmptyCell() }]);
    expect(song.patterns[0]!.rows[3]![1]).toEqual(createEmptyCell());
    expect(history.redo(song)).toEqual(edits);
    expect(song.patterns[0]!.rows[3]![1]).toEqual(C4);
  });

  it('does not share cell objects with the caller', () => {
    const song = createEmptySong();
    const cell = { ...C4 };
    new History().execute(song, setCell(song, 0, 0, 0, cell));
    cell.note = 70;
    expect(song.patterns[0]!.rows[0]![0]!.note).toBe(60);
  });

  it('forgets the redo list after a new edit, and has nothing to undo at the start', () => {
    const song = createEmptySong();
    const history = new History();
    expect(history.undo(song)).toBeNull();
    history.execute(song, setCell(song, 0, 0, 0, C4));
    history.undo(song);
    expect(history.canRedo).toBe(true);
    history.execute(song, setCell(song, 0, 1, 0, E4));
    expect(history.canRedo).toBe(false);
    expect(history.redo(song)).toBeNull();
  });

  it('applies track settings without putting them on the undo stack', () => {
    const song = createEmptySong();
    const history = new History();
    const command = setTrack(song, 2, { mute: true });
    expect(command.inverse).toEqual([{ kind: 'setTrack', track: 2, settings: { mute: false } }]);
    history.execute(song, command);
    expect(song.tracks[2]!.mute).toBe(true);
    expect(history.canUndo).toBe(false);
  });

  it('sets a track\'s ducking as one undo step, and undo turns it off again', () => {
    const song = createEmptySong();
    const history = new History();
    history.execute(song, setTrackMix(song, 1, { duckFrom: 0, duckDepth: 0x20 }));
    expect(song.tracks[1]).toMatchObject({ duckFrom: 0, duckDepth: 0x20 });
    history.execute(song, setTrackMix(song, 1, { duckFrom: undefined }));
    expect(song.tracks[1]!.duckFrom).toBeUndefined();
    history.undo(song);
    expect(song.tracks[1]!.duckFrom).toBe(0);
    history.undo(song);
    expect(song.tracks[1]!.duckFrom).toBeUndefined();
    expect(song.tracks[1]!.duckDepth).toBeUndefined();
    // Undone, the file has no trace of it.
    expect(parseSong(serializeSong(song)).tracks[1]).not.toHaveProperty('duckFrom');
  });
});
