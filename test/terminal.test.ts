import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Player, PlayerOptions } from '../src/audio/player';
import { AudioOutputError } from '../src/audio/player';
import { DEFAULT_CONFIG } from '../src/config';
import { createDemoSong, createStarterSong } from '../src/core/demo';
import { parseSong, serializeSong } from '../src/core/serialize';
import { main, type Deps } from '../src/main';
import { App } from '../src/tui/app';
import { ESCAPE_MS, FRAME_MS, runApp, type Terminal } from '../src/tui/terminal';

/** A terminal and a clock under the test's control. */
class FakeTerminal implements Terminal {
  columns = 92;
  rows = 34;
  output = '';
  raw = false;
  private data: ((d: string) => void) | null = null;
  private resize: (() => void) | null = null;
  timers: { fn: () => void; ms: number; due: number }[] = [];
  now = 0;

  write(data: string) {
    this.output += data;
  }
  onData(listener: (data: string) => void) {
    this.data = listener;
    return () => (this.data = null);
  }
  onResize(listener: () => void) {
    this.resize = listener;
    return () => (this.resize = null);
  }
  setRawMode(raw: boolean) {
    this.raw = raw;
  }
  type(data: string) {
    this.data?.(data);
  }
  resized(columns: number, rows: number) {
    this.columns = columns;
    this.rows = rows;
    this.resize?.();
  }
  setTimer = (fn: () => void, ms: number) => {
    const timer = { fn, ms, due: this.now + ms };
    this.timers.push(timer);
    return () => (this.timers = this.timers.filter((t) => t !== timer));
  };
  advance(ms: number) {
    const end = this.now + ms;
    for (;;) {
      const next = [...this.timers].sort((a, b) => a.due - b.due)[0];
      if (!next || next.due > end) break;
      this.now = next.due;
      next.due += next.ms;
      next.fn();
    }
    this.now = end;
  }
}

const tick = () => new Promise((r) => setTimeout(r, 0));

async function waitFor(condition: () => boolean | Promise<boolean>, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await condition())) {
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 5));
  }
}

function start(term = new FakeTerminal()) {
  const app = new App({ song: createStarterSong(), path: null, player: null, writeFile: async () => {} });
  const done = runApp(app, term, { setTimer: term.setTimer });
  return { app, term, done };
}

describe('runApp colours', () => {
  it('draws the whole screen again in 256 colours when the colour mode changes', async () => {
    const { app, term, done } = start();
    expect(term.output).toContain('38;2;');
    term.output = '';
    app.config.display.colours = '256';
    term.advance(FRAME_MS * 2);
    expect(term.output).not.toContain('38;2;');
    expect(term.output).toContain('38;5;');
    expect(term.output).toContain('1 Pattern'); // everything, not only what changed
    term.type('\x11');
    await done;
  });
});

describe('runApp', () => {
  it('takes over the terminal, draws the screen, and gives it back on quit', async () => {
    const { app, term, done } = start();
    expect(term.raw).toBe(true);
    expect(term.output.startsWith('\x1b[?1049h\x1b[?25l')).toBe(true);
    expect(term.output).toContain('\x1b[?u\x1b[c');
    expect(term.output).toContain('1 Pattern');
    term.type('\x11');
    await done;
    expect(app.quit).toBe(true);
    expect(term.raw).toBe(false);
    expect(term.output.endsWith('\x1b[0m\x1b[?25h\x1b[?1049l')).toBe(true);
    expect(term.output).not.toContain('\x1b[<u');
    expect(term.timers).toEqual([]);
  });

  it('redraws only what changed, at most once a frame', async () => {
    const { term, done } = start();
    const fullFrame = term.output.length;
    term.output = '';
    term.advance(FRAME_MS);
    expect(term.output).toBe(''); // nothing changed
    term.type('z');
    expect(term.output).toBe(''); // waits for the next frame
    term.advance(FRAME_MS);
    expect(term.output).toContain('C-4');
    expect(term.output.length).toBeLessThan(fullFrame / 4);
    term.type('\x11\x11'); // unsaved changes: Ctrl+Q twice
    await done;
  });

  it('turns on the kitty keyboard protocol when the terminal has it, and turns it off at the end', async () => {
    const { app, term, done } = start();
    term.type('\x1b[?0u\x1b[?62c');
    expect(term.output).toContain('\x1b[>1u');
    term.type('\x1b[122u');
    expect(app.pattern.row).toBe(1);
    term.type('\x1b[113;5u\x1b[113;5u'); // Ctrl+Q twice: there are unsaved changes
    await done;
    expect(term.output).toContain('\x1b[<u\x1b[0m');
  });

  it('reads a lone ESC as Escape after a short pause, but not the start of a sequence', async () => {
    const { app, term, done } = start();
    term.type(' ');
    expect(app.playing).toBe(false); // no player: nothing to play
    term.type('\x1b');
    term.type('[B');
    expect(app.pattern.row).toBe(1);
    term.type('\x1b');
    term.advance(ESCAPE_MS);
    term.type('\x11');
    await done;
  });

  it('redraws everything after a resize, and fits the new size', async () => {
    const { term, done } = start();
    term.advance(FRAME_MS);
    term.output = '';
    term.resized(40, 10);
    term.advance(FRAME_MS);
    expect(term.output).toContain('needs at least');
    term.output = '';
    term.resized(92, 34);
    term.advance(FRAME_MS);
    expect(term.output).toContain('1 Pattern');
    term.type('\x11');
    await done;
  });
});

