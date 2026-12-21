import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { dirname } from 'node:path';
import { homedir } from 'node:os';
import { parseArgs } from 'node:util';
import pkg from '../package.json';
import { AudioOutputError, Player } from './audio/player';
import { listOutputDevices, loadWebAudio } from './audio/out-webaudio';
import { exportSong } from './audio/export';
import { BACKENDS, ConfigError, DEFAULT_CONFIG, configPath, loadConfig, saveConfig, type AudioConfig, type Backend, type Config } from './config';
import { parseSong, SongFormatError } from './core/serialize';
import type { Song } from './core/song';
import type { EngineStatus } from './audio/protocol';
import { createStarterSong } from './core/demo';
import { App } from './tui/app';
import { Splash, type SplashState } from './tui/splash';
import { openSession, processTerminal, type Terminal } from './tui/terminal';
import { applyTheme, colourModeFor } from './tui/theme';
import { EXAMPLE_SONGS, examplePath, findExample, findGuide, GUIDES, guidePath, packageRoot } from './resources';
import { PLUGIN_USAGE, pluginCommand, type PluginDeps } from './plugins/cli';
import { PluginError } from './plugins/manifest';
import { loadPlugins, pluginAudioEntries, pluginGuides, type InstalledGuide } from './plugins/loader';
import { missingPluginsMessage, shortPluginName } from './plugins/install';
import { loadPluginAudio, type PluginAudioEntry } from './audio/plugin-audio';
import { requiredPlugins } from './core/song';
import { pluginsDir } from './plugins/paths';
import type { PluginRegistry } from './plugins/registry';

export const DEFAULT_SAMPLE_RATE = 44100;

export interface Io {
  out(text: string): void;
  err(text: string): void;
  /** Rewrites the current line on a terminal; does nothing elsewhere. */
  progress?(text: string): void;
}

/**
 * A reader that stops early (`trkr examples | head -1`) closes the pipe,
 * and the next write fails with EPIPE. Stop quietly, as other command-line
 * tools do, instead of crashing with a stack trace.
 */
export function exitOnClosedPipe(
  stream: { on(event: 'error', listener: (err: NodeJS.ErrnoException) => void): unknown },
  exit: (code: number) => void = (code) => process.exit(code),
): void {
  stream.on('error', (err) => {
    if (err.code !== 'EPIPE') throw err;
    exit(0);
  });
}

const consoleIo: Io = {
  out: (text) => process.stdout.write(`${text}\n`),
  err: (text) => process.stderr.write(`${text}\n`),
  progress: process.stdout.isTTY ? (text) => process.stdout.write(`\r\x1b[K${text}`) : undefined,
};

export interface Deps {
  loadConfig: () => Promise<Config>;
  /** The terminal to run the tracker on, or null if there is none. */
  terminal: () => Terminal | null;
  openPlayer: typeof Player.open;
  /** Resolves when the user asks to stop (Ctrl+C). */
  interrupted: () => Promise<void>;
  /**
   * The shortest time the splash stays up, in ms, so it doesn't just flash.
   * Startup is never held back longer than this. Missing means 0.
   */
  splashMs?: number;
  /** Where the example songs and docs are: the package root. Missing means packageRoot(). */
  root?: string;
  /** Shows a guide in a pager; false if there is none, and the text is printed instead. Missing means print. */
  page?: (text: string) => Promise<boolean>;
  /** The plugins folder, npm and the trust prompt. Missing means the real ones. */
  plugins?: PluginDeps;
  /** Loads the installed plugins for the tracker. Missing means none, so tests never load the user's. */
  loadPlugins?: () => Promise<PluginRegistry>;
  /** The installed plugins' audio modules, for `play` and `render`. Missing means none. */
  pluginAudio?: () => Promise<PluginAudioEntry[]>;
  /** The installed plugins' guides, for `trkr docs`. Missing means none. */
  pluginGuides?: () => Promise<InstalledGuide[]>;
}

