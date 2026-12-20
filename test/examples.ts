// The example songs in examples/, written as code so they are easy to read
// and change. test/examples.test.ts checks that each examples/<name>.trkr
// matches what is built here; after a change, rewrite the files with
//   UPDATE_EXAMPLES=1 npx vitest run test/examples.test.ts
//
// Pattern text is one line per event, like the Pattern screen:
//   row note inst vol fx      e.g. "0C C-5 01 30 447"
// with '..' or '...' for an empty field and '===' for a note-off.

import { createInstrument, createKitInstrument, WAVE_PRESETS } from '../src/core/instruments';
import { parseNote } from '../src/core/notes';
import { createEmptyPattern, createEmptySong, NOTE_OFF, type AnalogWave, type Effect, type Instrument, type KitInstrument, type Pattern, type Sample, type Song } from '../src/core/song';
import { findKit } from '../src/engine/kits/registry';

// --- Writing patterns ---------------------------------------------------------

const empty = (t: string | undefined) => t === undefined || /^[.-]+$/.test(t);

function fx(text: string): Effect {
  return { cmd: text[0]!.toUpperCase(), arg: parseInt(text.slice(1), 16) };
}

/** Writes events, one a line: row note inst vol fx. */
function lines(p: Pattern, track: number, text: string): void {
  for (const line of text.trim().split('\n')) {
    const [row, note, inst, vol, effect] = line.trim().split(/\s+/);
    const cell = p.rows[parseInt(row!, 16)]![track]!;
    if (note === '===') cell.note = NOTE_OFF;
    else if (!empty(note)) cell.note = parseNote(note!);
    if (!empty(inst)) cell.inst = parseInt(inst!, 16);
    if (!empty(vol)) cell.vol = parseInt(vol!, 16);
    if (!empty(effect)) cell.fx = fx(effect!);
  }
}

/** Puts `effect` on rows `from` to `to`, inclusive, keeping their notes. */
function hold(p: Pattern, track: number, from: number, to: number, effect: string): void {
  for (let row = from; row <= to; row++) p.rows[row]![track]!.fx = fx(effect);
}

/**
 * Drum hits from a step grid, one character a row, repeated to fill the
 * pattern: 'x' full volume, 'o' softer, '.' nothing.
 */
function hits(p: Pattern, track: number, grid: string, note: string, inst: number, soft = 0x20, from = 0, to = p.length): void {
  for (let row = from; row < to; row++) {
    const ch = grid[(row - from) % grid.length];
    if (ch !== 'x' && ch !== 'o') continue;
    const cell = p.rows[row]![track]!;
    if (cell.note !== null) throw new Error(`row ${row.toString(16)} of track ${track + 1} is taken`);
    cell.note = parseNote(note);
    cell.inst = inst;
    if (ch === 'o') cell.vol = soft;
  }
}

function pattern(name: string, length = 64): Pattern {
  return createEmptyPattern(length, name);
}

function song(name: string, bpm: number, instruments: Record<number, Instrument>, samples: Sample[] = []): Song {
  const s = createEmptySong();
  s.name = name;
  s.bpm = bpm;
  for (const [slot, inst] of Object.entries(instruments)) s.instruments[Number(slot)] = inst;
  s.samples = samples;
  return s;
}

function mix(s: Song, tracks: [name: string, volume: number, pan: number][]): void {
  tracks.forEach(([name, volume, pan], t) => Object.assign(s.tracks[t]!, { name, volume, pan }));
}

/** A built-in kit with its hats in choke group 1, so a closed hat cuts an open one. */
function kit(id: string, name: string): KitInstrument {
  const inst = createKitInstrument({ id, version: 1 }, name);
  const drums = findKit(id, 1)!.drums;
  for (const hat of [6, 8, 10]) {
    const d = drums[hat]!;
    inst.tweaks[hat] = { pitch: 0, volume: d.volume, pan: d.pan, choke: 1 };
  }
  return inst;
}

const env = (attack: number, decay: number, sustain: number, release: number) => ({ attack, decay, sustain, release });
const table = (name: string) => [...WAVE_PRESETS.find((w) => w.name === name)!.table];

// --- chip-quest: pulse, wave and noise, and every pattern command -----------

