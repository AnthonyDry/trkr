import { describe, expect, it } from 'vitest';
import { createEmptyPattern } from '../src/core/song';
import { activity, formatLength } from '../src/tui/screens/song';
import { NIGHT } from '../src/tui/theme';
import { newFrame } from '../src/tui/app';
import { engineStatus, flush, harness, KEYS, screenText, statusBar, type } from './app-harness';
import { brailleScope } from '../src/tui/output-view';

function songScreen() {
  const h = harness();
  const { song } = h.app;
  song.patterns = [0, 1, 2].map((i) => createEmptyPattern(16, `p${i}`));
  song.order = [0, 1, 2, 1];
  song.loop = null;
  h.app.screen = 3;
  return h;
}

describe('moving through the order list', () => {
  it('moves the cursor, shared with the Pattern screen, and stops at the ends', () => {
    const { app } = songScreen();
    type(app, KEYS.down + KEYS.down);
    expect(app.pattern.order).toBe(2);
    expect(app.pattern.patternIndex).toBe(2);
    type(app, KEYS.pageDown);
    expect(app.pattern.order).toBe(3);
    type(app, KEYS.home);
    expect(app.pattern.order).toBe(0);
    type(app, KEYS.up);
    expect(app.pattern.order).toBe(0);
    type(app, KEYS.end);
    expect(statusBar(app)).toContain('ORD 03 · PAT 01');
  });

  it('plays the song from the entry under the cursor with Enter', () => {
    const { app, player } = songScreen();
    type(app, KEYS.down + KEYS.down + KEYS.enter);
    expect(player.plays).toEqual([{ from: { order: 2, row: 0 }, patternLoop: false }]);
  });
});

describe('editing the order list', () => {
  it('+ and − change the pattern of an entry; + past the last adds an empty pattern, which undo removes', () => {
    const { app } = songScreen();
    type(app, KEYS.down + '+');
    expect(app.song.order).toEqual([0, 2, 2, 1]);
    type(app, '+');
    expect(app.song.order).toEqual([0, 3, 2, 1]);
    expect(app.song.patterns).toHaveLength(4);
    expect(app.song.patterns[3]!.length).toBe(16); // as long as the pattern it replaced
    expect(statusBar(app)).toContain('Pattern 03 is new and empty');
    type(app, '---');
    expect(app.song.order).toEqual([0, 0, 2, 1]);
    type(app, '-');
    expect(app.song.order[1]).toBe(0); // no pattern below 00
    type(app, KEYS.undo.repeat(4));
    expect(app.song.order).toEqual([0, 2, 2, 1]);
    expect(app.song.patterns).toHaveLength(3);
  });

  it('Insert repeats the entry below it; Delete removes it but never the last one', () => {
    const { app } = songScreen();
    type(app, KEYS.down + KEYS.insert);
    expect(app.song.order).toEqual([0, 1, 1, 2, 1]);
    expect(app.pattern.order).toBe(2);
    type(app, KEYS.delete + KEYS.delete);
    expect(app.song.order).toEqual([0, 1, 1]);
    expect(app.pattern.order).toBe(2);
    type(app, KEYS.backspace + KEYS.backspace);
    expect(app.song.order).toEqual([0]);
    type(app, KEYS.delete);
    expect(app.song.order).toEqual([0]);
    expect(statusBar(app)).toContain('needs at least one order entry');
  });

  it('keeps the loop on the same entries when entries are added or removed around it', () => {
    const { app } = songScreen();
    app.song.loop = [1, 2];
    type(app, KEYS.insert); // after entry 0, before the loop
    expect(app.song.loop).toEqual([2, 3]);
    type(app, KEYS.down + KEYS.insert); // after the loop's first entry: inside it
    expect(app.song.loop).toEqual([2, 4]);
    type(app, KEYS.end + KEYS.insert); // after it
    expect(app.song.order).toHaveLength(7);
    expect(app.song.loop).toEqual([2, 4]);
    type(app, KEYS.home + KEYS.delete); // before it
    expect(app.song.loop).toEqual([1, 3]);
    type(app, KEYS.down + KEYS.delete + KEYS.delete); // inside it
    expect(app.song.loop).toEqual([1, 1]);
    type(app, KEYS.up + KEYS.down + KEYS.delete); // the last entry of the loop
    expect(app.song.loop).toBeNull();
  });

  it('L starts a loop, stretches it to the cursor, and turns it off from inside', () => {
    const { app } = songScreen();
    type(app, KEYS.down + 'l');
    expect(app.song.loop).toEqual([1, 1]);
    expect(screenText(app)[2]).toContain('LOOP 01–01');
    type(app, KEYS.down + KEYS.down + 'L');
    expect(app.song.loop).toEqual([1, 3]);
    type(app, KEYS.home + 'l');
    expect(app.song.loop).toEqual([0, 3]);
    type(app, KEYS.down + 'l');
    expect(app.song.loop).toBeNull();
    expect(screenText(app)[2]).toContain('NO LOOP');
    type(app, KEYS.undo);
    expect(app.song.loop).toEqual([0, 3]);
  });

  it('sends every change to the audio worker', () => {
    const { app, player } = songScreen();
    type(app, 'l' + KEYS.insert);
    expect(player.edits.map((e) => e.kind)).toEqual(['setOrder', 'setOrder']);
  });
});