const defaultDeps: Deps = {
  loadConfig,
  terminal: () => (process.stdin.isTTY && process.stdout.isTTY ? processTerminal() : null),
  openPlayer: (song, options) => Player.open(song, options),
  interrupted: () => new Promise((resolve) => process.once('SIGINT', () => resolve())),
  splashMs: 250,
  page: pageText,
  loadPlugins: () => loadPlugins(pluginsDir()),
  pluginAudio: () => pluginAudioEntries(pluginsDir()),
  pluginGuides: () => pluginGuides(pluginsDir()),
};

const USAGE = `Usage:
  trkr [song.trkr] [--backend <name>] [--device <name>]
                                      open the tracker; a new file is created on save
  trkr play <song.trkr> [options]     play a song live
      --once              stop at the end instead of looping
      --seconds <n>       stop after n seconds
      --backend <name>    ${BACKENDS.join(', ')}
      --device <name>     output device name or id ('none' for no sound card)
      --stress            keep the main thread busy, to test for dropouts
  trkr render <song.trkr> <out.wav>   render a song to a WAV file
      the tracker, play and render also take the name of an example song
  trkr examples                       list the example songs
  trkr example <name> [--backend <name>] [--device <name>]
                                      open an example song in the tracker
  trkr docs [name]                    list the guides, or read one
  trkr devices                        list audio output devices
${PLUGIN_USAGE}
  trkr --version`;

/** Runs the CLI and returns the exit code. */
export async function main(argv: string[], io: Io = consoleIo, deps: Deps = defaultDeps): Promise<number> {
  const [command, ...rest] = argv;
  try {
    switch (command) {
      case '--version':
      case '-v':
        io.out(pkg.version);
        return 0;
      case '--help':
      case '-h':
        io.out(USAGE);
        return 0;
      case 'render':
        return await render(rest, io, deps);
      case 'play':
        return await play(rest, io, deps);
      case 'examples':
        return listExamples(rest, io);
      case 'example':
        return await example(rest, io, deps);
      case 'docs':
        return await docs(rest, io, deps);
      case 'devices':
        return await devices(io);
      case 'plugin':
      case 'plugins':
        return await pluginCommand(rest, io, deps.plugins);
      default:
        return await tracker(argv, io, deps);
    }
  } catch (err) {
    if (
      err instanceof SongFormatError ||
      err instanceof ConfigError ||
      err instanceof UsageError ||
      err instanceof AudioOutputError ||
      err instanceof PluginError
    ) {
      io.err(err.message);
      if (err instanceof UsageError) io.err(USAGE);
      return 1;
    }
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'EACCES' || code === 'EISDIR') {
      io.err((err as Error).message);
      return 1;
    }
    throw err;
  }
}

class UsageError extends Error {}

async function readSong(path: string): Promise<Song> {
  try {
    return parseSong(await readFile(path, 'utf8'));
  } catch (err) {
    if (err instanceof SongFormatError) throw new SongFormatError(`${path}: ${err.message}`);
    throw err;
  }
}

/**
 * The song file to read for `arg`: the file if there is one, else the
 * example of that name, else `arg` itself (so the error names it).
 */
export async function songPath(arg: string, deps: Deps): Promise<string> {
  const isFile = await stat(arg).then((s) => s.isFile(), () => false);
  if (isFile || !findExample(arg)) return arg;
  return examplePath(deps.root ?? packageRoot(), arg);
}

async function render(args: string[], io: Io, deps: Deps): Promise<number> {
  const [input, output, ...extra] = args;
  if (!input || !output || extra.length > 0) throw new UsageError('render needs a song and an output file');
  const song = await readSong(await songPath(input, deps));
  const plugins = await loadPluginAudio((await deps.pluginAudio?.()) ?? [], (message) => io.err(message));
  const missing = missingPluginsMessage(requiredPlugins(song), plugins.plugins);
  if (missing) io.err(missing);
  const { frames } = await exportSong(
    song,
    output,
    { sampleRate: DEFAULT_SAMPLE_RATE, bits: 16, stems: false, plugins },
    { write: writeFile, pause: async () => {} },
  );
  io.out(`Wrote ${output}: ${frames} frames, ${formatDuration(frames / DEFAULT_SAMPLE_RATE)} at ${DEFAULT_SAMPLE_RATE} Hz`);
  return 0;
}

