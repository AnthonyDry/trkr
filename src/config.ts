// Settings from ~/.config/trkr/config.json (or %APPDATA%\trkr\config.json).
// A missing file means the defaults; missing fields are filled in.

import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const BACKENDS = ['auto', 'webaudio', 'sox', 'aplay', 'none'] as const;
export type Backend = (typeof BACKENDS)[number];

export interface AudioConfig {
  /** auto tries webaudio, then sox, then aplay. none plays silently, paced by the clock. */
  backend: Backend;
  /** An output device id or name; null = the system default; 'none' = webaudio with no sound card. */
  device: string | null;
  sampleRate: number;
  /** Audio rendered ahead of the sound card. Bigger is safer, smaller responds faster. */
  bufferFrames: number;
}

export interface Config {
  audio: AudioConfig;
}

export const DEFAULT_CONFIG: Config = {
  audio: { backend: 'auto', device: null, sampleRate: 44100, bufferFrames: 2048 },
};

export class ConfigError extends Error {
  override name = 'ConfigError';
}

export function configPath(env = process.env, platform = process.platform, home = homedir()): string {
  if (platform === 'win32') return join(env.APPDATA ?? join(home, 'AppData', 'Roaming'), 'trkr', 'config.json');
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'trkr', 'config.json');
}

export async function loadConfig(path = configPath()): Promise<Config> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return structuredClone(DEFAULT_CONFIG);
    throw err;
  }
  return parseConfig(text, path);
}

export function parseConfig(text: string, path = 'config'): Config {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new ConfigError(`${path}: not valid JSON: ${(err as Error).message}`);
  }
  const fail = (message: string): never => {
    throw new ConfigError(`${path}: ${message}`);
  };
  if (!isObject(raw)) fail('must hold a JSON object');
  const audioRaw = (raw as Record<string, unknown>).audio ?? {};
  if (!isObject(audioRaw)) fail('audio must be an object');
  const audio = { ...DEFAULT_CONFIG.audio, ...(audioRaw as Partial<AudioConfig>) };

  if (!BACKENDS.includes(audio.backend)) fail(`audio.backend must be one of ${BACKENDS.join(', ')}`);
  if (audio.device !== null && typeof audio.device !== 'string') fail('audio.device must be a string or null');
  if (!Number.isInteger(audio.sampleRate) || audio.sampleRate < 8000 || audio.sampleRate > 192000) {
    fail('audio.sampleRate must be a whole number from 8000 to 192000');
  }
  if (!Number.isInteger(audio.bufferFrames) || audio.bufferFrames < 128 || audio.bufferFrames > 16384) {
    fail('audio.bufferFrames must be a whole number from 128 to 16384');
  }
  return { audio };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
