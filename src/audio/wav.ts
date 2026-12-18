// WAV writer and reader. The writer makes 16 or 24-bit PCM, interleaved.

import { floatToInt16 } from '../core/serialize';

const HEADER_BYTES = 44;
export const WAV_BITS = [16, 24] as const;
export type WavBits = (typeof WAV_BITS)[number];

export function encodeWav(samples: Float32Array, channels: number, sampleRate: number, bits: WavBits = 16): Buffer {
  const bytes = bits / 8;
  const dataBytes = samples.length * bytes;
  const buf = Buffer.alloc(HEADER_BYTES + dataBytes);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16); // fmt chunk size
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * channels * bytes, 28); // byte rate
  buf.writeUInt16LE(channels * bytes, 32); // block align
  buf.writeUInt16LE(bits, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] ?? 0;
    if (bits === 16) buf.writeInt16LE(floatToInt16(v), HEADER_BYTES + i * 2);
    else buf.writeIntLE(Math.round(Math.max(-1, Math.min(1, v)) * 8388607), HEADER_BYTES + i * 3, 3);
  }
  return buf;
}

export class WavFormatError extends Error {}

export interface DecodedWav {
  sampleRate: number;
  channels: number;
  /** Mono: channels are averaged. */
  data: Float32Array;
}

const PCM = 1;
const FLOAT = 3;
const EXTENSIBLE = 0xfffe;

/** Reads PCM WAV files: 8, 16, 24 or 32-bit integer, or 32 or 64-bit float, any channel count. */
export function decodeWav(buf: Buffer): DecodedWav {
  if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new WavFormatError('not a WAV file');
  }
  let format: { tag: number; channels: number; rate: number; bits: number } | null = null;
  let data: Buffer | null = null;
  for (let at = 12; at + 8 <= buf.length; ) {
    const id = buf.toString('ascii', at, at + 4);
    const size = buf.readUInt32LE(at + 4);
    const body = buf.subarray(at + 8, Math.min(buf.length, at + 8 + size));
    if (id === 'fmt ') {
      if (body.length < 16) throw new WavFormatError('the format chunk is too short');
      let tag = body.readUInt16LE(0);
      if (tag === EXTENSIBLE && body.length >= 26) tag = body.readUInt16LE(24);
      format = { tag, channels: body.readUInt16LE(2), rate: body.readUInt32LE(4), bits: body.readUInt16LE(14) };
    } else if (id === 'data') {
      data = body;
    }
    at += 8 + size + (size % 2); // chunks are padded to an even size
  }
  if (!format) throw new WavFormatError('no format chunk');
  if (!data) throw new WavFormatError('no data chunk');
  const { tag, channels, rate, bits } = format;
  if (channels < 1) throw new WavFormatError('no channels');
  if (rate < 1000 || rate > 384000) throw new WavFormatError(`unsupported sample rate ${rate} Hz`);

  let read: (offset: number) => number;
  if (tag === PCM && bits === 8) read = (o) => (data.readUInt8(o) - 128) / 128;
  else if (tag === PCM && bits === 16) read = (o) => data.readInt16LE(o) / 32768;
  else if (tag === PCM && bits === 24) read = (o) => data.readIntLE(o, 3) / 8388608;
  else if (tag === PCM && bits === 32) read = (o) => data.readInt32LE(o) / 2147483648;
  else if (tag === FLOAT && bits === 32) read = (o) => data.readFloatLE(o);
  else if (tag === FLOAT && bits === 64) read = (o) => data.readDoubleLE(o);
  else throw new WavFormatError(`unsupported format: ${tag === FLOAT ? 'float' : tag === PCM ? 'PCM' : `type ${tag}`}, ${bits}-bit`);

  const bytes = bits / 8;
  const frameBytes = bytes * channels;
  const frames = Math.floor(data.length / frameBytes);
  const out = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += read(f * frameBytes + c * bytes);
    const v = sum / channels;
    out[f] = Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
  }
  return { sampleRate: rate, channels, data: out };
}
