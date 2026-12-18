import { describe, expect, it } from 'vitest';
import { createInstrument, createKitInstrument, WAVE_PRESETS } from '../src/core/instruments';
import { createEmptySong, NOTE_OFF, type Cell, type Effect, type Song } from '../src/core/song';
import { renderSong } from '../src/engine/engine';
import { TrackEffects } from '../src/engine/effects';
import { samplesPerTick } from '../src/engine/sequencer';
import { channel, peak } from './helpers';

const RATE = 44100;
const C6 = 84;
const fx = (cmd: string, arg: number): Effect => ({ cmd, arg });

/** A slow song with a steady sine on instrument 01, so pitch can be measured tick by tick. */
function sineSong(cells: Partial<Cell>[], options: { env?: { attack: number; decay: number; sustain: number; release: number } } = {}): Song {
  const song = createEmptySong();
  song.bpm = 32; // a tick is 78 ms
  song.instruments[1] = {
    ...createInstrument('wave', 'sine'),
    table: [...WAVE_PRESETS.find((w) => w.name === 'sine')!.table],
    env: options.env ?? { attack: 0, decay: 0, sustain: 1, release: 0 },
  };
  song.patterns[0]!.length = cells.length;
  song.patterns[0]!.rows.length = cells.length;
  cells.forEach((c, r) => (song.patterns[0]!.rows[r]![0] = { note: null, inst: null, vol: null, fx: null, ...c }));
  return song;
}

const TICK = samplesPerTick({ bpm: 32, rowsPerBeat: 4, ticksPerRow: 6 }, RATE);

/** Frequency over one tick, from the time between its first and last rising zero crossing. */
function freqAt(left: Float32Array, tick: number): number {
  const from = Math.round(tick * TICK) + 64;
  const to = Math.round((tick + 1) * TICK) - 64;
  const crossings: number[] = [];
  for (let i = from + 1; i < to; i++) {
    if (left[i - 1]! < 0 && left[i]! >= 0) crossings.push(i - 1 + left[i - 1]! / (left[i - 1]! - left[i]!));
  }
  return (crossings.length - 1) / ((crossings.at(-1)! - crossings[0]!) / RATE);
}

const semitones = (f: number, base: number) => 12 * Math.log2(f / base);
const loudness = (left: Float32Array, tick: number) => peak(left, Math.round(tick * TICK) + 64, Math.round((tick + 1) * TICK) - 64);

function render(song: Song) {
  return channel(renderSong(song, RATE), 0);
}

