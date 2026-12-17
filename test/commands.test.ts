import { describe, expect, it } from 'vitest';
import { History, pullUp, setCell, setTrack } from '../src/core/commands';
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

  it('pulls the cells below up one row on one track, and undoes that', () => {
    const song = createEmptySong();
    const rows = song.patterns[0]!.rows;
    rows[2]![0] = { ...C4 };
    rows[3]![0] = { ...E4 };
    rows[63]![0] = { ...E4 };
    rows[3]![1] = { ...C4 };
    const history = new History();
    history.execute(song, pullUp(song, 0, 2, 0));
    expect(rows[2]![0]).toEqual(E4);
    expect(rows[3]![0]).toEqual(createEmptyCell());
    expect(rows[62]![0]).toEqual(E4);
    expect(rows[63]![0]).toEqual(createEmptyCell());
    expect(rows[3]![1]).toEqual(C4); // other tracks stay put
    history.undo(song);
    expect(rows[2]![0]).toEqual(C4);
    expect(rows[3]![0]).toEqual(E4);
    expect(rows[63]![0]).toEqual(E4);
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
});
