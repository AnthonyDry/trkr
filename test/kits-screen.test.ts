import { describe, expect, it } from 'vitest';
import { BLOCK_FRAMES, EngineHost } from '../src/audio/host';
import type { Sink } from '../src/audio/sinks';
import { createStarterSong } from '../src/core/demo';
import type { SongEdit } from '../src/core/edits';
import { createInstrument, createKitInstrument } from '../src/core/instruments';
import type { Instrument, KitInstrument } from '../src/core/song';
import { clearKitCache, renderedKit } from '../src/engine/kits/bank';
import { DRUM_ROLES, FIRST_DRUM_NOTE, findKit } from '../src/engine/kits/registry';
import { App, newFrame, type PlaybackControl } from '../src/tui/app';
import { InputParser, isKey } from '../src/tui/input';
import { shapeText } from '../src/tui/screens/kits';
import { brightness, ringTime } from './helpers';

class FakePlayer implements PlaybackControl {
  edits: SongEdit[] = [];
  previews: { slot: number; note: number; instrument?: Instrument }[] = [];
  play() {}
  stop() {}
  edit(edit: SongEdit) {
    this.edits.push(edit);
  }
  preview(slot: number, note: number, instrument?: Instrument) {
    this.previews.push({ slot, note, instrument });
  }
}

function setup() {
  const player = new FakePlayer();
  const app = new App({ song: createStarterSong(), path: '/songs/s.json', player, writeFile: async () => {} });
  app.screen = 2;
  app.kits.area = 'drums'; // most tests here are about the drums; the kit list has its own tests
  return { app, player };
}

function type(app: App, data: string): void {
  const parser = new InputParser();
  for (const e of [...parser.feed(data), ...parser.flush()]) if (isKey(e)) app.handleKey(e);
}

const screenText = (app: App) => {
  const buf = newFrame(92, 34);
  app.draw(buf);
  return buf.lines().join('\n');
};

const DOWN = '\x1b[B';
const LEFT = '\x1b[D';
const RIGHT = '\x1b[C';
const SHIFT_RIGHT = '\x1b[1;2C';
const PGDN = '\x1b[6~';
const PGUP = '\x1b[5~';
const UNDO = '\x1a';
const kitAt = (app: App, slot = app.pattern.instrument) => app.song.instruments[slot] as KitInstrument;