function chipQuest(): Song {
  const s = song('chip quest', 140, {
    0x01: { ...createInstrument('pulse', 'lead'), width: 0.25, env: env(0, 0.1, 0.7, 0.05) },
    0x02: { ...createInstrument('pulse', 'arp'), width: 0.125, volume: 0x2c, env: env(0, 0.05, 0.8, 0.02) },
    0x03: { ...createInstrument('wave', 'tri bass'), table: table('triangle'), env: env(0, 0.08, 0.8, 0.02) },
    0x04: kit('chip', 'chip kit'),
    0x05: { ...createInstrument('noise', 'tick'), short: true, volume: 0x24, env: env(0, 0.04, 0, 0), filter: 'highpass', cutoff: 0x30 },
    0x06: { ...createInstrument('pulse', 'zap'), width: 0.5, sweep: -180, volume: 0x30, env: env(0, 0.15, 0, 0) },
  });
  mix(s, [['lead', 0x30, -8], ['arp', 0x26, 12], ['bass', 0x3c, 0], ['drums', 0x34, 0], ['ticks', 0x24, -16], ['zap', 0x28, 16]]);

  // Am, F, C, G: arpeggios (0xy on every row) and an octave-jumping bass.
  const chords: [arp: string, chord: string, low: string][] = [['A-3', '037', 'A-2'], ['F-3', '047', 'F-2'], ['C-4', '047', 'C-3'], ['G-3', '047', 'G-2']];
  const backing = (p: Pattern, drums: boolean) => {
    chords.forEach(([arp, chord, low], bar) => {
      const at = bar * 16;
      lines(p, 1, `${(at).toString(16)} ${arp} 02 .. ${chord}`);
      hold(p, 1, at + 1, at + 15, chord);
      for (let step = 0; step < 16; step += 2) {
        const note = parseNote(low) + (step % 4 === 2 ? 12 : 0);
        Object.assign(p.rows[at + step]![2]!, { note, inst: 0x03 });
      }
    });
    hits(p, 4, '..x...x...x.o.x.', 'C-4', 0x05, 0x14);
    if (drums) hits(p, 3, 'x.....x.x.......', 'C-1', 0x04);
    if (drums) hits(p, 3, '....x.......x...', 'D-1', 0x04);
  };

  const intro = pattern('intro');
  backing(intro, false);
  hits(intro, 3, 'x.......x.......', 'C-1', 0x04, 0x20, 32, 56);
  // A snare roll into the verse: Rxy retriggers it every y ticks, faster and louder.
  lines(intro, 3, `
    38 D-1 04 20 R03
    3A D-1 04 28 R92
    3C D-1 04 30 R91
    3E D-1 04 38 R91`);

  const verse = pattern('verse');
  backing(verse, true);
  // 4xy vibrato on held notes, 3xx sliding up to the high C.
  lines(verse, 0, `
    00 E-5 01
    04 C-5
    06 D-5
    08 E-5
    0A ===
    0C A-5
    0E G-5
    10 F-5
    18 E-5
    1C C-5
    20 G-5
    24 E-5
    26 F-5
    28 G-5
    2C C-6 .. .. 308
    30 B-5
    38 D-5
    3A B-4
    3C G-4
    3F ===`);
  hold(verse, 0, 0x12, 0x17, '446');
  hold(verse, 0, 0x2d, 0x2f, '300');
  hold(verse, 0, 0x32, 0x37, '448');

  const chorus = pattern('chorus');
  backing(chorus, true);
  // 2xx falls off a note, 1xx bends up into the next phrase.
  lines(chorus, 0, `
    00 C-6 01
    02 B-5
    04 A-5
    06 E-5
    08 A-5
    0A .. .. .. 208
    0C ===
    10 A-5
    12 G-5
    14 F-5
    16 C-5
    18 F-5
    20 E-5
    22 F-5
    24 G-5
    26 C-6
    2A E-6
    2C D-6
    30 D-6
    32 C-6
    34 B-5
    36 G-5
    38 B-5
    3A D-6
    3C .. .. .. 104
    3E ===`);
  hold(chorus, 0, 0x0b, 0x0b, '200');
  hold(chorus, 0, 0x19, 0x1f, '447');
  hold(chorus, 0, 0x2d, 0x2f, '445');
  hold(chorus, 0, 0x3d, 0x3d, '100');
  lines(chorus, 5, `
    0C C-5 06 .. R03
    2E G-5 06 20 R02`);

  const fill = pattern('fill');
  backing(fill, true);
  // The lead fades out with Axy while the zap retriggers.
  lines(fill, 0, `
    00 A-5 01 40 A02
    20 G-5 01 40 A02`);
  hold(fill, 0, 1, 0x1f, 'A01');
  hold(fill, 0, 0x21, 0x3f, 'A01');
  lines(fill, 5, `
    30 C-6 06 30 R03
    34 G-5 06 30 R02
    38 E-5 06 30 R02
    3C C-5 06 30 R01`);

  s.patterns = [intro, verse, chorus, fill];
  s.order = [0, 1, 2, 1, 2, 3];
  s.loop = [1, 5];
  return s;
}

