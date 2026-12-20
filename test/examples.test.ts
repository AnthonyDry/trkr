// The example songs in examples/ are built by test/examples.ts. This checks
// the files match, that each one plays cleanly, and that together they show
// every feature. After changing a song:
//   UPDATE_EXAMPLES=1 npx vitest run test/examples.test.ts

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseSong, serializeSong } from '../src/core/serialize';
import { duckSource, type Instrument, type Song } from '../src/core/song';
import { Engine } from '../src/engine/engine';
import { songLengthFrames } from '../src/engine/sequencer';
import { FM_RATIOS, MAX_SWEEP_STEPS, SWEEP_UNIT } from '../src/tui/screens/instrument-params';
import { EXAMPLES } from './examples';

const UPDATE = process.env.UPDATE_EXAMPLES === '1';
const DIR = join(import.meta.dirname, '..', 'examples');
const RATE = 22050;
const NAMES = Object.keys(EXAMPLES);

async function load(name: string): Promise<Song> {
  return parseSong(await readFile(join(DIR, `${name}.trkr`), 'utf8'));
}

/** Plays the song once, unlimited, and measures it. */
function play(song: Song) {
  const engine = new Engine(song, { sampleRate: RATE, limit: false });
  const frames = songLengthFrames(song, RATE);
  const block = new Float32Array(1024 * 2);
  const loudest = song.tracks.map(() => 0);
  let peak = 0;
  let sum = 0;
  let finite = true;
  for (let done = 0; done < frames; ) {
    const n = engine.render(block, Math.min(1024, frames - done));
    if (n === 0) break;
    for (let i = 0; i < n * 2; i++) {
      const v = block[i]!;
      if (!Number.isFinite(v)) finite = false;
      peak = Math.max(peak, Math.abs(v));
      sum += v * v;
    }
    engine.takeLevels().forEach((v, t) => (loudest[t] = Math.max(loudest[t]!, v)));
    done += n;
  }
  return { finite, peak, rms: Math.sqrt(sum / (frames * 2)), loudest, seconds: frames / RATE };
}

describe.each(NAMES)('examples/%s.trkr', (name) => {
  it('matches test/examples.ts', async () => {
    const text = serializeSong(EXAMPLES[name]!());
    if (UPDATE) await writeFile(join(DIR, `${name}.trkr`), text);
    expect(await readFile(join(DIR, `${name}.trkr`), 'utf8')).toBe(text);
  });

  it('plays for a while, every track heard, with headroom for the limiter', async () => {
    const song = await load(name);
    const result = play(song);
    expect(result.finite).toBe(true);
    expect(result.seconds).toBeGreaterThan(30);
    expect(result.rms).toBeGreaterThan(0.03);
    // Before the master limiter: it may catch the odd peak, but the mix isn't built on it.
    expect(result.peak).toBeLessThan(1.4);
    result.loudest.forEach((level, t) => expect(level, `track ${t + 1}`).toBeGreaterThan(0.02));
  });

  it('has a loop range and named patterns and tracks', async () => {
    const song = await load(name);
    expect(song.loop).not.toBeNull();
    for (const p of song.patterns) expect(p.name).not.toBe('');
    for (const t of song.tracks) expect(t.name).not.toMatch(/^Track \d$/);
  });
});

describe('the examples together', () => {
  it('only use settings the Instruments screen can show and step to', async () => {
    for (const inst of instruments(await all())) {
      if (inst.kind === 'pulse') {
        expect(Number.isInteger(inst.width * 64) && inst.width * 64 >= 1 && inst.width * 64 <= 63, `${inst.name} width`).toBe(true);
        expect(Number.isInteger(inst.sweep / SWEEP_UNIT) && Math.abs(inst.sweep / SWEEP_UNIT) <= MAX_SWEEP_STEPS, `${inst.name} sweep`).toBe(true);
      }
      if (inst.kind === 'fm') {
        expect(FM_RATIOS, `${inst.name} ratio`).toContain(inst.ratio);
        expect(Number.isInteger(inst.index * 8), `${inst.name} index`).toBe(true);
      }
    }
  });

  const all = () => Promise.all(NAMES.map(load));
  const instruments = (songs: Song[]) => songs.flatMap((s) => s.instruments.filter((i): i is Instrument => i !== null));

  it('use every instrument kind and every built-in kit', async () => {
    const insts = instruments(await all());
    expect(new Set(insts.map((i) => i.kind))).toEqual(new Set(['pulse', 'wave', 'noise', 'fm', 'sample', 'analog', 'kit']));
    expect(new Set(insts.flatMap((i) => (i.kind === 'kit' ? [i.kit.id] : [])))).toEqual(new Set(['808', '909', 'lofi', 'chip']));
  });

  it('use sidechain ducking', async () => {
    const ducking = (await all()).flatMap((s) => s.tracks.filter((t, i) => duckSource(s, i) !== null && t.duckRelease !== undefined));
    expect(ducking.length).toBeGreaterThan(0);
  });

  it('use every pattern command', async () => {
    const used = new Set((await all()).flatMap((s) => s.patterns.flatMap((p) => p.rows.flatMap((row) => row.flatMap((c) => (c.fx ? [c.fx.cmd] : []))))));
    expect(used).toEqual(new Set(['0', '1', '2', '3', '4', 'A', 'R']));
  });

  it('use every instrument effect and every filter type', async () => {
    const synths = instruments(await all()).filter((i) => i.kind !== 'kit');
    for (const key of ['drive', 'cutoff', 'resonance', 'filterEnv', 'crush', 'decimate', 'chorus', 'delay', 'delayRows', 'feedback', 'reverb'] as const) {
      expect(synths.some((i) => (i[key] ?? 0) !== 0), key).toBe(true);
    }
    expect(new Set(synths.map((i) => i.filter).filter(Boolean))).toEqual(new Set(['lowpass', 'highpass', 'bandpass', 'ladder']));
    expect(synths.some((i) => i.cutoffEnv), 'cutoffEnv').toBe(true);
  });

  it('use every part of the analog instrument', async () => {
    const analogs = instruments(await all()).filter((i) => i.kind === 'analog');
    expect(new Set(analogs.flatMap((i) => i.osc.filter((o) => o.level > 0).map((o) => o.wave))).size, 'sounding waves').toBeGreaterThanOrEqual(3);
    expect(analogs.some((i) => i.osc.some((o) => o.pitch !== 0 && o.level > 0)), 'pitch').toBe(true);
    expect(analogs.some((i) => i.osc.some((o) => o.fine !== 0 && o.level > 0)), 'fine').toBe(true);
    expect(analogs.some((i) => i.glide > 0), 'glide').toBe(true);
    expect(analogs.some((i) => i.noise > 0), 'noise').toBe(true);
    expect(analogs.some((i) => i.lfo && i.lfoPitch > 0), 'lfoPitch').toBe(true);
    expect(analogs.some((i) => i.lfo && i.lfoCutoff > 0), 'lfoCutoff').toBe(true);
  });
});
