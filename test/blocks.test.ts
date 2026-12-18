import { describe, expect, it } from 'vitest';
import { History, setCells } from '../src/core/commands';
import { createEmptyCell, createEmptySong, NOTE_OFF, type Cell } from '../src/core/song';
import { harness, KEYS, screenText, statusBar, type } from './app-harness';

const COPY = '\x03';
const CUT = '\x18';
const PASTE = '\x16';
const ALT_UP = '\x1b[1;3A';
const ALT_DOWN = '\x1b[1;3B';
const SHIFT = { down: '\x1b[1;2B', right: '\x1b[1;2C' };

const cell = (note: number | null, more: Partial<Cell> = {}): Cell => ({ ...createEmptyCell(), note, ...more });

/** A pattern-screen app with a 2×2 block at rows 0–1, tracks 1–2, and the cursor at its top left. */
function withBlock() {
  const h = harness();
  const rows = h.app.song.patterns[0]!.rows;
  rows[0]![1] = cell(60, { inst: 1, vol: 0x20, fx: { cmd: '4', arg: 0x44 } });
  rows[0]![2] = cell(64, { inst: 2 });
  rows[1]![1] = cell(NOTE_OFF);
  rows[1]![2] = cell(127, { inst: 2 });
  h.app.pattern.track = 1;
  return { ...h, rows };
}

describe('setCells', () => {
  it('writes several cells in one undo step', () => {
    const song = createEmptySong();
    const history = new History();
    history.execute(song, setCells(song, 0, [{ row: 0, track: 0, cell: cell(60) }, { row: 3, track: 2, cell: cell(62) }]));
    expect(song.patterns[0]!.rows[0]![0]!.note).toBe(60);
    expect(song.patterns[0]!.rows[3]![2]!.note).toBe(62);
    history.undo(song);
    expect(song.patterns[0]!.rows[0]![0]).toEqual(createEmptyCell());
    expect(song.patterns[0]!.rows[3]![2]).toEqual(createEmptyCell());
  });
});