export interface PlayOptions {
  path: string;
  once: boolean;
  seconds: number | null;
  stress: boolean;
  backend: Backend | null;
  device: string | null;
}

export function parsePlayArgs(args: string[]): PlayOptions {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        once: { type: 'boolean', default: false },
        seconds: { type: 'string' },
        stress: { type: 'boolean', default: false },
        backend: { type: 'string' },
        device: { type: 'string' },
      },
    });
  } catch (err) {
    throw new UsageError((err as Error).message);
  }
  const { values, positionals } = parsed;
  if (positionals.length !== 1) throw new UsageError('play needs exactly one song file');
  const seconds = values.seconds === undefined ? null : Number(values.seconds);
  if (seconds !== null && !(seconds > 0)) throw new UsageError('--seconds must be a number above 0');
  const backend = parseBackend(values.backend);
  return {
    path: positionals[0]!,
    once: values.once,
    seconds,
    stress: values.stress,
    backend,
    device: values.device ?? null,
  };
}

async function play(args: string[], io: Io, deps: Deps): Promise<number> {
  const options = parsePlayArgs(args);
  const song = await readSong(await songPath(options.path, deps));
  const config = await deps.loadConfig();
  const audio = {
    ...config.audio,
    ...(options.backend && { backend: options.backend }),
    ...(options.device && { device: options.device }),
  };

  let error: string | null = null;
  let status: EngineStatus | null = null;
  let heardPlaying = false;
  const pluginAudio = (await deps.pluginAudio?.()) ?? [];
  const missing = missingPluginsMessage(
    requiredPlugins(song),
    pluginAudio.map((e) => e.plugin),
  );
  if (missing) io.err(missing);
  const player = await deps.openPlayer(song, {
    audio,
    pluginAudio,
    onWarning: (message) => io.err(message),
    onStatus: (s) => {
      status = s;
      heardPlaying ||= s.playing;
    },
    onError: (message) => (error ??= message),
  });
  io.out(`Playing ${options.path} through ${player.output}. Ctrl+C stops.`);
  player.play({ order: 0, row: 0 }, !options.once);

  const started = performance.now();
  const timers: NodeJS.Timeout[] = [];
  if (options.stress) timers.push(setInterval(() => busyWait(200), 250));
  await new Promise<void>((resolve) => {
    void deps.interrupted().then(resolve);
    timers.push(
      setInterval(() => {
        const elapsed = (performance.now() - started) / 1000;
        if (status) io.progress?.(statusLine(song, status, elapsed));
        if (error) resolve();
        if (options.once && heardPlaying && status && !status.playing) resolve();
        if (options.seconds !== null && elapsed >= options.seconds) resolve();
      }, 50),
    );
  });
  timers.forEach(clearInterval);

  const elapsed = (performance.now() - started) / 1000;
  const { engine, device } = player.underruns;
  await player.close();
  io.progress?.('');
  if (error) {
    io.err(`Playback failed: ${error}`);
    return 1;
  }
  const total = engine + (device ?? 0);
  io.out(`Played ${formatDuration(elapsed)} through ${player.output}: ${total} underruns (engine ${engine}, device ${device ?? 'n/a'})`);
  return 0;
}

function parseBackend(value: string | undefined): Backend | null {
  if (value === undefined) return null;
  if (!BACKENDS.includes(value as Backend)) throw new UsageError(`--backend must be one of ${BACKENDS.join(', ')}`);
  return value as Backend;
}

function parseTrackerArgs(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      options: { backend: { type: 'string' }, device: { type: 'string' } },
    });
  } catch (err) {
    throw new UsageError((err as Error).message);
  }
}

async function tracker(argv: string[], io: Io, deps: Deps): Promise<number> {
  const { values, positionals } = parseTrackerArgs(argv);
  if (positionals.length > 1) throw new UsageError('Give at most one song file.');
  const path = positionals[0] ?? null;
  // `trkr chip-quest` means the example, as it does for play and render,
  // unless there is a file of that name. Without this it opened an empty
  // new song that would be saved to a file called chip-quest.
  const isFile = path !== null && (await stat(path).then((s) => s.isFile(), () => false));
  if (path !== null && !isFile && findExample(path)) return openExample(path, values, io, deps);
  return runTracker({ path, load: () => openSong(path), backend: values.backend, device: values.device }, io, deps);
}