describe('song and pattern settings', () => {
  it('names a pattern with N, and the song with S', () => {
    const { app } = songScreen();
    type(app, KEYS.down + 'n');
    expect(statusBar(app)).toContain('Name of pattern 01  p1');
    type(app, KEYS.clearLine + 'verse' + KEYS.enter);
    expect(app.song.patterns[1]!.name).toBe('verse');
    type(app, 's' + KEYS.clearLine + 'my tune' + KEYS.enter);
    expect(app.song.name).toBe('my tune');
    expect(screenText(app)[2]).toContain('SONG my tune');
    type(app, 's' + KEYS.clearLine + KEYS.enter);
    expect(app.song.name).toBe('untitled');
  });

  it('sets a pattern’s rows with R, keeping the notes that still fit, and undo brings back the rest', () => {
    const { app } = songScreen();
    app.song.patterns[0]!.rows[2]![0] = { note: 60, inst: 1, vol: null, fx: null };
    app.song.patterns[0]!.rows[10]![0] = { note: 62, inst: 1, vol: null, fx: null };
    type(app, 'r' + KEYS.clearLine + '8' + KEYS.enter);
    expect(app.song.patterns[0]!.length).toBe(8);
    expect(app.song.patterns[0]!.rows).toHaveLength(8);
    expect(app.song.patterns[0]!.rows[2]![0]!.note).toBe(60);
    type(app, 'r' + KEYS.clearLine + '32' + KEYS.enter);
    expect(app.song.patterns[0]!.rows).toHaveLength(32);
    expect(app.song.patterns[0]!.rows[10]![0]!.note).toBeNull();
    type(app, KEYS.undo + KEYS.undo);
    expect(app.song.patterns[0]!.rows[10]![0]!.note).toBe(62);
  });

  it('sets the tempo with T and rows per beat with B, refusing values out of range', () => {
    const { app, player } = songScreen();
    type(app, 't' + KEYS.clearLine + '140' + KEYS.enter);
    expect(app.song.bpm).toBe(140);
    expect(player.edits.at(-1)).toEqual({ kind: 'setSongInfo', info: { bpm: 140 } });
    type(app, 't' + KEYS.clearLine + '999' + KEYS.enter);
    expect(app.song.bpm).toBe(140);
    expect(statusBar(app)).toContain('BPM must be a whole number from 32 to 300');
    type(app, 'b' + KEYS.clearLine + '3' + KEYS.enter);
    expect(app.song.rowsPerBeat).toBe(3);
    type(app, 'b' + KEYS.clearLine + 'x' + KEYS.enter);
    expect(statusBar(app)).toContain('Rows per beat must be');
  });

  it('cancels a prompt with Escape, without stopping or changing anything', () => {
    const { app, player } = songScreen();
    type(app, 't');
    type(app, '99');
    type(app, KEYS.escape);
    expect(app.prompting).toBe(false);
    expect(app.song.bpm).toBe(125);
    expect(player.stops).toBe(0);
  });

  it('does not mark the song changed when a value is entered unchanged', () => {
    const { app } = songScreen();
    type(app, 't' + KEYS.enter);
    expect(app.dirty).toBe(false);
  });
});