// --- 808 nights: FM, pads and tails ----------------------------------------

function nights808(): Song {
  const s = song('808 nights', 88, {
    0x01: kit('808', '808 kit'),
    0x02: { ...createInstrument('fm', 'fm bass'), ratio: 1, index: 1.5, volume: 0x38, drive: 0x0c, env: env(0, 0.4, 0.5, 0.1), modEnv: env(0, 0.15, 0.2, 0.1) },
    0x03: { ...createInstrument('wave', 'pad'), table: table('organ'), volume: 0x26, env: env(0.6, 0.5, 0.8, 0.8), filter: 'lowpass', cutoff: 0x26, chorus: 0x30, reverb: 0x28 },
    0x04: { ...createInstrument('fm', 'bell'), ratio: 3.5, index: 3, volume: 0x28, env: env(0, 1.2, 0, 0.6), modEnv: env(0, 0.6, 0, 0.3), delay: 0x1c, delayRows: 3, feedback: 0x20, reverb: 0x30 },
    0x05: { ...createInstrument('pulse', 'pluck'), width: 0.3125, volume: 0x2c, env: env(0, 0.25, 0, 0.1), filter: 'lowpass', cutoff: 0x14, resonance: 0x18, filterEnv: 0x24, delay: 0x14, delayRows: 2, feedback: 0x18 },
  });
  mix(s, [['drums', 0x3a, 0], ['bass', 0x38, 0], ['pad lo', 0x30, -20], ['pad hi', 0x30, 20], ['bell', 0x34, 8], ['pluck', 0x2a, -10]]);

  // Dm7, Bbmaj7, Gm7, A7: bass roots, pad thirds and sevenths, pluck arpeggios.
  const chords: [bass: string, third: string, seventh: string, arp: string[]][] = [
    ['D-2', 'F-4', 'C-5', ['D-4', 'F-4', 'A-4', 'C-5']],
    ['A#1', 'D-4', 'A-4', ['A#3', 'D-4', 'F-4', 'A-4']],
    ['G-1', 'A#3', 'F-4', ['G-3', 'A#3', 'D-4', 'F-4']],
    ['A-1', 'C#4', 'G-4', ['A-3', 'C#4', 'E-4', 'G-4']],
  ];
  const harmony = (p: Pattern, opts: { bass: boolean; pluck: boolean; padVol?: number | number[]; padSlide?: string }) => {
    chords.forEach(([bass, third, seventh, arp], bar) => {
      const at = bar * 16;
      const vol = Array.isArray(opts.padVol) ? opts.padVol[bar]! : (opts.padVol ?? 0x40);
      Object.assign(p.rows[at]![2]!, { note: parseNote(third), inst: 0x03, vol });
      Object.assign(p.rows[at]![3]!, { note: parseNote(seventh), inst: 0x03, vol });
      if (opts.padSlide) {
        hold(p, 2, at + 1, at + 15, opts.padSlide);
        hold(p, 3, at + 1, at + 15, opts.padSlide);
      }
      if (opts.bass) {
        const root = parseNote(bass);
        Object.assign(p.rows[at]![1]!, { note: root, inst: 0x02 });
        Object.assign(p.rows[at + 6]![1]!, { note: root, inst: 0x02, vol: 0x30 });
        Object.assign(p.rows[at + 10]![1]!, { note: root + 12, inst: 0x02, vol: 0x28 });
        p.rows[at + 13]![1]!.note = NOTE_OFF;
      }
      if (opts.pluck) {
        for (let step = 0; step < 16; step += 2) {
          Object.assign(p.rows[at + step]![5]!, { note: parseNote(arp[(step / 2) % 4]!) + (step >= 8 ? 12 : 0), inst: 0x05, vol: step % 4 === 0 ? 0x38 : 0x24 });
        }
      }
    });
  };
  const drums = (p: Pattern, rolls: boolean) => {
    hits(p, 0, 'x......x..x.....', 'C-1', 0x01);
    hits(p, 0, '....x.......x...', 'D#1', 0x01);
    // Closed hats on the free rows, an open hat each bar that the next closed one chokes.
    for (let row = 0; row < p.length; row++) {
      const cell = p.rows[row]![0]!;
      if (cell.note !== null || row % 2 === 1) continue;
      const open = row % 16 === 14;
      Object.assign(cell, { note: parseNote(open ? 'A#1' : 'F#1'), inst: 0x01, vol: open ? 0x30 : row % 4 === 0 ? 0x28 : 0x18 });
    }
    // Trap-style hat rolls: retrigger every 2 ticks.
    if (rolls) {
      for (const row of [0x1b, 0x3b]) Object.assign(p.rows[row]![0]!, { note: parseNote('F#1'), inst: 0x01, vol: 0x20, fx: fx('R02') });
    }
  };

  // The pads fade in with a volume slide (Axy) from almost nothing.
  const intro = pattern('intro');
  harmony(intro, { bass: false, pluck: false, padVol: 0x04, padSlide: 'A10' });
  lines(intro, 4, `
    20 D-5 04
    26 A-5 04
    2C F-5 04
    38 E-5 04`);

  const groove = pattern('groove');
  harmony(groove, { bass: true, pluck: false });
  drums(groove, false);
  lines(groove, 4, `
    00 D-5 04
    06 A-5 04
    0A F-5 04
    10 D-5 04
    16 F-5 04
    20 G-5 04
    26 A#5 04
    2A A-5 04
    30 E-5 04
    36 C#5 04 30`);

  const lift = pattern('lift');
  harmony(lift, { bass: true, pluck: true });
  drums(lift, true);
  lines(lift, 4, `
    00 A-5 04
    04 C-6 04
    08 A-5 04
    0E F-5 04 30
    10 D-6 04
    18 A-5 04
    20 A#5 04
    24 D-6 04
    28 F-6 04
    30 E-6 04
    34 C#6 04
    38 A-5 04 30`);

  // Everything fades out; the bell's delay and reverb ring on at the end.
  const outro = pattern('outro');
  // Each bar starts quieter than the last, then slides down further.
  harmony(outro, { bass: false, pluck: true, padVol: [0x34, 0x28, 0x1c, 0x10], padSlide: 'A01' });
  hold(outro, 5, 0, 63, 'A01');
  lines(outro, 4, `
    00 D-5 04
    10 A-4 04
    20 F-5 04
    30 D-6 04 30`);
  hits(outro, 0, 'x...............', 'C-1', 0x01, 0x20, 0, 16);

  s.patterns = [intro, groove, lift, outro];
  s.order = [0, 1, 2, 1, 2, 3];
  s.loop = [1, 4];
  return s;
}