describe('using a kit', () => {
  it('Enter makes the current slot play the highlighted kit, named after it', () => {
    const { app, player } = setup();
    app.pattern.instrument = 9;
    type(app, '\r');
    expect(kitAt(app)).toEqual(createKitInstrument({ id: '808', version: 1 }, '808 kit'));
    expect(player.edits.at(-1)).toMatchObject({ kind: 'setInstrument', slot: 9 });
    expect(screenText(app)).toContain('Instrument 09 now plays the 808 kit');
    app.kits.area = 'kits';
    type(app, '\r'); // the kit it already uses: Enter moves to the drums
    expect(app.kits.area).toBe('drums');
    expect(app.song.instruments[9]).toEqual(createKitInstrument({ id: '808', version: 1 }, '808 kit'));
  });

  it('never replaces a synth: the kit goes into the next free slot, and is undone in one step', () => {
    const { app, player } = setup();
    app.pattern.instrument = 1;
    const before = structuredClone(app.song.instruments);
    expect(screenText(app)).toContain('pulse  ·  Enter adds 808 as a new instrument');
    type(app, PGDN.repeat(3) + '\r');
    expect(app.song.instruments[1]).toEqual(before[1]);
    expect(app.pattern.instrument).toBe(4); // 02 and 03 are taken
    expect(kitAt(app)).toMatchObject({ kind: 'kit', name: 'Chip kit', kit: { id: 'chip', version: 1 } });
    expect(player.edits.at(-1)).toMatchObject({ kind: 'setInstrument', slot: 4 });
    expect(screenText(app)).toContain('Chip kit added as instrument 04; 01 lead is kept');
    type(app, UNDO);
    expect(app.song.instruments).toEqual(before);
  });

  it('says so when every slot is taken', () => {
    const { app } = setup();
    for (let i = 0; i < app.song.instruments.length; i++) app.song.instruments[i] ??= structuredClone(app.song.instruments[1]!);
    app.pattern.instrument = 1;
    type(app, '\r');
    expect(screenText(app)).toContain('All 256 instrument slots are in use');
    expect(app.song.instruments[1]!.kind).toBe('pulse');
  });

  it('keeps a name the user chose when switching kits, and resets the tweaks', () => {
    const { app } = setup();
    app.song.instruments[9] = { ...createKitInstrument({ id: '808', version: 1 }, 'my drums') };
    app.song.instruments[9].tweaks[0] = { pitch: 5, volume: 0x40, pan: 0, choke: null };
    app.pattern.instrument = 9;
    type(app, PGDN + '\r');
    expect(kitAt(app)).toEqual(createKitInstrument({ id: '909', version: 1 }, 'my drums'));
  });

  it('points the list at the instrument’s kit, and [ ] move between kit instruments', () => {
    const { app } = setup();
    app.song.instruments[4] = createKitInstrument({ id: 'lofi', version: 1 }, 'a');
    app.song.instruments[12] = createKitInstrument({ id: 'chip', version: 1 }, 'b');
    app.pattern.instrument = 1;
    type(app, ']');
    expect(app.pattern.instrument).toBe(4);
    expect(app.kits.kit.name).toBe('Lo-fi Dust');
    type(app, ']');
    expect(app.pattern.instrument).toBe(12);
    expect(app.kits.kit.name).toBe('Chip');
    type(app, ']');
    expect(app.pattern.instrument).toBe(4);
    type(app, '[');
    expect(app.pattern.instrument).toBe(12);
    // The list cursor moves freely and stops at the ends.
    type(app, PGUP.repeat(9));
    expect(app.kits.kitCursor).toBe(0);
    type(app, PGDN.repeat(9));
    expect(app.kits.kitCursor).toBe(3);
  });

  it('says when there are no kit instruments to move between', () => {
    const { app } = setup();
    type(app, ']');
    expect(screenText(app)).toContain('No kit instruments yet');
  });

  it('marks drums a kit doesn’t have', () => {
    const { app } = setup();
    app.song.instruments[9] = createKitInstrument({ id: 'lofi', version: 1 }, 'dust');
    app.pattern.instrument = 9;
    const text = screenText(app);
    expect(text).toContain('cowbell      not in this kit');
    expect(text).toContain('│ B —       │');
    expect(text).toContain('Lo-fi Dust       10 snd');
  });
});

