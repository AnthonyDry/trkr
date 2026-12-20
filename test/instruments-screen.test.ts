import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BLOCK_FRAMES, EngineHost } from '../src/audio/host';
import type { Sink } from '../src/audio/sinks';
import { encodeWav } from '../src/audio/wav';
import { createStarterSong } from '../src/core/demo';
import type { SongEdit } from '../src/core/edits';
import { createInstrument, createKitInstrument, SYNTH_KINDS } from '../src/core/instruments';
import { applyPreset, PRESETS } from '../src/core/presets';
import type { Envelope, Instrument } from '../src/core/song';
import { App, cleanPath, MIN_HEIGHT, newFrame, type PlaybackControl } from '../src/tui/app';
import { typeWindow } from '../src/tui/screens/instruments';
import { InputParser, isKey } from '../src/tui/input';
import { envelopeShape, envValue, graphRow, MAX_ENV_SECONDS, withEnvValue } from '../src/tui/screens/instrument-params';
import { NIGHT } from '../src/tui/theme';

class FakePlayer implements PlaybackControl {
  edits: SongEdit[] = [];
  previews: [number, number][] = [];
  play() {}
  stop() {}
  edit(edit: SongEdit) {
    this.edits.push(edit);
  }
  preview(slot: number, note: number) {
    this.previews.push([slot, note]);
  }
}

function setup(files: Record<string, Buffer> = {}) {
  const player = new FakePlayer();
  const app = new App({
    song: createStarterSong(),
    path: '/songs/s.json',
    player,
    writeFile: async () => {},
    readFile: async (p) => {
      const file = files[p];
      if (!file) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
      return file;
    },
    home: '/home/me',
  });
  app.screen = 1;
  app.instruments.area = 'edit'; // most tests here are about the edit box; the list has its own tests
  return { app, player };
}

function type(app: App, data: string): void {
  const parser = new InputParser();
  for (const e of [...parser.feed(data), ...parser.flush()]) if (isKey(e)) app.handleKey(e);
}

const UP = '\x1b[A';
const DOWN = '\x1b[B';
const LEFT = '\x1b[D';
const RIGHT = '\x1b[C';
const SHIFT_RIGHT = '\x1b[1;2C';
const DEL = '\x1b[3~';
const focusOn = (app: App, field: string) => {
  type(app, UP.repeat(60));
  for (let i = 0; i < 60 && app.instruments.focus !== field; i++) type(app, DOWN);
  expect(app.instruments.focus).toBe(field);
};
const inst = (app: App, slot = app.pattern.instrument): Instrument | null => app.song.instruments[slot] ?? null;
const lines = (app: App) => {
  const buf = newFrame(92, 34);
  app.draw(buf);
  return buf;
};
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('choosing slots', () => {
  it('starts on the pattern screen’s instrument, and [ ] PgUp PgDn move through all 256 slots', () => {
    const { app } = setup();
    expect(app.instruments.slot).toBe(1);
    type(app, ']]]');
    expect(app.pattern.instrument).toBe(4); // empty slots too, unlike the pattern screen
    type(app, '[[[[[');
    expect(app.pattern.instrument).toBe(255);
    type(app, '\x1b[6~');
    expect(app.pattern.instrument).toBe(15);
    type(app, '\x1b[5~');
    expect(app.pattern.instrument).toBe(255);
  });

  it('scrolls the list to keep the selected slot in view', () => {
    const { app } = setup();
    app.pattern.instrument = 0x40;
    const text = lines(app).lines().join('\n');
    expect(text).toContain('▸40 ·');
    expect(text).not.toContain(' 01 lead');
  });
});

