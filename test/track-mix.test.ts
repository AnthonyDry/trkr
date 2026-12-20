// Track volume, pan and ducking on the Pattern screen: the vol, pan and
// duck lines under the track headers, reached with ↑ from row 00.

import { describe, expect, it } from 'vitest';
import { renderSong } from '../src/engine/engine';
import { duckText, panText, parseDuck, parsePan, parseVolume, PAN_STEP, VOLUME_STEP } from '../src/tui/screens/pattern';
import { DEFAULT_DUCK_DEPTH, createEmptySong } from '../src/core/song';
import { newFrame } from '../src/tui/app';
import { NIGHT } from '../src/tui/theme';
import { engineStatus, harness, KEYS, screenText, statusBar, type } from './app-harness';
import { channel, peak, songWithSquare } from './helpers';

const SHIFT_RIGHT = '\x1b[1;2C';
const SHIFT_LEFT = '\x1b[1;2D';
const TAB = '\t';

const onPattern = () => {
  const h = harness();
  h.app.screen = 0;
  return h;
};
const line = (app: ReturnType<typeof harness>['app'], label: 'vol' | 'pan' | 'duck') => screenText(app, 124, 34).find((l) => l.startsWith(`${label.padStart(4)}│`))!;

describe('typed and shown values', () => {
  it('shows pan as L, C or R', () => {
    expect([panText(-64), panText(-8), panText(0), panText(5), panText(63)]).toEqual(['L64', 'L08', '  C', 'R05', 'R63']);
  });

  it('reads a volume as hex up to 40, and a pan as L/R, C or a signed number', () => {
    expect([parseVolume('40'), parseVolume('2a'), parseVolume(' 8 '), parseVolume('41'), parseVolume('x')]).toEqual([0x40, 0x2a, 8, null, null]);
    expect([parsePan('c'), parsePan('L20'), parsePan('r63'), parsePan('-64'), parsePan('12'), parsePan('0')]).toEqual([0, -20, 63, -64, 12, 0]);
    expect([parsePan('L65'), parsePan('R64'), parsePan('64'), parsePan('left')]).toEqual([null, null, null, null]);
  });

  it('shows ducking as the key track, depth and release, or off', () => {
    const song = createEmptySong();
    expect(duckText(song.tracks[1]!)).toBe('off');
    Object.assign(song.tracks[1]!, { duckFrom: 0, duckDepth: 0x28 });
    expect(duckText(song.tracks[1]!)).toBe('◂1 28 r4');
    song.tracks[1]!.duckRelease = 0x10;
    expect(duckText(song.tracks[1]!)).toBe('◂1 28 r10');
  });

  it('reads typed ducking: a key track 1–6 that is not this one, then hex depth and release, or off', () => {
    expect(parseDuck('1 20 4', 1)).toEqual({ duckFrom: 0, duckDepth: 0x20, duckRelease: 4 });
    expect(parseDuck(' 3 ', 0)).toEqual({ duckFrom: 2 });
    expect(parseDuck('6,40,10', 0)).toEqual({ duckFrom: 5, duckDepth: 0x40, duckRelease: 0x10 });
    expect(parseDuck('off', 1)).toEqual({ duckFrom: undefined });
    expect(parseDuck('0', 1)).toEqual({ duckFrom: undefined });
    expect([parseDuck('2', 1), parseDuck('7', 0), parseDuck('1 41', 1), parseDuck('1 20 0', 1), parseDuck('1 20 11', 1), parseDuck('', 1), parseDuck('kick', 1)]).toEqual([null, null, null, null, null, null, null]);
  });
});

