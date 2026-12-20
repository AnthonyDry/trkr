// Tab moves between the areas of each screen; ↑↓ move inside the area.
import { describe, expect, it } from 'vitest';
import { createKitInstrument } from '../src/core/instruments';
import type { KitInstrument } from '../src/core/song';
import { newFrame } from '../src/tui/app';
import { theme } from '../src/tui/theme';
import { harness, KEYS, screenText, type } from './app-harness';

const TAB = '\t';
const SHIFT_TAB = '\x1b[Z';

function on(screen: number) {
  const h = harness();
  h.app.screen = screen;
  return h;
}

describe('Instruments: the list and the edit box', () => {
  it('starts in the list, where ↑↓ and PgUp/PgDn pick the slot', () => {
    const { app } = on(1);
    expect(app.instruments.area).toBe('list');
    type(app, KEYS.down.repeat(2));
    expect(app.pattern.instrument).toBe(3);
    type(app, KEYS.up.repeat(4)); // wraps past 00
    expect(app.pattern.instrument).toBe(255);
    type(app, KEYS.pageDown);
    expect(app.pattern.instrument).toBe(15);
    expect(app.instruments.focus).toBe('type'); // the edit box keeps its place
  });

  it('Tab and Enter move to the edit box, where ↑↓ move through the settings; Tab goes back', () => {
    const { app } = on(1);
    type(app, TAB);
    expect(app.instruments.area).toBe('edit');
    type(app, KEYS.down);
    expect([app.pattern.instrument, app.instruments.focus]).toEqual([1, 'name']);
    type(app, SHIFT_TAB);
    expect(app.instruments.area).toBe('list');
    type(app, KEYS.enter);
    expect(app.instruments.area).toBe('edit');
  });

  it('shows which area has the keys', () => {
    const { app } = on(1);
    const frame = () => {
      const f = newFrame(92, 34);
      app.draw(f);
      return { lines: f.lines(), slotBg: f.bg[92 * 4 + 3] }; // the ▸01 row of the list
    };
    expect(frame().lines.at(-1)).toContain('Tab  edit');
    expect(frame().lines[30]).toContain('↑↓ slot');
    expect(frame().slotBg).toBe(theme.sel);
    type(app, TAB);
    expect(frame().lines.at(-1)).toContain('↑↓  setting');
    expect(frame().slotBg).toBe(theme.chip);
  });

  it('stretches the list to the bottom, level with the boxes beside it', () => {
    const { app } = on(1);
    for (const height of [34, 40, 50]) {
      const f = newFrame(92, height);
      app.draw(f);
      const lines = f.lines();
      const listBottom = lines.findIndex((l) => l.startsWith('╰'));
      const editBottom = lines.map((l) => l.slice(31).startsWith('╰')).lastIndexOf(true);
      expect([listBottom, editBottom], `at ${height} rows`).toEqual([height - 3, height - 3]);
      expect(lines[height - 4]).toContain('↑↓ slot');
      expect(lines.filter((l) => /^│ [ ▸][0-9A-F]{2} /.test(l))).toHaveLength(height - 8);
    }
  });

  it('keeps the selected slot in the middle of a long list', () => {
    const { app } = on(1);
    app.pattern.instrument = 0x40;
    const f = newFrame(92, 50);
    app.draw(f);
    const slots = f.lines().filter((l) => /^│ [ ▸][0-9A-F]{2} /.test(l));
    expect(slots).toHaveLength(42);
    expect(slots[20]).toContain('▸40');
  });

  it('leaves ←→ alone in the list, so nothing changes by accident', () => {
    const { app } = on(1);
    const before = structuredClone(app.song.instruments[1]);
    type(app, KEYS.left + KEYS.right);
    expect(app.song.instruments[1]).toEqual(before);
  });

  it('types into NAME only in the edit box: in the list, N makes an instrument', () => {
    const { app } = on(1);
    app.instruments.focus = 'name';
    expect(app.instruments.capturesText).toBe(false);
    type(app, KEYS.down.repeat(3) + 'n'); // slot 04 is empty
    expect(app.song.instruments[4]).toMatchObject({ kind: 'pulse' });
    expect(app.song.instruments[1]!.name).toBe('lead');
  });
});

