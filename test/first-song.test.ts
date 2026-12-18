// Follows docs/first-song.md key by key, so the tutorial keeps working.
import { describe, expect, it } from 'vitest';
import { NOTE_OFF } from '../src/core/song';
import { flush, harness, KEYS, screenText, statusBar, type } from './app-harness';

const F = { 1: '\x1bOP', 2: '\x1bOQ', 3: '\x1bOR', 4: '\x1bOS' };
const CTRL_UP = '\x1b[1;5A';
const SHIFT_DOWN = '\x1b[1;2B';
const SHIFT_RIGHT = '\x1b[1;2C';
const CUT = '\x18';
const COPY = '\x03';
const PASTE = '\x16';
const toTrack = (n: number) => KEYS.right.repeat(4 * n);

describe('the first-song tutorial', () => {
  it('works as written', async () => {
    const { app, files } = harness({ path: '/home/me/my-song.json' });
    const pat = (i: number) => app.song.patterns[i]!.rows;
    const notes = (i: number, track: number) => pat(i).map((r) => r[track]!.note);

    // 1. The starter instruments.
    expect(app.song.instruments.flatMap((inst, slot) => (inst ? [`${slot} ${inst.name}`] : []))).toEqual(['1 lead', '2 thin lead', '3 sub bass', '8 blip kick']);
    expect(screenText(app)[2]).toContain('LEN 40');

    // 2. Play some notes, then cut them.
    type(app, 'zcb');
    expect(notes(0, 0).slice(0, 3)).toEqual([60, 64, 67]);
    type(app, KEYS.up.repeat(3) + SHIFT_DOWN.repeat(2) + CUT);
    expect(notes(0, 0).slice(0, 3)).toEqual([null, null, null]);

    // 3. Make an 808 kit in slot 04.
    type(app, F[2] + ']]]');
    expect(app.pattern.instrument).toBe(4);
    expect(app.song.instruments[4]).toBeNull();
    type(app, F[3]);
    for (let i = 0; i < 10 && app.kits.kit.name !== '808'; i++) type(app, KEYS.pageDown);
    expect(app.kits.kit.name).toBe('808');
    type(app, KEYS.enter);
    expect(app.song.instruments[4]!.kind).toBe('kit');

    // 4. A kick on every beat, a snare on 2 and 4.
    type(app, F[1]);
    app.pattern.row = 0;
    expect(app.pattern.track).toBe(0);
    type(app, CTRL_UP.repeat(3));
    expect(app.pattern.step).toBe(4);
    type(app, 'z'.repeat(16));
    expect(notes(0, 0).flatMap((n, r) => (n === null ? [] : [r]))).toEqual(Array.from({ length: 16 }, (_, i) => i * 4));
    expect(pat(0)[0]![0]!.inst).toBe(4);
    type(app, toTrack(1));
    app.pattern.row = 4;
    type(app, CTRL_UP.repeat(4));
    expect(app.pattern.step).toBe(8);
    type(app, 'x'.repeat(8));
    expect(notes(0, 1).flatMap((n, r) => (n === null ? [] : [r]))).toEqual([4, 12, 20, 28, 36, 44, 52, 60]);

    // 5. Bass on track 3, one note quieter.
    type(app, toTrack(1));
    app.pattern.row = 0;
    type(app, '\x1b[1;5B'.repeat(4));
    expect(app.pattern.step).toBe(4);
    for (let i = 0; i < 10 && app.pattern.instrument !== 3; i++) type(app, '[');
    expect(screenText(app)[2]).toContain('03  sub bass');
    type(app, '-zzvvbbnn');
    expect(notes(0, 2).filter((n) => n !== null)).toEqual([48, 48, 53, 53, 55, 55, 57, 57]);
    app.pattern.row = 4;
    type(app, KEYS.right + KEYS.right + '20'); // the volume column, after the instrument column
    expect(pat(0)[4]![2]!.vol).toBe(0x20);

    // 6. A melody with an arpeggio on track 4.
    app.pattern.track = 2;
    app.pattern.field = 'note';
    type(app, toTrack(1));
    app.pattern.row = 0;
    for (let i = 0; i < 10 && app.pattern.instrument !== 1; i++) type(app, ']');
    type(app, '+' + '\x1b[1;5B'.repeat(2) + 'qwer');
    expect(app.pattern.step).toBe(2);
    expect(notes(0, 3).filter((n) => n !== null)).toEqual([72, 74, 76, 77]);
    app.pattern.row = 0;
    type(app, KEYS.right.repeat(3) + '047');
    expect(pat(0)[0]![3]!.fx).toEqual({ cmd: '0', arg: 0x47 });
    expect(screenText(app).join('\n')).toContain('047 arpeggio');

    // 7. A second pattern in the order list, with the drums and bass copied over.
    type(app, F[4] + KEYS.insert + '+');
    expect(app.song.order).toEqual([0, 1]);
    type(app, KEYS.up + F[1]);
    expect(app.pattern.order).toBe(0);
    app.pattern.row = 0;
    app.pattern.track = 0;
    app.pattern.field = 'note';
    type(app, SHIFT_RIGHT.repeat(2) + SHIFT_DOWN.repeat(63) + COPY);
    expect(statusBar(app)).toContain('Copied 64 rows × 3 tracks');
    type(app, F[4] + KEYS.down + F[1]);
    expect(screenText(app)[2]).toContain('PAT 01');
    app.pattern.row = 0;
    app.pattern.track = 0;
    type(app, PASTE);
    for (const t of [0, 1, 2]) expect(notes(1, t)).toEqual(notes(0, t));
    expect(notes(1, 3).every((n) => n === null)).toBe(true);

    // 8. Save; no note-offs slipped in along the way.
    type(app, KEYS.save);
    await flush();
    expect(files.text('/home/me/my-song.json')).toContain('"version":1');
    expect(app.song.patterns.flatMap((p) => p.rows.flat()).some((c) => c.note === NOTE_OFF)).toBe(false);
  });
});