describe('the vol and pan lines', () => {
  it('are under the track headers, for every track', () => {
    const { app } = onPattern();
    app.song.tracks[1]!.pan = -20;
    app.song.tracks[2]!.volume = 0x20;
    expect(line(app, 'vol')).toContain('vol│ 40 ━━━━━━━━━━ │ 40 ━━━━━━━━━━ │ 20 ━━━━━───── │');
    expect(line(app, 'pan')).toContain('pan│   C ────┃──── │ L20 ───┃───── │   C ────┃──── │');
  });

  it('are reached with ↑ from row 00: DUCK, PAN, then VOL; ↓ goes back to the grid', () => {
    const { app } = onPattern();
    type(app, KEYS.up);
    expect(app.pattern.mix).toBe('duck');
    type(app, KEYS.up);
    expect(app.pattern.mix).toBe('pan');
    expect(statusBar(app)).toContain('←→  pan');
    type(app, KEYS.up + KEYS.up);
    expect(app.pattern.mix).toBe('vol');
    expect(statusBar(app)).toContain('←→  volume');
    type(app, KEYS.down);
    expect(app.pattern.mix).toBe('pan');
    type(app, KEYS.down);
    expect(app.pattern.mix).toBe('duck');
    type(app, KEYS.down);
    expect([app.pattern.mix, app.pattern.row]).toEqual([null, 0]);
    // Further down, ↑ moves up a row as before.
    type(app, KEYS.down + KEYS.down + KEYS.up);
    expect([app.pattern.mix, app.pattern.row]).toEqual([null, 1]);
  });

  it('show the focused value inverted, and the grid cursor off', () => {
    const { app } = onPattern();
    type(app, KEYS.up.repeat(3));
    const buf = newFrame(124, 34);
    app.draw(buf);
    const y = buf.lines().findIndex((l) => l.startsWith(' vol│'));
    expect(buf.get(6, y)).toMatchObject({ ch: '4', fg: NIGHT.bg, bg: NIGHT.bright });
    expect(buf.get(22, y)).toMatchObject({ ch: '4', fg: NIGHT.vol, bg: NIGHT.bg });
    const row00 = buf.lines().findIndex((l) => l.startsWith(' 00 │'));
    expect(buf.get(6, row00).bg).not.toBe(NIGHT.bright);
  });

  it('change the volume by 4, or 1 with Shift, in one undo step, and send it to the player', () => {
    const { app, player } = onPattern();
    type(app, KEYS.up.repeat(3) + KEYS.left + KEYS.left + SHIFT_LEFT);
    expect(app.song.tracks[0]!.volume).toBe(0x40 - 2 * VOLUME_STEP - 1);
    expect(player.edits.at(-1)).toEqual({ kind: 'setTrack', track: 0, settings: { volume: 0x37 } });
    expect(app.dirty).toBe(true);
    expect(line(app, 'vol')).toContain('vol│ 37 ');
    // Right stops at 40.
    type(app, KEYS.right.repeat(5));
    expect(app.song.tracks[0]!.volume).toBe(0x40);
    type(app, KEYS.undo);
    expect(app.song.tracks[0]!.volume).toBe(0x40);
    type(app, KEYS.left + KEYS.down + KEYS.up); // moving off ends the run
    type(app, KEYS.left);
    type(app, KEYS.undo);
    expect(app.song.tracks[0]!.volume).toBe(0x40 - VOLUME_STEP);
  });

  it('pan by 8, or 1 with Shift, from L64 to R63', () => {
    const { app } = onPattern();
    type(app, KEYS.up.repeat(2) + KEYS.left);
    expect(app.song.tracks[0]!.pan).toBe(-PAN_STEP);
    type(app, SHIFT_RIGHT);
    expect(app.song.tracks[0]!.pan).toBe(-PAN_STEP + 1);
    type(app, KEYS.left.repeat(20));
    expect(app.song.tracks[0]!.pan).toBe(-64);
    type(app, KEYS.right.repeat(40));
    expect(app.song.tracks[0]!.pan).toBe(63);
    expect(line(app, 'pan')).toContain('pan│ R63 ────────┃ │');
  });

  it('take a typed value with Enter, and say when it is not one', () => {
    const { app } = onPattern();
    const enter = (text: string) => type(app, KEYS.enter + KEYS.backspace.repeat(4) + text + KEYS.enter);
    type(app, KEYS.up.repeat(2));
    enter('L20');
    expect(app.song.tracks[0]!.pan).toBe(-20);
    enter('c');
    expect(app.song.tracks[0]!.pan).toBe(0);
    type(app, KEYS.up);
    enter('2a');
    expect(app.song.tracks[0]!.volume).toBe(0x2a);
    enter('50');
    expect(app.song.tracks[0]!.volume).toBe(0x2a);
    expect(statusBar(app)).toContain('Volume is hex, 00 to 40');
  });

  it('stay on the same line when Tab moves to the next track; F9 and F10 still mute and solo', () => {
    const { app } = onPattern();
    type(app, KEYS.up.repeat(2) + TAB + KEYS.right);
    expect(app.pattern.track).toBe(1);
    expect(app.pattern.mix).toBe('pan');
    expect(app.song.tracks[1]!.pan).toBe(PAN_STEP);
    expect(app.song.tracks[0]!.pan).toBe(0);
    type(app, '\x1b[20~'); // F9
    expect(app.song.tracks[1]!.mute).toBe(true);
  });

  it('ignore note and hex keys, so nothing is written into the pattern', () => {
    const { app, player } = onPattern();
    type(app, KEYS.up.repeat(2) + 'zq1a' + KEYS.delete);
    expect(app.song.patterns[0]!.rows.every((r) => r.every((c) => c.note === null && c.inst === null))).toBe(true);
    expect(player.edits).toEqual([]);
  });

  it('leave the grid its rows on a short terminal until the cursor goes up to them', () => {
    const { app } = onPattern();
    // Below MIN_HEIGHT the app draws nothing but a note; the layout still copes, should that change.
    app.minHeight = 14;
    expect(screenText(app, 92, 14).some((l) => l.startsWith(' vol│'))).toBe(false);
    expect(screenText(app, 92, 34).some((l) => l.startsWith(' vol│'))).toBe(true);
    type(app, KEYS.up);
    expect(screenText(app, 92, 14).some((l) => l.startsWith(' pan│'))).toBe(true);
  });

  it('change what is heard: the engine plays the new volume and pan', () => {
    const song = songWithSquare();
    song.patterns[0]!.rows[0]![0] = { note: 60, inst: 1, vol: null, fx: null };
    song.patterns[0]!.length = 4;
    song.patterns[0]!.rows.length = 4;
    const full = renderSong(song, 22050);
    song.tracks[0]!.volume = 0x20;
    song.tracks[0]!.pan = -64;
    const changed = renderSong(song, 22050);
    expect(peak(channel(changed, 0))).toBeGreaterThan(0);
    expect(peak(channel(changed, 1))).toBeLessThan(peak(channel(changed, 0)) / 50);
    expect(peak(channel(changed, 0))).toBeLessThan(peak(channel(full, 0)));
  });
});