describe('Instruments: the sections of the edit box', () => {
  it('Tab goes through instrument, sound, filter, effects and envelope, then back to the list', () => {
    const { app } = on(1);
    const stops: string[] = [];
    for (let i = 0; i < 6; i++) {
      type(app, TAB);
      stops.push(app.instruments.area === 'list' ? 'list' : `${app.instruments.section}:${app.instruments.focus}`);
    }
    expect(stops).toEqual(['inst:type', 'sound:width', 'filter:filter', 'fx:fxtab', 'env:env.attack', 'list']);
  });

  it('Shift+Tab goes the other way, from the list to the envelope', () => {
    const { app } = on(1);
    const stops: string[] = [];
    for (let i = 0; i < 6; i++) {
      type(app, SHIFT_TAB);
      stops.push(app.instruments.area === 'list' ? 'list' : app.instruments.focus);
    }
    expect(stops).toEqual(['env.attack', 'fxtab', 'filter', 'width', 'type', 'list']);
  });

  it('Tab from the list goes back to where the edit box was', () => {
    const { app } = on(1);
    type(app, TAB.repeat(3) + KEYS.down); // filter: TYPE, then CUTOFF
    type(app, TAB.repeat(3)); // effects, envelope, list
    app.instruments.focus = 'cutoff';
    type(app, TAB);
    expect([app.instruments.area, app.instruments.focus]).toEqual(['edit', 'cutoff']);
  });

  it('↑↓ still run on across the sections', () => {
    const { app } = on(1);
    type(app, TAB + TAB + KEYS.up); // sound, then up into the preset
    expect(app.instruments.focus).toBe('preset');
    type(app, TAB + TAB + KEYS.up); // filter, then up into the sound
    expect(app.instruments.focus).toBe('detune');
    type(app, TAB + TAB + KEYS.up); // effects, then up into the filter
    expect(app.instruments.focus).toBe('filterEnv');
    type(app, TAB + TAB + KEYS.up); // envelope, then up into the effects tab's last control
    expect(app.instruments.focus).toBe('driveTone');
  });

  it('reaches the envelope of an FM instrument and its MOD envelope in one section', () => {
    const { app } = on(1);
    type(app, TAB + KEYS.right.repeat(3)); // pulse → wave → noise → fm
    expect(app.song.instruments[1]?.kind).toBe('fm');
    type(app, SHIFT_TAB + SHIFT_TAB); // from TYPE to the list, then to the envelope
    expect(app.instruments.focus).toBe('env.attack');
    type(app, KEYS.down.repeat(4));
    expect([app.instruments.section, app.instruments.focus]).toEqual(['env', 'mod.attack']);
  });

  it('has only the instrument and kit sections on a kit, and only instrument on an empty slot', () => {
    const { app } = on(1);
    app.song.instruments[1] = createKitInstrument({ id: '808', version: 1 }, 'drums');
    type(app, TAB + TAB);
    expect([app.instruments.section, app.instruments.focus]).toEqual(['kit', 'kit']);
    type(app, TAB);
    expect(app.instruments.area).toBe('list');
    app.pattern.instrument = 4;
    type(app, TAB);
    expect(screenText(app).at(-1)).toContain('Tab  list');
  });

  it('names the next stop in the hints, and gives the box of the section with the keys the blue border', () => {
    const { app } = on(1);
    const lit = () => {
      const f = newFrame(92, 34);
      app.draw(f);
      return f.lines().flatMap((line, y) => {
        const box = /╭─ (\w+)/.exec(line.slice(31))?.[1];
        return box && f.get(31, y).fg === theme.accent ? [box] : [];
      });
    };
    expect(lit()).toEqual([]); // the list has the keys
    type(app, TAB);
    expect([lit(), screenText(app).at(-1)]).toEqual([['INSTRUMENT'], expect.stringContaining('Tab  sound')]);
    type(app, TAB);
    expect([lit(), screenText(app).at(-1)]).toEqual([['SOUND'], expect.stringContaining('Tab  filter')]);
    type(app, TAB);
    expect([lit(), screenText(app).at(-1)]).toEqual([['FILTER'], expect.stringContaining('Tab  effects')]);
    type(app, TAB);
    expect([lit(), screenText(app).at(-1)]).toEqual([['EFFECTS'], expect.stringContaining('Tab  envelope')]);
    type(app, TAB);
    expect([lit(), screenText(app).at(-1)]).toEqual([['ENVELOPE'], expect.stringContaining('Tab  list')]);
  });

  it('draws the wave table in the graph box, which has the keys while the table is focused', () => {
    const { app } = on(1);
    type(app, TAB + KEYS.right); // pulse → wave
    app.instruments.focus = 'table';
    const f = newFrame(92, 34);
    app.draw(f);
    const y = f.lines().findIndex((l) => l.includes('╭─ WAVE TABLE'));
    expect(y).toBeGreaterThan(0);
    expect(f.get(31, y).fg).toBe(theme.accent);
    expect(f.get(31, 2).fg).toBe(theme.border); // INSTRUMENT
  });

  it('keeps every box on screen at the minimum height and above', () => {
    const { app } = on(1);
    type(app, TAB);
    for (const height of [34, 40]) {
      const f = newFrame(92, height);
      app.draw(f);
      const lines = f.lines();
      expect(lines.findIndex((l) => l.slice(31).startsWith('╰')), `bottom of INSTRUMENT at ${height}`).toBeGreaterThan(0);
      expect(lines[height - 2]!.slice(31).startsWith('│')).toBe(false); // the envelope box is closed before the hints
      expect(lines.filter((l) => l.slice(31).startsWith('╭')).length).toBe(5);
    }
  });
});