describe('drawing', () => {
  it('lists each pattern once with its length and uses, and scrolls a long order list', async () => {
    const { app } = songScreen();
    // Tall enough for the pattern list to show every pattern under the OUTPUT box.
    let lines = screenText(app, 92, 40);
    expect(lines.join('\n')).toMatch(/01 p1 +16 rows {2}×2/);
    app.song.order = Array.from({ length: 60 }, (_, i) => i % 3);
    app.pattern.order = 50;
    lines = screenText(app);
    expect(lines.join('\n')).toContain('▸32');
    expect(lines.join('\n')).not.toContain(' 00   00 ');
    await flush();
  });

  it('shows all key hints on a tall terminal and the first two on a short one', () => {
    const { app } = songScreen();
    expect(screenText(app, 92, 34).join('\n')).toContain('+/− pattern');
    expect(screenText(app, 92, 24).join('\n')).not.toContain('+/− pattern');
  });

  it('measures activity per third of a pattern, weighted by volume, in the most used instrument’s colour', () => {
    const p = createEmptyPattern(12);
    expect(activity(p, 0)).toEqual({ text: '···', colour: NIGHT.dim });
    for (let r = 0; r < 4; r++) p.rows[r]![0] = { note: 60, inst: 3, vol: null, fx: null }; // every row of the first third
    p.rows[4]![0] = { note: 60, inst: 3, vol: 0x10, fx: null }; // one quiet note in the second
    p.rows[5]![0] = { note: -1, inst: 4, vol: null, fx: null }; // a note-off doesn't count
    const a = activity(p, 0);
    expect(a.text).toBe('█▁ ');
    expect(a.colour).toBe('#7dcfff');
  });

  it('formats song lengths as minutes and seconds', () => {
    expect(formatLength(0)).toBe('0:00');
    expect(formatLength(61.6)).toBe('1:02');
  });
});

const TAB = '\t';
const SHIFT_TAB = '\x1b[Z';
const SHIFT_RIGHT = '\x1b[1;2C';
const SHIFT_LEFT = '\x1b[1;2D';

describe('adding entries', () => {
  it('A repeats the entry’s pattern after it, like Insert', () => {
    const { app } = songScreen();
    type(app, KEYS.down + 'a');
    expect(app.song.order).toEqual([0, 1, 1, 2, 1]);
    expect(app.pattern.order).toBe(2);
  });

  it('D adds a copy of the entry’s pattern as a new pattern after it, which one undo takes back', () => {
    const { app, player } = songScreen();
    app.song.patterns[1]!.rows[3]![2] = { note: 60, inst: 1, vol: null, fx: null };
    app.song.loop = [2, 3];
    type(app, KEYS.down + 'd');
    expect(app.song.order).toEqual([0, 1, 3, 2, 1]);
    expect(app.song.loop).toEqual([3, 4]);
    expect(app.song.patterns[3]).toEqual(app.song.patterns[1]);
    expect(app.song.patterns[3]).not.toBe(app.song.patterns[1]);
    expect(app.pattern.order).toBe(2);
    expect(statusBar(app)).toContain('Pattern 03 is a copy to change');
    expect(player.edits.map((e) => e.kind).slice(-2)).toEqual(['setPattern', 'setOrder']);
    type(app, KEYS.undo);
    expect(app.song.order).toEqual([0, 1, 2, 1]);
    expect(app.song.patterns).toHaveLength(3);
    expect(app.song.loop).toEqual([2, 3]);
  });

  it('has an add line after the last entry: Enter or A there adds a new, empty pattern at the end', () => {
    const { app } = songScreen();
    app.song.patterns[2]!.rows[0]![0] = { note: 60, inst: 1, vol: null, fx: null };
    type(app, KEYS.end + KEYS.down);
    expect(app.songScreen.onAdd).toBe(true);
    expect(screenText(app).join('\n')).toContain('▸+  add a new pattern');
    type(app, KEYS.delete + '+' + 'l');
    expect(app.song.order).toEqual([0, 1, 2, 1]); // nothing to remove, change or loop there
    expect(app.song.loop).toBeNull();
    type(app, KEYS.enter);
    expect(app.song.order).toEqual([0, 1, 2, 1, 3]);
    expect(app.song.patterns[3]).toEqual(createEmptyPattern(16));
    expect(app.songScreen.onAdd).toBe(false);
    expect(app.pattern.order).toBe(4);
    type(app, KEYS.down + 'a');
    expect(app.song.order).toEqual([0, 1, 2, 1, 3, 4]);
    type(app, KEYS.down + KEYS.up);
    expect(app.songScreen.onAdd).toBe(false);
    expect(app.pattern.order).toBe(5);
  });

  it('refuses a new pattern when there are 256', () => {
    const { app } = songScreen();
    app.song.patterns = Array.from({ length: 256 }, () => createEmptyPattern(16));
    type(app, 'd');
    expect(app.song.order).toEqual([0, 1, 2, 1]);
    expect(statusBar(app)).toContain('already 256 patterns');
  });
});