describe('making instruments', () => {
  it('N makes a pulse in an empty slot, or in the next free slot after a used one', () => {
    const { app } = setup();
    type(app, 'n');
    expect(app.pattern.instrument).toBe(4);
    expect(inst(app)).toMatchObject({ kind: 'pulse', name: 'pulse' });
    app.pattern.instrument = 0x20;
    type(app, 'n');
    expect(app.pattern.instrument).toBe(0x20);
    expect(inst(app)?.kind).toBe('pulse');
  });

  it('←→ on TYPE makes an instrument in an empty slot, and changes the kind of a full one', () => {
    const { app } = setup();
    app.pattern.instrument = 9;
    type(app, RIGHT);
    expect(inst(app)?.kind).toBe('pulse');
    type(app, RIGHT);
    expect(inst(app)).toMatchObject({ kind: 'wave', name: 'wave' }); // a default name follows the kind
    type(app, LEFT);
    expect(inst(app)?.kind).toBe('pulse');
    type(app, LEFT);
    expect(inst(app)).toMatchObject({ kind: 'kit', name: '808 kit', kit: { id: '808' } }); // wraps to kit
    type(app, LEFT);
    expect(inst(app)).toMatchObject({ kind: 'analog', name: 'analog' }); // a kit's default name follows too
    type(app, LEFT);
    expect(inst(app)).toMatchObject({ kind: 'super', name: 'super' });
    type(app, LEFT);
    expect(inst(app)).toMatchObject({ kind: 'sample', name: 'sample' });

    app.pattern.instrument = 3; // "sub bass" keeps its name
    type(app, RIGHT);
    expect(inst(app)).toMatchObject({ kind: 'wave', name: 'sub bass' });
  });

  it('changing kind several times is one undo step', () => {
    const { app } = setup();
    type(app, RIGHT + RIGHT + RIGHT);
    expect(inst(app)?.kind).toBe('fm');
    type(app, '\x1a');
    expect(inst(app)?.kind).toBe('pulse');
  });

  it('Ctrl+D copies to the next free slot; Delete clears the slot', () => {
    const { app } = setup();
    type(app, '\x04');
    expect(app.pattern.instrument).toBe(4);
    expect(inst(app)).toEqual(inst(app, 1));
    expect(inst(app)).not.toBe(inst(app, 1));
    type(app, DEL);
    expect(inst(app)).toBeNull();
    expect(app.instruments.focus).toBe('type');
  });
});