describe('Instruments: kits', () => {
  it('makes a kit from TYPE, then picks the kit with ←→ on KIT, keeping the kit names in step', () => {
    const { app } = on(1);
    type(app, KEYS.down.repeat(3) + TAB + KEYS.left); // empty slot 04: ← wraps to kit
    expect(app.song.instruments[4]).toEqual(createKitInstrument({ id: '808', version: 1 }, '808 kit'));
    type(app, KEYS.down.repeat(2));
    expect(app.instruments.focus).toBe('kit');
    type(app, KEYS.right);
    expect(app.song.instruments[4]).toMatchObject({ name: '909 kit', kit: { id: '909' } });
    type(app, KEYS.left.repeat(2)); // wraps to the last kit
    expect((app.song.instruments[4] as KitInstrument).kit.id).toBe('chip');
    expect(screenText(app).join('\n')).toContain('KIT   808   909   Lo-fi Dust   Chip');
  });

  it('keeps a name the user chose, and one undo takes back a run of kit changes', () => {
    const { app } = on(1);
    app.song.instruments[4] = createKitInstrument({ id: '808', version: 1 }, 'my drums');
    app.pattern.instrument = 4;
    app.instruments.area = 'edit';
    app.instruments.focus = 'kit';
    type(app, KEYS.right + KEYS.right);
    expect(app.song.instruments[4]).toMatchObject({ name: 'my drums', kit: { id: 'lofi' } });
    type(app, KEYS.undo);
    expect((app.song.instruments[4] as KitInstrument).kit.id).toBe('808');
  });

  it('turns a kit back into a synth from TYPE', () => {
    const { app } = on(1);
    app.song.instruments[4] = createKitInstrument({ id: '808', version: 1 }, '808 kit');
    app.pattern.instrument = 4;
    type(app, TAB + KEYS.right);
    expect(app.song.instruments[4]).toMatchObject({ kind: 'pulse', name: 'pulse' });
  });

  it('plays the drums from the bottom piano row on a kit', () => {
    const { app, player } = on(1);
    app.song.instruments[4] = createKitInstrument({ id: '808', version: 1 }, '808 kit');
    app.pattern.instrument = 4;
    type(app, 'zxm');
    expect(player.previews.map((p) => p.note)).toEqual([24, 26, 35]);
    expect(screenText(app).at(-1)).toContain('Z–M  audition');
  });
});

