import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Player, PlayerOptions } from '../src/audio/player';
import { AudioOutputError } from '../src/audio/player';
import { DEFAULT_CONFIG, type Config } from '../src/config';
import { createDemoSong, createStarterSong } from '../src/core/demo';
import { parseSong, serializeSong } from '../src/core/serialize';
import type { Song } from '../src/core/song';
import { main, type Deps } from '../src/main';
import { App } from '../src/tui/app';
import { Splash } from '../src/tui/splash';
import { ESCAPE_MS, FRAME_MS, openSession, runApp, type Terminal } from '../src/tui/terminal';
import { applyTheme } from '../src/tui/theme';

/** A terminal and a clock under the test's control. */
class FakeTerminal implements Terminal {
  columns = 92;
  rows = 34;
  output = '';
  /** Every write, in order, to replay the screen as it was after each. */
  writes: string[] = [];
  raw = false;
  private data: ((d: string) => void) | null = null;
  private resize: (() => void) | null = null;
  timers: { fn: () => void; ms: number; due: number }[] = [];
  now = 0;

  write(data: string) {
    this.output += data;
    this.writes.push(data);
  }
  /** The text on screen after each write, as a terminal would show it. */
  screens(): string[] {
    const grid = Array.from({ length: this.rows }, () => new Array<string>(this.columns).fill(' '));
    let x = 0;
    let y = 0;
    return this.writes.map((data) => {
      // eslint-disable-next-line no-control-regex -- matching terminal escape codes
      for (const m of data.matchAll(/\x1b\[(\d+);(\d+)H|\x1b\[2J|\x1b\[[0-9;?<>]*[a-zA-Z]|([\s\S])/gu)) {
        if (m[1]) {
          y = Number(m[1]) - 1;
          x = Number(m[2]) - 1;
        } else if (m[0] === '\x1b[2J') {
          grid.forEach((row) => row.fill(' '));
        } else if (m[3] !== undefined && grid[y]) {
          grid[y]![x++] = m[3];
        }
      }
      return grid.map((row) => row.join('')).join('\n');
    });
  }
  /** The text on screen now. */
  get screen(): string {
    return this.screens().at(-1) ?? '';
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

// Gives up before Vitest's 5 s test timeout, so a failure says what was
// on screen (the status bar shows "Could not save: ..." and the like)
// instead of only "Test timed out".
async function waitFor(condition: () => boolean | Promise<boolean>, term?: FakeTerminal, ms = 4000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await condition())) {
    if (Date.now() > end) throw new Error(`timed out waiting${term ? `; status bar: ${term.screen.trimEnd().split('\n').at(-1)?.trim()}` : ''}`);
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
    expect(term.output).toContain('Make the window bigger');
    term.output = '';
    term.resized(92, 34);
    term.advance(FRAME_MS);
    expect(term.output).toContain('1 Pattern');
    term.type('\x11');
    await done;
  });
});

describe('trkr [song.trkr]', () => {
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
    await waitFor(() => readFile(path, 'utf8').then((t) => parseSong(t).patterns[0]!.rows[0]![0]!.note === null, () => false), term);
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
    await waitFor(() => readFile(path, 'utf8').then((t) => parseSong(t).patterns[0]!.rows[0]![0]!.note === 60, () => false), term);
    await tick();
    term.type('\x11');
    expect(await run).toBe(0);
    const song = parseSong(await readFile(path, 'utf8'));
    expect(song.patterns[0]!.rows[0]![0]).toMatchObject({ note: 60, inst: 1 });
    expect(song.instruments[1]?.name).toBeTruthy();
  });

  it('opens an example as a new song, so saving asks where to put it', async () => {
    const root = join(import.meta.dirname, '..');
    const term = new FakeTerminal();
    let opened: Song | null = null;
    const { deps: d } = deps(term);
    const run = main(['example', '808-nights'], io().io, {
      ...d,
      root,
      openPlayer: async (song, options) => ((opened = song), d.openPlayer(song, options)),
    });
    await waitFor(() => term.output.includes('1 Pattern'));
    expect(opened).toEqual(parseSong(await readFile(join(root, 'examples', '808-nights.trkr'), 'utf8')));
    term.type('\x13'); // Ctrl+S
    await waitFor(() => term.screen.includes('Save as'));
    expect(term.screen).toContain('808 nights.trkr');
    // Esc on its own: a key right after it would read as Alt+key.
    term.type('\x1b');
    await waitFor(() => !term.screen.includes('Save as'));
    term.type('\x11');
    expect(await run).toBe(0);
  });

  it('opens an example given by name alone, as play and render do', async () => {
    // Bug: `trkr chip-quest` opened an empty new song headed for a file
    // called chip-quest. There is no such file in the test's working folder.
    const root = join(import.meta.dirname, '..');
    const term = new FakeTerminal();
    let opened: Song | null = null;
    const { deps: d } = deps(term);
    const run = main(['chip-quest'], io().io, {
      ...d,
      root,
      openPlayer: async (song, options) => ((opened = song), d.openPlayer(song, options)),
    });
    await waitFor(() => term.output.includes('1 Pattern'));
    expect(opened).toEqual(parseSong(await readFile(join(root, 'examples', 'chip-quest.trkr'), 'utf8')));
    // A new song, as with `trkr example`: Ctrl+S asks for a name.
    term.type('\x13');
    await waitFor(() => term.screen.includes('Save as'));
    term.type('\x1b');
    await waitFor(() => !term.screen.includes('Save as'));
    term.type('\x11');
    expect(await run).toBe(0);
  });

