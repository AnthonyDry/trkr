import { describe, expect, it } from 'vitest';
import { addPattern, History, setOrder, setOrderPattern, setPatternInfo, setSongInfo } from '../src/core/commands';
import { applyEdit } from '../src/core/edits';
import { createEmptyPattern, createEmptySong } from '../src/core/song';

const twoPatterns = () => {
  const song = createEmptySong();
  song.patterns = [createEmptyPattern(16, 'a'), createEmptyPattern(32, 'b')];
  song.order = [0, 1];
  return song;
};

describe('song edits', () => {
  it('replace the order and loop, song info, and whole patterns; add and remove patterns at the end only', () => {
    const song = twoPatterns();
    applyEdit(song, { kind: 'setOrder', order: [1, 1, 0], loop: [1, 2] });
    expect([song.order, song.loop]).toEqual([[1, 1, 0], [1, 2]]);
    applyEdit(song, { kind: 'setSongInfo', info: { name: 'x', rowsPerBeat: 3 } });
    expect([song.name, song.rowsPerBeat, song.bpm]).toEqual(['x', 3, 125]);
    const extra = createEmptyPattern(8, 'c');
    applyEdit(song, { kind: 'setPattern', index: 2, pattern: extra });
    expect(song.patterns[2]).toEqual(extra);
    expect(song.patterns[2]).not.toBe(extra); // a copy: the worker's song shares nothing with the UI's
    applyEdit(song, { kind: 'setPattern', index: 5, pattern: extra }); // a gap: ignored
    applyEdit(song, { kind: 'setPattern', index: 0, pattern: null }); // not the last: ignored
    expect(song.patterns).toHaveLength(3);
    applyEdit(song, { kind: 'setPattern', index: 2, pattern: null });
    expect(song.patterns).toHaveLength(2);
  });
});

describe('song commands', () => {
  it('setOrder and setSongInfo undo to exactly what was there', () => {
    const song = twoPatterns();
    const history = new History();
    history.execute(song, setOrder(song, [1, 0, 1], [0, 2]));
    history.execute(song, setSongInfo(song, { bpm: 90, name: 'n' }));
    history.undo(song);
    expect([song.bpm, song.name]).toEqual([125, 'untitled']);
    history.undo(song);
    expect([song.order, song.loop]).toEqual([[0, 1], null]);
  });

  it('setOrderPattern adds the empty patterns needed to reach a new number, as long as the one replaced', () => {
    const song = twoPatterns();
    const history = new History();
    history.execute(song, setOrderPattern(song, 0, 3));
    expect(song.order).toEqual([3, 1]);
    expect(song.patterns.map((p) => p.length)).toEqual([16, 32, 16, 16]);
    history.undo(song);
    expect(song.order).toEqual([0, 1]);
    expect(song.patterns).toHaveLength(2);
    history.redo(song);
    expect(song.patterns).toHaveLength(4);
  });

  it('setPatternInfo renames, lengthens with empty rows, shortens, and does nothing for a missing pattern', () => {
    const song = twoPatterns();
    song.patterns[0]!.rows[15]![1] = { note: 60, inst: 1, vol: null, fx: null };
    const history = new History();
    history.execute(song, setPatternInfo(song, 0, { name: 'intro', length: 20 }));
    expect(song.patterns[0]!.name).toBe('intro');
    expect(song.patterns[0]!.rows).toHaveLength(20);
    expect(song.patterns[0]!.rows[19]).toHaveLength(6);
    history.execute(song, setPatternInfo(song, 0, { length: 300 }));
    expect(song.patterns[0]!.length).toBe(256);
    history.execute(song, setPatternInfo(song, 0, { length: 4 }));
    expect(song.patterns[0]!.rows).toHaveLength(4);
    history.undo(song);
    history.undo(song);
    history.undo(song);
    expect(song.patterns[0]!).toMatchObject({ name: 'a', length: 16 });
    expect(song.patterns[0]!.rows[15]![1]!.note).toBe(60);
    expect(setPatternInfo(song, 9, { name: 'x' })).toEqual({ edits: [], inverse: [], undoable: false });
  });

  it('clears the history', () => {
    const song = twoPatterns();
    const history = new History();
    history.execute(song, setSongInfo(song, { bpm: 90 }));
    history.clear();
    expect(history.undo(song)).toBeNull();
  });
});

describe('addPattern', () => {
  it('adds a pattern and sets the order in one step, and undo takes both back', () => {
    const song = createEmptySong();
    const history = new History();
    const pattern = createEmptyPattern(32, 'new');
    history.execute(song, addPattern(song, pattern, [0, 1], [0, 1]));
    expect(song.patterns).toHaveLength(2);
    expect(song.patterns[1]).toEqual(pattern);
    expect(song.patterns[1]).not.toBe(pattern);
    expect(song.order).toEqual([0, 1]);
    expect(song.loop).toEqual([0, 1]);
    history.undo(song);
    expect(song.patterns).toHaveLength(1);
    expect(song.order).toEqual([0]);
    expect(song.loop).toBeNull();
  });
});