describe('editing', () => {
  it('renames on the NAME field, where letters, Space and Backspace type instead of acting', () => {
    const { app, player } = setup();
    focusOn(app, 'name');
    type(app, '\x7f'.repeat(4) + ' zx\x7f'); // "lead" → " z"
    expect(inst(app)?.name).toBe(' z');
    expect(player.previews).toEqual([]);
    expect(app.playing).toBe(false);
    type(app, 'a'.repeat(30));
    expect(inst(app)?.name).toHaveLength(10);
    type(app, '\x1a'); // the whole rename is one undo step
    expect(inst(app)?.name).toBe('lead');
  });

  it('moves through fields with ↑↓ and adjusts with ←→, Shift for fine steps', () => {
    const { app } = setup();
    focusOn(app, 'volume');
    type(app, LEFT);
    expect(inst(app)).toMatchObject({ volume: 0x3c });
    type(app, '\x1b[1;2D');
    expect(inst(app)).toMatchObject({ volume: 0x3b });
    type(app, RIGHT.repeat(10));
    expect(inst(app)).toMatchObject({ volume: 0x40 });
    focusOn(app, 'width');
    type(app, LEFT.repeat(3));
    expect(inst(app)).toMatchObject({ width: 20 / 64 });
    focusOn(app, 'sweep');
    type(app, LEFT);
    expect(inst(app)).toMatchObject({ sweep: -15 });
  });

  it('edits the envelope stages', () => {
    const { app } = setup();
    focusOn(app, 'env.sustain');
    const envOf = () => (inst(app) as Extract<Instrument, { kind: 'pulse' }>).env;
    const before = envValue(envOf(), 'sustain');
    type(app, SHIFT_RIGHT);
    expect(envOf().sustain).toBeCloseTo((before + 1) / 64, 6);
  });

  it('steps through wave presets, and edits the table step by step with hex digits', () => {
    const { app } = setup();
    type(app, RIGHT); // lead becomes a wave
    focusOn(app, 'shape');
    expect(lines(app).lines().join('\n')).toContain('SHAPE     sine');
    type(app, RIGHT);
    expect(lines(app).lines().join('\n')).toContain('SHAPE     triangle');
    focusOn(app, 'table');
    type(app, 'f0a');
    const table = (inst(app) as { table: number[] }).table;
    expect(table.slice(0, 3)).toEqual([15, 0, 10]);
    expect(app.instruments.tableStep).toBe(3);
    type(app, LEFT.repeat(4));
    expect(app.instruments.tableStep).toBe(31);
    const buf = lines(app);
    expect(buf.lines().join('\n')).toContain('WAVE TABLE');
    expect(buf.lines().join('\n')).toContain('SHAPE     custom');
    type(app, '\x1a'); // typing into the table is one undo step
    expect((inst(app) as { table: number[] }).table.slice(0, 3)).not.toEqual([15, 0, 10]);
  });

  it('switches noise between long and short, and edits FM ratio, index and the modulator envelope', () => {
    const { app } = setup();
    type(app, RIGHT + RIGHT); // noise
    focusOn(app, 'mode');
    type(app, RIGHT);
    expect(inst(app)).toMatchObject({ kind: 'noise', short: true });
    focusOn(app, 'type');
    type(app, RIGHT); // fm
    focusOn(app, 'ratio');
    type(app, RIGHT);
    expect(inst(app)).toMatchObject({ kind: 'fm', ratio: 2.5 });
    focusOn(app, 'index');
    type(app, RIGHT);
    expect(inst(app)).toMatchObject({ index: 20 / 8 });
    focusOn(app, 'mod.decay');
    type(app, RIGHT);
    const modEnv = (inst(app) as { modEnv: { decay: number } }).modEnv;
    expect(envValue(modEnv as never, 'decay')).toBe(0x12 + 4);
    expect(lines(app).lines().join('\n')).toContain('MOD  A 00 D 16');
  });

  it('edits super shape, unison, spread, sub and the filter envelope', () => {
    const { app } = setup();
    type(app, RIGHT.repeat(5)); // pulse → wave → noise → fm → sample → super
    expect(inst(app)).toMatchObject({ kind: 'super', shape: 0x20, unison: 3 });
    expect(lines(app).lines().join('\n')).toContain('SHAPE     saw');
    focusOn(app, 'morph');
    type(app, RIGHT);
    expect(inst(app)).toMatchObject({ shape: 0x24 });
    expect(lines(app).lines().join('\n')).toContain('SHAPE      24');
    type(app, RIGHT.repeat(3));
    expect(lines(app).lines().join('\n')).toContain('SHAPE     sqr');
    focusOn(app, 'unison');
    type(app, RIGHT.repeat(10));
    expect(inst(app)).toMatchObject({ unison: 7 });
    focusOn(app, 'spread');
    type(app, LEFT);
    expect(inst(app)).toMatchObject({ spread: 0x0c });
    focusOn(app, 'sub');
    type(app, RIGHT);
    expect(inst(app)).toMatchObject({ sub: 0x24 });
    focusOn(app, 'vibrato');
    focusOn(app, 'flt.decay');
    type(app, RIGHT);
    const cutoffEnv = (inst(app) as { cutoffEnv: Envelope }).cutoffEnv;
    expect(envValue(cutoffEnv, 'decay')).toBe(envValue(createInstrument('super', 'a').cutoffEnv!, 'decay') + 4);
    expect(lines(app).lines().join('\n')).toMatch(/VOL {2}A .*FILT A 00 D 14/);
  });

  it('fits every box of every type at the minimum height, with the envelope graph and its axis', () => {
    const { app } = setup();
    for (const kind of SYNTH_KINDS) {
      app.song.instruments[1] = createInstrument(kind, kind);
      const buf = newFrame(92, MIN_HEIGHT);
      app.draw(buf);
      const text = buf.lines();
      if (kind === 'super') expect(text.join('\n')).toContain('SUB'); // its fourth row of sliders
      // The ENVELOPE box closes level with the list, above the blank line and the hints.
      const bottom = text.map((l) => /^╰─+╯/.test(l.slice(31))).lastIndexOf(true);
      expect(bottom, kind).toBe(MIN_HEIGHT - 3);
      expect(text[bottom - 1], kind).toContain('──R──');
      expect(text[bottom - 2], kind).toMatch(/[█▇▆▅▄▃▂▁]/);
    }
  });

  it('shows every type a space apart when they fit, side by side when only that fits, and scrolls when not', () => {
    const kinds = ['pulse', 'wave', 'noise', 'fm', 'super', 'sample', 'kit', 'extra'];
    // Chips are name + 2: 7 6 7 4 7 8 5 7 = 51, plus 7 spaces = 58.
    expect(typeWindow(kinds, 0, 58)).toEqual({ first: 0, last: 7, gap: true });
    expect(typeWindow(kinds, 0, 57)).toEqual({ first: 0, last: 7, gap: false });
    // 20 columns from pulse: pulse wave (13) + › = 14; adding noise needs 21.
    expect(typeWindow(kinds, 0, 20)).toEqual({ first: 0, last: 1, gap: false });
    // Around super: ‹ fm super sample › = 1 + 4 + 7 + 8 + 1 = 21.
    expect(typeWindow(kinds, 4, 21)).toEqual({ first: 3, last: 5, gap: false });
    // At the end there is no › to make room for.
    expect(typeWindow(kinds, 7, 13)).toEqual({ first: 6, last: 7, gap: false });
  });

  it('marks more types off the row with ‹ ›, and keeps the selected one in view', () => {
    const { app } = setup();
    type(app, LEFT.repeat(2)); // pulse → kit → analog
    const row = (width: number) => {
      const buf = newFrame(width, 34);
      app.draw(buf);
      return buf.lines()[3]!;
    };
    // At 92 columns all eight fit, side by side.
    expect(row(92)).toContain('TYPE  pulse  wave  noise  fm  sample  super  analog  kit');
    // Narrower, the row keeps analog in view and marks the kinds off to the left.
    expect(row(80)).toMatch(/TYPE ‹ [a-z ]* analog {2}kit /);
    expect(row(80)).not.toContain('pulse');
    expect(row(80)).not.toContain('›');
  });

  it('shows the focused slider value inverted and its bar in the instrument colour', () => {
    const { app } = setup();
    focusOn(app, 'volume');
    const buf = lines(app);
    const y = buf.lines().findIndex((l) => l.includes('VOLUME'));
    const x = buf.lines()[y]!.indexOf('VOLUME') + 11;
    expect(buf.get(x, y)).toMatchObject({ ch: '4', fg: NIGHT.bg, bg: NIGHT.bright });
    expect(buf.get(x + 3, y).ch).toBe('━');
    expect(buf.get(x + 3, y).fg).toBe('#ff9e64');
  });

  it('leaves the history merge when moving to another field', () => {
    const { app } = setup();
    focusOn(app, 'volume');
    type(app, LEFT);
    type(app, DOWN + UP);
    type(app, LEFT);
    type(app, '\x1a');
    expect(inst(app)).toMatchObject({ volume: 0x3c });
  });
});

