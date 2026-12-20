import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createStarterSong } from '../src/core/demo';
import type { SongEdit } from '../src/core/edits';
import { createEmptyPattern, NOTE_OFF, type Cell } from '../src/core/song';
import type { SongPosition } from '../src/engine/sequencer';
import { renderSong } from '../src/engine/engine';
import { App, newFrame, type PlaybackControl } from '../src/tui/app';
import { InputParser, isKey, key, type Key } from '../src/tui/input';
import { gridLayout, meterSegments, panelWidth } from '../src/tui/screens/pattern';
import { brailleScope } from '../src/tui/output-view';
import { NIGHT } from '../src/tui/theme';
import type { CellBuffer } from '../src/tui/screen';
import { engineStatus, harness } from './app-harness';
import { channel, peak } from './helpers';

class FakePlayer implements PlaybackControl {
  plays: [SongPosition, boolean, boolean][] = [];
  stops = 0;
  edits: SongEdit[] = [];
  play(from: SongPosition, loop: boolean, patternLoop: boolean) {
    this.plays.push([from, loop, patternLoop]);
  }
  stop() {
    this.stops++;
  }
  edit(edit: SongEdit) {
    this.edits.push(edit);
  }
  previews: [number, number][] = [];
  preview(slot: number, note: number) {
    this.previews.push([slot, note]);
  }
}

function setup(options: { path?: string | null; player?: FakePlayer | null; writeFile?: (p: string, t: string | Uint8Array) => Promise<void> } = {}) {
  const player = options.player === undefined ? new FakePlayer() : options.player;
  const saved: [string, string][] = [];
  let now = 0;
  const app = new App({
    song: createStarterSong(),
    path: options.path === undefined ? '/songs/new.json' : options.path,
    player,
    audioError: 'no sound card',
    writeFile: options.writeFile ?? (async (p, t) => void saved.push([p, String(t)])),
    now: () => now,
  });
  return { app, player, saved, advance: (ms: number) => (now += ms) };
}

/** Types raw terminal input, as a person at the keyboard would. */
function type(app: App, data: string): void {
  const parser = new InputParser();
  const events = [...parser.feed(data), ...parser.flush()];
  for (const e of events) if (isKey(e)) app.handleKey(e);
}

const cell = (app: App, row: number, track: number): Cell => app.song.patterns[0]!.rows[row]![track]!;
const press = (app: App, name: string, mods: Partial<Key> = {}) => app.handleKey(key(name, mods));
const screenText = (app: App, width = 92, height = 34) => {
  const buf = newFrame(width, height);
  app.draw(buf);
  return buf;
};

