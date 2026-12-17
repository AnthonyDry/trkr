import { readFile, writeFile } from 'node:fs/promises';
import pkg from '../package.json';
import { encodeWav } from './audio/wav';
import { parseSong, SongFormatError } from './core/serialize';
import { renderSong } from './engine/engine';

export const DEFAULT_SAMPLE_RATE = 44100;

export interface Io {
  out(text: string): void;
  err(text: string): void;
}

const consoleIo: Io = {
  out: (text) => process.stdout.write(`${text}\n`),
  err: (text) => process.stderr.write(`${text}\n`),
};

const USAGE = `Usage:
  trkr [song.json]                open the tracker (not built yet)
  trkr render <song.json> <out.wav>  render a song to a WAV file
  trkr --version`;

/** Runs the CLI and returns the exit code. */
export async function main(argv: string[], io: Io = consoleIo): Promise<number> {
  const [command, ...rest] = argv;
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
      return render(rest, io);
    default:
      io.err('The tracker screens are not built yet. For now, use trkr render.');
      io.err(USAGE);
      return 1;
  }
}

async function render(args: string[], io: Io): Promise<number> {
  const [input, output, ...extra] = args;
  if (!input || !output || extra.length > 0) {
    io.err(USAGE);
    return 1;
  }
  try {
    const song = parseSong(await readFile(input, 'utf8'));
    const samples = renderSong(song, DEFAULT_SAMPLE_RATE);
    await writeFile(output, encodeWav(samples, 2, DEFAULT_SAMPLE_RATE));
    const frames = samples.length / 2;
    io.out(`Wrote ${output}: ${frames} frames, ${formatDuration(frames / DEFAULT_SAMPLE_RATE)} at ${DEFAULT_SAMPLE_RATE} Hz`);
    return 0;
  } catch (err) {
    if (err instanceof SongFormatError) {
      io.err(`${input}: ${err.message}`);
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

export function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = (seconds - m * 60).toFixed(3).padStart(6, '0');
  return `${m}:${s}`;
}