describe('effects', () => {
  const base = freqAt(render(sineSong([{ note: C6, inst: 1 }])), 2);

  it('leave the note alone without an effect', () => {
    expect(base).toBeCloseTo(1046.5, 0);
  });

  it('0xy arpeggio cycles the note, +x and +y semitones each tick', () => {
    const left = render(sineSong([{ note: C6, inst: 1, fx: fx('0', 0x47) }]));
    expect([0, 1, 2, 3, 4, 5].map((t) => Math.round(semitones(freqAt(left, t), base)))).toEqual([0, 4, 7, 0, 4, 7]);
  });

  it('1xx and 2xx slide up and down by xx/16 semitone per tick after the first, and the pitch stays there', () => {
    const up = render(sineSong([{ note: C6, inst: 1, fx: fx('1', 0x10) }, {}]));
    expect([0, 1, 5, 6, 11].map((t) => semitones(freqAt(up, t), base))).toEqual([0, 1, 5, 5, 5].map((v) => expect.closeTo(v, 1)));
    const down = render(sineSong([{ note: C6, inst: 1, fx: fx('2', 0x08) }]));
    expect(semitones(freqAt(down, 5), base)).toBeCloseTo(-2.5, 1);
  });

  it('00 repeats the effect’s last value on the track', () => {
    const left = render(sineSong([{ note: C6, inst: 1, fx: fx('1', 0x10) }, { fx: fx('1', 0) }]));
    expect(semitones(freqAt(left, 11), base)).toBeCloseTo(10, 1);
  });

  it('3xx slides to the row’s note without restarting it, and stops there', () => {
    const left = render(
      sineSong([{ note: C6, inst: 1 }, { note: C6 + 4, fx: fx('3', 0x10) }, { fx: fx('3', 0) }], { env: { attack: 0, decay: 2, sustain: 0, release: 0 } }),
    );
    expect(semitones(freqAt(left, 8), base)).toBeCloseTo(2, 1); // 2 ticks of sliding into row 1
    expect(semitones(freqAt(left, 11), base)).toBeCloseTo(4, 1);
    expect(semitones(freqAt(left, 17), base)).toBeCloseTo(4, 1); // no overshoot
    expect(loudness(left, 7)).toBeLessThan(loudness(left, 5)); // the decay carried on: not restarted
  });

  it('a new note ends a slide and starts at its own pitch', () => {
    const left = render(sineSong([{ note: C6, inst: 1, fx: fx('1', 0x20) }, { note: C6 }]));
    expect(semitones(freqAt(left, 7), base)).toBeCloseTo(0, 1);
  });

  it('4xy vibrato swings the pitch around the note by up to y eighths of a semitone', () => {
    const left = render(sineSong([{ note: C6, inst: 1, fx: fx('4', 0x88) }, { fx: fx('4', 0) }]));
    const bends = Array.from({ length: 12 }, (_, t) => semitones(freqAt(left, t), base));
    expect(Math.max(...bends)).toBeGreaterThan(0.5);
    expect(Math.min(...bends)).toBeLessThan(-0.5);
    expect(Math.max(...bends.map(Math.abs))).toBeLessThan(1.05);
  });

  it('Axy slides the volume up by x or down by y each tick', () => {
    const down = render(sineSong([{ note: C6, inst: 1, vol: 0x20, fx: fx('A', 0x04) }]));
    expect(loudness(down, 5) / loudness(down, 0)).toBeCloseTo((0x20 - 5 * 4) / 0x20, 1);
    const up = render(sineSong([{ note: C6, inst: 1, vol: 0x10, fx: fx('A', 0x20) }]));
    expect(loudness(up, 5) / loudness(up, 0)).toBeCloseTo((0x10 + 5 * 2) / 0x10, 1);
  });

  it('Rxy restarts the note every y ticks, changing the volume by x', () => {
    const decaying = { attack: 0, decay: 0.15, sustain: 0, release: 0 };
    const plain = render(sineSong([{ note: C6, inst: 1 }], { env: decaying }));
    const retrig = render(sineSong([{ note: C6, inst: 1, fx: fx('R', 0x03) }], { env: decaying }));
    expect(loudness(plain, 3)).toBeLessThan(0.05);
    expect(loudness(retrig, 3)).toBeCloseTo(loudness(retrig, 0), 1);
    const quieter = render(sineSong([{ note: C6, inst: 1, fx: fx('R', 0x73) }], { env: decaying }));
    expect(loudness(quieter, 3) / loudness(quieter, 0)).toBeCloseTo(0.5, 1);
  });

  it('retriggers drums on a kit track', () => {
    const song = sineSong([{ note: 24, inst: 8, fx: fx('R', 0x02) }]);
    song.instruments[8] = createKitInstrument({ id: '808', version: 1 }, 'kit');
    const once = sineSong([{ note: 24, inst: 8 }]);
    once.instruments[8] = song.instruments[8];
    const a = render(once);
    const b = render(song);
    // The kick restarts at ticks 2 and 4, so its attack shows up again there.
    expect(loudness(b, 4)).toBeGreaterThan(loudness(a, 4) * 1.5);
  });

  it('leave note-offs and empty rows working as before', () => {
    const left = render(sineSong([{ note: C6, inst: 1, fx: fx('0', 0x47) }, { note: NOTE_OFF }, {}]));
    expect(loudness(left, 13)).toBe(0);
  });
});

describe('TrackEffects', () => {
  it('ignores effects it does not know, and keeps a separate memory per effect', () => {
    const fxs = new TrackEffects();
    fxs.setRow(fx('Z', 0x12));
    expect(fxs.tick(1, 0x20)).toEqual({ bend: 0, volume: 0x20, retrigger: false });
    fxs.setRow(fx('1', 0x08));
    fxs.tick(1, 0x20);
    fxs.setRow(fx('2', 0));
    expect(fxs.tick(1, 0x20).bend).toBe(0.5); // 2xx has no memory yet: 200 does nothing
    fxs.setRow(fx('2', 0x04));
    fxs.setRow(fx('1', 0));
    expect(fxs.tick(1, 0x20).bend).toBe(1); // 100 repeats 1's own 08
  });

  it('keeps the volume between 00 and 40', () => {
    const fxs = new TrackEffects();
    fxs.setRow(fx('A', 0xf0));
    expect(fxs.tick(1, 0x3e).volume).toBe(0x40);
    fxs.setRow(fx('R', 0xf1));
    expect(fxs.tick(1, 0x30).volume).toBe(0x40);
    fxs.setRow(fx('A', 0x0f));
    expect(fxs.tick(1, 0x05).volume).toBe(0);
  });
});