// --- acid 909: filter, resonance, drive, slides, crush ----------------------

function acid909(): Song {
  const s = song('acid 909', 128, {
    0x01: kit('909', '909 kit'),
    0x02: { ...createInstrument('wave', 'acid'), table: table('saw'), volume: 0x34, env: env(0, 0.18, 0.3, 0.03), drive: 0x14, filter: 'lowpass', cutoff: 0x12, resonance: 0x30, filterEnv: 0x26 },
    0x03: { ...createInstrument('wave', 'stab'), table: table('square'), volume: 0x26, env: env(0, 0.2, 0, 0.1), filter: 'lowpass', cutoff: 0x22, filterEnv: 0x10, chorus: 0x20, delay: 0x20, delayRows: 3, feedback: 0x24, reverb: 0x20 },
    0x04: { ...createInstrument('noise', 'riser'), volume: 0x30, env: env(0, 0, 1, 0.2), filter: 'bandpass', cutoff: 0x2c, resonance: 0x14, reverb: 0x20 },
    0x05: { ...createInstrument('pulse', 'crushed zap'), width: 0.5, sweep: -180, volume: 0x28, env: env(0, 0.08, 0, 0), crush: 0x0b, decimate: 4 },
    0x06: { ...createInstrument('pulse', 'sub'), width: 0.5, volume: 0x30, env: env(0.002, 0.1, 0.8, 0.03), filter: 'lowpass', cutoff: 0x10 },
  });
  mix(s, [['kick', 0x3c, 0], ['hats', 0x2c, 10], ['acid', 0x36, 0], ['stab', 0x2c, -12], ['clap+riser', 0x30, 0], ['sub+zap', 0x2c, 6]]);
  // Sidechain ducking: the acid line and the sub dip on every kick and
  // swell back before the next, the "pump" of house. The sub's long note
  // shows it best, so it ducks deeper and recovers slower.
  Object.assign(s.tracks[2]!, { duckFrom: 0, duckDepth: 0x18, duckRelease: 2 });
  Object.assign(s.tracks[5]!, { duckFrom: 0, duckDepth: 0x30, duckRelease: 3 });

  // A 303-style line: accents in the volume column, 3xx slides between notes.
  const acid = (p: Pattern, root: string, from = 0, to = 64) => {
    const r = parseNote(root);
    const line: [offset: number, accent: boolean, slide: boolean][] = [
      [0, true, false], [12, false, false], [-1, false, false], [0, false, false],
      [15, false, true], [12, false, false], [10, true, false], [0, false, false],
      [12, false, true], [-1, false, false], [6, false, false], [0, false, false],
      [15, true, false], [12, false, true], [-2, false, false], [0, false, false],
    ];
    for (let row = from; row < to; row++) {
      const [offset, accent, slide] = line[row % 16]!;
      if (offset < 0) continue; // a rest
      Object.assign(p.rows[row]![2]!, { note: r + offset, inst: 0x02, vol: accent ? 0x40 : 0x26, fx: slide ? fx('320') : null });
    }
  };
  // Kick on every beat; the clap on 2 and 4 goes on the riser's track, which is free outside the break.
  const fourOnTheFloor = (p: Pattern, clap = true) => {
    hits(p, 0, 'x...', 'C-1', 0x01);
    if (clap) hits(p, 4, '....x...', 'D#1', 0x01);
  };
  // Closed hats on the off-16ths, and open hats on the offbeats when `open`.
  const hats = (p: Pattern, open: boolean) => {
    hits(p, 1, '.o.o', 'F#1', 0x01, 0x18);
    if (open) hits(p, 1, '..x.', 'A#1', 0x01);
    else hits(p, 1, '..o.', 'F#1', 0x01, 0x24);
  };
  const stabs = (p: Pattern) => {
    for (const row of [6, 22, 38, 54]) lines(p, 3, `${row.toString(16).padStart(2, '0')} A-4 03 .. 037`);
    for (const row of [14, 46]) lines(p, 3, `${row.toString(16).padStart(2, '0')} C-5 03 30 047`);
  };

  const intro = pattern('intro');
  fourOnTheFloor(intro, false);
  hats(intro, false);
  acid(intro, 'A-1', 32);

  const main = pattern('main');
  fourOnTheFloor(main);
  hats(main, true);
  acid(main, 'A-1', 0, 48);
  acid(main, 'C-2', 48);
  stabs(main);
  hits(main, 5, 'x...............', 'A-1', 0x06);

  // No kick: a noise riser swells with Axy while a snare roll speeds up.
  const breakdown = pattern('break');
  hats(breakdown, false);
  acid(breakdown, 'A-1');
  // A10 on every sixth row: the slowest a volume slide can go is a step a
  // tick, which would get there in ten rows. This way it takes the whole break.
  lines(breakdown, 4, '00 C-5 04 04 A10');
  for (let row = 6; row < 63; row += 6) hold(breakdown, 4, row, row, 'A10');
  lines(breakdown, 0, `
    20 D-1 01 18 R14
    28 D-1 01 20 R93
    30 D-1 01 28 R92
    38 D-1 01 30 R91
    3F ===`);
  lines(breakdown, 4, '3F ===');

  const peak = pattern('peak');
  fourOnTheFloor(peak);
  hats(peak, true);
  acid(peak, 'A-1', 0, 48);
  acid(peak, 'D-2', 48);
  stabs(peak);
  hits(peak, 5, 'x...............', 'A-1', 0x06);
  for (const row of [3, 11, 27, 35, 43, 59]) lines(peak, 5, `${row.toString(16).padStart(2, '0')} C-6 05 .. ...`);

  s.patterns = [intro, main, breakdown, peak];
  s.order = [0, 1, 1, 2, 3, 3];
  s.loop = [1, 5];
  return s;
}