function exampleNames(): string {
  return EXAMPLE_SONGS.map((e) => e.name).join(', ');
}

function listExamples(args: string[], io: Io): number {
  if (args.length > 0) throw new UsageError('examples takes no arguments; to open one: trkr example <name>');
  const width = Math.max(...EXAMPLE_SONGS.map((e) => e.name.length));
  io.out('Example songs:\n');
  for (const e of EXAMPLE_SONGS) io.out(`  ${e.name.padEnd(width)}  ${e.summary}`);
  io.out('\nOpen one with `trkr example <name>`, play it with `trkr play <name>`,');
  io.out('and read how it is made with `trkr docs <name>`.');
  return 0;
}

/** Opens an example in the tracker as a new, unsaved song: the package folder may not be writable. */
async function example(args: string[], io: Io, deps: Deps): Promise<number> {
  const { values, positionals } = parseTrackerArgs(args);
  const name = positionals[0];
  if (positionals.length !== 1 || !name) throw new UsageError(`example needs the name of one example: ${exampleNames()}`);
  if (!findExample(name)) throw new UsageError(`There is no example called ${name}. The examples are: ${exampleNames()}`);
  return openExample(name, values, io, deps);
}

function openExample(name: string, values: { backend?: string; device?: string }, io: Io, deps: Deps): Promise<number> {
  const file = examplePath(deps.root ?? packageRoot(), name);
  return runTracker({ path: null, load: () => readSong(file), backend: values.backend, device: values.device }, io, deps);
}

async function docs(args: string[], io: Io, deps: Deps): Promise<number> {
  if (args.length > 1) throw new UsageError('docs takes at most one guide name');
  const name = args[0];
  // A plugin can't replace a built-in guide, nor one an earlier plugin has.
  const fromPlugins: InstalledGuide[] = [];
  for (const g of (await deps.pluginGuides?.()) ?? []) {
    if (!findGuide(g.name) && !fromPlugins.some((p) => p.name === g.name)) fromPlugins.push(g);
  }
  if (!name) {
    const width = Math.max(...[...GUIDES, ...fromPlugins].map((g) => g.name.length));
    io.out('Guides:\n');
    for (const g of GUIDES) io.out(`  ${g.name.padEnd(width)}  ${g.title}`);
    if (fromPlugins.length) {
      io.out('\nFrom plugins:\n');
      for (const g of fromPlugins) io.out(`  ${g.name.padEnd(width)}  ${g.title} (${shortPluginName(g.plugin)})`);
    }
    io.out('\nRead one with `trkr docs <name>`. The README has every key and setting.');
    return 0;
  }
  const guide = findGuide(name);
  const plugin = guide ? undefined : fromPlugins.find((g) => g.name === name);
  if (!guide && !plugin) {
    const names = [...GUIDES, ...fromPlugins].map((g) => g.name).join(', ');
    throw new UsageError(`There is no guide called ${name}. The guides are: ${names}`);
  }
  const path = guide ? guidePath(deps.root ?? packageRoot(), guide) : plugin!.path;
  const text = await readFile(path, 'utf8').catch((err: NodeJS.ErrnoException) => {
    if (!plugin) throw err;
    throw new PluginError(`${plugin.plugin} lists the guide ${name}, but its file is missing (${err.code ?? err.message}). Try trkr plugin update.`);
  });
  if (!(await (deps.page?.(text) ?? Promise.resolve(false)))) io.out(text.trimEnd());
  return 0;
}

/**
 * Shows text in the user's pager ($PAGER, or less) when the output is a
 * terminal. Resolves false when there is no terminal or no pager, so the
 * caller prints the text instead.
 */
