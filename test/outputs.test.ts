import { describe, expect, it } from 'vitest';
import { pipeCommand, spawnFirst } from '../src/audio/out-pipe';
import { findDevice } from '../src/audio/out-webaudio';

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
