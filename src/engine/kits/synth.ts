// Building blocks for synthesized drums: oscillators with pitch drops,
// seeded noise, the 808's six-square metallic tone, filters, envelopes and
// the clap's burst pattern. Everything is deterministic, so a kit renders
// the same on every machine and every run.

export type Buffer32 = Float32Array;

/** A seeded noise source returning values in [-1, 1). */
export function noiseSource(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

export function buffer(seconds: number, rate: number): Buffer32 {
  return new Float32Array(Math.max(1, Math.round(seconds * rate)));
}

export type FilterType = 'lowpass' | 'highpass' | 'bandpass';

/** A biquad filter (RBJ cookbook), run one sample at a time. */
export class Biquad {
  private b0 = 0;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  constructor(type: FilterType, freq: number, q: number, rate: number) {
    const w = (2 * Math.PI * Math.min(freq, rate * 0.49)) / rate;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    if (type === 'lowpass') {
      this.b0 = (1 - cos) / 2 / a0;
      this.b1 = (1 - cos) / a0;
      this.b2 = this.b0;
    } else if (type === 'highpass') {
      this.b0 = (1 + cos) / 2 / a0;
      this.b1 = -(1 + cos) / a0;
      this.b2 = this.b0;
    } else {
      this.b0 = alpha / a0;
      this.b1 = 0;
      this.b2 = -alpha / a0;
    }
    this.a1 = (-2 * cos) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  process(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** Runs a buffer through filters in series, in place. */
export function filter(buf: Buffer32, rate: number, ...stages: [FilterType, number, number][]): Buffer32 {
  for (const [type, freq, q] of stages) {
    const f = new Biquad(type, freq, q, rate);
    for (let i = 0; i < buf.length; i++) buf[i] = f.process(buf[i]!);
  }
  return buf;
}

/**
 * A sine whose pitch falls from `start` to `end` Hz with time constant
 * `drop` seconds, with an exponential decay of `decay` seconds.
 */
export function droppingSine(rate: number, o: { start: number; end: number; drop: number; decay: number; seconds: number }): Buffer32 {
  const out = buffer(o.seconds, rate);
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const f = o.end + (o.start - o.end) * Math.exp(-t / o.drop);
    out[i] = Math.sin(2 * Math.PI * phase) * Math.exp(-t / o.decay);
    phase = (phase + f / rate) % 1;
  }
  return out;
}

export function noise(rate: number, seconds: number, seed: number, decay = Infinity): Buffer32 {
  const out = buffer(seconds, rate);
  const next = noiseSource(seed);
  for (let i = 0; i < out.length; i++) out[i] = next() * Math.exp(-i / rate / decay);
  return out;
}

/** The 808's metallic tone: six square waves at unrelated pitches. */
export const METAL_808 = [205.3, 304.4, 369.6, 522.7, 540, 800];

export function squares(rate: number, seconds: number, freqs: number[]): Buffer32 {
  const out = buffer(seconds, rate);
  const scale = 1 / freqs.length;
  for (let k = 0; k < freqs.length; k++) {
    const step = freqs[k]! / rate;
    let phase = (k * 0.137) % 1;
    for (let i = 0; i < out.length; i++) {
      out[i] = out[i]! + (phase < 0.5 ? scale : -scale);
      phase += step;
      if (phase >= 1) phase -= 1;
    }
  }
  return out;
}

/** Multiplies a buffer by an envelope function of time in seconds, in place. */
export function shape(buf: Buffer32, rate: number, env: (t: number) => number): Buffer32 {
  for (let i = 0; i < buf.length; i++) buf[i] = buf[i]! * env(i / rate);
  return buf;
}

export const decay = (seconds: number) => (t: number) => Math.exp(-t / seconds);

/** The clap: quick bursts a few milliseconds apart, then a longer tail. */
export function clapEnvelope(bursts: number[], burstDecay: number, tailDecay: number): (t: number) => number {
  const last = bursts[bursts.length - 1] ?? 0;
  return (t) => {
    if (t >= last) return Math.exp(-(t - last) / tailDecay);
    let at = 0;
    for (const b of bursts) if (t >= b) at = b;
    return Math.exp(-(t - at) / burstDecay);
  };
}

/** Adds `b` times `gain` into `a`, in place; the result is as long as `a`. */
export function mix(a: Buffer32, b: Buffer32, gain = 1): Buffer32 {
  for (let i = 0; i < a.length && i < b.length; i++) a[i] = a[i]! + b[i]! * gain;
  return a;
}

export function saturate(buf: Buffer32, drive: number): Buffer32 {
  const norm = Math.tanh(drive);
  for (let i = 0; i < buf.length; i++) buf[i] = Math.tanh(buf[i]! * drive) / norm;
  return buf;
}

/** Keeps every `factor`-th sample and holds it, for a lower-rate sound. */
export function holdSamples(buf: Buffer32, factor: number): Buffer32 {
  for (let i = 0; i < buf.length; i++) buf[i] = buf[i - (i % factor)]!;
  return buf;
}

export function crush(buf: Buffer32, bits: number): Buffer32 {
  const steps = 2 ** (bits - 1);
  for (let i = 0; i < buf.length; i++) buf[i] = Math.round(buf[i]! * steps) / steps;
  return buf;
}

/** Game Boy style volume: 16 levels, changing 64 times a second. */
export function steppedEnvelope(seconds: number): (t: number) => number {
  return (t) => Math.round(Math.exp(-Math.floor(t * 64) / 64 / seconds) * 15) / 15;
}

/** A pulse wave whose pitch falls exponentially, like the Game Boy's sweep. */
export function sweptPulse(rate: number, o: { start: number; end: number; drop: number; seconds: number; width?: number }): Buffer32 {
  const out = buffer(o.seconds, rate);
  let phase = 0;
  const w = o.width ?? 0.5;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const f = o.end + (o.start - o.end) * Math.exp(-t / o.drop);
    out[i] = phase < w ? 1 : -1;
    phase = (phase + f / rate) % 1;
  }
  return out;
}

/** Game Boy LFSR noise clocked at `clock` Hz, 15-bit or 7-bit (`short`). */
export function lfsrNoise(rate: number, seconds: number, clock: number, short: boolean): Buffer32 {
  const out = buffer(seconds, rate);
  let lfsr = 0x7fff;
  let acc = 0;
  let v = 1;
  for (let i = 0; i < out.length; i++) {
    acc += clock / rate;
    while (acc >= 1) {
      acc -= 1;
      const bit = (lfsr ^ (lfsr >> 1)) & 1;
      lfsr = (lfsr >> 1) | (bit << 14);
      if (short) lfsr = (lfsr & ~0x40) | (bit << 6);
      v = lfsr & 1 ? -1 : 1;
    }
    out[i] = v;
  }
  return out;
}

/** Scales to a peak of `peak`, then cuts the silent tail and fades the last few milliseconds. */
export function finish(buf: Buffer32, rate: number, peak = 0.9): Buffer32 {
  let max = 0;
  for (const v of buf) max = Math.max(max, Math.abs(v));
  if (max === 0) return buf;
  const g = peak / max;
  let end = 0;
  for (let i = 0; i < buf.length; i++) {
    buf[i] = buf[i]! * g;
    if (Math.abs(buf[i]!) > 0.0005) end = i + 1;
  }
  const out = buf.slice(0, Math.max(1, end));
  const fade = Math.min(out.length, Math.round(rate * 0.004));
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] = out[out.length - 1 - i]! * (i / fade);
  return out;
}