function pageText(text: string): Promise<boolean> {
  const pager = process.env.PAGER || (process.platform === 'win32' ? '' : 'less -FRX');
  if (!process.stdout.isTTY || !pager) return Promise.resolve(false);
  return new Promise((resolve) => {
    const child = spawn(pager, { shell: true, stdio: ['pipe', 'inherit', 'ignore'] });
    child.on('error', () => resolve(false));
    // 127: the shell found no such pager.
    child.on('close', (code) => resolve(code !== 127));
    child.stdin.on('error', () => {}); // quitting the pager early closes its input
    child.stdin.end(text);
  });
}

interface TrackerSource {
  /** Where Ctrl+S saves; null asks for a name. */
  path: string | null;
  load: () => Promise<Song>;
  backend: string | undefined;
  device: string | undefined;
}

async function runTracker(source: TrackerSource, io: Io, deps: Deps): Promise<number> {
  const backend = parseBackend(source.backend);
  const term = deps.terminal();
  if (!term) {
    io.err('The tracker needs an interactive terminal. Use trkr play or trkr render for scripts.');
    return 1;
  }

  const trueColour = /truecolor|24bit/i.test(process.env.COLORTERM ?? '');
  // The splash goes up at once, in the default theme until the config is read.
  applyTheme(DEFAULT_CONFIG.display.theme);
  const splash = new Splash(pkg.version, colourModeFor(DEFAULT_CONFIG.display, trueColour));
  let app: App | null = null;
  const session = openSession(term, splash, { tick: () => app?.tick() });
  const shownAt = performance.now();
  const step = (change: Partial<SplashState>) => {
    splash.update(change);
    session.redraw();
  };
  // Waits for `work`, or gives QUIT if the user leaves the splash first.
  const untilQuit = <T>(work: Promise<T>) => Promise.race([work, session.quit.then((): typeof QUIT => QUIT)]);

  let player: Player | null = null;
  let opening: Promise<Player> | null = null;
  try {
    const path = source.path;
    const song = await untilQuit(source.load());
    if (song === QUIT) return 0;

    step({ step: 'config' });
    const config = await untilQuit(deps.loadConfig());
    if (config === QUIT) return 0;
    applyTheme(config.display.theme);
    splash.colourMode = colourModeFor(config.display, trueColour);
    // Command-line audio options apply to this run only; they aren't saved.
    const audio = { ...config.audio, ...(backend && { backend }), ...(source.device && { device: source.device }) };

    step({ step: 'plugins' });
    const plugins = deps.loadPlugins ? await untilQuit(deps.loadPlugins()) : undefined;
    if (plugins === QUIT) return 0;
    // The main thread's own copy of the plugins' sound, for exports (Ctrl+E).
    const warnings: string[] = [];
    const pluginVoices = await loadPluginAudio(plugins?.audio ?? [], (message) => (app ? app.showMessage(message, true) : warnings.push(message)));

    step({ step: 'audio', audio: audio.device ? `${audio.backend}, ${audio.device}` : audio.backend });
    const open = (settings: AudioConfig) =>
      deps.openPlayer(app?.song ?? song, {
        audio: settings,
        pluginAudio: plugins?.audio,
        onStatus: (s) => app?.onStatus(s),
        onError: (message) => app?.showMessage(`Audio stopped: ${message}`, true),
        onWarning: (message) => app?.showMessage(message, true),
      });
    opening = open(audio);
    const opened = await untilQuit(
      opening.then(
        (p) => ({ player: p, error: undefined }),
        (err: unknown) => {
          if (!(err instanceof AudioOutputError)) throw err;
          return { player: null, error: err.message };
        },
      ),
    );
    if (opened === QUIT) return 0;
    player = opened.player;
    const audioError = opened.error;

    step({ step: 'ready', audioError: audioError?.split('\n')[0] });
    const wait = (deps.splashMs ?? 0) - (performance.now() - shownAt);
    if (wait > 0 && (await untilQuit(sleep(wait))) === QUIT) return 0;

    app = new App({
      song,
      path,
      player,
      audioError,
      writeFile: writeFileSafely,
      readFile: (p) => readFile(p),
      removeFile: (p) => rm(p, { force: true }),
      home: homedir(),
      config,
      configPath: configPath(),
      saveConfig: (c) => saveConfig(c),
      listDevices: async () => (await listOutputDevices(await loadWebAudio())).map((d) => d.label),
      reopenAudio: async (settings) => {
        await player?.close();
        player = null;
        player = await open(settings);
        return player;
      },
      trueColour,
      plugins,
      pluginVoices,
    });
    const pluginError = plugins?.errors[0] ?? warnings[0];
    if (pluginError) {
      const more = (plugins?.errors.length ?? 0) + warnings.length - 1;
      app.showMessage(`${pluginError}${more ? ` (and ${more} more; see trkr plugin list)` : ''}`, true);
    }
    app.checkPlugins();
    if (audioError) app.showMessage(`No audio: ${audioError}`, true);
    session.show(app);
    await session.quit;
  } finally {
    session.close();
    // Left during the splash while audio was still opening: close it once it opens.
    if (!player && !app && opening) player = await opening.catch(() => null);
    await player?.close();
  }
  return 0;
}

