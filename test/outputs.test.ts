import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { resolveObjectURL } from 'node:buffer';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pipeCommand, spawnFirst } from '../src/audio/out-pipe';
import { findDevice, workletModule } from '../src/audio/out-webaudio';

describe('pipeCommand', () => {
  it('asks sox for raw signed 16-bit little-endian stereo on the default device', () => {
    const { file, args } = pipeCommand('sox', 48000);
    expect(file).toBe('sox');
    expect(args.join(' ')).toBe('-q -t raw -r 48000 -e signed-integer -b 16 -c 2 -L - -d');
  });

  it('asks aplay for the same format', () => {
    const { file, args } = pipeCommand('aplay', 44100);
    expect(file).toBe('aplay');
    expect(args.join(' ')).toBe('-q -t raw -f S16_LE -r 44100 -c 2 -');
  });
});

describe('spawnFirst', () => {
  it('skips commands that do not exist', async () => {
    const { child, command } = await spawnFirst([
      { name: 'missing', file: 'trkr-no-such-player', args: [] },
      { name: 'node', file: process.execPath, args: ['-e', 'process.stdin.resume()'] },
    ]);
    expect(command.name).toBe('node');
    child.kill();
  });

  it('rejects when none exist', async () => {
    await expect(spawnFirst([{ name: 'missing', file: 'trkr-no-such-player', args: [] }])).rejects.toThrow(
      /No audio player found \(tried missing\)/,
    );
  });
});

describe('findDevice', () => {
  const devices = [
    { deviceId: '', label: 'Default' },
    { deviceId: '42', label: 'MacBook Air Speakers' },
    { deviceId: '43', label: 'USB Audio' },
  ];

  it('matches by id, then exact name, then part of a name, ignoring case', () => {
    expect(findDevice(devices, '43')?.label).toBe('USB Audio');
    expect(findDevice(devices, 'usb audio')?.deviceId).toBe('43');
    expect(findDevice(devices, 'speakers')?.deviceId).toBe('42');
    expect(findDevice(devices, 'HDMI')).toBeUndefined();
  });
});

describe('workletModule', () => {
  it('passes the file path through, except on Windows', async () => {
    const module = await workletModule('/opt/trkr/ring-processor.js', 'darwin');
    expect(module.url).toBe('/opt/trkr/ring-processor.js');
  });

  it('hands Windows the code as a blob: URL, since Node will not import D:\\ paths', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'trkr-worklet-'));
    try {
      const path = join(dir, 'ring-processor.js');
      await writeFile(path, 'registerProcessor("x", class {});');
      const module = await workletModule(path, 'win32');
      expect(module.url).toMatch(/^blob:/);
      expect(await resolveObjectURL(module.url)!.text()).toBe('registerProcessor("x", class {});');
      module.release();
      expect(resolveObjectURL(module.url)).toBeUndefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