describe('pattern editing', () => {
  it('enters notes with the piano keys at the current octave, with the current instrument, and steps down', () => {
    const { app } = setup();
    type(app, 'zq');
    expect(cell(app, 0, 0)).toEqual({ note: 60, inst: 1, vol: null, fx: null });
    expect(cell(app, 1, 0)).toEqual({ note: 72, inst: 1, vol: null, fx: null });
    expect(app.pattern.row).toBe(2);
  });

  it('changes octave with + and -, within 0 to 8', () => {
    const { app } = setup();
    type(app, '-z');
    expect(cell(app, 0, 0).note).toBe(48);
    type(app, '+'.repeat(20));
    expect(app.pattern.octave).toBe(8);
    type(app, 'u'); // B9 is above the highest MIDI note: ignored
    expect(cell(app, 1, 0).note).toBeNull();
    type(app, '-'.repeat(20));
    expect(app.pattern.octave).toBe(0);
  });

  it('enters note-off with 1 and §, without an instrument', () => {
    const { app } = setup();
    type(app, 'z');
    app.pattern.row = 0;
    type(app, '1§');
    expect(cell(app, 0, 0)).toEqual({ note: NOTE_OFF, inst: null, vol: null, fx: null });
    expect(cell(app, 1, 0).note).toBe(NOTE_OFF);
  });

  it('uses the step size, including step 0, set with Ctrl+Up and Ctrl+Down', () => {
    const { app } = setup();
    type(app, '\x1b[1;5A\x1b[1;5A'); // step 3
    expect(app.pattern.step).toBe(3);
    type(app, 'zz');
    expect(app.pattern.row).toBe(6);
    expect(cell(app, 3, 0).note).toBe(60);
    for (let i = 0; i < 5; i++) press(app, 'down', { ctrl: true });
    expect(app.pattern.step).toBe(0);
    type(app, 'x');
    expect(app.pattern.row).toBe(6);
  });

  it('moves through the fields of all six tracks with the arrows, and wraps from the last row', () => {
    const { app } = setup();
    press(app, 'left');
    expect([app.pattern.track, app.pattern.field]).toEqual([0, 'note']);
    for (let i = 0; i < 5; i++) press(app, 'right');
    expect([app.pattern.track, app.pattern.field]).toEqual([1, 'inst']);
    for (let i = 0; i < 30; i++) press(app, 'right');
    expect([app.pattern.track, app.pattern.field]).toEqual([5, 'fx']);
    press(app, 'end');
    press(app, 'down');
    expect(app.pattern.row).toBe(0);
    press(app, 'pagedown');
    expect(app.pattern.row).toBe(16);
    press(app, 'end');
    expect(app.pattern.row).toBe(63);
    press(app, 'pageup');
    expect(app.pattern.row).toBe(47);
    press(app, 'home');
    expect(app.pattern.row).toBe(0);
  });

  it('types hex into the instrument and volume fields, shifting digits in, without moving', () => {
    const { app } = setup();
    press(app, 'right');
    type(app, '1f');
    expect(cell(app, 0, 0).inst).toBe(0x1f);
    press(app, 'right');
    type(app, '7f'); // volume tops out at 40
    expect(cell(app, 0, 0).vol).toBe(0x40);
    type(app, '2');
    expect(cell(app, 0, 0).vol).toBe(0x02);
    type(app, 'g'); // not hex: ignored
    expect(cell(app, 0, 0).vol).toBe(0x02);
    expect(app.pattern.row).toBe(0);
  });

  it('types effects as a command letter and two hex digits', () => {
    const { app } = setup();
    for (let i = 0; i < 3; i++) press(app, 'right');
    type(app, 'a04');
    expect(cell(app, 0, 0).fx).toEqual({ cmd: 'A', arg: 0x04 });
    type(app, 'r03');
    expect(cell(app, 0, 0).fx).toEqual({ cmd: 'R', arg: 0x03 });
    type(app, '4');
    expect(cell(app, 0, 0).fx).toEqual({ cmd: '4', arg: 0x03 });
    press(app, 'down');
    press(app, 'up'); // moving starts again at the command
    type(app, '3g'); // a command, then a non-hex digit is ignored
    expect(cell(app, 0, 0).fx).toEqual({ cmd: '3', arg: 0x03 });
    type(app, 'f');
    expect(cell(app, 0, 0).fx).toEqual({ cmd: '3', arg: 0xf3 });
  });

  it('clears a cell with Delete or Backspace, leaving the rows below where they are', () => {
    const { app } = setup();
    type(app, 'zxc');
    app.pattern.row = 0;
    press(app, 'delete');
    expect(cell(app, 0, 0).note).toBeNull();
    app.pattern.row = 1;
    press(app, 'backspace');
    expect([0, 1, 2].map((r) => cell(app, r, 0).note)).toEqual([null, null, 64]);
  });

  it('changes the current instrument with [ and ], skipping empty slots', () => {
    const { app } = setup();
    type(app, ']');
    expect(app.pattern.instrument).toBe(2);
    type(app, ']]');
    expect(app.pattern.instrument).toBe(8);
    type(app, ']');
    expect(app.pattern.instrument).toBe(1); // wraps around
    type(app, '[');
    expect(app.pattern.instrument).toBe(8);
  });

  it('changes the note’s instrument with [ or ] on a note, and the next note gets it too', () => {
    const { app } = setup();
    type(app, 'z');
    app.pattern.row = 0;
    type(app, ']');
    expect(cell(app, 0, 0).inst).toBe(2);
    expect(app.pattern.instrument).toBe(2);
    app.pattern.row = 4;
    type(app, 'x');
    expect(cell(app, 4, 0)).toMatchObject({ note: 62, inst: 2 });
  });

  it('starts from the note’s own instrument, not the current one', () => {
    const { app } = setup();
    type(app, 'z');
    app.pattern.row = 0;
    app.pattern.instrument = 8;
    type(app, ']');
    expect(cell(app, 0, 0).inst).toBe(2); // 01 → 02, not 08 → 01
    expect(app.pattern.instrument).toBe(2);
  });

  it('makes an instrument typed into the instrument column the current one', () => {
    const { app } = setup();
    type(app, 'z');
    app.pattern.row = 0;
    type(app, '\x1b[C' + '03');
    expect(cell(app, 0, 0).inst).toBe(3);
    expect(app.pattern.instrument).toBe(3);
    app.pattern.field = 'note';
    app.pattern.row = 1;
    type(app, 'c');
    expect(cell(app, 1, 0)).toMatchObject({ note: 64, inst: 3 });
    expect(screenText(app).lines()[2]).toContain('INST  03  sub bass');
  });

  it('selects with Shift+arrows, and a plain move drops the selection', () => {
    const { app } = setup();
    type(app, '\x1b[1;2B\x1b[1;2B\x1b[1;2C');
    expect(app.pattern.selection).toEqual({ rows: [0, 2], tracks: [0, 1] });
    const text = screenText(app).lines();
    expect(text[33]).toContain('3×2 SELECTED');
    expect(text.join('\n')).toContain('rows 00–02');
    press(app, 'down');
    expect(app.pattern.selection).toBeNull();
  });

  it('undoes and redoes with Ctrl+Z and Ctrl+Y, and tells the audio worker', () => {
    const { app, player } = setup();
    type(app, 'z');
    type(app, '\x1a');
    expect(cell(app, 0, 0).note).toBeNull();
    expect(player!.edits.at(-1)).toMatchObject({ kind: 'setCell', cell: { note: null } });
    type(app, '\x19');
    expect(cell(app, 0, 0).note).toBe(60);
    expect(player!.edits.at(-1)).toMatchObject({ kind: 'setCell', cell: { note: 60 } });
  });

  it('mutes and solos the cursor’s track with F9 and F10, and shows it', () => {
    const { app, player } = setup();
    press(app, 'right', {});
    for (let i = 0; i < 4; i++) press(app, 'right');
    type(app, '\x1b[20~');
    expect(app.song.tracks[1]!.mute).toBe(true);
    expect(player!.edits).toContainEqual({ kind: 'setTrack', track: 1, settings: { mute: true } });
    const buf = screenText(app);
    const m = buf.lines()[5]!.indexOf('M', 20);
    expect(buf.get(m, 5).bg).toBe(NIGHT.red);
    type(app, '\x1b[21~');
    expect(app.song.tracks[1]!.solo).toBe(true);
    expect(app.history.canUndo).toBe(false); // mute and solo are not edits
  });
});