// --- dusty tape: a sample, lo-fi effects and a tape stop --------------------

/** A plucked string at middle C, made with the Karplus-Strong method from seeded noise. */
export function pluckSample(): Sample {
  const rate = 22050;
  const length = Math.round(rate * 1.1);
  const period = Math.round(rate / 261.63);
  let seed = 7;
  const random = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };
  const string = Float32Array.from({ length: period }, random);
  const data = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const at = i % period;
    data[i] = string[at]!;
    string[at] = 0.5 * (string[at]! + string[(at + 1) % period]!) * 0.997;
  }
  let max = 0;
  for (const v of data) max = Math.max(max, Math.abs(v));
  const fade = Math.round(rate * 0.05);
  for (let i = 0; i < length; i++) {
    const tail = Math.min(1, (length - i) / fade);
    data[i] = (data[i]! / max) * 0.9 * tail;
  }
  return { name: 'pluck c4', rate, data };
}

function dustyTape(): Song {
  const s = song('dusty tape', 82, {
    0x01: kit('lofi', 'dust kit'),
    0x02: { ...createInstrument('sample', 'keys'), sample: 0, rootNote: parseNote('C-4'), volume: 0x34, env: env(0, 0, 1, 0.3), crush: 6, decimate: 2, filter: 'lowpass', cutoff: 0x2c, chorus: 0x1c, reverb: 0x1c },
    0x03: { ...createInstrument('wave', 'warm bass'), table: table('sine'), volume: 0x3a, env: env(0.005, 0.3, 0.6, 0.08), drive: 0x18, filter: 'lowpass', cutoff: 0x1c },
    0x04: { ...createInstrument('fm', 'tines'), ratio: 1, index: 1.25, volume: 0x24, env: env(0, 1.5, 0.2, 0.4), modEnv: env(0, 0.8, 0.1, 0.3), chorus: 0x28, delay: 0x10, delayRows: 6, feedback: 0x10, reverb: 0x24 },
  }, [pluckSample()]);
  mix(s, [['kick+snare', 0x3a, 0], ['hats', 0x26, 14], ['bass', 0x36, 0], ['keys', 0x34, -10], ['tines lo', 0x30, -24], ['tines hi', 0x30, 24]]);

  // Fmaj7, Em7, Dm7, Cmaj7.
  const chords: [bass: string, third: string, seventh: string][] = [['F-2', 'A-4', 'E-5'], ['E-2', 'G-4', 'D-5'], ['D-2', 'F-4', 'C-5'], ['C-2', 'E-4', 'B-4']];
  const bed = (p: Pattern) => {
    chords.forEach(([bass, third, seventh], bar) => {
      const at = bar * 16;
      const root = parseNote(bass);
      Object.assign(p.rows[at]![4]!, { note: parseNote(third), inst: 0x04 });
      // The top note comes a row late, like a lazy strum, with a gentle vibrato.
      Object.assign(p.rows[at + 1]![5]!, { note: parseNote(seventh), inst: 0x04, vol: 0x30 });
      hold(p, 5, at + 4, at + 15, '422');
      Object.assign(p.rows[at]![2]!, { note: root, inst: 0x03 });
      Object.assign(p.rows[at + 7]![2]!, { note: root, inst: 0x03, vol: 0x2c });
      Object.assign(p.rows[at + 10]![2]!, { note: root + 7, inst: 0x03, vol: 0x30 });
      p.rows[at + 14]![2]!.note = NOTE_OFF;
    });
    hits(p, 0, 'x......x..x.....', 'C-1', 0x01);
    hits(p, 0, '....x.......x...', 'D-1', 0x01);
    hits(p, 1, 'x.o.x.o.x.o.x.oo', 'F#1', 0x01, 0x14);
  };

  const sideA = pattern('side a');
  bed(sideA);
  lines(sideA, 3, `
    00 C-5 02
    03 A-4 02 28
    06 G-4 02
    0A E-4 02 30
    10 B-4 02
    13 G-4 02 28
    16 D-5 02
    20 A-4 02
    23 F-4 02 28
    26 C-5 02
    2A A-4 02 30
    30 G-4 02
    33 E-4 02 28
    36 B-4 02
    3A C-5 02 2c`);

  const sideB = pattern('side b');
  bed(sideB);
  lines(sideB, 3, `
    00 E-5 02
    02 D-5 02 28
    04 C-5 02
    08 A-4 02
    0E C-5 02 28
    10 D-5 02
    12 B-4 02 28
    14 G-4 02
    18 E-5 02
    20 F-5 02
    22 E-5 02 28
    24 C-5 02
    28 A-4 02
    30 G-4 02
    34 B-4 02
    38 D-5 02
    3C E-5 02 30`);

  // The tape stops: every pitched track slides down (2xx) over the last bar.
  const stop = pattern('tape stop');
  bed(stop);
  lines(stop, 3, `
    00 C-5 02
    08 A-4 02
    10 B-4 02
    18 G-4 02
    20 A-4 02
    28 F-4 02
    30 E-4 02`);
  for (const track of [2, 3, 4, 5]) {
    hold(stop, track, 0x30, 0x3f, '206');
    // A new note would start back at pitch, so nothing new starts once it slows.
    for (let row = 0x32; row < 0x3f; row++) Object.assign(stop.rows[row]![track]!, { note: null, inst: null, vol: null });
  }
  for (let row = 0x30; row < 64; row++) {
    const cell = stop.rows[row]![0]!;
    if (row >= 0x38) Object.assign(cell, { note: null, inst: null, vol: null });
    const hat = stop.rows[row]![1]!;
    if (row >= 0x34) Object.assign(hat, { note: null, inst: null, vol: null });
  }
  for (const track of [2, 4, 5]) stop.rows[0x3f]![track]!.note = NOTE_OFF;

  s.patterns = [sideA, sideB, stop];
  s.order = [0, 1, 0, 1, 2];
  s.loop = [0, 3];
  return s;
}