describe('preview', () => {
  it('Z X C play C an octave below, at and above the current octave; Enter plays the middle one', () => {
    const { app, player } = setup();
    app.pattern.octave = 3;
    type(app, 'zxc\r');
    expect(player.previews).toEqual([[1, 36], [1, 48], [1, 60], [1, 48]]);
  });

  it('explains when there is nothing to preview', () => {
    const { app, player } = setup();
    app.pattern.instrument = 0x30;
    type(app, 'x');
    expect(player.previews).toEqual([]);
    expect(lines(app).lines()[33]).toContain('This slot is empty');
  });
});

describe('sample instruments', () => {
  const wav = encodeWav(Float32Array.from({ length: 2205 }, (_, i) => Math.sin(i / 5)), 1, 22050);

  it('loads a WAV typed at the SAMPLE field, names the instrument after it, and plays it', async () => {
    // A path dropped from a macOS or Linux file manager comes backslash-escaped.
    // On Windows a backslash separates folders, so it is typed plain there.
    const typed = process.platform === 'win32' ? '~/drums/kick 1.wav' : '~/drums/kick\\ 1.wav';
    const { app, player } = setup({ [join('/home/me', 'drums', 'kick 1.wav')]: wav });
    type(app, LEFT.repeat(4)); // pulse → kit → analog → super → sample
    app.song.instruments[1]!.name = 'sample';
    type(app, 'x');
    expect(lines(app).lines()[33]).toContain('No sample yet');
    focusOn(app, 'sample');
    type(app, '\r');
    expect(app.instruments.capturesText).toBe(true);
    type(app, typed);
    expect(lines(app).lines().join('\n')).toContain(`FILE     ${typed}`);
    type(app, '\r');
    await flush();
    expect(app.song.samples).toHaveLength(1);
    expect(app.song.samples[0]).toMatchObject({ name: 'kick 1', rate: 22050 });
    expect(inst(app)).toMatchObject({ kind: 'sample', sample: 0, name: 'kick 1' });
    expect(player.edits.map((e) => e.kind)).toContain('addSample');
    expect(lines(app).lines()[33]).toContain('Loaded kick 1.wav: 0.10 s at 22050 Hz');
    type(app, 'x');
    expect(player.previews).toEqual([[1, 60]]);
  });

  it('turns the loop on over the whole sample, and off again', async () => {
    const { app } = setup({ '/k.wav': wav });
    type(app, LEFT.repeat(4)); // pulse → kit → analog → super → sample
    focusOn(app, 'loop');
    type(app, RIGHT);
    expect(lines(app).lines()[33]).toContain('Load a sample first');
    focusOn(app, 'sample');
    type(app, '\r/k.wav\r');
    await flush();
    focusOn(app, 'loop');
    type(app, RIGHT);
    expect(inst(app)).toMatchObject({ loop: [0, 2205] });
    type(app, RIGHT);
    expect(inst(app)).not.toHaveProperty('loop');
  });

  it('cancels the prompt with Escape, and says why a file would not load', async () => {
    const { app } = setup({ '/bad.wav': Buffer.from('not audio at all') });
    type(app, LEFT.repeat(4)); // pulse → kit → analog → super → sample
    focusOn(app, 'sample');
    type(app, '\rabc\x1b');
    expect(app.instruments.prompt).toBeNull();
    expect(app.song.samples).toHaveLength(0);
    type(app, '\r/bad.wav\r');
    await flush();
    expect(lines(app).lines()[33]).toContain('Could not load bad.wav: not a WAV file');
    type(app, '\r/missing.wav\r');
    await flush();
    expect(lines(app).lines()[33]).toContain('Could not load missing.wav: no such file');
  });

  it('cleans up typed and dropped paths', () => {
    expect(cleanPath("  '/a b/c.wav' ", undefined, 'darwin')).toBe('/a b/c.wav');
    expect(cleanPath('"/a b/c.wav"', undefined, 'darwin')).toBe('/a b/c.wav');
    expect(cleanPath('/a\\ b/c\\(1\\).wav', undefined, 'darwin')).toBe('/a b/c(1).wav');
    expect(cleanPath('~/x.wav', '/home/me', 'linux')).toBe('/home/me/x.wav');
    expect(cleanPath('~', '/home/me', 'linux')).toBe('/home/me');
    expect(cleanPath('~x.wav', '/home/me', 'linux')).toBe('~x.wav');
  });

  it('keeps backslashes in Windows paths, where they separate folders', () => {
    expect(cleanPath('C:\\Users\\a\\c (1).wav', undefined, 'win32')).toBe('C:\\Users\\a\\c (1).wav');
    expect(cleanPath('"C:\\a b\\c.wav"', undefined, 'win32')).toBe('C:\\a b\\c.wav');
    expect(cleanPath('~\\Music\\x.wav', 'C:\\Users\\a', 'win32')).toBe('C:\\Users\\a\\Music\\x.wav');
    expect(cleanPath('~/Music/x.wav', 'C:\\Users\\a', 'win32')).toBe('C:\\Users\\a\\Music\\x.wav');
  });
});

