import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import pkg from '../package.json';
import { createDemoSong } from '../src/core/demo';
import { parseSong } from '../src/core/serialize';
import { songLengthFrames } from '../src/engine/sequencer';
import { DEFAULT_SAMPLE_RATE, formatDuration, main } from '../src/main';
import { parseWavHeader } from './helpers';

const DEMO = join(import.meta.dirname, 'songs', 'demo.json');

function capture() {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (t: string) => out.push(t), err: (t: string) => err.push(t) }, out, err };
}

describe('trkr CLI', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'trkr-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  // Phase 1 is done when this passes: the WAV length matches the BPM to the sample.
  it('renders demo.json to a WAV whose length matches the BPM to the sample', async () => {
    const outPath = join(dir, 'out.wav');
    const { io, out } = capture();
    expect(await main(['render', DEMO, outPath], io)).toBe(0);

    const song = parseSong(await readFile(DEMO, 'utf8'));
    const rows = song.order.reduce((n, p) => n + song.patterns[p]!.length, 0);
    const seconds = (rows / song.rowsPerBeat) * (60 / song.bpm);
    const wav = parseWavHeader(await readFile(outPath));
    expect(wav).toMatchObject({ channels: 2, sampleRate: DEFAULT_SAMPLE_RATE, bitsPerSample: 16 });
    expect(wav.frames).toBe(Math.round(seconds * DEFAULT_SAMPLE_RATE));
    expect(wav.frames).toBe(songLengthFrames(song, DEFAULT_SAMPLE_RATE));
    expect(out[0]).toContain(`${wav.frames} frames`);
  });

  it('reports a malformed song without a stack trace', async () => {
    const bad = join(dir, 'bad.json');
    const raw = JSON.parse(await readFile(DEMO, 'utf8'));
    raw.bpm = 1000;
    await writeFile(bad, JSON.stringify(raw));
    const { io, err } = capture();
    expect(await main(['render', bad, join(dir, 'out.wav')], io)).toBe(1);
    expect(err[0]).toMatch(/bad\.json: bpm must be/);
  });

  it('reports a missing file', async () => {
    const { io, err } = capture();
    expect(await main(['render', join(dir, 'nope.json'), join(dir, 'out.wav')], io)).toBe(1);
    expect(err[0]).toMatch(/ENOENT/);
  });

  it('shows usage when render is missing arguments', async () => {
    const { io, err } = capture();
    expect(await main(['render', DEMO], io)).toBe(1);
    expect(err.join('\n')).toMatch(/trkr render <song.json> <out.wav>/);
  });

  it('prints the version', async () => {
    const { io, out } = capture();
    expect(await main(['--version'], io)).toBe(0);
    expect(out).toEqual([pkg.version]);
  });

  it('says the tracker screens are not built yet', async () => {
    const { io, err } = capture();
    expect(await main([], io)).toBe(1);
    expect(err[0]).toMatch(/not built yet/);
  });

  it('formats durations as m:ss.mmm', () => {
    expect(formatDuration(0)).toBe('0:00.000');
    expect(formatDuration(15)).toBe('0:15.000');
    expect(formatDuration(75.5)).toBe('1:15.500');
  });

  it('can render the hard-coded demo song directly', () => {
    expect(songLengthFrames(createDemoSong(), DEFAULT_SAMPLE_RATE)).toBe(661500);
  });
});
