// Track volume and pan on the Pattern screen: the vol and pan lines under
// the track headers, reached with ↑ from row 00.

import { describe, expect, it } from 'vitest';
import { renderSong } from '../src/engine/engine';
import { panText, parsePan, parseVolume, PAN_STEP, VOLUME_STEP } from '../src/tui/screens/pattern';
import { newFrame } from '../src/tui/app';
import { NIGHT } from '../src/tui/theme';
import { harness, KEYS, screenText, statusBar, type } from './app-harness';
import { channel, peak, songWithSquare } from './helpers';

const SHIFT_RIGHT = '\x1b[1;2C';
const SHIFT_LEFT = '\x1b[1;2D';
const TAB = '\t';

const onPattern = () => {
  const h = harness();
  h.app.screen = 0;
  return h;
};
const line = (app: ReturnType<typeof harness>['app'], label: 'vol' | 'pan') => screenText(app, 124, 34).find((l) => l.startsWith(` ${label}│`))!;

describe('typed and shown values', () => {
  it('shows pan as L, C or R', () => {
    expect([panText(-64), panText(-8), panText(0), panText(5), panText(63)]).toEqual(['L64', 'L08', '  C', 'R05', 'R63']);
  });

  it('reads a volume as hex up to 40, and a pan as L/R, C or a signed number', () => {
    expect([parseVolume('40'), parseVolume('2a'), parseVolume(' 8 '), parseVolume('41'), parseVolume('x')]).toEqual([0x40, 0x2a, 8, null, null]);
    expect([parsePan('c'), parsePan('L20'), parsePan('r63'), parsePan('-64'), parsePan('12'), parsePan('0')]).toEqual([0, -20, 63, -64, 12, 0]);
    expect([parsePan('L65'), parsePan('R64'), parsePan('64'), parsePan('left')]).toEqual([null, null, null, null]);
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

  it('are reached with ↑ from row 00: PAN, then VOL; ↓ goes back to the grid', () => {
    const { app } = onPattern();
    type(app, KEYS.up);
    expect(app.pattern.mix).toBe('pan');
    expect(statusBar(app)).toContain('←→  pan');
    type(app, KEYS.up + KEYS.up);
    expect(app.pattern.mix).toBe('vol');
    expect(statusBar(app)).toContain('←→  volume');
    type(app, KEYS.down);
    expect(app.pattern.mix).toBe('pan');
    type(app, KEYS.down);
    expect([app.pattern.mix, app.pattern.row]).toEqual([null, 0]);
    // Further down, ↑ moves up a row as before.
    type(app, KEYS.down + KEYS.down + KEYS.up);
    expect([app.pattern.mix, app.pattern.row]).toEqual([null, 1]);
  });

  it('show the focused value inverted, and the grid cursor off', () => {
    const { app } = onPattern();
    type(app, KEYS.up + KEYS.up);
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
    type(app, KEYS.up + KEYS.up + KEYS.left + KEYS.left + SHIFT_LEFT);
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
    type(app, KEYS.up + KEYS.left);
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
    type(app, KEYS.up);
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
    type(app, KEYS.up + TAB + KEYS.right);
    expect(app.pattern.track).toBe(1);
    expect(app.pattern.mix).toBe('pan');
    expect(app.song.tracks[1]!.pan).toBe(PAN_STEP);
    expect(app.song.tracks[0]!.pan).toBe(0);
    type(app, '\x1b[20~'); // F9
    expect(app.song.tracks[1]!.mute).toBe(true);
  });

  it('ignore note and hex keys, so nothing is written into the pattern', () => {
    const { app, player } = onPattern();
    type(app, KEYS.up + 'zq1a' + KEYS.delete);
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