describe('screen details', () => {
  it('shows the slot, usage across patterns, type, name and preset in the INSTRUMENT box, and the status chip', () => {
    const { app } = setup();
    app.song.patterns[0]!.rows[0]![0]!.inst = 1;
    const text = lines(app).lines();
    expect(text[2]!.slice(31)).toMatch(/^╭─ INSTRUMENT · 01 · used in 1 pattern ─+╮$/);
    expect(text[3]).toContain('TYPE  pulse  wave');
    expect(text[4]!.slice(31)).toMatch(/^│ NAME {2}lead +PRESET ‹ custom {5}› –\/6 │$/);
    expect(text[5]!.slice(31)).toMatch(/^╰─+╯$/);
    expect(text[6]!.slice(31)).toMatch(/^╭─ SOUND ─+╮$/);
    expect(text[33]).toContain(' 01 lead ');
  });

  it('fits a 10-character name in the slot list with a space before its type', () => {
    const { app } = setup();
    app.song.instruments[2] = createInstrument('super', 'abcdefghij');
    app.song.instruments[3] = createInstrument('pulse', 'a name from an older file');
    const text = lines(app).lines();
    expect(text.find((l) => l.includes(' 02 '))).toMatch(/^│ {2}02 abcdefghij super +│/);
    expect(text.find((l) => l.includes(' 03 '))).toMatch(/^│ {2}03 a name fro pulse +│/);
  });

  it('names a new kit instrument after its kit, short enough to type over', () => {
    const { app } = setup();
    app.song.instruments[1] = createInstrument('pulse', 'pulse'); // a default name, which follows the type
    focusOn(app, 'type');
    type(app, LEFT); // pulse → kit: the first kit, 808
    expect(inst(app)?.name).toBe('808 kit');
    focusOn(app, 'kit');
    type(app, RIGHT.repeat(2)); // 909, then Lo-fi Dust, whose "Lo-fi Dust kit" would be too long
    expect(inst(app)).toMatchObject({ kind: 'kit', name: 'Lo-fi Dust' });
    type(app, RIGHT); // the default name still follows the kit
    expect(inst(app)?.name).toBe('Chip kit');
  });

  it('points a kit to the Kits screen for its drums, and an empty slot how to fill it', () => {
    const { app } = setup();
    app.song.instruments[7] = { kind: 'kit', name: '808', kit: { id: '808', version: 1 }, tweaks: new Array(12).fill(null) };
    app.pattern.instrument = 7;
    expect(lines(app).lines().join('\n')).toContain('each drum on the Kits screen: F3');
    expect(app.instruments.sections()).toEqual([['inst', ['type', 'name']], ['kit', ['kit']]]);
    app.pattern.instrument = 9;
    expect(lines(app).lines().join('\n')).toContain('press N for a pulse');
  });
});

