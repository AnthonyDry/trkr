import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, configPath, DEFAULT_CONFIG, loadConfig, parseConfig } from '../src/config';

describe('configPath', () => {
  it('uses ~/.config/trkr, or XDG_CONFIG_HOME when set', () => {
    expect(configPath({}, 'darwin', '/Users/a')).toBe('/Users/a/.config/trkr/config.json');
    expect(configPath({ XDG_CONFIG_HOME: '/x' }, 'linux', '/home/a')).toBe('/x/trkr/config.json');
    expect(configPath({ XDG_CONFIG_HOME: '' }, 'linux', '/home/a')).toBe('/home/a/.config/trkr/config.json');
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