const QUIT: unique symbol = Symbol('quit');

// unref: a wait cut short by quitting must not keep the process alive.
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms).unref());

/** The song at `path`, or a new starter song when there is no path or no file there yet. */
async function openSong(path: string | null): Promise<Song> {
  if (!path) return createStarterSong();
  try {
    return await readSong(path);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    return createStarterSong(); // a new song, saved to `path` on Ctrl+S
  }
}

/**
 * Writes to a temporary file next to `path`, then renames it into place, so
 * a crash or a full disk never leaves a half-written song behind.
 */
export async function writeFileSafely(path: string, data: string | Uint8Array): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(temp, data);
    await renameRetrying(temp, path);
  } catch (err) {
    await rm(temp, { force: true });
    throw err;
  }
}

// Windows refuses to replace a file that another program has open, with
// EPERM, EACCES or EBUSY. A virus scanner, a sync client or a reader
// usually lets go within milliseconds, so try again for about a second
// before giving up, as graceful-fs does.
const RENAME_BUSY = new Set(['EPERM', 'EACCES', 'EBUSY']);
const RENAME_WAITS_MS = [10, 20, 40, 80, 100, 100, 100, 100, 100, 100, 100, 100];

export interface RenameOptions {
  rename?: (from: string, to: string) => Promise<void>;
  platform?: NodeJS.Platform;
  wait?: (ms: number) => Promise<void>;
}

/** Renames `from` to `to`, retrying for about a second while Windows says the target is busy. */
export async function renameRetrying(from: string, to: string, options: RenameOptions = {}): Promise<void> {
  const move = options.rename ?? rename;
  const wait = options.wait ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const retries = (options.platform ?? process.platform) === 'win32' ? RENAME_WAITS_MS : [];
  for (let attempt = 0; ; attempt++) {
    try {
      return await move(from, to);
    } catch (err) {
      const ms = retries[attempt];
      if (ms === undefined || !RENAME_BUSY.has((err as NodeJS.ErrnoException).code ?? '')) throw err;
      await wait(ms);
    }
  }
}

async function devices(io: Io): Promise<number> {
  const list = await listOutputDevices(await loadWebAudio());
  if (list.length === 0) io.out('No audio output devices found.');
  list.forEach((d) => io.out(`${d.label}  (${d.deviceId || 'default'})`));
  return 0;
}

export function statusLine(song: Song, status: EngineStatus, elapsedSeconds: number): string {
  const hex = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');
  const where = status.position
    ? `ORD ${hex(status.position.order)}/${hex(song.order.length)} ROW ${hex(status.position.row)}`
    : 'ORD --/-- ROW --';
  const meters = status.levels.map((l) => '▮'.repeat(Math.round(Math.min(1, l) * 4)).padEnd(4, '▯')).join(' ');
  const icon = status.playing ? '▶' : '■';
  return `${icon} ${formatDuration(elapsedSeconds)}  ${where}  ${meters}  underruns ${status.underruns}`;
}

function busyWait(ms: number): void {
  const until = performance.now() + ms;
  while (performance.now() < until) {
    // Blocks the main thread on purpose (--stress).
  }
}

export function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = (seconds - m * 60).toFixed(3).padStart(6, '0');
  return `${m}:${s}`;
}
