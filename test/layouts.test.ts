import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, parseConfig } from '../src/config';
import { createKitInstrument } from '../src/core/instruments';
import { NOTE_OFF } from '../src/core/song';
import { isNoteOffKey, keyLayout, LAYOUT_NAMES, noteOffLabel, pianoKeyLabel, pianoOffset, setKeyLayout, type KeyLayout } from '../src/tui/keymap';
import { harness, KEYS, screenText, statusBar, type } from './app-harness';

afterEach(() => setKeyLayout('qwerty'));

/** The characters that play C, C#, … in order, bottom row then top row. */
function piano(layout: KeyLayout, keys: string[]): (number | null)[] {
  setKeyLayout(layout);
  return keys.map(pianoOffset);
}

const chromatic = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);

describe('key layouts', () => {
  it('US and Swedish QWERTY play the FT2 rows, Z to M and Q to P', () => {
    for (const layout of ['qwerty', 'swedish'] as const) {
      expect(piano(layout, [...'zsxdcvgbhnjm'])).toEqual(chromatic(0, 12));
      expect(piano(layout, [...'q2w3er5t6y7ui9o0p'])).toEqual(chromatic(12, 17));
      expect(isNoteOffKey('1') && isNoteOffKey('§')).toBe(true);
    }
  });

  it('AZERTY uses the same key positions, with the characters they send', () => {
    expect(piano('azerty', [...'wsxdcvgbhnj,'])).toEqual(chromatic(0, 12));
    expect(piano('azerty', [...'aéz"er(t-yèuiçoàp'])).toEqual(chromatic(12, 17));
    expect(pianoOffset('§')).toBe(20); // the 6 key on a Mac
    expect(isNoteOffKey('&')).toBe(true);
    expect(isNoteOffKey('1')).toBe(false);
    expect(pianoOffset('q')).toBeNull();
  });

  it('Dvorak uses the same key positions, with the characters they send', () => {
    expect(piano('dvorak', [...';oqejkixdbhm'])).toEqual(chromatic(0, 12));
    expect(piano('dvorak', [..."'2,3.p5y6f7gc9r0l"])).toEqual(chromatic(12, 17));
    expect(pianoOffset('z')).toBeNull();
  });

  it('ignore case, and label the keys as printed on the keyboard', () => {
    setKeyLayout('azerty');
    expect(pianoOffset('W')).toBe(0);
    expect([pianoKeyLabel(0), pianoKeyLabel(11), pianoKeyLabel(12), pianoKeyLabel(28)]).toEqual(['W', ',', 'A', 'P']);
    expect(noteOffLabel()).toBe('&');
    setKeyLayout('dvorak');
    expect([pianoKeyLabel(0), pianoKeyLabel(12)]).toEqual([';', "'"]);
  });

  it('come from the config, and the config checks them', () => {
    const config = structuredClone(DEFAULT_CONFIG);
    config.keyboard.layout = 'dvorak';
    harness({ config });
    expect(keyLayout()).toBe('dvorak');
    const base = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
    expect(parseConfig(JSON.stringify({ ...base, keyboard: { ...base.keyboard, layout: 'azerty' } })).keyboard.layout).toBe('azerty');
    expect(() => parseConfig(JSON.stringify({ ...base, keyboard: { ...base.keyboard, layout: 'colemak' } }))).toThrow(/keyboard.layout/);
  });
});

function withLayout(layout: KeyLayout) {
  const config = structuredClone(DEFAULT_CONFIG);
  config.keyboard.layout = layout;
  return harness({ config });
}

describe('typing notes on other layouts', () => {
  it('enters notes and note-offs on AZERTY', () => {
    const { app } = withLayout('azerty');
    const rows = app.song.patterns[0]!.rows;
    type(app, 'w');
    type(app, '&');
    expect(rows[0]![0]!.note).toBe(60); // C-4: the default octave is 4
    expect(rows[1]![0]!.note).toBe(NOTE_OFF);
  });

  it('lets a piano key win over an octave key in the note column: - is G#+1 on AZERTY', () => {
    const { app } = withLayout('azerty');
    type(app, '-');
    expect(app.song.patterns[0]!.rows[0]![0]!.note).toBe(60 + 20);
    expect(app.pattern.octave).toBe(4);
    type(app, '/');
    expect(app.pattern.octave).toBe(3);
    type(app, '*');
    expect(app.pattern.octave).toBe(4);
  });

  it('keeps - and + as octave keys outside the note column', () => {
    const { app } = withLayout('azerty');
    type(app, KEYS.right); // instrument column
    type(app, '-');
    expect(app.pattern.octave).toBe(3);
  });

  it('changes instrument with < and > as well as [ and ]', () => {
    const { app } = withLayout('qwerty');
    const first = app.pattern.instrument;
    type(app, '>');
    expect(app.pattern.instrument).toBeGreaterThan(first);
    type(app, '<');
    expect(app.pattern.instrument).toBe(first);
  });

  it('auditions instruments from the first, third and fifth piano keys', () => {
    const { app, player } = withLayout('dvorak');
    app.screen = 1;
    type(app, ';' + 'q' + 'j');
    expect(player.previews.map((p) => p.note)).toEqual([48, 60, 72]);
  });

  it('auditions drums and labels the pads from the layout on the Kits screen', () => {
    const { app, player } = withLayout('azerty');
    app.song.instruments[9] = createKitInstrument({ id: '808', version: 1 }, '808 kit');
    app.pattern.instrument = 9;
    app.screen = 2;
    type(app, 'x');
    expect(player.previews.at(-1)!.note).toBe(26); // the third pad: the snare
    expect(statusBar(app)).toContain('W–,');
  });
});

describe('the Layout setting', () => {
  it('steps through the layouts, switches the keys at once, and saves the choice', () => {
    const { app, savedConfigs } = harness();
    app.screen = 4;
    type(app, KEYS.up.repeat(30));
    for (let i = 0; i < 30 && app.configScreen.focus !== 'layout'; i++) type(app, KEYS.down);
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      type(app, KEYS.right);
      seen.push(screenText(app).find((l) => l.includes('Layout'))!.trim());
    }
    expect(seen.map((l) => Object.values(LAYOUT_NAMES).find((n) => l.includes(`‹ ${n} ›`)))).toEqual(['Swedish QWERTY', 'AZERTY', 'Dvorak']);
    expect(keyLayout()).toBe('dvorak');
    expect(savedConfigs.at(-1)!.keyboard.layout).toBe('dvorak');
    expect(screenText(app).join('\n')).toContain("FT2 · ;–M and '–L");
  });
});
