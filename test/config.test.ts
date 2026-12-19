import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, configPath, DEFAULT_CONFIG, loadConfig, parseConfig, saveConfig } from '../src/config';

describe('configPath', () => {
  it('uses ~/.config/trkr, or XDG_CONFIG_HOME when set', () => {
    expect(configPath({}, 'darwin', '/Users/a')).toBe(join('/Users/a', '.config', 'trkr', 'config.json'));
    expect(configPath({ XDG_CONFIG_HOME: '/x' }, 'linux', '/home/a')).toBe(join('/x', 'trkr', 'config.json'));
    expect(configPath({ XDG_CONFIG_HOME: '' }, 'linux', '/home/a')).toBe(join('/home/a', '.config', 'trkr', 'config.json'));
  });

  it('uses APPDATA on Windows', () => {
    expect(configPath({ APPDATA: 'C:\\AppData' }, 'win32', 'C:\\Users\\a')).toContain(join('C:\\AppData', 'trkr', 'config.json'));
  });
});

describe('parseConfig', () => {
  it('fills in missing fields from the defaults', () => {
    expect(parseConfig('{}')).toEqual(DEFAULT_CONFIG);
    expect(parseConfig('{"audio":{"bufferFrames":2048}}').audio).toEqual({ ...DEFAULT_CONFIG.audio, bufferFrames: 2048 });
  });

  it('reads the device and backend', () => {
    const { audio } = parseConfig('{"audio":{"device":"Speakers","backend":"sox"}}');
    expect(audio.device).toBe('Speakers');
    expect(audio.backend).toBe('sox');
  });

  it.each([
    ['bad JSON', '{', /not valid JSON/],
    ['a non-object', '[]', /JSON object/],
    ['an unknown backend', '{"audio":{"backend":"alsa"}}', /audio.backend/],
    ['a numeric device', '{"audio":{"device":3}}', /audio.device/],
    ['a tiny buffer', '{"audio":{"bufferFrames":64}}', /bufferFrames/],
    ['a fractional sample rate', '{"audio":{"sampleRate":44100.5}}', /sampleRate/],
  ])('rejects %s', (_, text, message) => {
    expect(() => parseConfig(text, 'my.json')).toThrow(ConfigError);
    expect(() => parseConfig(text, 'my.json')).toThrow(message);
  });
});

describe('loadConfig', () => {
  it('returns the defaults when there is no file', async () => {
    expect(await loadConfig('/nonexistent/trkr/config.json')).toEqual(DEFAULT_CONFIG);
  });

  it('does not let callers change the defaults', async () => {
    const config = await loadConfig('/nonexistent/trkr/config.json');
    config.audio.bufferFrames = 1;
    expect(DEFAULT_CONFIG.audio.bufferFrames).toBe(2048);
  });

  it('reads a file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'trkr-config-'));
    try {
      const path = join(dir, 'config.json');
      await writeFile(path, '{"audio":{"device":"none"}}');
      expect((await loadConfig(path)).audio.device).toBe('none');
    } finally {
      await rm(dir, { recursive: true });
    }
  });
});

describe('display, keyboard and files settings', () => {
  it('fills in missing sections and fields from the defaults', () => {
    const config = parseConfig(JSON.stringify({ files: { stems: true } }));
    expect(config.files).toEqual({ ...DEFAULT_CONFIG.files, stems: true });
    expect(config.display).toEqual(DEFAULT_CONFIG.display);
    expect(config.keyboard).toEqual(DEFAULT_CONFIG.keyboard);
  });

  it('rejects values it cannot use, saying which', () => {
    const bad = (raw: unknown) => () => parseConfig(JSON.stringify(raw), 'c.json');
    expect(bad({ display: 'dark' })).toThrow('c.json: display must be an object');
    expect(bad({ display: { theme: 'neon' } })).toThrow(/display.theme must be one of night, dusk, paper, 256/);
    expect(bad({ display: { follow: 'yes' } })).toThrow(/display.follow must be true or false/);
    expect(bad({ keyboard: { layout: 'colemak' } })).toThrow(/keyboard.layout/);
    expect(bad({ keyboard: { editStep: 17 } })).toThrow(/keyboard.editStep/);
    expect(bad({ files: { songs: ' ' } })).toThrow(/files.songs/);
    expect(bad({ files: { exportRate: 22050 } })).toThrow(/files.exportRate must be one of 44100, 48000/);
    expect(bad({ files: { exportBits: 8 } })).toThrow(/files.exportBits/);
    expect(bad({ files: { autosaveMinutes: 3 } })).toThrow(/files.autosaveMinutes/);
  });

  it('saves the config so that it loads back the same, creating the folder', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'trkr-'));
    try {
      const path = join(dir, 'trkr', 'config.json');
      const config = structuredClone(DEFAULT_CONFIG);
      config.files.autosaveMinutes = 5;
      config.audio.device = 'Headphones';
      await saveConfig(config, path);
      expect(await loadConfig(path)).toEqual(config);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
