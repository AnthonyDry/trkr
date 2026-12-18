// Settings from ~/.config/trkr/config.json (or %APPDATA%\trkr\config.json).
// A missing file means the defaults; missing fields are filled in.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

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

export const THEMES = ['night', 'dusk', 'paper', '256'] as const;
export type Theme = (typeof THEMES)[number];
export const COLOUR_MODES = ['auto', 'truecolor', '256'] as const;
export type ColourSetting = (typeof COLOUR_MODES)[number];
export const LAYOUTS = ['qwerty', 'swedish', 'azerty', 'dvorak'] as const;
export type Layout = (typeof LAYOUTS)[number];
export const EXPORT_RATES = [44100, 48000] as const;
export const AUTOSAVE_MINUTES = [0, 1, 2, 5, 10] as const;

export interface DisplayConfig {
  theme: Theme;
  /** The pattern view follows the playhead. */
  follow: boolean;
  /** auto: 24-bit colour where the terminal says it has it, else 256 colours. */
  colours: ColourSetting;
}

export interface KeyboardConfig {
  layout: Layout;
  /** Play each note as it is typed into a pattern, while stopped. */
  preview: boolean;
  /** Rows the cursor moves after each note, 0–16. */
  editStep: number;
}

export interface FilesConfig {
  /** Where new songs and exports go; may start with ~. */
  songs: string;
  exportRate: (typeof EXPORT_RATES)[number];
  exportBits: 16 | 24;
  /** Export one file per track as well as the mix. */
  stems: boolean;
  /** 0 = off. */
  autosaveMinutes: (typeof AUTOSAVE_MINUTES)[number];
}

export interface Config {
  audio: AudioConfig;
  display: DisplayConfig;
  keyboard: KeyboardConfig;
  files: FilesConfig;
}

export const DEFAULT_CONFIG: Config = {
  audio: { backend: 'auto', device: null, sampleRate: 44100, bufferFrames: 2048 },
  display: { theme: 'night', follow: true, colours: 'auto' },
  keyboard: { layout: 'qwerty', preview: true, editStep: 1 },
  files: { songs: '~/Music/trkr', exportRate: 44100, exportBits: 16, stems: false, autosaveMinutes: 2 },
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
  const section = <T extends object>(name: keyof Config): T => {
    const value = (raw as Record<string, unknown>)[name] ?? {};
    if (!isObject(value)) fail(`${name} must be an object`);
    return { ...DEFAULT_CONFIG[name], ...(value as Partial<T>) } as T;
  };
  const whole = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
  const oneOf = (v: unknown, options: readonly unknown[], name: string) => {
    if (!options.includes(v)) fail(`${name} must be one of ${options.join(', ')}`);
  };
  const flag = (v: unknown, name: string) => {
    if (typeof v !== 'boolean') fail(`${name} must be true or false`);
  };

  const audio = section<AudioConfig>('audio');
  oneOf(audio.backend, BACKENDS, 'audio.backend');
  if (audio.device !== null && typeof audio.device !== 'string') fail('audio.device must be a string or null');
  if (!whole(audio.sampleRate, 8000, 192000)) fail('audio.sampleRate must be a whole number from 8000 to 192000');
  if (!whole(audio.bufferFrames, 128, 16384)) fail('audio.bufferFrames must be a whole number from 128 to 16384');

  const display = section<DisplayConfig>('display');
  oneOf(display.theme, THEMES, 'display.theme');
  flag(display.follow, 'display.follow');
  oneOf(display.colours, COLOUR_MODES, 'display.colours');

  const keyboard = section<KeyboardConfig>('keyboard');
  oneOf(keyboard.layout, LAYOUTS, 'keyboard.layout');
  flag(keyboard.preview, 'keyboard.preview');
  if (!whole(keyboard.editStep, 0, 16)) fail('keyboard.editStep must be a whole number from 0 to 16');

  const files = section<FilesConfig>('files');
  if (typeof files.songs !== 'string' || files.songs.trim() === '') fail('files.songs must be a folder path');
  oneOf(files.exportRate, EXPORT_RATES, 'files.exportRate');
  oneOf(files.exportBits, [16, 24], 'files.exportBits');
  flag(files.stems, 'files.stems');
  oneOf(files.autosaveMinutes, AUTOSAVE_MINUTES, 'files.autosaveMinutes');

  return { audio, display, keyboard, files };
}

/** Writes the config file, creating its folder if needed. */
export async function saveConfig(config: Config, path = configPath()): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(config, null, 2)}\n`);
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
