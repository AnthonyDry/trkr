import { describe, expect, it } from 'vitest';
import { encodeWav } from '../src/audio/wav';
import { parseWavHeader } from './helpers';

describe('encodeWav', () => {
  it('writes a 16-bit PCM header that matches the data', () => {
    const buf = encodeWav(new Float32Array(10), 2, 44100);
    expect(buf.length).toBe(44 + 20);
    expect(buf.toString('ascii', 12, 16)).toBe('fmt ');
    expect(buf.toString('ascii', 36, 40)).toBe('data');
    expect(buf.readUInt32LE(4)).toBe(buf.length - 8);
    expect(buf.readUInt16LE(20)).toBe(1);
    expect(buf.readUInt32LE(28)).toBe(44100 * 4);
    expect(buf.readUInt16LE(32)).toBe(4);
    expect(parseWavHeader(buf)).toEqual({ channels: 2, sampleRate: 44100, bitsPerSample: 16, frames: 5 });
  });

  it('writes interleaved samples, clamped to 16 bits', () => {
    const buf = encodeWav(new Float32Array([0, 0.5, -0.5, 1, -1, 3]), 2, 48000);
    const values = [0, 1, 2, 3, 4, 5].map((i) => buf.readInt16LE(44 + i * 2));
    expect(values).toEqual([0, 16384, -16384, 32767, -32768, 32767]);
  });
});