describe('the SONG and PATTERN boxes', () => {
  it('Tab goes from the order list to SONG, PATTERN and back; Shift+Tab goes the other way', () => {
    const { app } = songScreen();
    expect(app.songScreen.area).toBe('order');
    type(app, TAB);
    expect(app.songScreen.area).toBe('song');
    type(app, TAB);
    expect(app.songScreen.area).toBe('pattern');
    type(app, TAB);
    expect(app.songScreen.area).toBe('order');
    type(app, SHIFT_TAB);
    expect(app.songScreen.area).toBe('pattern');
  });

  it('shows the tempo and the pattern’s settings, outlining the box that has the keys', () => {
    const { app } = songScreen();
    app.song.bpm = 133;
    type(app, KEYS.down);
    let text = screenText(app).join('\n');
    expect(text).toContain('BPM        133');
    expect(text).toContain('PATTERN 01');
    expect(text).toContain('Name       p1');
    expect(text).toContain('Used       ×2 in the order');
    type(app, TAB);
    text = screenText(app).join('\n');
    expect(text).toContain('▸BPM');
    expect(statusBar(app)).toContain('←→  change');
  });

  it('changes BPM with ←→ (Shift by 10) as one undo step, within its range', () => {
    const { app } = songScreen();
    app.song.bpm = 125;
    type(app, TAB + KEYS.right + KEYS.right + SHIFT_RIGHT);
    expect(app.song.bpm).toBe(137);
    type(app, KEYS.undo);
    expect(app.song.bpm).toBe(125);
    app.song.bpm = 295;
    type(app, SHIFT_RIGHT);
    expect(app.song.bpm).toBe(300);
    type(app, SHIFT_LEFT);
    expect(app.song.bpm).toBe(290);
  });

  it('keeps separate undo steps for separate settings', () => {
    const { app } = songScreen();
    app.song.bpm = 125;
    app.song.rowsPerBeat = 4;
    type(app, TAB + KEYS.right + KEYS.down + KEYS.right);
    expect([app.song.bpm, app.song.rowsPerBeat]).toEqual([126, 5]);
    type(app, KEYS.undo);
    expect([app.song.bpm, app.song.rowsPerBeat]).toEqual([126, 4]);
  });

  it('changes the pattern’s rows with ←→, Shift by a bar', () => {
    const { app } = songScreen();
    type(app, TAB + TAB + KEYS.right);
    expect(app.song.patterns[0]!.length).toBe(17);
    type(app, SHIFT_LEFT);
    expect(app.song.patterns[0]!.length).toBe(1);
    type(app, KEYS.left);
    expect(app.song.patterns[0]!.length).toBe(1);
  });

  it('Enter types a value, and names have no ←→', () => {
    const { app } = songScreen();
    type(app, TAB + KEYS.up + KEYS.right);
    expect(statusBar(app)).toContain('Press Enter to type the name');
    type(app, KEYS.enter + KEYS.clearLine + 'tune' + KEYS.enter);
    expect(app.song.name).toBe('tune');
    type(app, TAB + KEYS.up + KEYS.enter + KEYS.clearLine + 'verse' + KEYS.enter);
    expect(app.song.patterns[0]!.name).toBe('verse');
  });

  it('keeps the letters for settings working from the boxes', () => {
    const { app } = songScreen();
    type(app, TAB + 't' + KEYS.clearLine + '99' + KEYS.enter);
    expect(app.song.bpm).toBe(99);
  });
});