describe('presets', () => {
  it('steps through the kind’s presets with ←→ on PRESET, as one undo step, saying what each is', () => {
    const { app, player } = setup();
    app.song.instruments[1] = createInstrument('fm', 'fm'); // a name trkr gave, so it follows the preset
    focusOn(app, 'preset');
    expect(app.instruments.hints()).toContainEqual(['←→', 'preset']);
    type(app, RIGHT);
    expect(inst(app)).toEqual(applyPreset(createInstrument('fm', 'e-piano'), PRESETS.fm[0]!));
    expect(lines(app).lines()[4]).toContain('PRESET ‹ e-piano    › 1/6');
    expect(lines(app).lines()[33]).toContain('e-piano: A soft electric piano with chorus.');
    type(app, RIGHT + RIGHT);
    expect(inst(app)).toMatchObject({ name: 'fm bass', ratio: 1, index: 3, transpose: -12 });
    type(app, LEFT);
    expect(inst(app)?.name).toBe('bell');
    expect(player.edits.length).toBeGreaterThan(0); // the worker hears each one
    type(app, '\x1a'); // one undo step for the whole run
    expect(inst(app)).toEqual(createInstrument('fm', 'fm'));
  });

  it('wraps round, starting from the first going right and the last going left', () => {
    const { app } = setup();
    focusOn(app, 'preset');
    type(app, LEFT);
    expect(inst(app)).toEqual(applyPreset(inst(app) as never, PRESETS.pulse.at(-1)!));
    type(app, RIGHT);
    expect(inst(app)).toEqual(applyPreset(inst(app) as never, PRESETS.pulse[0]!));
  });

  it('keeps a name the user typed', () => {
    const { app } = setup();
    focusOn(app, 'preset');
    type(app, RIGHT);
    expect(inst(app)).toMatchObject({ name: 'lead', width: 0.5, vibrato: 2 });
  });

  it('says custom once a setting is changed, and goes on from the preset picked last', () => {
    const { app } = setup();
    focusOn(app, 'preset');
    type(app, RIGHT + RIGHT); // thin lead
    focusOn(app, 'volume');
    type(app, LEFT);
    expect(lines(app).lines()[4]).toContain('PRESET ‹ custom     › –/6');
    focusOn(app, 'preset');
    type(app, RIGHT);
    expect(inst(app)).toEqual(applyPreset(inst(app) as never, PRESETS.pulse[2]!)); // chip bass, after thin lead
  });

  it('has no PRESET on a kit or an empty slot', () => {
    const { app } = setup();
    app.song.instruments[1] = createKitInstrument({ id: '808', version: 1 }, '808 kit');
    expect(app.instruments.fields()).not.toContain('preset');
    expect(lines(app).lines().join('\n')).not.toContain('PRESET');
    app.pattern.instrument = 9;
    expect(app.instruments.fields()).toEqual(['type']);
  });

  it('puts PRESET on a row of its own when it does not fit beside the name', () => {
    const { app } = setup();
    app.song.instruments[1] = createInstrument('pulse', 'abcdefghij');
    const buf = newFrame(72, 34);
    app.draw(buf);
    const text = buf.lines();
    expect(text[4]).toMatch(/NAME {2}abcdefghij +│$/);
    expect(text[5]).toContain('PRESET ‹ custom');
  });
});

