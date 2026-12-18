import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { homedir } from 'node:os';
import { parseArgs } from 'node:util';
import pkg from '../package.json';
import { AudioOutputError, Player } from './audio/player';
import { listOutputDevices, loadWebAudio } from './audio/out-webaudio';
import { exportSong } from './audio/export';
import { BACKENDS, ConfigError, configPath, loadConfig, saveConfig, type AudioConfig, type Backend, type Config } from './config';
import { parseSong, SongFormatError } from './core/serialize';
import type { Song } from './core/song';
import type { EngineStatus } from './audio/protocol';
import { createStarterSong } from './core/demo';
import { App } from './tui/app';
import { processTerminal, runApp, type Terminal } from './tui/terminal';

export const DEFAULT_SAMPLE_RATE = 44100;

export interface Io {
  out(text: string): void;
  err(text: string): void;
  /** Rewrites the current line on a terminal; does nothing elsewhere. */
  progress?(text: string): void;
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
}

const defaultDeps: Deps = {
  loadConfig,
  terminal: () => (process.stdin.isTTY && process.stdout.isTTY ? processTerminal() : null),
  openPlayer: (song, options) => Player.open(song, options),
  interrupted: () => new Promise((resolve) => process.once('SIGINT', () => resolve())),
};

const USAGE = `Usage:
  trkr [song.json] [--backend <name>] [--device <name>]
                                      open the tracker; a new file is created on save
  trkr play <song.json> [options]     play a song live
      --once              stop at the end instead of looping
      --seconds <n>       stop after n seconds
      --backend <name>    ${BACKENDS.join(', ')}
      --device <name>     output device name or id ('none' for no sound card)
      --stress            keep the main thread busy, to test for dropouts
  trkr render <song.json> <out.wav>   render a song to a WAV file
  trkr devices                        list audio output devices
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
        return await render(rest, io);
      case 'play':
        return await play(rest, io, deps);
      case 'devices':
        return await devices(io);
      default:
        return await tracker(argv, io, deps);
    }
  } catch (err) {
    if (err instanceof SongFormatError || err instanceof ConfigError || err instanceof UsageError || err instanceof AudioOutputError) {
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

async function render(args: string[], io: Io): Promise<number> {
  const [input, output, ...extra] = args;
  if (!input || !output || extra.length > 0) throw new UsageError('render needs a song and an output file');
  const song = await readSong(input);
  const { frames } = await exportSong(song, output, { sampleRate: DEFAULT_SAMPLE_RATE, bits: 16, stems: false }, { write: writeFile, pause: async () => {} });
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
  const song = await readSong(options.path);
  const config = await deps.loadConfig();
  const audio = {
    ...config.audio,
    ...(options.backend && { backend: options.backend }),
    ...(options.device && { device: options.device }),
  };

  let error: string | null = null;
  let status: EngineStatus | null = null;
  let heardPlaying = false;
  const player = await deps.openPlayer(song, {
    audio,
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

async function tracker(argv: string[], io: Io, deps: Deps): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { backend: { type: 'string' }, device: { type: 'string' } },
    });
  } catch (err) {
    throw new UsageError((err as Error).message);
  }
  const { values, positionals } = parsed;
  if (positionals.length > 1) throw new UsageError('Give at most one song file.');
  const backend = parseBackend(values.backend);
  const term = deps.terminal();
  if (!term) {
    io.err('The tracker needs an interactive terminal. Use trkr play or trkr render for scripts.');
    return 1;
  }

  const path = positionals[0] ?? null;
  let song: Song;
  try {
    song = path ? await readSong(path) : createStarterSong();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    song = createStarterSong(); // a new song, saved to `path` on Ctrl+S
  }

  const config = await deps.loadConfig();
  // Command-line audio options apply to this run only; they aren't saved.
  const audio = { ...config.audio, ...(backend && { backend }), ...(values.device && { device: values.device }) };
  let app: App | null = null;
  let player: Player | null = null;
  let audioError: string | undefined;
  const open = (settings: AudioConfig) =>
    deps.openPlayer(app?.song ?? song, {
      audio: settings,
      onStatus: (s) => app?.onStatus(s),
      onError: (message) => app?.showMessage(`Audio stopped: ${message}`, true),
    });
  try {
    player = await open(audio);
  } catch (err) {
    if (!(err instanceof AudioOutputError)) throw err;
    audioError = err.message;
  }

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
    trueColour: /truecolor|24bit/i.test(process.env.COLORTERM ?? ''),
  });
  if (audioError) app.showMessage(`No audio: ${audioError}`, true);
  try {
    await runApp(app, term, { tick: () => app?.tick() });
  } finally {
    await player?.close();
  }
  return 0;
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
    await rename(temp, path);
  } catch (err) {
    await rm(temp, { force: true });
    throw err;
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