describe('six tracks on narrow terminals', () => {
  it('shows every track with the sidebar when there is room, else every track, else at least 4', () => {
    expect(gridLayout(124)).toEqual({ tracks: 6, sidebar: true });
    expect(gridLayout(123)).toEqual({ tracks: 6, sidebar: false });
    expect(gridLayout(101)).toEqual({ tracks: 6, sidebar: false });
    expect(gridLayout(100)).toEqual({ tracks: 4, sidebar: true });
    expect(gridLayout(92)).toEqual({ tracks: 4, sidebar: true });
    expect(gridLayout(91)).toEqual({ tracks: 5, sidebar: false });
    expect(gridLayout(80)).toEqual({ tracks: 4, sidebar: false });
    expect(gridLayout(70)).toEqual({ tracks: 4, sidebar: false });
  });

  it('scrolls sideways to keep the cursor’s track in view, with arrows toward hidden tracks', () => {
    const { app } = setup();
    const header = () => screenText(app).lines()[5]!;
    const border = () => screenText(app).lines()[4]!;
    expect(header()).toMatch(/│ 1 .*│ 4 /);
    expect(border()[1]).toBe(' ');
    expect(border()[69]).toBe('▸');
    type(app, '\t\t\t\t');
    expect(app.pattern.track).toBe(4);
    expect(header()).toMatch(/│ 2 .*│ 5 /);
    expect(border()[1]).toBe('◂');
    expect(border()[69]).toBe('▸');
    type(app, '\t');
    expect(header()).toMatch(/│ 3 .*│ 6 /);
    expect(border()[69]).toBe(' ');
    type(app, 'z');
    expect(app.song.patterns[0]!.rows[0]![5]!.note).toBe(60);
    // Going left scrolls only once the cursor reaches the edge.
    type(app, '\x1b[Z\x1b[Z\x1b[Z');
    expect(header()).toMatch(/│ 3 .*│ 6 /);
    type(app, '\x1b[Z');
    expect(header()).toMatch(/│ 2 .*│ 5 /);
  });

  it('shows all six tracks and the sidebar on a wide terminal, without arrows', () => {
    const { app } = setup();
    app.pattern.track = 5;
    const lines = screenText(app, 124, 34).lines();
    expect(lines[5]).toMatch(/│ 1 .*│ 6 /);
    expect(lines.join('')).toContain('INSTRUMENTS');
    expect(lines[4]).not.toMatch(/[◂▸]/);
  });
});

