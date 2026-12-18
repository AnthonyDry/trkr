import { describe, expect, it } from 'vitest';
import { EFFECT_NAMES } from '../src/engine/effects';
import { MIN_HEIGHT, MIN_WIDTH } from '../src/tui/app';
import { EFFECT_HELP, helpSections, splitColumns } from '../src/tui/help';
import type { Segment } from '../src/tui/painter';
import { harness, screenText, type } from './app-harness';

describe('help overlay', () => {
  it('opens with ? and shows the global keys, the screen’s keys and the effects', () => {
    const { app } = harness();
    type(app, '?');
    expect(app.helpOpen).toBe(true);
    const text = screenText(app).join('\n');
    for (const want of ['HELP · any key closes', 'EVERYWHERE', 'Ctrl+Q', 'PATTERN', 'Alt+↑↓', 'transpose', 'EFFECTS', 'retrigger']) expect(text).toContain(want);
  });

  it('closes on any key, which does nothing else', () => {
    const { app, player } = harness();
    type(app, '?' + ' ');
    expect(app.helpOpen).toBe(false);
    expect(player.plays).toEqual([]);
    type(app, '?' + 'z');
    expect(app.song.patterns[0]!.rows[0]![0]!.note).toBeNull();
    expect(screenText(app).join('\n')).not.toContain('HELP');
  });

  it('shows the keys of the screen it was opened on', () => {
    const { app } = harness();
    app.screen = 3;
    type(app, '?');
    const text = screenText(app).join('\n');
    expect(text).toContain('SONG');
    expect(text).toContain('type tempo, rows a');
    expect(text).not.toContain('EFFECTS');
  });

  it('leaves ? to a text field that is being typed in', () => {
    const { app } = harness();
    app.screen = 1;
    app.pattern.instrument = 1; // the Instruments screen shows the current instrument
    app.instruments.area = 'edit';
    app.instruments.focus = 'name';
    const name = app.song.instruments[1]!.name;
    type(app, '?');
    expect(app.helpOpen).toBe(false);
    expect(app.song.instruments[1]!.name).toBe(`${name}?`);
  });

  it('covers every effect the engine knows', () => {
    expect(EFFECT_HELP.map(([cmd]) => cmd[0])).toEqual(Object.keys(EFFECT_NAMES));
    expect(helpSections('Pattern').map((s) => s.title)).toEqual(['EVERYWHERE', 'PATTERN', expect.stringContaining('EFFECTS')]);
  });

  it('fits a short terminal by spreading over more columns, keeping sections whole where it can', () => {
    const line = (t: string): Segment[] => [[t, '#fff', '#000']];
    const a = [line('A'), line('a1'), line('a2')];
    const b = [line('B'), line('b1')];
    expect(splitColumns([a, b], 6)).toEqual([[...a, [], ...b]]);
    expect(splitColumns([a, b], 4)).toEqual([a, b]);
    expect(splitColumns([a, b], 2)).toEqual([[line('A'), line('a1')], [line('a2')], b]);
  });

  it('draws inside the screen at the smallest size', () => {
    const { app } = harness();
    type(app, '?');
    const lines = screenText(app, MIN_WIDTH, MIN_HEIGHT);
    expect(lines.length).toBe(MIN_HEIGHT);
    expect(lines.every((l) => [...l].length === MIN_WIDTH)).toBe(true);
    expect(lines.join('\n')).toContain('HELP');
  });
});
