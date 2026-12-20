import { createDemoSong } from '../src/core/demo';
import { createEmptySong, type PulseInstrument, type Song } from '../src/core/song';

export const SQUARE: PulseInstrument = {
  kind: 'pulse',
  name: 'square',
  width: 0.5,
  sweep: 0,
  env: { attack: 0, decay: 0, sustain: 1, release: 0 },
};

/** An empty song with a plain square wave in slot 01. */
export function songWithSquare(): Song {
  const song = createEmptySong();
  song.instruments[1] = SQUARE;
  return song;
}

/**
 * An empty song with the demo's four pulse instruments in 01, 02, 03 and
 * 08. Screen tests count slots against it: the starter song a new file
 * gets fills 01–0C, which would leave them no empty slot nearby.
 */
export function fourInstrumentSong(): Song {
  const song = createEmptySong();
  song.instruments = createDemoSong().instruments;
  return song;
}

/**
 * The first index where two sample arrays differ, or -1 if they are the same.
 * Much faster than toEqual on long renders, which matters under a full run.
 */
export function firstDifference(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return Math.min(a.length, b.length);
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return i;
  return -1;
}

export function peak(samples: Float32Array, from = 0, to = samples.length): number {
  let max = 0;
  for (let i = from; i < to; i++) max = Math.max(max, Math.abs(samples[i]!));
  return max;
}

export function rms(samples: Float32Array): number {
  let sum = 0;
  for (const s of samples) sum += s * s;
  return Math.sqrt(sum / Math.max(1, samples.length));
}

export function channel(stereo: Float32Array, ch: 0 | 1): Float32Array {
  const out = new Float32Array(stereo.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = stereo[i * 2 + ch]!;
  return out;
}

export interface ParsedWav {
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
  frames: number;
}

export function parseWavHeader(buf: Buffer): ParsedWav {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('not a WAV file');
  }
  const channels = buf.readUInt16LE(22);
  const bitsPerSample = buf.readUInt16LE(34);
  const dataBytes = buf.readUInt32LE(40);
  return {
    channels,
    sampleRate: buf.readUInt32LE(24),
    bitsPerSample,
    frames: dataBytes / (channels * (bitsPerSample / 8)),
  };
}

/** Zero crossings per second over the first `seconds`: a rough measure of brightness. */
export function brightness(data: Float32Array, rate: number, seconds = 0.05): number {
  const n = Math.min(data.length, Math.round(rate * seconds));
  let crossings = 0;
  for (let i = 1; i < n; i++) if ((data[i - 1]! < 0) !== (data[i]! < 0)) crossings++;
  return (crossings / n) * rate;
}

/** Seconds until the drum stays below 10% of its peak. */
export function ringTime(data: Float32Array, rate: number): number {
  let max = 0;
  for (const v of data) max = Math.max(max, Math.abs(v));
  let end = 0;
  for (let i = 0; i < data.length; i++) if (Math.abs(data[i]!) > max * 0.1) end = i;
  return end / rate;
}