describe('switching patterns with Alt+←→', () => {
  const twoPatterns = () => {
    const h = setup();
    const { song } = h.app;
    song.patterns = [createEmptyPattern(64, 'a'), createEmptyPattern(16, 'b')];
    song.order = [0, 1, 0];
    return h;
  };
  const statusLine = (app: App) => screenText(app).lines()[33]!;

  it('goes to the next and previous order entry, keeping the row where it fits', () => {
    const { app } = twoPatterns();
    app.pattern.row = 40;
    app.pattern.anchor = { row: 30, track: 0 };
    type(app, '\x1b[1;3C');
    expect(app.pattern.order).toBe(1);
    expect(app.pattern.patternIndex).toBe(1);
    expect(app.pattern.row).toBe(15);
    expect(app.pattern.anchor).toBeNull();
    expect(statusLine(app)).toContain('Order entry 01 of 03: pattern 01');
    expect(screenText(app).lines()[2]).toContain('PAT 01');
    type(app, '\x1b[1;3C');
    expect(app.pattern.patternIndex).toBe(0);
    type(app, '\x1b[1;3D' + '\x1b[1;3D');
    expect(app.pattern.order).toBe(0);
  });

  it('says so at either end of the song instead of moving', () => {
    const { app } = twoPatterns();
    type(app, '\x1b[1;3D');
    expect(app.pattern.order).toBe(0);
    expect(statusLine(app)).toContain('the first pattern');
    app.pattern.order = 2;
    type(app, '\x1b[1;3C');
    expect(app.pattern.order).toBe(2);
    expect(statusLine(app)).toContain('the last pattern in the song');
  });

  it('takes Option+←→ as macOS Terminal sends them, Alt+B and Alt+F', () => {
    const { app } = twoPatterns();
    type(app, '\x1bf');
    expect(app.pattern.order).toBe(1);
    type(app, '\x1bb');
    expect(app.pattern.order).toBe(0);
    expect(app.song.patterns[0]!.rows.flat().every((c) => c.note === null)).toBe(true); // B and F are piano keys too
  });
});

