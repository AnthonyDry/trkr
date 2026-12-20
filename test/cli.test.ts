import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import pkg from '../package.json';
import { createDemoSong } from '../src/core/demo';
import { parseSong } from '../src/core/serialize';
import { songLengthFrames } from '../src/engine/sequencer';
import type { Player, PlayerOptions } from '../src/audio/player';
import type { EngineStatus } from '../src/audio/protocol';
import { DEFAULT_CONFIG } from '../src/config';
import { DEFAULT_SAMPLE_RATE, exitOnClosedPipe, formatDuration, main, parsePlayArgs, statusLine, type Deps } from '../src/main';
import { EXAMPLE_SONGS, GUIDES } from '../src/resources';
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
    expect(err.join('\n')).toMatch(/trkr render <song.trkr> <out.wav>/);
  });

  it('prints the version', async () => {
    const { io, out } = capture();
    expect(await main(['--version'], io)).toBe(0);
    expect(out).toEqual([pkg.version]);
  });

  it('needs an interactive terminal to open the tracker', async () => {
    const { io, err } = capture();
    const deps = { loadConfig: async () => structuredClone(DEFAULT_CONFIG), terminal: () => null } as unknown as Deps;
    expect(await main([], io, deps)).toBe(1);
    expect(err[0]).toMatch(/needs an interactive terminal/);
  });

  it('never takes over the terminal for --version, render or play', async () => {
    let asked = 0;
    const deps: Deps = {
      loadConfig: async () => structuredClone(DEFAULT_CONFIG),
      terminal: () => {
        asked++;
        return null;
      },
      interrupted: () => new Promise(() => {}),
      openPlayer: async () => ({ output: 'fake', play: () => {}, close: async () => {}, underruns: { engine: 0, device: null } }) as unknown as Player,
    };
    expect(await main(['--version'], capture().io, deps)).toBe(0);
    expect(await main(['render', DEMO, join(dir, 'out.wav')], capture().io, deps)).toBe(0);
    expect(await main(['play', DEMO, '--seconds', '0.05'], capture().io, deps)).toBe(0);
    expect(asked).toBe(0);
  });

  describe('example songs and guides', () => {
    const ROOT = join(import.meta.dirname, '..');
    const noTerminal = (page?: (text: string) => Promise<boolean>): Deps => ({
      loadConfig: async () => structuredClone(DEFAULT_CONFIG),
      terminal: () => null,
      interrupted: () => new Promise(() => {}),
      openPlayer: async () => ({ output: 'fake', play: () => {}, close: async () => {}, underruns: { engine: 0, device: null } }) as unknown as Player,
      root: ROOT,
      page,
    });

    it('lists the examples with what each shows and how to open it', async () => {
      const { io, out } = capture();
      expect(await main(['examples'], io, noTerminal())).toBe(0);
      const text = out.join('\n');
      for (const e of EXAMPLE_SONGS) expect(text).toContain(`  ${e.name}`);
      expect(text).toContain('trkr example <name>');
      expect(text).toContain('trkr docs <name>');
    });

    it('renders and plays an example by name when there is no file of that name', async () => {
      const outPath = join(dir, 'acid.wav');
      const { io, out } = capture();
      expect(await main(['render', 'acid-909', outPath], io, noTerminal())).toBe(0);
      expect(out[0]).toMatch(/Wrote .*acid\.wav: \d+ frames, 0:45/);
      const song = parseSong(await readFile(join(ROOT, 'examples', 'acid-909.trkr'), 'utf8'));
      expect(parseWavHeader(await readFile(outPath)).frames).toBe(songLengthFrames(song, DEFAULT_SAMPLE_RATE));
    });

    it('prefers a real file to an example of the same name', async () => {
      const cwd = process.cwd();
      process.chdir(dir);
      try {
        await writeFile('acid-909', 'not a song');
        const { io, err } = capture();
        expect(await main(['render', 'acid-909', 'out.wav'], io, noTerminal())).toBe(1);
        expect(err[0]).toMatch(/acid-909/);
      } finally {
        process.chdir(cwd);
      }
    });

    it('tells you the example names when one is wrong', async () => {
      const { io, err } = capture();
      expect(await main(['example', 'nope'], io, noTerminal())).toBe(1);
      expect(err[0]).toBe(`There is no example called nope. The examples are: ${EXAMPLE_SONGS.map((e) => e.name).join(', ')}`);
      expect(await main(['example'], capture().io, noTerminal())).toBe(1);
    });

    it('lists the guides, and shows one in the pager or prints it', async () => {
      const list = capture();
      expect(await main(['docs'], list.io, noTerminal())).toBe(0);
      for (const g of GUIDES) expect(list.out.join('\n')).toContain(`  ${g.name}`);

      const paged: string[] = [];
      const shown = capture();
      expect(await main(['docs', 'chip-quest'], shown.io, noTerminal(async (text) => (paged.push(text), true)))).toBe(0);
      expect(paged[0]).toBe(await readFile(join(ROOT, 'docs', 'examples', 'chip-quest.md'), 'utf8'));
      expect(shown.out).toEqual([]);

      const printed = capture();
      expect(await main(['docs', 'first-song'], printed.io, noTerminal(async () => false))).toBe(0);
      expect(printed.out[0]).toMatch(/^# Your first song/);
    });

    it('rejects a guide that does not exist', async () => {
      const { io, err } = capture();
      expect(await main(['docs', 'nope'], io, noTerminal())).toBe(1);
      expect(err[0]).toMatch(/There is no guide called nope\. The guides are: first-song, chip-quest/);
    });
  });

  it('rejects unknown tracker options and extra files', async () => {
    const { io, err } = capture();
    expect(await main(['--bogus'], io)).toBe(1);
    expect(err[0]).toMatch(/bogus/);
    expect(await main(['a.json', 'b.json'], io)).toBe(1);
    expect(await main(['--backend', 'cassette'], io)).toBe(1);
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

describe('trkr play', () => {
  const status = (playing: boolean): EngineStatus => ({ playing, position: { order: 0, row: 4 }, levels: [0, 0, 0, 0], ducks: [], underruns: 0, wave: [], peakLeft: 0, peakRight: 0, limiterGain: 1 });

  function fakeDeps(script: (options: PlayerOptions) => void, interrupted = new Promise<void>(() => {})) {
    const calls: unknown[][] = [];
    let opened: PlayerOptions | null = null;
    const deps: Deps = {
      loadConfig: async () => structuredClone(DEFAULT_CONFIG),
      terminal: () => null,
      interrupted: () => interrupted,
      openPlayer: async (_song, options) => {
        opened = options;
        script(options);
        return {
          output: 'fake',
          play: (...args: unknown[]) => calls.push(['play', ...args]),
          close: async () => void calls.push(['close']),
          underruns: { engine: 2, device: null },
        } as unknown as Player;
      },
    };
    return { deps, calls, opened: () => opened };
  }

  it('plays once from the top and stops when the song has been heard to the end', async () => {
    const { deps, calls } = fakeDeps((o) => {
      setTimeout(() => o.onStatus?.(status(true)), 10);
      setTimeout(() => o.onStatus?.(status(false)), 60);
    });
    const { io, out } = capture();
    expect(await main(['play', DEMO, '--once'], io, deps)).toBe(0);
    expect(calls).toEqual([['play', { order: 0, row: 0 }, false], ['close']]);
    expect(out[0]).toMatch(/through fake/);
    expect(out[1]).toMatch(/2 underruns \(engine 2, device n\/a\)/);
  });

  it('loops until the time is up', async () => {
    const { deps, calls } = fakeDeps(() => {});
    const started = performance.now();
    expect(await main(['play', DEMO, '--seconds', '0.2'], capture().io, deps)).toBe(0);
    expect(performance.now() - started).toBeGreaterThanOrEqual(190);
    expect(calls[0]).toEqual(['play', { order: 0, row: 0 }, true]);
  });

  it('stops on Ctrl+C', async () => {
    const { deps, calls } = fakeDeps(() => {}, new Promise((r) => setTimeout(r, 30)));
    expect(await main(['play', DEMO], capture().io, deps)).toBe(0);
    expect(calls.at(-1)).toEqual(['close']);
  });

  it('fails when the output reports an error', async () => {
    const { deps } = fakeDeps((o) => setTimeout(() => o.onError?.('sox stopped'), 10));
    const { io, err } = capture();
    expect(await main(['play', DEMO], io, deps)).toBe(1);
    expect(err).toEqual(['Playback failed: sox stopped']);
  });

  it('passes --backend and --device over the config file', async () => {
    const { deps, opened } = fakeDeps(() => {});
    await main(['play', DEMO, '--seconds', '0.05', '--backend', 'none', '--device', 'USB'], capture().io, deps);
    expect(opened()?.audio).toEqual({ ...DEFAULT_CONFIG.audio, backend: 'none', device: 'USB' });
  });

  it.each([
    [[], /exactly one song/],
    [['a.json', 'b.json'], /exactly one song/],
    [['a.json', '--seconds', 'soon'], /--seconds/],
    [['a.json', '--seconds', '0'], /--seconds/],
    [['a.json', '--backend', 'alsa'], /--backend/],
    [['a.json', '--loud'], /--loud/],
  ])('rejects %j', (args, message) => {
    expect(() => parsePlayArgs(args)).toThrow(message);
  });

  it('shows usage for bad play arguments', async () => {
    const { io, err } = capture();
    expect(await main(['play'], io, fakeDeps(() => {}).deps)).toBe(1);
    expect(err.join('\n')).toMatch(/trkr play <song.trkr>/);
  });

  it('draws a status line with position in hex and level meters', () => {
    const song = createDemoSong();
    const line = statusLine(song, { playing: true, position: { order: 1, row: 0x1f }, levels: [1, 0.5, 0, 0.26], ducks: [], underruns: 3, wave: [], peakLeft: 1, peakRight: 1, limiterGain: 1 }, 61.5);
    expect(line).toBe('▶ 1:01.500  ORD 01/02 ROW 1F  ▮▮▮▮ ▮▮▯▯ ▯▯▯▯ ▮▯▯▯  underruns 3');
  });
});

describe('exitOnClosedPipe', () => {
  const error = (code: string) => Object.assign(new Error(code), { code });

  it('exits cleanly when the reader closes the pipe', () => {
    const stream = new EventEmitter();
    const exits: number[] = [];
    exitOnClosedPipe(stream, (code) => exits.push(code));
    stream.emit('error', error('EPIPE'));
    expect(exits).toEqual([0]);
  });

  it('lets any other write error through', () => {
    const stream = new EventEmitter();
    exitOnClosedPipe(stream, () => {});
    expect(() => stream.emit('error', error('ENOSPC'))).toThrow('ENOSPC');
  });
});
