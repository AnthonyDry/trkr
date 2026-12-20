// Sidechain ducking: a track dips while its key track sounds, and comes
// back over its release rows.

import { describe, expect, it } from 'vitest';
import { soloTrack } from '../src/audio/export';
import { createKitInstrument } from '../src/core/instruments';
import { duckSource, type PulseInstrument, type Song } from '../src/core/song';
import { Ducker, DUCK_KNEE, duckReleaseFrames } from '../src/engine/duck';
import { Engine, renderSong } from '../src/engine/engine';
import { FIRST_DRUM_NOTE } from '../src/engine/kits/drums';
import { findKit } from '../src/engine/kits/registry';
import { songLengthFrames } from '../src/engine/sequencer';
import { channel, firstDifference, peak, songWithSquare } from './helpers';

const RATE = 22050;
/** 120 BPM at 4 rows per beat: a row is 2756.25 frames. */
const ROW = (RATE * 60) / (120 * 4);
/** A short blip, standing in for a kick. */
const BLIP: PulseInstrument = { kind: 'pulse', name: 'blip', width: 0.5, sweep: 0, env: { attack: 0, decay: 0.02, sustain: 0, release: 0 } };

/** A held square on track 2 and a blip on track 1 at rows 0 and 8, with track 1 muted. */
function pumpSong(duck?: { depth: number; release?: number }): Song {
  const song = songWithSquare();
  song.bpm = 120;
  song.instruments[2] = BLIP;
  const pattern = song.patterns[0]!;
  pattern.length = 16;
  pattern.rows.length = 16;
  pattern.rows[0]![0] = { note: 36, inst: 2, vol: null, fx: null };
  pattern.rows[8]![0] = { note: 36, inst: 2, vol: null, fx: null };
  pattern.rows[0]![1] = { note: 60, inst: 1, vol: null, fx: null };
  song.tracks[0]!.mute = true; // a ghost key: heard by the duck, not by us
  if (duck) Object.assign(song.tracks[1]!, { duckFrom: 0, duckDepth: duck.depth, duckRelease: duck.release });
  return song;
}

/** The left channel's peak between two row positions. */
const levelAt = (out: Float32Array, fromRow: number, toRow: number) => peak(channel(out, 0), Math.round(fromRow * ROW), Math.round(toRow * ROW));

describe('duckSource', () => {
  it('is the key track, or null when off, at depth 0, or keyed on itself', () => {
    const song = pumpSong({ depth: 0x40 });
    expect(duckSource(song, 1)).toBe(0);
    expect(duckSource(song, 0)).toBeNull();
    song.tracks[1]!.duckDepth = 0;
    expect(duckSource(song, 1)).toBeNull();
    Object.assign(song.tracks[1]!, { duckDepth: 0x20, duckFrom: 1 });
    expect(duckSource(song, 1)).toBeNull();
  });
});

describe('Ducker', () => {
  it('dips by the depth at full key level, then comes back in a straight line over the release', () => {
    const d = new Ducker(RATE);
    const gain = new Float32Array(1000);
    const lowest = d.process(new Float32Array(1000).fill(1), gain, 1000, 0x20, 400);
    expect(lowest).toBeCloseTo(0.5, 3);
    expect(gain[0]).toBeGreaterThan(0.9); // the attack is quick, not instant, so it doesn't click
    expect(gain[999]).toBeCloseTo(0.5, 3);
    d.process(new Float32Array(1000), gain, 1000, 0x20, 400);
    expect(gain[199]).toBeCloseTo(0.75, 2);
    expect(gain[399]).toBeCloseTo(1, 2);
    expect(gain[999]).toBe(1);
  });

  it('dips less for a quieter key, in proportion below the knee', () => {
    const d = new Ducker(RATE);
    const gain = new Float32Array(2000);
    d.process(new Float32Array(2000).fill(DUCK_KNEE / 2), gain, 2000, 0x40, 400);
    expect(gain[1999]).toBeCloseTo(0.5, 3);
  });

  it('times the release in rows at the song tempo', () => {
    expect(duckReleaseFrames(4, 120, 4, 44100)).toBe(22050);
    expect(duckReleaseFrames(undefined, 120, 4, 44100)).toBe(22050); // 4 rows by default
    expect(duckReleaseFrames(1, 240, 4, 44100)).toBe(2756);
  });
});