describe('the app', () => {
  it('plays the pattern from the top with Space, and stops with Space or Escape', () => {
    const { app, player } = setup();
    app.pattern.row = 9;
    type(app, ' ');
    expect(player!.plays).toEqual([[{ order: 0, row: 0 }, true, false]]);
    expect(app.playing).toBe(true);
    type(app, ' ');
    expect(app.playing).toBe(false);
    type(app, ' ');
    type(app, '\x1b');
    expect(app.playing).toBe(false);
    expect(player!.stops).toBe(2);
  });

  it('plays from the cursor row with Enter, looping the pattern', () => {
    const { app, player } = setup();
    app.pattern.row = 9;
    type(app, '\r');
    expect(player!.plays).toEqual([[{ order: 0, row: 9 }, true, true]]);
  });

  it('follows the playhead, draws it, and stops following with Ctrl+F', () => {
    const { app } = setup();
    type(app, ' ');
    app.onStatus(engineStatus({ playing: true, position: { order: 0, row: 0x21 }, levels: [1, 0.1, 0, 0] }));
    expect(app.pattern.row).toBe(0x21);
    const buf = screenText(app);
    const y = buf.lines().findIndex((l) => l.startsWith('▶ 21'));
    expect(y).toBeGreaterThan(6);
    expect(buf.get(6, y).bg).toBe(NIGHT.play);
    expect(buf.lines()[0]).toContain('▶ PLAY');
    expect(buf.lines()[33]).toContain('● FOLLOW');

    type(app, '\x06');
    app.onStatus(engineStatus({ playing: true, position: { order: 0, row: 0x22 }, levels: [0, 0, 0, 0] }));
    expect(app.pattern.row).toBe(0x21);
  });

  it('keeps the bar and beat band inside the grid’s outer borders', () => {
    const { app } = setup();
    app.pattern.row = 1;
    const buf = screenText(app);
    const y = buf.lines().findIndex((l) => l.startsWith(' 00 '));
    const line = buf.lines()[y]!;
    const borders = [...line].flatMap((ch, x) => (ch === '│' ? [x] : []));
    const tracks = gridLayout(buf.width).tracks;
    expect(borders).toHaveLength(tracks + 1);
    expect(buf.get(borders[0]!, y).bg).toBe(NIGHT.bg);
    expect(buf.get(borders.at(-1)!, y).bg).toBe(NIGHT.bg);
    for (const x of borders.slice(1, -1)) expect(buf.get(x, y).bg).toBe(NIGHT.bar);
    expect(buf.get(borders[0]! + 1, y).bg).toBe(NIGHT.bar);
  });

  it('lights meter segments by level', () => {
    expect([0, 0.001, 0.02, 0.1, 0.3, 0.6, 1].map(meterSegments)).toEqual([0, 0, 1, 3, 5, 6, 6]);
  });

  it('switches screens with Ctrl+N, Ctrl+P and F1–F6, File coming before Pattern', () => {
    const { app } = setup();
    type(app, '\x0e');
    expect(app.screen).toBe(1);
    expect(screenText(app).lines()[2]).toContain('INSTRUMENTS');
    type(app, '\x0e');
    expect(screenText(app).lines()[4]).toContain('BUILT-IN KITS');
    type(app, '\x0e');
    expect(screenText(app).lines()[2]).toContain(' SONG ');
    type(app, '\x0e');
    expect(screenText(app).lines()[2]).toContain(' CONFIG ');
    type(app, '\x0e');
    expect(app.screen).toBe(5); // File, drawn at the left
    type(app, '\x0e');
    expect(app.screen).toBe(0); // wraps
    type(app, '\x10');
    expect(app.screen).toBe(5);
    type(app, '\x10');
    expect(app.screen).toBe(4);
    type(app, '\x1b[17~');
    expect(app.screen).toBe(5); // F6
    type(app, '\x1bOP');
    expect(app.screen).toBe(0);
    type(app, '\x1b[15~');
    expect(app.screen).toBe(4);
  });

  it('moves track to track with Tab and Shift+Tab, wrapping, on the note column', () => {
    const { app } = setup();
    type(app, '\x1b[C'); // the instrument column of track 1
    type(app, '\t');
    expect([app.screen, app.pattern.track, app.pattern.field]).toEqual([0, 1, 'note']);
    type(app, '\t\t\t\t\t');
    expect(app.pattern.track).toBe(0);
    type(app, '\x1b[Z');
    expect(app.pattern.track).toBe(5);
  });

  it('saves with Ctrl+S, clearing the unsaved mark', async () => {
    const { app, saved } = setup();
    type(app, 'z');
    expect(app.dirty).toBe(true);
    expect(screenText(app).lines()[2]).toContain('new.json ●');
    type(app, '\x13');
    await new Promise((resolve) => setImmediate(resolve));
    expect(saved).toHaveLength(1);
    expect(saved[0]![0]).toBe('/songs/new.json');
    expect(JSON.parse(saved[0]![1]).patterns[0].rows[0][0].note).toBe(60);
    expect(app.dirty).toBe(false);
    expect(screenText(app).lines()[33]).toContain('Saved new.json');
  });

  it('asks for a file name when the song has none, then saves there', async () => {
    const { app, saved } = setup({ path: null });
    type(app, '\x13');
    expect(screenText(app).lines()[33]).toContain(`Save as  ${join('~/Music/trkr', 'untitled.trkr')}`);
    type(app, '\x15~/songs/tune\r'); // Ctrl+U clears the suggestion
    await new Promise((resolve) => setImmediate(resolve));
    expect(saved[0]![0]).toBe('~/songs/tune.trkr'); // no home folder given: ~ stays
    expect(app.path).toBe('~/songs/tune.trkr');
    expect(screenText(app).lines()[33]).toContain('Saved tune.trkr');
  });

  it('says why it cannot save', async () => {
    const failing = setup({ writeFile: async () => Promise.reject(new Error('disk full')) });
    type(failing.app, 'z\x13');
    await new Promise((r) => setTimeout(r, 0));
    expect(failing.app.dirty).toBe(true);
    expect(screenText(failing.app).lines()[33]).toContain('Could not save: disk full');
  });

  it('hides messages after a few seconds', () => {
    const { app, advance } = setup();
    app.showMessage('hello');
    expect(screenText(app).lines()[33]).toContain('hello');
    advance(3001);
    expect(screenText(app).lines()[33]).not.toContain('hello');
  });

  it('quits with Ctrl+Q, asking again when there are unsaved changes', () => {
    const clean = setup();
    type(clean.app, '\x11');
    expect(clean.app.quit).toBe(true);

    const { app } = setup();
    type(app, 'z\x11');
    expect(app.quit).toBe(false);
    expect(screenText(app).lines()[33]).toContain('Unsaved changes');
    type(app, '\x11');
    expect(app.quit).toBe(true);

    const changedMind = setup();
    type(changedMind.app, 'z\x11x\x11');
    expect(changedMind.app.quit).toBe(false);
  });

  it('explains when there is no audio', () => {
    const { app } = setup({ player: null });
    type(app, ' ');
    expect(app.playing).toBe(false);
    expect(screenText(app).lines()[33]).toContain('No audio: no sound card');
    type(app, 'z');
    expect(cell(app, 0, 0).note).toBe(60); // editing still works
  });

  it('fits a narrower terminal by leaving out the sidebar, and says when it is too small', () => {
    const { app } = setup();
    const narrow = screenText(app, 70, 34).lines();
    expect(narrow[4]).toMatch(/^ {4}╭.*╮▸$/);
    expect(narrow.join('')).not.toContain('INSTRUMENTS');
    expect(screenText(app, 40, 10).lines().join('\n')).toContain('Make the window bigger');
    expect(screenText(app, 92, 33).lines().join('\n')).toMatch(/height +━+─+ +33 \/ 34 +\+1 row /);
  });
});