// --- analog drive: the analog instrument, the ladder filter, glide, LFO ------

function analogDrive(): Song {
  const osc = (wave: AnalogWave, pitch: number, fine: number, level: number) => ({ wave, pitch, fine, level });
  const analog = (name: string) => createInstrument('analog', name);
  const s = song('analog drive', 112, {
    0x01: kit('808', '808 kit'),
    // Plucky: the filter's own envelope snaps shut while the volume holds.
    0x02: {
      ...analog('pluck bass'),
      osc: [osc('saw', 0, 0, 0x40), osc('square', -12, 0, 0x28), osc('square', 0, 0, 0)],
      volume: 0x3a,
      env: env(0, 0.2, 0.7, 0.03),
      drive: 0x08,
      cutoff: 0x14,
      resonance: 0x20,
      filterEnv: 0x20,
      cutoffEnv: env(0, 0.12, 0.1, 0.05),
    },
    // Two saws an octave apart that glide into each note, with oscillator 3 as a vibrato.
    0x03: {
      ...analog('glide lead'),
      osc: [osc('saw', 0, 0, 0x40), osc('saw', 12, 5, 0x20), osc('triangle', 0, 0, 0)],
      glide: 0x14,
      lfo: true,
      lfoRate: 0x30,
      lfoPitch: 2,
      volume: 0x26,
      env: env(0.01, 0.3, 0.8, 0.15),
      cutoff: 0x28,
      resonance: 0x14,
      filterEnv: 0x0c,
      cutoffEnv: env(0, 0.4, 0.4, 0.2),
      delay: 0x18,
      delayRows: 3,
      feedback: 0x20,
      reverb: 0x20,
    },
    // A sharktooth and a saw a fifth up; oscillator 3 slowly sweeps the cutoff.
    0x04: {
      ...analog('fifth pad'),
      osc: [osc('shark', 0, 0, 0x40), osc('saw', 7, 6, 0x30), osc('triangle', 0, 0, 0)],
      lfo: true,
      lfoRate: 0x0c,
      lfoCutoff: 0x10,
      volume: 0x22,
      env: env(0.8, 0.5, 0.8, 1),
      cutoff: 0x1c,
      resonance: 0x10,
      filterEnv: 0,
      chorus: 0x28,
      reverb: 0x30,
    },
    // No oscillators: a little noise sets the ladder ringing at full resonance, and its envelope drops the pitch.
    0x05: {
      ...analog('laser'),
      osc: [osc('saw', 0, 0, 0), osc('saw', 0, 0, 0), osc('saw', 0, 0, 0)],
      noise: 0x10,
      volume: 0x20,
      env: env(0, 0.3, 0, 0),
      cutoff: 0x18,
      resonance: 0x40,
      filterEnv: 0x28,
      cutoffEnv: env(0, 0.25, 0, 0),
      delay: 0x14,
      delayRows: 6,
      feedback: 0x18,
    },
  });
  mix(s, [['kick', 0x3c, 0], ['snare+hats', 0x30, 6], ['bass', 0x38, 0], ['lead', 0x30, -6], ['pad', 0x2c, 10], ['laser', 0x28, -14]]);

  // Am, F, C, G, a bar each: the bass bounces between the root and its octave on every 16th.
  const roots = ['A-1', 'F-1', 'C-2', 'G-1'];
  const bass = (p: Pattern, from = 0, to = 64) => {
    for (let row = from; row < to; row++) {
      const root = parseNote(roots[Math.floor(row / 16)]!);
      Object.assign(p.rows[row]![2]!, { note: root + (row % 2 ? 12 : 0), inst: row === from ? 0x02 : null, vol: row % 4 === 0 ? null : 0x30 });
    }
  };
  const pad = (p: Pattern) => {
    lines(p, 4, `
      00 A-3 04 .. ...
      10 F-3 .. .. ...
      20 C-4 .. .. ...
      30 G-3 .. .. ...`);
  };
  const drums = (p: Pattern, kick = true) => {
    if (kick) hits(p, 0, 'x...', 'C-1', 0x01);
    hits(p, 1, '....x...', 'D-1', 0x01);
    hits(p, 1, '..o.', 'F#1', 0x01, 0x18);
  };

  const intro = pattern('intro');
  pad(intro);
  bass(intro, 32);
  hits(intro, 1, '..o.', 'F#1', 0x01, 0x18, 32);
  lines(intro, 5, '3C C-5 05 .. ...');

  const drive = pattern('drive');
  drums(drive);
  bass(drive);
  pad(drive);
  lines(drive, 3, `
    00 E-5 03 .. ...
    04 D-5 .. .. ...
    06 E-5 .. .. ...
    08 A-5 .. .. ...
    0E G-5 .. .. ...
    10 F-5 .. .. ...
    14 E-5 .. .. ...
    16 C-5 .. .. ...
    18 A-4 .. .. ...
    1E === .. .. ...
    20 G-4 .. .. ...
    24 C-5 .. .. ...
    26 E-5 .. .. ...
    28 G-5 .. .. ...
    2C E-5 .. .. ...
    30 D-5 .. .. ...
    34 B-4 .. .. ...
    38 D-5 .. .. ...
    3C G-5 .. .. ...
    3F === .. .. ...`);
  for (const row of [0x1c, 0x3c]) lines(drive, 5, `${row.toString(16).toUpperCase()} C-5 05 .. ...`);

  // The lead climbs an octave and holds, and the kick drops out for the first half.
  const lift = pattern('lift');
  drums(lift, false);
  hits(lift, 0, 'x...', 'C-1', 0x01, 0x20, 32);
  bass(lift);
  pad(lift);
  lines(lift, 3, `
    00 A-5 03 .. ...
    0C C-6 .. .. ...
    10 A-5 .. .. ...
    18 F-5 .. .. ...
    20 G-5 .. .. ...
    28 E-6 .. .. ...
    30 D-6 .. .. ...
    38 B-5 .. .. ...
    3F === .. .. ...`);
  for (const row of [0x0e, 0x1e, 0x2e, 0x3a, 0x3c, 0x3e]) lines(lift, 5, `${row.toString(16).toUpperCase()} C-5 05 .. ...`);

  s.patterns = [intro, drive, lift];
  s.order = [0, 1, 1, 2, 1];
  s.loop = [1, 4];
  return s;
}

/** Every example song, by file name. */
export const EXAMPLES: Record<string, () => Song> = {
  'chip-quest': chipQuest,
  '808-nights': nights808,
  'acid-909': acid909,
  'dusty-tape': dustyTape,
  'analog-drive': analogDrive,
};
