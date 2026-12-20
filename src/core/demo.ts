// The song a new file starts from, and a short hard-coded song for
// `trkr render` and the tests. test/songs/demo.json is generated from the
// demo (see test/demo.test.ts), so the demo keeps its own instruments.

import { createInstrument, createKitInstrument, kitInstrumentName, type SynthKind } from './instruments';
import { parseNote } from './notes';
import { applyPreset, PRESETS } from './presets';
import { createEmptyPattern, createEmptySong, NOTE_OFF, type Instrument, type Pattern, type Song } from './song';

const LEAD = 0x01;
const LEAD_THIN = 0x02;
const BASS = 0x03;
const KICK = 0x08;

const instruments: Record<number, Instrument> = {
  [LEAD]: { kind: 'pulse', name: 'lead', width: 0.5, sweep: 0, env: { attack: 0.005, decay: 0.15, sustain: 0.6, release: 0.08 } },
  [LEAD_THIN]: { kind: 'pulse', name: 'thin lead', width: 0.125, sweep: 0, env: { attack: 0.002, decay: 0.1, sustain: 0.5, release: 0.05 } },
  [BASS]: { kind: 'pulse', name: 'sub bass', width: 0.5, sweep: 0, env: { attack: 0.002, decay: 0.2, sustain: 0.7, release: 0.03 } },
  [KICK]: { kind: 'pulse', name: 'blip kick', width: 0.5, sweep: -180, env: { attack: 0.001, decay: 0.12, sustain: 0, release: 0.01 } },
};

/**
 * What a new song has in slots 01–0C: presets (by kind and name) and the
 * 808 kit at 04, so there is a lead, a bass, drums, keys and pads to try
 * before you make your own. docs/first-song.md names some of them.
 */
export const STARTER_INSTRUMENTS: readonly ([kind: SynthKind, preset: string] | 'kit')[] = [
  ['pulse', 'square'],
  ['pulse', 'thin lead'],
  ['pulse', 'chip bass'],
  'kit',
  ['pulse', 'arp pluck'],
  ['fm', 'e-piano'],
  ['wave', 'organ'],
  ['super', 'supersaw'],
  ['super', 'fat bass'],
  ['analog', 'acid'],
  ['super', 'warm pad'],
  ['fm', 'bell'],
];

export function createStarterSong(): Song {
  const song = createEmptySong();
  STARTER_INSTRUMENTS.forEach((entry, i) => {
    song.instruments[i + 1] = entry === 'kit' ? starterKit() : starterSynth(...entry);
  });
  return song;
}

/**
 * The kit at 04. core/ can't see the kit registry, so this names the 808
 * by hand; test/starter-song.test.ts checks it is the newest version.
 */
export const STARTER_KIT = { id: '808', version: 1, name: '808' } as const;

function starterKit(): Instrument {
  return createKitInstrument(STARTER_KIT, kitInstrumentName(STARTER_KIT));
}

function starterSynth(kind: SynthKind, name: string): Instrument {
  const preset = PRESETS[kind].find((p) => p.name === name);
  if (!preset) throw new Error(`no ${kind} preset called ${name}`);
  return applyPreset(createInstrument(kind, name), preset);
}

export function createDemoSong(): Song {
  const song = createEmptySong();
  for (const [slot, inst] of Object.entries(instruments)) song.instruments[Number(slot)] = structuredClone(inst);
  song.name = 'demo';
  song.bpm = 128;
  // Four full-volume square waves would push into the master limiter, so leave headroom.
  const mix: [volume: number, pan: number][] = [[0x28, -16], [0x28, 16], [0x30, 0], [0x30, 0]];
  mix.forEach(([volume, pan], t) => Object.assign(song.tracks[t]!, { volume, pan }));
  song.patterns = [melody(['C-4', 'E-4', 'G-4', 'B-4']), melody(['A-3', 'C-4', 'E-4', 'G-4'])];
  bass(song.patterns[0]!, 'C-2');
  bass(song.patterns[1]!, 'A-1');
  song.patterns.forEach(drums);
  song.order = [0, 1];
  return song;
}

function melody(arp: string[]): Pattern {
  const p = createEmptyPattern(64);
  for (let row = 0; row < 64; row += 2) {
    const cell = p.rows[row]![0]!;
    cell.note = parseNote(arp[(row / 2) % arp.length]!);
    cell.inst = row % 16 === 8 ? LEAD_THIN : LEAD;
  }
  for (let row = 4; row < 64; row += 8) {
    const cell = p.rows[row]![1]!;
    cell.note = parseNote(arp[0]!) + 12;
    cell.inst = LEAD_THIN;
    cell.vol = 0x20;
    p.rows[row + 2]![1]!.note = NOTE_OFF;
  }
  return p;
}

function bass(p: Pattern, root: string): void {
  for (let row = 0; row < 64; row += 4) {
    const cell = p.rows[row]![2]!;
    cell.note = parseNote(root) + (row % 16 === 12 ? 7 : 0);
    cell.inst = BASS;
    p.rows[row + 3]![2]!.note = NOTE_OFF;
  }
}

function drums(p: Pattern): void {
  for (let row = 0; row < 64; row += 4) {
    const cell = p.rows[row]![3]!;
    cell.note = parseNote('C-3');
    cell.inst = KICK;
  }
}