describe('done when: a 4-track pattern written and played with the keyboard alone', () => {
  it('writes a pattern on all four tracks and plays it, every track audible', () => {
    const { app, player } = setup();
    // Home goes to row 0; the arrows walk the note, inst, vol and fx fields.
    const at = (track: number, field = 0) => `\x1b[H${'\x1b[D'.repeat(16)}${'\x1b[C'.repeat(track * 4 + field)}`;
    // Track 1: a lead line, then a note-off.
    type(app, 'zcbm1');
    // Track 2: instrument 02 an octave up, with volume 20 on its note.
    type(app, `${at(1)}]+z${at(1, 2)}20`);
    // Track 3: sub bass, instrument 03, two octaves down, every 4 rows.
    type(app, `${at(2)}]---\x1b[1;5A\x1b[1;5A\x1b[1;5Azzzz`);
    expect([app.pattern.track, app.pattern.step]).toEqual([2, 4]);
    // Track 4: the kick, instrument 08, back at octave 4.
    type(app, `${at(3)}]++zzzz`);
    expect(app.pattern.octave).toBe(4);

    expect(app.song.patterns[0]!.rows.slice(0, 5).map((r) => r.slice(0, 4).map((c) => c.note))).toEqual([
      [60, 72, 36, 60],
      [64, null, null, null],
      [67, null, null, null],
      [71, null, null, null],
      [NOTE_OFF, null, 36, 60],
    ]);
    expect([0, 1, 2, 3].map((t) => cell(app, 0, t).inst)).toEqual([1, 2, 3, 8]);
    expect(cell(app, 0, 1).vol).toBe(0x20);

    type(app, ' ');
    expect(player!.plays).toHaveLength(1);
    expect(player!.edits.length).toBeGreaterThan(10);

    // The worker got every edit; rendering its copy, each track alone is audible.
    const song = app.song;
    for (let t = 0; t < 4; t++) {
      const solo = structuredClone(song);
      solo.patterns[0]!.length = 16;
      solo.patterns[0]!.rows.length = 16;
      solo.tracks.forEach((s, i) => (s.mute = i !== t));
      const audio = renderSong(solo, 22050);
      expect(peak(channel(audio, 0)), `track ${t + 1}`).toBeGreaterThan(0.05);
    }
  });
});