describe('envelope values and graph', () => {
  it('maps 00–40 to seconds on a square curve, and back', () => {
    const env = { attack: 0, decay: 0, sustain: 0, release: 0 };
    expect(withEnvValue(env, 'attack', 0x40).attack).toBe(MAX_ENV_SECONDS);
    expect(withEnvValue(env, 'attack', 0x20).attack).toBe(MAX_ENV_SECONDS / 4);
    expect(withEnvValue(env, 'sustain', 0x20).sustain).toBe(0.5);
    for (let v = 0; v <= 0x40; v++) {
      expect(envValue(withEnvValue(env, 'release', v), 'release')).toBe(v);
      expect(envValue(withEnvValue(env, 'sustain', v), 'sustain')).toBe(v);
    }
  });

  it('draws attack up, decay down to sustain, sustain flat, release to zero, with the letters at each stage', () => {
    const env = { attack: 0.25, decay: 0.25, sustain: 0.5, release: 0.25 }; // each 20 → 4 columns
    const { heights, marks } = envelopeShape(env, 57);
    expect(marks).toEqual({ A: 0, D: 4, S: 8, R: 50 });
    expect(heights[3]).toBe(48);
    expect(heights[7]).toBe(24);
    expect(heights[30]).toBe(24);
    expect(heights[53]).toBe(0);
    expect(heights.slice(0, 4)).toEqual([12, 24, 36, 48]);
    expect(graphRow(heights, 5, 6).slice(0, 4)).toBe('████');
    expect(graphRow(heights, 0, 6)[3]).toBe('█');
    expect(graphRow(heights, 0, 6)[30]).toBe(' ');
  });

  it('keeps the letters apart when stages are instant', () => {
    const { marks } = envelopeShape({ attack: 0, decay: 0, sustain: 1, release: 0 }, 57);
    expect(new Set(Object.values(marks)).size).toBe(4);
  });
});