describe('the engine with ducking', () => {
  const plain = renderSong(pumpSong(), RATE);
  const full = levelAt(plain, 0.1, 0.4);

  it('dips the track while its key sounds, even with the key muted, and brings it back over the release', () => {
    const out = renderSong(pumpSong({ depth: 0x40, release: 4 }), RATE);
    expect(full).toBeGreaterThan(0.1);
    expect(levelAt(out, 0.05, 0.2)).toBeLessThan(full * 0.1);
    // Halfway through the 4-row release it is about halfway back.
    expect(levelAt(out, 2, 2.1) / full).toBeGreaterThan(0.3);
    expect(levelAt(out, 2, 2.1) / full).toBeLessThan(0.75);
    // Back up before the next blip, then down again on it.
    expect(levelAt(out, 5, 7.9)).toBeCloseTo(full, 4);
    expect(levelAt(out, 8.05, 8.2)).toBeLessThan(full * 0.1);
  });

  it('dips by half at depth 20', () => {
    const out = renderSong(pumpSong({ depth: 0x20 }), RATE);
    expect(levelAt(out, 0.1, 0.4) / full).toBeCloseTo(0.5, 1);
  });

  it('renders exactly as without it when the depth is 0', () => {
    expect(firstDifference(renderSong(pumpSong({ depth: 0 }), RATE), plain)).toBe(-1);
  });

  it('sounds the same in live-sized blocks as in an export', () => {
    const song = pumpSong({ depth: 0x30, release: 3 });
    const exported = renderSong(song, RATE);
    const engine = new Engine(song, { sampleRate: RATE });
    const frames = songLengthFrames(song, RATE);
    const live = new Float32Array(frames * 2);
    const block = new Float32Array(128 * 2);
    for (let done = 0; done < frames; done += 128) {
      const n = engine.render(block, Math.min(128, frames - done));
      live.set(block.subarray(0, n * 2), done * 2);
    }
    expect(firstDifference(live, exported)).toBe(-1);
  });

  it('keeps ducking in a stem and with the track solo', () => {
    const song = pumpSong({ depth: 0x40 });
    song.tracks[0]!.mute = false;
    expect(levelAt(renderSong(soloTrack(song, 1), RATE), 0.05, 0.2)).toBeLessThan(full * 0.1);
    song.tracks[1]!.solo = true;
    expect(levelAt(renderSong(song, RATE), 0.05, 0.2)).toBeLessThan(full * 0.1);
  });

  it('ducks under a kit, and under a track that comes after it', () => {
    const song = pumpSong();
    song.instruments[3] = createKitInstrument(findKit('808', 1)!, '808');
    // The kick on track 3, and track 1 (now the square) ducking under it.
    song.patterns[0]!.rows[0]![0] = { note: 60, inst: 1, vol: null, fx: null };
    song.patterns[0]!.rows[8]![0] = { note: null, inst: null, vol: null, fx: null };
    song.patterns[0]!.rows[0]![1] = { note: null, inst: null, vol: null, fx: null };
    song.patterns[0]!.rows[0]![2] = { note: FIRST_DRUM_NOTE, inst: 3, vol: null, fx: null };
    Object.assign(song.tracks[0]!, { mute: false, duckFrom: 2, duckDepth: 0x40 });
    song.tracks[2]!.mute = true;
    const out = renderSong(song, RATE);
    expect(levelAt(out, 0.05, 0.2)).toBeLessThan(full * 0.1);
    // The 808 kick rings for a while, so the duck lets go later than for a blip.
    expect(levelAt(out, 14, 15.9)).toBeGreaterThan(full * 0.9);
  });

  it('measures a key before its own ducking, so chains work', () => {
    // Track 3 ducks under track 2, which ducks under the blip on track 1.
    // Track 2 dipping to silence doesn't let track 3 back up.
    const song = pumpSong({ depth: 0x40, release: 4 });
    song.patterns[0]!.rows[0]![2] = { note: 67, inst: 1, vol: null, fx: null };
    Object.assign(song.tracks[2]!, { duckFrom: 1, duckDepth: 0x40 });
    song.tracks[1]!.mute = true;
    const out = renderSong(song, RATE);
    expect(levelAt(out, 0.05, 0.2)).toBeLessThan(full * 0.1);
    expect(levelAt(out, 4, 8)).toBeLessThan(full * 0.05);
  });

  it('reports each track’s lowest duck gain since it was last asked', () => {
    const engine = new Engine(pumpSong({ depth: 0x40 }), { sampleRate: RATE });
    const block = new Float32Array(2048 * 2);
    engine.render(block, 2048);
    const ducks = engine.takeDucks();
    expect(ducks[1]).toBeLessThan(0.05);
    expect(ducks.filter((_, t) => t !== 1)).toEqual([1, 1, 1, 1, 1]);
    expect(engine.takeDucks()).toEqual([1, 1, 1, 1, 1, 1]);
  });
});