describe('Kits: the kit list and the drums', () => {
  it('starts in the kit list, where ↑↓ pick the kit; Enter uses it and moves to the drums', () => {
    const { app } = on(2);
    app.pattern.instrument = 9;
    expect(app.kits.area).toBe('kits');
    type(app, KEYS.down);
    expect(app.kits.kit.name).toBe('909');
    expect(app.kits.drum).toBe(0);
    type(app, KEYS.enter);
    expect(app.song.instruments[9]).toMatchObject({ kind: 'kit', kit: { id: '909' } });
    expect(app.kits.area).toBe('drums');
    type(app, KEYS.down.repeat(2) + KEYS.right);
    expect(app.kits.drum).toBe(2);
    expect((app.song.instruments[9] as KitInstrument).tweaks[2]!.pitch).toBe(1);
  });

  it('Tab moves between the two, and ←→ change nothing in the kit list', () => {
    const { app } = on(2);
    app.song.instruments[9] = createKitInstrument({ id: '808', version: 1 }, 'k');
    app.pattern.instrument = 9;
    type(app, KEYS.right);
    expect((app.song.instruments[9] as KitInstrument).tweaks[0]).toBeNull();
    type(app, TAB);
    expect(app.kits.area).toBe('drums');
    type(app, SHIFT_TAB);
    expect(app.kits.area).toBe('kits');
  });

  it('lights the focused drum value only while the drums have the keys', () => {
    const { app } = on(2);
    app.song.instruments[9] = createKitInstrument({ id: '808', version: 1 }, 'k');
    app.pattern.instrument = 9;
    const draw = () => {
      const f = newFrame(92, 34);
      app.draw(f);
      return f.bg[92 * 6 + 69]; // the kick's pitch value
    };
    const inKits = draw();
    type(app, TAB);
    expect(draw()).not.toBe(inKits);
  });
});

describe('Config: Tab goes box to box', () => {
  it('moves to the first setting of the next box, and back with Shift+Tab', () => {
    const { app } = on(4);
    expect(app.configScreen.focus).toBe('output');
    const seen = [1, 2, 3, 4].map(() => (type(app, TAB), app.configScreen.focus));
    expect(seen).toEqual(['theme', 'layout', 'songs', 'output']);
    type(app, SHIFT_TAB);
    expect(app.configScreen.focus).toBe('songs');
  });
});

describe('Song: A adds an entry', () => {
  it('works like Insert, for keyboards without one', () => {
    const { app } = on(3);
    type(app, 'a');
    expect(app.song.order).toEqual([0, 0]);
  });
});

describe('the area with the keys is outlined', () => {
  const borderAt = (app: ReturnType<typeof harness>['app'], x: number, y: number) => {
    const f = newFrame(92, 34);
    app.draw(f);
    return f.get(x, y).fg;
  };

  it('Instruments: the list or the edit box gets the blue border', () => {
    const { app } = on(1);
    expect([borderAt(app, 0, 4), borderAt(app, 31, 4)]).toEqual([theme.accent, theme.border]);
    type(app, TAB);
    expect([borderAt(app, 0, 4), borderAt(app, 31, 4)]).toEqual([theme.border, theme.accent]);
  });

  it('Kits: the kit list or the drums get the blue border', () => {
    const { app } = on(2);
    expect([borderAt(app, 0, 4), borderAt(app, 31, 4)]).toEqual([theme.accent, theme.border]);
    type(app, TAB);
    expect([borderAt(app, 0, 4), borderAt(app, 31, 4)]).toEqual([theme.border, theme.accent]);
  });

  it('Config: the box holding the focused setting gets the blue border', () => {
    const { app } = on(4);
    expect([borderAt(app, 0, 4), borderAt(app, 46, 4)]).toEqual([theme.accent, theme.border]); // AUDIO
    type(app, TAB);
    expect([borderAt(app, 0, 4), borderAt(app, 46, 4)]).toEqual([theme.border, theme.accent]); // DISPLAY
  });

  it('Pattern: the cursor’s track number is blue', () => {
    const { app } = on(0);
    const numbers = () => {
      const f = newFrame(92, 34);
      app.draw(f);
      const header = f.lines()[5]!;
      return [1, 2, 3, 4].map((n) => f.get(header.indexOf(` ${n} `) + 1, 5).fg);
    };
    expect(numbers()).toEqual([theme.accent, theme.bright, theme.bright, theme.bright]);
    type(app, TAB + TAB);
    expect(numbers()).toEqual([theme.bright, theme.bright, theme.accent, theme.bright]);
  });
});