describe('tweaking drums', () => {
  function withKit() {
    const s = setup();
    s.app.song.instruments[9] = createKitInstrument({ id: '808', version: 1 }, '808 kit');
    s.app.pattern.instrument = 9;
    return s;
  }

  it('adjusts pitch, volume, pan and choke of the selected drum', () => {
    const { app } = withKit();
    type(app, DOWN.repeat(2)); // snare
    type(app, RIGHT.repeat(2));
    expect(kitAt(app).tweaks[2]).toEqual({ pitch: 2, volume: 0x38, pan: 0, choke: null });
    type(app, SHIFT_RIGHT + LEFT);
    expect(kitAt(app).tweaks[2]!.volume).toBe(0x36);
    type(app, SHIFT_RIGHT + LEFT.repeat(2));
    expect(kitAt(app).tweaks[2]!.pan).toBe(-8);
    type(app, SHIFT_RIGHT + RIGHT);
    expect(kitAt(app).tweaks[2]!.choke).toBe(1);
    type(app, LEFT.repeat(2));
    expect(kitAt(app).tweaks[2]!.choke).toBe(4); // wraps from none to the last group
    expect(screenText(app)).toContain("+02  36  F8   4");
  });

  it('stops at the limits', () => {
    const { app } = withKit();
    type(app, RIGHT.repeat(30));
    expect(kitAt(app).tweaks[0]!.pitch).toBe(24);
    type(app, SHIFT_RIGHT + RIGHT.repeat(5));
    expect(kitAt(app).tweaks[0]!.volume).toBe(0x40);
    type(app, SHIFT_RIGHT + LEFT.repeat(40));
    expect(kitAt(app).tweaks[0]!.pan).toBe(-64);
    type(app, SHIFT_RIGHT.repeat(5));
    expect(app.kits.column).toBe('choke');
  });

  it('stores no tweak once a drum is back to the kit’s own settings', () => {
    const { app } = withKit();
    type(app, RIGHT + LEFT);
    expect(kitAt(app).tweaks[0]).toBeNull();
  });

  it('makes holding a key one undo step, and moving rows starts a new one', () => {
    const { app } = withKit();
    type(app, RIGHT.repeat(3) + DOWN + RIGHT);
    expect(kitAt(app).tweaks[0]!.pitch).toBe(3);
    expect(kitAt(app).tweaks[1]!.pitch).toBe(1);
    type(app, UNDO);
    expect(kitAt(app).tweaks[1]).toBeNull();
    expect(kitAt(app).tweaks[0]!.pitch).toBe(3);
    type(app, UNDO);
    expect(kitAt(app).tweaks[0]).toBeNull();
  });

  it('asks for Enter first when the slot doesn’t use the highlighted kit', () => {
    const { app } = withKit();
    type(app, PGDN + RIGHT);
    expect(kitAt(app).tweaks[0]).toBeNull();
    expect(screenText(app)).toContain('Press Enter to use 909 for instrument 09 first');
    app.pattern.instrument = 1;
    type(app, RIGHT);
    expect(app.song.instruments[1]?.kind).toBe('pulse');
  });
});

describe('auditioning', () => {
  it('Z to M play the 12 drums of the slot’s kit and select their rows', () => {
    const { app, player } = setup();
    app.song.instruments[9] = createKitInstrument({ id: '808', version: 1 }, 'k');
    app.pattern.instrument = 9;
    type(app, 'zsxdcvgbhnjm');
    expect(player.previews.map((p) => p.note)).toEqual(DRUM_ROLES.map((_, i) => FIRST_DRUM_NOTE + i));
    expect(player.previews.every((p) => p.slot === 9 && p.instrument === undefined)).toBe(true);
    expect(app.kits.drum).toBe(11);
    expect(screenText(app)).toContain(' M cymbal ');
  });

  it('plays a kit from the list before it is used, without changing the song', () => {
    const { app, player } = setup();
    app.pattern.instrument = 1;
    type(app, PGDN + 'x');
    expect(player.previews.at(-1)).toEqual({ slot: 1, note: FIRST_DRUM_NOTE + 2, instrument: createKitInstrument({ id: '909', version: 1 }, '') });
    expect(app.song.instruments[1]?.kind).toBe('pulse');
    expect(player.edits).toEqual([]);
  });

  it('leaves the top letter row alone', () => {
    const { app, player } = setup();
    type(app, 'q');
    expect(player.previews).toEqual([]);
  });
});

describe('drum shapes', () => {
  it('draws a short hat short and a cymbal long', () => {
    const kit = renderedKit(findKit('808', 1)!, 44100)!;
    const hat = shapeText(kit.drums[6]!, 44100);
    const cymbal = shapeText(kit.drums[11]!, 44100);
    expect(hat.length).toBeLessThan(4);
    expect(cymbal.length).toBe(11);
    expect(cymbal[0]).toBe('█');
    expect(shapeText(null, 44100)).toBe('');
    expect(shapeText(new Float32Array(10), 44100)).toBe('');
  });
});