describe('the OUTPUT section of the sidebar', () => {
  const SINE = Array.from({ length: 128 }, (_, i) => 0.9 * Math.sin((i / 128) * 6 * Math.PI));
  const db = (v: number) => 10 ** (v / 20);
  const text = (buf: CellBuffer, x: number, y: number, n: number) => Array.from({ length: n }, (_, i) => buf.get(x + i, y).ch).join('');
  /** Where OUTPUT is drawn: its title row and the sidebar's first column. */
  function output(buf: CellBuffer): { x: number; y: number } {
    const x = gridLayout(buf.width).sidebar ? panelWidth(gridLayout(buf.width).tracks) + 1 : -1;
    const y = buf.lines().findIndex((l) => l.slice(x).startsWith(' OUTPUT'));
    return { x, y };
  }
  const draw = (app: App, width = 92, height = 34) => {
    const buf = newFrame(width, height);
    app.draw(buf);
    return buf;
  };
  const meter = (buf: CellBuffer, x: number, y: number) =>
    Array.from({ length: 18 }, (_, i) => buf.get(x + 3 + i, y).fg)
      .map((fg) => (fg === NIGHT.green ? 'g' : fg === NIGHT.amber ? 'a' : fg === NIGHT.red ? 'r' : fg === NIGHT.meterOff ? '·' : '?'))
      .join('');

  it('shows a dim centre line, unlit meters and an idle limiter while stopped', () => {
    const { app } = harness();
    const buf = draw(app);
    const { x, y } = output(buf);
    expect(x).toBe(70);
    expect(y).toBeGreaterThan(4);
    expect(text(buf, x, y, 22)).toBe(' OUTPUT       LIMIT  —');
    expect(buf.get(x + 14, y).fg).toBe(NIGHT.dim);
    expect([1, 2, 3, 4].map((i) => text(buf, x + 1, y + i, 21))).toEqual([' '.repeat(21), ' '.repeat(21), '⠉'.repeat(21), ' '.repeat(21)]);
    expect(buf.get(x + 1, y + 3).fg).toBe(NIGHT.dim);
    expect(text(buf, x, y + 5, 3)).toBe(' L ');
    expect(text(buf, x, y + 6, 3)).toBe(' R ');
    expect(meter(buf, x, y + 5)).toBe('·'.repeat(18));
    expect(meter(buf, x, y + 6)).toBe('·'.repeat(18));
    // The cursor section follows after one blank line.
    expect(text(buf, x, y + 8, 7)).toBe(' CURSOR');
  });

  it('draws the output while playing: scope, meters, a falling peak hold and the limiter', () => {
    const { app, advance } = harness();
    type(app, ' ');
    advance(100);
    app.onStatus(engineStatus({ playing: true, position: { order: 0, row: 0 }, wave: SINE, peakLeft: 1, peakRight: db(-30), limiterGain: db(-2.4) }));
    let buf = draw(app);
    const { x, y } = output(buf);
    expect(text(buf, x, y, 22)).toBe(' OUTPUT  LIMIT −2.4 dB');
    expect(buf.get(x + 9, y)).toMatchObject({ fg: NIGHT.amber, bold: true });
    const scope = [1, 2, 3, 4].map((i) => text(buf, x + 1, y + i, 21));
    expect(scope).toEqual(brailleScope(SINE, 21));
    expect(scope[0]!.trim()).not.toBe('');
    expect(scope[3]!.trim()).not.toBe('');
    expect(buf.get(x + 1, y + 2).fg).toBe(NIGHT.accent2);
    expect(meter(buf, x, y + 5)).toBe('gggggggggaaaaaarrr');
    expect(meter(buf, x, y + 6)).toBe('ggg···············');

    // Quieter now: the left meter drops and its peak stays at the top for a second.
    advance(500);
    app.onStatus(engineStatus({ playing: true, position: { order: 0, row: 1 }, wave: SINE, peakLeft: db(-30), peakRight: db(-30) }));
    buf = draw(app);
    expect(meter(buf, x, y + 5)).toBe('ggg··············r');
    expect(text(buf, x, y, 22)).toBe(' OUTPUT       LIMIT  —');
    // Then it falls, 24 dB a second once the second is up: to -12 dB half a second later.
    advance(1000);
    app.onStatus(engineStatus({ playing: true, position: { order: 0, row: 2 }, wave: SINE, peakLeft: db(-30), peakRight: db(-30) }));
    buf = draw(app);
    expect(meter(buf, x, y + 5)).toBe('ggg········a······');

    // Stopping goes back to the flat line and dark meters.
    type(app, ' ');
    buf = draw(app);
    expect(text(buf, x + 1, y + 3, 21)).toBe('⠉'.repeat(21));
    expect(meter(buf, x, y + 5)).toBe('·'.repeat(18));
  });

  it('fits the sidebar beside 6 tracks at 124 columns, ending at the right edge', () => {
    const { app } = harness();
    type(app, ' ');
    app.onStatus(engineStatus({ playing: true, position: { order: 0, row: 0 }, wave: SINE, peakLeft: 1, peakRight: 1, limiterGain: db(-12.4) }));
    const buf = draw(app, 124, 34);
    const { x, y } = output(buf);
    expect(x).toBe(102);
    expect(text(buf, x, y, 22)).toBe(' OUTPUT LIMIT −12.4 dB');
    expect(buf.get(x + 8, y).fg).toBe(NIGHT.red);
    expect([1, 2, 3, 4].map((i) => text(buf, x + 1, y + i, 21))).toEqual(brailleScope(SINE, 21));
    expect(meter(buf, x, y + 6)).toBe('gggggggggaaaaaarrr');
  });
});
