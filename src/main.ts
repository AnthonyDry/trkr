import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import pkg from '../package.json';
import { AudioOutputError, Player } from './audio/player';
import { listOutputDevices, loadWebAudio } from './audio/out-webaudio';
import { encodeWav } from './audio/wav';
import { BACKENDS, ConfigError, loadConfig, type Backend, type Config } from './config';
import { parseSong, SongFormatError } from './core/serialize';
import type { Song } from './core/song';
import { renderSong } from './engine/engine';
import type { EngineStatus } from './audio/protocol';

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
  openPlayer: typeof Player.open;
  /** Resolves when the user asks to stop (Ctrl+C). */
  interrupted: () => Promise<void>;
}

const defaultDeps: Deps = {
  loadConfig,
  openPlayer: (song, options) => Player.open(song, options),
  interrupted: () => new Promise((resolve) => process.once('SIGINT', () => resolve())),
};

const USAGE = `Usage:
  trkr [song.json]                    open the tracker (not built yet)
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
        io.err('The tracker screens are not built yet. For now, use trkr play or trkr render.');
        io.err(USAGE);
        return 1;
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
  const samples = renderSong(song, DEFAULT_SAMPLE_RATE);
  await writeFile(output, encodeWav(samples, 2, DEFAULT_SAMPLE_RATE));
  const frames = samples.length / 2;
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
  const backend = values.backend ?? null;
  if (backend !== null && !BACKENDS.includes(backend as Backend)) {
    throw new UsageError(`--backend must be one of ${BACKENDS.join(', ')}`);
  }
  return {
    path: positionals[0]!,
    once: values.once,
    seconds,
    stress: values.stress,
    backend: backend as Backend | null,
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