class RecordingSink implements Sink {
  frames: number[] = [];
  room = 0;
  writable() {
    return this.room;
  }
  write(b: Float32Array, n: number) {
    for (let i = 0; i < n; i++) this.frames.push(b[i * 2]! + b[i * 2 + 1]!);
    this.total += n;
    this.room -= n;
  }
  total = 0;
  playedFrames() {
    return this.total;
  }
  underruns() {
    return 0;
  }
  close() {}
}

describe('done when: switching a pattern from 808 to Chip keeps every drum in its role, and opening a kit takes under 300 ms', () => {
  it('opens a kit, ready to play, in under 300 ms', () => {
    const { app } = setup();
    app.pattern.instrument = 9;
    // The best of 3 tries, so other tests running alongside don't count.
    for (let i = 0; i < 4; i++) {
      type(app, (i ? PGDN : '') + '\r');
      const times = [0, 1, 2].map(() => {
        clearKitCache();
        const start = performance.now();
        renderedKit(kitAt(app).kit, 48000); // what Player renders for the audio worker on Enter
        screenText(app); // then the screen draws the drums' shapes
        return performance.now() - start;
      });
      expect(Math.min(...times), app.kits.kit.name).toBeLessThan(300);
    }
  });

  it('plays each drum in the pattern as the same role after switching', () => {
    const { app, player } = setup();
    // A pattern with one of each drum, a beat apart, on instrument 09.
    app.pattern.instrument = 9;
    type(app, '\r');
    const song = app.song;
    song.bpm = 125;
    song.ticksPerRow = 6; // a row is 0.12 s; a hit every 8 rows is 0.96 s
    const pattern = song.patterns[song.order[0]!]!;
    for (const row of pattern.rows) row.fill({ note: null, inst: null, vol: null, fx: null });
    DRUM_ROLES.forEach((_, i) => {
      if (i * 8 < pattern.rows.length) pattern.rows[i * 8]![0] = { note: FIRST_DRUM_NOTE + i, inst: 9, vol: null, fx: null };
    });
    const hits = Math.min(DRUM_ROLES.length, Math.ceil(pattern.rows.length / 8));

    const hear = () => {
      const sink = new RecordingSink();
      const host = new EngineHost(sink, 44100);
      host.handle({ type: 'load', song: structuredClone(song) });
      host.handle({ type: 'play', from: { order: 0, row: 0 }, loop: false, patternLoop: true });
      sink.room = Math.ceil((hits * 0.96 * 44100) / BLOCK_FRAMES) * BLOCK_FRAMES;
      host.pump();
      const all = Float32Array.from(sink.frames);
      return Array.from({ length: hits }, (_, i) => all.subarray(Math.round(i * 0.96 * 44100), Math.round((i + 1) * 0.96 * 44100)));
    };
    const before = hear();
    type(app, PGDN.repeat(3) + '\r');
    expect(kitAt(app).kit).toEqual({ id: 'chip', version: 1 });
    expect(player.edits.at(-1)).toMatchObject({ kind: 'setInstrument', slot: 9 });
    const after = hear();

    // The same character in both kits, hit by hit.
    for (const sounds of [before, after]) {
      const b = (role: string) => brightness(sounds[DRUM_ROLES.indexOf(role as never)]!, 44100);
      const t = (role: string) => ringTime(sounds[DRUM_ROLES.indexOf(role as never)]!, 44100);
      expect(b('kick')).toBeLessThan(500);
      expect(b('snare')).toBeGreaterThan(b('kick'));
      expect(b('hat closed')).toBeGreaterThan(b('snare'));
      expect(b('tom high')).toBeGreaterThan(b('tom low'));
      expect(t('rim')).toBeLessThan(t('kick'));
      if (hits > 10) expect(t('hat open')).toBeGreaterThan(t('hat closed') * 2);
      for (const s of sounds) expect(Math.max(...s.map(Math.abs))).toBeGreaterThan(0.02);
    }
  });

  it('keeps synth instruments out of it', () => {
    const { app } = setup();
    app.song.instruments[9] = createInstrument('noise', 'n');
    app.pattern.instrument = 9;
    expect(app.kits.editing).toBeNull();
  });
});