describe('the OUTPUT box', () => {
  const SINE = Array.from({ length: 128 }, (_, i) => 0.9 * Math.sin((i / 128) * 6 * Math.PI));
  const titles = (lines: string[]) => lines.flatMap((l) => [...l.matchAll(/╭─ ([A-Z]+)/g)].map((m) => m[1]));
  const playing = () => {
    const h = songScreen();
    type(h.app, ' ');
    h.app.onStatus(engineStatus({ playing: true, position: { order: 0, row: 0 }, wave: SINE, peakLeft: 1, peakRight: 10 ** (-30 / 20), limiterGain: 0.5 }));
    return h;
  };

  it('sits between ARRANGEMENT and PATTERNS, with the scope, meters, their scale and the limiter', () => {
    const { app } = playing();
    const lines = screenText(app, 92, 34);
    expect(titles(lines)).toEqual(['ORDER', 'SONG', 'PATTERN', 'ARRANGEMENT', 'OUTPUT', 'PATTERNS']);
    const y = lines.findIndex((l) => l.includes('╭─ OUTPUT'));
    const inside = lines.slice(y + 1, y + 5).map((l) => l.slice(29, 90));
    // The scope takes the left of the box: 32 columns at this width.
    expect(inside.map((l) => l.slice(0, 32))).toEqual(brailleScope(SINE, 32));
    expect(inside[0]!.slice(35)).toBe(`L ${'■'.repeat(24)}`);
    expect(inside[1]!.slice(35)).toBe(`R ${'■'.repeat(24)}`);
    expect(inside[2]!.slice(35)).toBe('  −36     −24     −12    0');
    expect(inside[3]!.slice(35).trimEnd()).toBe('  LIMIT −6.0 dB');
    expect(lines[y + 5]).toMatch(/╰─+╯/);

    const buf = newFrame(92, 34);
    app.draw(buf);
    expect(buf.get(29, y + 2).fg).toBe(NIGHT.accent2);
    // The right meter lights 4 of 24 cells for -30 dB; the limiter is red at 6 dB.
    const right = Array.from({ length: 24 }, (_, i) => buf.get(66 + i, y + 2).fg);
    expect(right.slice(0, 4)).toEqual(new Array(4).fill(NIGHT.green));
    expect(right.slice(4)).toEqual(new Array(20).fill(NIGHT.meterOff));
    expect(buf.get(66 + 23, y + 1).fg).toBe(NIGHT.red);
    expect(buf.get(66, y + 4).fg).toBe(NIGHT.red);
  });

  it('shows a dim flat line and dark meters while stopped', () => {
    const { app } = songScreen();
    const buf = newFrame(92, 34);
    app.draw(buf);
    const lines = buf.lines();
    const y = lines.findIndex((l) => l.includes('╭─ OUTPUT'));
    expect(lines[y + 3]!.slice(29, 61)).toBe('⠉'.repeat(32));
    expect(buf.get(29, y + 3).fg).toBe(NIGHT.dim);
    expect(buf.get(66, y + 1).fg).toBe(NIGHT.meterOff);
    expect(lines[y + 4]).toContain('LIMIT  —');
  });

  it('is dropped before the arrangement on short terminals', () => {
    const { app } = playing();
    // Below MIN_HEIGHT the app draws nothing but a note; the layout still copes, should that change.
    app.minHeight = 14;
    // 24 rows: no room for the settings boxes; the output still fits under the arrangement.
    expect(titles(screenText(app, 92, 24))).toEqual(['ORDER', 'ARRANGEMENT', 'OUTPUT']);
    // With the settings boxes showing, the arrangement keeps the room.
    type(app, '\t');
    expect(titles(screenText(app, 92, 24))).toEqual(['ORDER', 'SONG', 'PATTERN', 'ARRANGEMENT']);
    type(app, '\x1b[Z');
    expect(titles(screenText(app, 92, 20))).toEqual(['ORDER', 'ARRANGEMENT']);
  });
});