/** A sink that keeps everything written to it. */
class RecordingSink implements Sink {
  frames: number[] = [];
  total = 0;
  /** Frames the sink takes before the next refill. */
  room = 0;
  writable() {
    return this.room;
  }
  write(b: Float32Array, n: number) {
    for (let i = 0; i < n; i++) this.frames.push(b[i * 2]!);
    this.total += n;
    this.room -= n;
  }
  playedFrames() {
    return this.total;
  }
  underruns() {
    return 0;
  }
  close() {}
}

describe('done when: every instrument type can be created, edited and heard from the Instruments screen', () => {
  it('creates each synth kind with the keyboard, edits it, and its preview is audible', async () => {
    const wav = encodeWav(Float32Array.from({ length: 4410 }, (_, i) => 0.8 * Math.sin(i / 3)), 1, 44100);
    const { app, player } = setup({ '/s/snare.wav': wav });
    const created: number[] = [];
    for (const kind of SYNTH_KINDS) {
      // Pick an empty slot and press → on TYPE until the kind comes up.
      type(app, '\x1b[6~'.repeat(created.length + 1));
      const slot = app.pattern.instrument;
      expect(inst(app)).toBeNull();
      focusOn(app, 'type');
      while (inst(app)?.kind !== kind) type(app, RIGHT);
      // Edit: rename it, lower the volume, lengthen the release.
      focusOn(app, 'name');
      type(app, '\x7f'.repeat(16) + `my ${kind}`);
      focusOn(app, 'volume');
      type(app, LEFT);
      focusOn(app, 'env.release');
      type(app, RIGHT);
      if (kind === 'sample') {
        focusOn(app, 'sample');
        type(app, '\r/s/snare.wav\r');
        await flush();
      }
      type(app, 'x');
      expect(player.previews.at(-1), kind).toEqual([slot, 60]);
      expect(inst(app)).toMatchObject({ kind, name: `my ${kind}`, volume: 0x3c });
      created.push(slot);
    }

    // The audio worker's copy of the song, built only from the edits sent to it.
    const workerSong = createStarterSong();
    const sink = new RecordingSink();
    const host = new EngineHost(sink, 44100);
    host.handle({ type: 'load', song: workerSong });
    player.edits.forEach((edit) => host.handle({ type: 'edit', edit }));
    created.forEach((slot, i) => {
      sink.frames = [];
      host.handle({ type: 'preview', slot, note: 60 });
      sink.room = BLOCK_FRAMES * 160; // about half a second
      host.pump();
      const loudest = Math.max(...sink.frames.map(Math.abs));
      expect(loudest, SYNTH_KINDS[i]).toBeGreaterThan(0.05);
    });
  });
});