describe('trkr [song.json]', () => {
  function deps(term: FakeTerminal, open?: (options: PlayerOptions) => Promise<Player>) {
    const calls: string[] = [];
    const player = {
      output: 'fake',
      play: () => calls.push('play'),
      stop: () => calls.push('stop'),
      edit: () => calls.push('edit'),
      preview: () => calls.push('preview'),
      close: async () => void calls.push('close'),
    } as unknown as Player;
    const d: Deps = {
      loadConfig: async () => structuredClone(DEFAULT_CONFIG),
      terminal: () => term,
      interrupted: () => new Promise(() => {}),
      openPlayer: async (_song, options) => (open ? open(options) : player),
    };
    return { deps: d, calls };
  }
  const io = () => {
    const err: string[] = [];
    return { io: { out: () => {}, err: (t: string) => void err.push(t) }, err };
  };

  it('opens a song, edits it, saves it and quits', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'trkr-'));
    const path = join(dir, 'demo.json');
    await writeFile(path, serializeSong(createDemoSong()));
    const term = new FakeTerminal();
    const { deps: d, calls } = deps(term);
    const run = main([path], io().io, d);
    await waitFor(() => term.output.includes('1 Pattern'));
    expect(term.output).toContain('demo.json');
    term.type('\x1b[H\x1b[3~ \x13'); // clear row 0 of track 1, play, save
    await waitFor(() => readFile(path, 'utf8').then((t) => parseSong(t).patterns[0]!.rows[0]![0]!.note === null, () => false));
    await tick();
    term.type('\x11');
    expect(await run).toBe(0);
    expect(calls).toEqual(['edit', 'play', 'close']);
    expect(parseSong(await readFile(path, 'utf8')).patterns[0]!.rows[0]![0]!.note).toBeNull();
  });

  it('starts a new song when the file does not exist yet, and creates it on save', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'trkr-'));
    const path = join(dir, 'new.json');
    const term = new FakeTerminal();
    const run = main([path], io().io, deps(term).deps);
    await waitFor(() => term.output.includes('1 Pattern'));
    term.type('z\x13');
    await waitFor(() => readFile(path, 'utf8').then((t) => parseSong(t).patterns[0]!.rows[0]![0]!.note === 60, () => false));
    await tick();
    term.type('\x11');
    expect(await run).toBe(0);
    const song = parseSong(await readFile(path, 'utf8'));
    expect(song.patterns[0]!.rows[0]![0]).toMatchObject({ note: 60, inst: 1 });
    expect(song.instruments[1]?.name).toBeTruthy();
  });

  it('opens without audio when there is no output, and says so', async () => {
    const term = new FakeTerminal();
    const { deps: d } = deps(term, async () => {
      throw new AudioOutputError('No audio output found.');
    });
    const run = main([], io().io, d);
    await waitFor(() => term.output.includes('1 Pattern'));
    expect(term.output).toContain('No audio: No audio output found.');
    term.type('\x11');
    expect(await run).toBe(0);
  });

  it('refuses a song file it cannot read', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'trkr-'));
    const path = join(dir, 'bad.json');
    await writeFile(path, '{"nope":');
    const term = new FakeTerminal();
    const { io: o, err } = io();
    expect(await main([path], o, deps(term).deps)).toBe(1);
    expect(err[0]).toContain('bad.json');
    expect(term.output).toBe('');
  });
});
