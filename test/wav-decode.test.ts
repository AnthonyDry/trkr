import { describe, expect, it } from 'vitest';
import { decodeWav, encodeWav, WavFormatError } from '../src/audio/wav';

/** Builds a WAV file by hand, for formats encodeWav doesn't write. */
function wav(o: { tag: number; channels: number; rate: number; bits: number; data: Buffer; extensible?: boolean; extra?: Buffer }): Buffer {
  const fmt = Buffer.alloc(o.extensible ? 40 : 16);
  fmt.writeUInt16LE(o.extensible ? 0xfffe : o.tag, 0);
  fmt.writeUInt16LE(o.channels, 2);
  fmt.writeUInt32LE(o.rate, 4);
  fmt.writeUInt32LE((o.rate * o.channels * o.bits) / 8, 8);
  fmt.writeUInt16LE((o.channels * o.bits) / 8, 12);
  fmt.writeUInt16LE(o.bits, 14);
  if (o.extensible) {
    fmt.writeUInt16LE(22, 16);
    fmt.writeUInt16LE(o.tag, 24);
  }
  const chunk = (id: string, body: Buffer) => {
    const head = Buffer.alloc(8);
    head.write(id, 0, 'ascii');
    head.writeUInt32LE(body.length, 4);
    return Buffer.concat([head, body, body.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
  };
  const body = Buffer.concat([Buffer.from('WAVE'), chunk('fmt ', fmt), ...(o.extra ? [chunk('LIST', o.extra)] : []), chunk('data', o.data)]);
  const riff = Buffer.alloc(8);
  riff.write('RIFF', 0, 'ascii');
  riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body]);
}

describe('decodeWav', () => {
  it('reads back what encodeWav writes, mixing stereo to mono', () => {
    const stereo = Float32Array.from([0.5, -0.5, 0.25, 0.25, -1, -1]);
    const out = decodeWav(encodeWav(stereo, 2, 22050));
    expect(out.sampleRate).toBe(22050);
    expect(out.channels).toBe(2);
    expect(Array.from(out.data, (v) => +v.toFixed(3))).toEqual([0, 0.25, -1]);
  });

  it('reads 8-bit, 24-bit and 32-bit integer PCM', () => {
    expect(Array.from(decodeWav(wav({ tag: 1, channels: 1, rate: 8000, bits: 8, data: Buffer.from([128, 255, 0]) })).data, (v) => +v.toFixed(2))).toEqual([0, 0.99, -1]);
    const d24 = Buffer.alloc(6);
    d24.writeIntLE(4194304, 0, 3);
    d24.writeIntLE(-8388608, 3, 3);
    expect(Array.from(decodeWav(wav({ tag: 1, channels: 1, rate: 48000, bits: 24, data: d24 })).data)).toEqual([0.5, -1]);
    const d32 = Buffer.alloc(4);
    d32.writeInt32LE(-1073741824, 0);
    expect(Array.from(decodeWav(wav({ tag: 1, channels: 1, rate: 48000, bits: 32, data: d32 })).data)).toEqual([-0.5]);
  });

  it('reads 32 and 64-bit float, clamping values past full scale', () => {
    const f32 = Buffer.alloc(8);
    f32.writeFloatLE(0.25, 0);
    f32.writeFloatLE(3, 4);
    expect(Array.from(decodeWav(wav({ tag: 3, channels: 1, rate: 44100, bits: 32, data: f32 })).data)).toEqual([0.25, 1]);
    const f64 = Buffer.alloc(8);
    f64.writeDoubleLE(-0.125, 0);
    expect(Array.from(decodeWav(wav({ tag: 3, channels: 1, rate: 44100, bits: 64, data: f64 })).data)).toEqual([-0.125]);
  });

  it('reads WAVE_FORMAT_EXTENSIBLE files, and skips chunks it doesn’t need', () => {
    const data = Buffer.alloc(4);
    data.writeInt16LE(16384, 0);
    data.writeInt16LE(-16384, 2);
    const out = decodeWav(wav({ tag: 1, channels: 1, rate: 44100, bits: 16, data, extensible: true, extra: Buffer.from('odd') }));
    expect(Array.from(out.data)).toEqual([0.5, -0.5]);
  });

  it('says what is wrong with files it can’t read', () => {
    expect(() => decodeWav(Buffer.from('hello world, not a wav'))).toThrow(new WavFormatError('not a WAV file'));
    expect(() => decodeWav(wav({ tag: 2, channels: 1, rate: 44100, bits: 4, data: Buffer.alloc(4) }))).toThrow(/unsupported format: type 2, 4-bit/);
    expect(() => decodeWav(wav({ tag: 1, channels: 1, rate: 100, bits: 16, data: Buffer.alloc(4) }))).toThrow(/sample rate/);
    const noData = encodeWav(new Float32Array(2), 1, 44100).subarray(0, 36);
    noData.writeUInt32LE(28, 4);
    expect(() => decodeWav(noData)).toThrow(/no data chunk/);
  });
});