  it('opens a real file over an example of the same name', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'trkr-'));
    const cwd = process.cwd();
    await writeFile(join(dir, 'chip-quest'), serializeSong(createDemoSong()));
    process.chdir(dir);
    try {
      const term = new FakeTerminal();
      let opened: Song | null = null;
      const { deps: d } = deps(term);
      const run = main(['chip-quest'], io().io, {
        ...d,
        openPlayer: async (song, options) => ((opened = song), d.openPlayer(song, options)),
      });
      await waitFor(() => term.output.includes('1 Pattern'));
      expect(opened).toEqual(createDemoSong());
      term.type('\x11');
      expect(await run).toBe(0);
    } finally {
      process.chdir(cwd);
    }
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
    // The splash was up while the song was read; the terminal is given back before the error.
    expect(term.raw).toBe(false);
    expect(term.output.endsWith(LEAVE)).toBe(true);
  });
});

const ENTER = '\x1b[?1049h';
const LEAVE = '\x1b[0m\x1b[?25h\x1b[?1049l';

/** A promise to settle from the test. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

describe('openSession', () => {
  it('draws the splash, then hands over to the app on the same alternate screen', async () => {
    const term = new FakeTerminal();
    const splash = new Splash('9.9.9', 'truecolor');
    const session = openSession(term, splash, { setTimer: term.setTimer });
    expect(term.raw).toBe(true);
    expect(term.screen).toContain('reading song…');
    splash.update({ step: 'ready' });
    session.redraw();
    expect(term.screen).toContain('ready');
    const before = term.writes.length;

    const app = new App({ song: createStarterSong(), path: null, player: null, writeFile: async () => {} });
    session.show(app);
    const handover = term.writes.slice(before).join('');
    expect(term.screen).toContain('1 Pattern');
    expect(term.screen).not.toContain('6-track keyboard tracker');
    // No clear and no second trip to the alternate screen: only changed cells are drawn.
    expect(handover).not.toContain('\x1b[2J');
    expect(handover).not.toContain('\x1b[?1049');

    term.type('\x11');
    await session.quit;
    session.close();
    session.close(); // twice is harmless
    expect(term.output.split(ENTER)).toHaveLength(2);
    expect(term.output.split(LEAVE)).toHaveLength(2);
    expect(term.output.endsWith(LEAVE)).toBe(true);
    expect(term.raw).toBe(false);
    expect(term.timers).toEqual([]);
  });

  it('keeps the kitty keyboard protocol it found during the splash for the app', async () => {
    const term = new FakeTerminal();
    const session = openSession(term, new Splash('1', 'truecolor'), { setTimer: term.setTimer });
    term.type('\x1b[?0u\x1b[?62c');
    expect(term.output).toContain('\x1b[>1u');
    const app = new App({ song: createStarterSong(), path: null, player: null, writeFile: async () => {} });
    session.show(app);
    expect(app.kitty).toBe(true);
    term.type('\x1b[113;5u');
    await session.quit;
    session.close();
    expect(term.output).toContain('\x1b[<u\x1b[0m');
  });

  it('resolves quit when the splash is left with q or Ctrl+C', async () => {
    for (const keys of ['q', '\x03']) {
      const term = new FakeTerminal();
      const session = openSession(term, new Splash('1', 'truecolor'), { setTimer: term.setTimer });
      term.type(keys);
      await session.quit;
      session.close();
      expect(term.raw).toBe(false);
    }
  });

  it('draws everything again when the splash changes colour mode', () => {
    const term = new FakeTerminal();
    const splash = new Splash('1', 'truecolor');
    const session = openSession(term, splash, { setTimer: term.setTimer });
    term.output = '';
    splash.colourMode = '256';
    session.redraw();
    expect(term.output).toContain('38;5;');
    expect(term.output).toContain('6-track keyboard tracker');
    session.close();
  });
});

describe('trkr startup', () => {
  // The splash picks 24-bit colour from COLORTERM. CI runners don't set it,
  // so set it here or these tests depend on the terminal that runs them.
  beforeEach(() => vi.stubEnv('COLORTERM', 'truecolor'));
  afterEach(() => {
    vi.unstubAllEnvs();
    applyTheme('night');
  });

  /** Deps whose config and audio wait for the test. */
  function startup(term: FakeTerminal, splashMs?: number) {
    const config = deferred<Config>();
    const audio = deferred<Player>();
    const calls: string[] = [];
    const player = { output: 'fake', close: async () => void calls.push('close'), stop: () => {} } as unknown as Player;
    const deps: Deps = {
      loadConfig: () => {
        calls.push('config');
        return config.promise;
      },
      terminal: () => term,
      interrupted: () => new Promise(() => {}),
      openPlayer: async (_song, options) => {
        calls.push(`open ${options.audio.backend}`);
        return audio.promise;
      },
      splashMs,
    };
    return { deps, config, audio, player, calls };
  }
  const silent = { out: () => {}, err: () => {} };
  const paperBg = '48;2;246;244;238';
  const nightBg = '48;2;15;17;23';

  it('shows each step in order, in the configured theme once known, then the app takes over', async () => {
    const term = new FakeTerminal();
    const s = startup(term);
    const run = main(['--backend', 'none'], silent, s.deps);
    expect(term.screen).toContain('reading song…'); // up before anything is read
    expect(term.output).toContain(nightBg);
    await waitFor(() => term.screen.includes('loading config…'));
    expect(term.output).not.toContain(paperBg);

    s.config.resolve({ ...structuredClone(DEFAULT_CONFIG), display: { ...DEFAULT_CONFIG.display, theme: 'paper' } });
    await waitFor(() => term.screen.includes('starting audio (none)…'));
    const audioFrame = term.writes.findIndex((w) => w.includes(paperBg));
    const firstAudioScreen = term.screens().findIndex((t) => t.includes('starting audio'));
    expect(audioFrame).toBeGreaterThanOrEqual(0);
    expect(audioFrame).toBeLessThanOrEqual(firstAudioScreen); // never the wrong colours with the new step

    s.audio.resolve(s.player);
    await waitFor(() => term.screen.includes('1 Pattern'));
    const screens = term.screens();
    const first = (text: string) => screens.findIndex((t) => t.includes(text));
    const order = ['reading song…', 'loading config…', 'starting audio (none)…', 'ready', '1 Pattern'].map(first);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(term.output.split(ENTER)).toHaveLength(2);

    term.type('\x11');
    expect(await run).toBe(0);
    expect(s.calls).toEqual(['config', 'open none', 'close']);
    expect(term.raw).toBe(false);
    expect(term.output.endsWith(LEAVE)).toBe(true);
  });

  it('starts the app without audio when audio fails, after saying so on the splash', async () => {
    const term = new FakeTerminal();
    const s = startup(term);
    const run = main([], silent, s.deps);
    s.config.resolve(structuredClone(DEFAULT_CONFIG));
    await waitFor(() => term.screen.includes('starting audio (auto)…'));
    s.audio.reject(new AudioOutputError('Could not open an audio output.\n  sox: not found'));
    await waitFor(() => term.screen.includes('1 Pattern'));
    expect(term.screens().some((t) => t.includes('no audio: Could not open an audio output.'))).toBe(true);
    expect(term.screen).toContain('No audio: Could not open an audio output.');
    term.type('\x11');
    expect(await run).toBe(0);
  });

  it('gives the terminal back at once when q is pressed while audio starts, and closes the audio once it opens', async () => {
    const term = new FakeTerminal();
    const s = startup(term);
    const run = main([], silent, s.deps);
    s.config.resolve(structuredClone(DEFAULT_CONFIG));
    await waitFor(() => term.screen.includes('starting audio'));
    term.type('q');
    await waitFor(() => !term.raw);
    expect(term.output.endsWith(LEAVE)).toBe(true);
    expect(term.output).not.toContain('1 Pattern');
    s.audio.resolve(s.player);
    expect(await run).toBe(0);
    expect(s.calls).toEqual(['config', 'open auto', 'close']);
  });

  it('exits on Ctrl+C before the config has loaded, without opening audio', async () => {
    const term = new FakeTerminal();
    const s = startup(term);
    const run = main([], silent, s.deps);
    await waitFor(() => term.screen.includes('loading config…'));
    term.type('\x03');
    expect(await run).toBe(0);
    expect(term.raw).toBe(false);
    expect(term.output.endsWith(LEAVE)).toBe(true);
    expect(s.calls).toEqual(['config']);
  });

  it('keeps the splash up for the minimum time, no longer, and q still works then', async () => {
    const term = new FakeTerminal();
    const s = startup(term, 150);
    s.config.resolve(structuredClone(DEFAULT_CONFIG));
    s.audio.resolve(s.player);
    const started = performance.now();
    const run = main([], silent, s.deps);
    await waitFor(() => term.screen.includes('ready'));
    expect(term.screen).not.toContain('1 Pattern');
    await waitFor(() => term.screen.includes('1 Pattern'));
    expect(performance.now() - started).toBeGreaterThanOrEqual(140);
    term.type('\x11');
    expect(await run).toBe(0);

    const term2 = new FakeTerminal();
    const s2 = startup(term2, 10_000);
    s2.config.resolve(structuredClone(DEFAULT_CONFIG));
    s2.audio.resolve(s2.player);
    const run2 = main([], silent, s2.deps);
    await waitFor(() => term2.screen.includes('ready'));
    term2.type('q');
    expect(await run2).toBe(0);
    expect(term2.output).not.toContain('1 Pattern');
    expect(s2.calls).toEqual(['config', 'open auto', 'close']);
  });
});