describe('block editing', () => {
  it('copies the selection and pastes it at the cursor, as one undo step', () => {
    const { app, rows } = withBlock();
    type(app, SHIFT.down + SHIFT.right + COPY);
    expect(statusBar(app)).toContain('Copied 2 rows × 2 tracks');
    // The cursor ends on the selection's far corner (row 1, track 2); moving clears the selection.
    type(app, KEYS.down.repeat(7));
    app.pattern.track = 0;
    type(app, PASTE); // at row 8, track 0
    expect(rows[8]!.slice(0, 2)).toEqual(rows[0]!.slice(1, 3));
    expect(rows[9]!.slice(0, 2)).toEqual(rows[1]!.slice(1, 3));
    type(app, KEYS.undo);
    expect(rows[8]![0]).toEqual(createEmptyCell());
    expect(rows[9]![1]).toEqual(createEmptyCell());
  });

  it('copies the cell under the cursor when nothing is selected', () => {
    const { app, rows } = withBlock();
    type(app, COPY + KEYS.down.repeat(4) + PASTE);
    expect(rows[4]![1]).toEqual(rows[0]![1]);
    expect(rows[4]![2]).toEqual(createEmptyCell());
  });

  it('keeps copied cells apart from the pattern: later edits do not change the clipboard', () => {
    const { app, rows } = withBlock();
    type(app, COPY + KEYS.delete);
    expect(rows[0]![1]).toEqual(createEmptyCell());
    type(app, PASTE);
    expect(rows[0]![1]!.fx).toEqual({ cmd: '4', arg: 0x44 });
  });

  it('cuts: copies, then clears the block in one undo step', () => {
    const { app, rows } = withBlock();
    const before = structuredClone(rows.slice(0, 2));
    type(app, SHIFT.down + SHIFT.right + CUT);
    expect(statusBar(app)).toContain('Cut 2 rows × 2 tracks');
    expect([rows[0]![1], rows[0]![2], rows[1]![1], rows[1]![2]]).toEqual(new Array(4).fill(createEmptyCell()));
    type(app, KEYS.undo);
    expect(rows.slice(0, 2)).toEqual(before);
  });

  it('leaves out what falls past the last row or track when pasting', () => {
    const { app, rows } = withBlock();
    const last = app.song.patterns[0]!.length - 1;
    type(app, SHIFT.down + SHIFT.right + COPY + KEYS.end + KEYS.right.repeat(30) + PASTE);
    expect(app.pattern.track).toBe(5);
    expect(rows[last]![5]).toEqual(rows[0]![1]);
    expect(rows.length).toBe(last + 1);
    expect(rows[last]!.length).toBe(6);
  });

  it('says how to copy when pasting with nothing copied', () => {
    const { app, rows } = withBlock();
    const before = structuredClone(rows);
    type(app, PASTE);
    expect(statusBar(app)).toContain('Nothing copied yet');
    expect(rows).toEqual(before);
  });

  it('transposes the notes in the selection, leaving note-offs, empty cells and the top note alone', () => {
    const { app, rows } = withBlock();
    type(app, SHIFT.down + SHIFT.right + ALT_UP);
    expect([rows[0]![1]!.note, rows[0]![2]!.note, rows[1]![1]!.note, rows[1]![2]!.note]).toEqual([61, 65, NOTE_OFF, 127]);
    expect(rows[0]![1]!.inst).toBe(1);
    expect(rows[0]![1]!.fx).toEqual({ cmd: '4', arg: 0x44 });
    type(app, ALT_DOWN + ALT_DOWN);
    expect([rows[0]![1]!.note, rows[1]![2]!.note]).toEqual([59, 125]);
  });

  it('undoes a run of transposes in one step', () => {
    const { app, rows } = withBlock();
    type(app, ALT_UP + ALT_UP + ALT_UP);
    expect(rows[0]![1]!.note).toBe(63);
    type(app, KEYS.undo);
    expect(rows[0]![1]!.note).toBe(60);
  });

  it('reads Alt+arrows from terminals that send Alt as an ESC prefix', () => {
    const { app, rows } = withBlock();
    type(app, '\x1b\x1b[A');
    expect(rows[0]![1]!.note).toBe(61);
  });

  it('sends every pasted cell to the player', () => {
    const { app, player } = withBlock();
    type(app, SHIFT.right + COPY + KEYS.down.repeat(3));
    app.pattern.track = 1;
    type(app, PASTE);
    expect(player.edits.filter((e) => e.kind === 'setCell').map((e) => e.kind === 'setCell' && [e.row, e.track])).toEqual([
      [3, 1],
      [3, 2],
    ]);
  });
});

describe('effect names', () => {
  it('names the effect under the cursor in the sidebar', () => {
    const { app } = withBlock();
    type(app, KEYS.right.repeat(3)); // note → instrument → volume → effect
    expect(app.pattern.field).toBe('fx');
    expect(screenText(app).join('\n')).toContain('444 vibrato');
    app.song.patterns[0]!.rows[0]![1]!.fx = { cmd: 'Q', arg: 1 };
    expect(screenText(app).join('\n')).toContain('Q01 not an effect');
  });
});

describe('clearing with Delete and Backspace', () => {
  const full = () => cell(60, { inst: 1, vol: 0x20, fx: { cmd: '4', arg: 0x44 } });

  it.each([
    ['inst', 1, { inst: null }],
    ['vol', 2, { vol: null }],
    ['fx', 3, { fx: null }],
  ] as const)('clears only the %s column, with either key', (_, rights, cleared) => {
    for (const key of [KEYS.delete, KEYS.backspace]) {
      const { app, rows } = withBlock();
      type(app, KEYS.right.repeat(rights) + key);
      expect(rows[0]![1]).toEqual({ ...full(), ...cleared });
      expect(rows[1]![1]!.note).toBe(NOTE_OFF); // nothing pulled up
      type(app, KEYS.undo);
      expect(rows[0]![1]).toEqual(full());
    }
  });

  it('clears the whole cell with Delete on the note', () => {
    const { app, rows } = withBlock();
    type(app, KEYS.delete);
    expect(rows[0]![1]).toEqual(createEmptyCell());
    expect(rows[1]![1]!.note).toBe(NOTE_OFF);
  });

  it('clears the whole cell with Backspace on the note too, without moving the notes below', () => {
    const { app, rows } = withBlock();
    type(app, KEYS.backspace);
    expect(rows[0]![1]).toEqual(createEmptyCell());
    expect(rows[1]![1]!.note).toBe(NOTE_OFF);
  });
});