describe('the duck line', () => {
  /** On track 2's duck line. */
  const onDuck = () => {
    const h = onPattern();
    type(h.app, TAB + KEYS.up);
    return h;
  };

  it('is under the pan line and shows off for every track to begin with', () => {
    const { app } = onPattern();
    expect(line(app, 'duck')).toContain('duck│ off ───────── │ off ───────── │');
  });

  it('picks the key track with 1–6 at a depth you can hear, and turns off with the track\'s own number or 0', () => {
    const { app, player } = onDuck();
    expect(statusBar(app)).toContain('duck under');
    type(app, '1');
    expect(app.song.tracks[1]).toMatchObject({ duckFrom: 0, duckDepth: DEFAULT_DUCK_DEPTH });
    expect(player.edits.at(-1)).toEqual({ kind: 'setTrack', track: 1, settings: { duckFrom: 0, duckDepth: DEFAULT_DUCK_DEPTH } });
    expect(app.dirty).toBe(true);
    expect(line(app, 'duck')).toContain('│ ◂1 20 r4 ──── │');
    type(app, '3');
    expect(app.song.tracks[1]).toMatchObject({ duckFrom: 2, duckDepth: DEFAULT_DUCK_DEPTH });
    type(app, '2');
    expect(app.song.tracks[1]!.duckFrom).toBeUndefined();
    type(app, '1' + '0');
    expect(app.song.tracks[1]!.duckFrom).toBeUndefined();
    type(app, '1' + KEYS.delete);
    expect(app.song.tracks[1]!.duckFrom).toBeUndefined();
    type(app, KEYS.undo);
    expect(app.song.tracks[1]!.duckFrom).toBe(0);
    // Nothing went into the pattern.
    expect(app.song.patterns[0]!.rows.every((r) => r.every((c) => c.note === null && c.inst === null))).toBe(true);
  });

  it('changes the depth with ←→ (Shift for 1) and the release with [ ], each run in one undo step', () => {
    const { app } = onDuck();
    type(app, KEYS.right);
    expect(statusBar(app)).toContain('Press 1–6 for the track that track 2 ducks under');
    expect(app.song.tracks[1]!.duckDepth).toBeUndefined();
    type(app, '1' + KEYS.right + KEYS.right + SHIFT_LEFT);
    expect(app.song.tracks[1]!.duckDepth).toBe(DEFAULT_DUCK_DEPTH + 2 * VOLUME_STEP - 1);
    type(app, KEYS.right.repeat(20));
    expect(app.song.tracks[1]!.duckDepth).toBe(0x40);
    type(app, ']]]');
    expect(app.song.tracks[1]!.duckRelease).toBe(7);
    type(app, '['.repeat(10));
    expect(app.song.tracks[1]!.duckRelease).toBe(1);
    type(app, KEYS.undo);
    expect(app.song.tracks[1]!.duckRelease).toBeUndefined();
    type(app, KEYS.undo);
    expect(app.song.tracks[1]!.duckDepth).toBe(DEFAULT_DUCK_DEPTH);
  });

  it('takes all three typed with Enter, and says what to type when it cannot read it', () => {
    const { app } = onDuck();
    const enter = (text: string) => type(app, KEYS.enter + KEYS.backspace.repeat(12) + text + KEYS.enter);
    enter('1 30 8');
    expect(app.song.tracks[1]).toMatchObject({ duckFrom: 0, duckDepth: 0x30, duckRelease: 8 });
    enter('2 30');
    expect(statusBar(app)).toContain('Type a track 1–6 other than 2');
    expect(app.song.tracks[1]!.duckFrom).toBe(0);
    enter('off');
    expect(app.song.tracks[1]!.duckFrom).toBeUndefined();
  });

  it('shows how far the track is dipping while it plays', () => {
    const { app } = onPattern();
    Object.assign(app.song.tracks[1]!, { duckFrom: 0, duckDepth: 0x40 });
    type(app, ' ');
    app.onStatus(engineStatus({ playing: true, position: { order: 0, row: 0 }, ducks: [1, 0.5, 1, 1, 1, 1] }));
    expect(line(app, 'duck')).toContain('│ ◂1 40 r4 ━━── │');
  });

  it('ducks the track in the engine', () => {
    const song = songWithSquare();
    song.patterns[0]!.length = 4;
    song.patterns[0]!.rows.length = 4;
    song.patterns[0]!.rows[0]![0] = { note: 60, inst: 1, vol: null, fx: null };
    song.patterns[0]!.rows[0]![1] = { note: 64, inst: 1, vol: null, fx: null };
    song.tracks[0]!.mute = true;
    const full = renderSong(song, 22050);
    Object.assign(song.tracks[1]!, { duckFrom: 0, duckDepth: 0x40 });
    expect(peak(renderSong(song, 22050), 2000)).toBeLessThan(peak(full, 2000) / 50);
  });
});
