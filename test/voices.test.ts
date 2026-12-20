import { describe, expect, it } from 'vitest';
import { createInstrument, WAVE_PRESETS } from '../src/core/instruments';
import type { SuperInstrument, FmInstrument, Instrument, NoiseInstrument, Sample, SampleInstrument, WaveInstrument } from '../src/core/song';
import { createVoice } from '../src/engine/voices';
import { morph, unisonCents } from '../src/engine/voices/super';
import { NoiseVoice } from '../src/engine/voices/noise';
import { SYNTH_LEVEL, VIBRATO_HZ } from '../src/engine/voices/synth';
import { peak, rms, SQUARE } from './helpers';

const RATE = 44100;
const HOLD = { attack: 0, decay: 0, sustain: 1, release: 0 };

function render(inst: Instrument, note: number, frames = RATE, samples: Sample[] = []): Float32Array {
  const voice = createVoice(inst, RATE, samples);
  if (!voice) throw new Error(`no voice for ${inst.kind}`);
  voice.noteOn(note);
  const out = new Float32Array(frames);
  voice.render(out, 0, frames);
  return out;
}

function risingCrossings(s: Float32Array, from = 0, to = s.length): number {
  let n = 0;
  for (let i = from + 1; i < to; i++) if (s[i - 1]! < 0 && s[i]! >= 0) n++;
  return n;
}

const mean = (s: Float32Array) => s.reduce((a, b) => a + b, 0) / s.length;

function sine(frequency: number, rate: number, seconds: number): Float32Array {
  return Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => Math.sin((2 * Math.PI * frequency * i) / rate));
}

describe('wave voice', () => {
  const wave = (table: number[]): WaveInstrument => ({ kind: 'wave', name: 'w', env: HOLD, table });

  it('plays its table at the note frequency, centred on zero', () => {
    const out = render(wave(WAVE_PRESETS[0]!.table), 69);
    expect(risingCrossings(out)).toBeGreaterThanOrEqual(439);
    expect(risingCrossings(out)).toBeLessThanOrEqual(441);
    expect(Math.abs(mean(out))).toBeLessThan(0.01);
    expect(peak(out)).toBeGreaterThan(0.9 * SYNTH_LEVEL);
  });

  it('removes the DC offset of a lopsided table', () => {
    const out = render(wave(WAVE_PRESETS[4]!.table), 60); // 25% pulse
    expect(Math.abs(mean(out))).toBeLessThan(0.01);
  });

  it('is silent for a flat table', () => {
    expect(peak(render(wave(new Array(32).fill(15)), 60))).toBe(0);
  });

  it('steps like the Game Boy instead of interpolating', () => {
    const out = render(wave(WAVE_PRESETS[2]!.table), 21, 4000); // a slow saw: long flat steps
    const distinct = new Set(Array.from(out.subarray(0, 2000), (v) => v.toFixed(4)));
    expect(distinct.size).toBeLessThanOrEqual(32);
  });
});

describe('noise voice', () => {
  const noise = (short: boolean): NoiseInstrument => ({ kind: 'noise', name: 'n', env: HOLD, short });

  it('makes full-scale noise with no DC offset', () => {
    const out = render(noise(false), 72);
    expect(rms(out)).toBeGreaterThan(0.9 * SYNTH_LEVEL);
    expect(Math.abs(mean(out))).toBeLessThan(0.05);
  });

  it('repeats every 127 clocks in short mode, but not in long mode', () => {
    // Clock once per output sample so the register's period shows directly.
    const clockOnce = (short: boolean) => {
      const v = new NoiseVoice(noise(short), RATE);
      v.noteOn(0);
      const out = new Float32Array(2000);
      // Drive oscillate through render at a note whose clock rate is one per sample.
      (v as unknown as { freq: number }).freq = RATE / 32;
      v.render(out, 0, out.length);
      return out;
    };
    const short = clockOnce(true);
    expect(short.subarray(500, 627)).toEqual(short.subarray(627, 754));
    const long = clockOnce(false);
    expect(long.subarray(500, 627)).not.toEqual(long.subarray(627, 754));
  });

  it('gets brighter with higher notes', () => {
    const changes = (s: Float32Array) => s.reduce((n, v, i) => n + (i > 0 && v !== s[i - 1] ? 1 : 0), 0);
    expect(changes(render(noise(false), 84, 10000))).toBeGreaterThan(changes(render(noise(false), 48, 10000)) * 4);
  });
});

describe('FM voice', () => {
  const fm = (index: number, ratio = 2): FmInstrument => ({ kind: 'fm', name: 'f', env: HOLD, ratio, index, modEnv: HOLD });

  it('is a plain sine at the note frequency with index 0', () => {
    const out = render(fm(0), 69);
    expect(risingCrossings(out)).toBeGreaterThanOrEqual(439);
    expect(risingCrossings(out)).toBeLessThanOrEqual(441);
    expect(rms(out)).toBeCloseTo(Math.SQRT1_2 * SYNTH_LEVEL, 2);
  });

  it('adds overtones as the index rises', () => {
    // More index, more wiggles per cycle: count direction changes.
    const turns = (s: Float32Array) => s.reduce((n, _, i) => n + (i > 1 && (s[i]! - s[i - 1]!) * (s[i - 1]! - s[i - 2]!) < 0 ? 1 : 0), 0);
    expect(turns(render(fm(6), 57))).toBeGreaterThan(turns(render(fm(0), 57)) * 3);
  });

  it('runs its modulator envelope: a decaying index makes the tone purer over time', () => {
    const turns = (s: Float32Array) => s.reduce((n, _, i) => n + (i > 1 && (s[i]! - s[i - 1]!) * (s[i - 1]! - s[i - 2]!) < 0 ? 1 : 0), 0);
    const inst: FmInstrument = { ...fm(8), modEnv: { attack: 0, decay: 0.2, sustain: 0, release: 0 } };
    const out = render(inst, 57, RATE / 2);
    expect(turns(out.subarray(0, 2000))).toBeGreaterThan(turns(out.subarray(20000, 22000)) * 2);
  });

  it('releases both envelopes on note-off', () => {
    const voice = createVoice({ ...fm(2), env: { ...HOLD, release: 0.01 } }, RATE)!;
    voice.noteOn(60);
    voice.render(new Float32Array(100), 0, 100);
    voice.noteOff();
    voice.render(new Float32Array(RATE / 10), 0, RATE / 10);
    expect(voice.active).toBe(false);
  });
});

describe('sample voice', () => {
  const sample: Sample = { name: 'tone', rate: 22050, data: sine(441, 22050, 0.5) };
  const inst = (o: Partial<SampleInstrument> = {}): SampleInstrument => ({ kind: 'sample', name: 's', env: HOLD, sample: 0, rootNote: 60, ...o });

  it('plays at the level it was recorded at, while synths play 6 dB down', () => {
    expect(SYNTH_LEVEL).toBe(0.5);
    expect(peak(render(inst(), 60, RATE / 4, [sample]))).toBeGreaterThan(0.99);
    expect(peak(render(SQUARE, 60))).toBeCloseTo(SYNTH_LEVEL, 5);
  });

  it('plays the root note at the sample’s own speed, whatever the output rate', () => {
    const out = render(inst(), 60, RATE / 4, [sample]);
    expect(risingCrossings(out)).toBeGreaterThanOrEqual(109);
    expect(risingCrossings(out)).toBeLessThanOrEqual(111); // 441 Hz for a quarter second
  });

  it('plays an octave up at twice the speed, and ends sooner', () => {
    const voice = createVoice(inst(), RATE, [sample])!;
    voice.noteOn(72);
    const out = new Float32Array(RATE);
    voice.render(out, 0, RATE);
    expect(risingCrossings(out, 0, RATE / 4)).toBeGreaterThanOrEqual(219);
    expect(risingCrossings(out, 0, RATE / 4)).toBeLessThanOrEqual(221);
    expect(voice.active).toBe(false);
    expect(peak(out, RATE / 4 + 100)).toBe(0); // 0.5 s of sample at double speed lasts 0.25 s
  });

  it('keeps playing through a loop', () => {
    const voice = createVoice(inst({ loop: [0, sample.data.length] }), RATE, [sample])!;
    voice.noteOn(60);
    const out = new Float32Array(RATE * 2);
    voice.render(out, 0, out.length);
    expect(voice.active).toBe(true);
    expect(rms(out.subarray(RATE, RATE * 2))).toBeGreaterThan(0.6);
  });

  it('interpolates between sample points', () => {
    const ramp: Sample = { name: 'ramp', rate: 11025, data: Float32Array.from([0, 1, 0, -1]) };
    const out = render(inst(), 60, 8, [ramp]);
    expect(Array.from(out.subarray(0, 5), (v) => +v.toFixed(2))).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  it('has no voice without a sample', () => {
    expect(createVoice(inst({ sample: -1 }), RATE, [sample])).toBeNull();
    expect(createVoice(inst({ sample: 3 }), RATE, [sample])).toBeNull();
  });
});

describe('super voice', () => {
  /** One plain saw: no stack, no sub, no filter. */
  const superSynth = (over: Partial<SuperInstrument> = {}): SuperInstrument => ({
    kind: 'super',
    name: 'a',
    env: HOLD,
    shape: 0x20,
    unison: 1,
    spread: 0,
    sub: 0,
    ...over,
  });
  /** How strong the `hz` component of `s` is, as a peak amplitude. */
  const amplitudeAt = (s: Float32Array, hz: number) => {
    let re = 0;
    let im = 0;
    s.forEach((v, i) => {
      re += v * Math.cos((2 * Math.PI * hz * i) / RATE);
      im += v * Math.sin((2 * Math.PI * hz * i) / RATE);
    });
    return (2 * Math.hypot(re, im)) / s.length;
  };
  /** The size of sample-to-sample steps against the signal's size: higher is brighter. */
  const edge = (s: Float32Array) => rms(s.map((v, i) => (i ? v - s[i - 1]! : 0))) / rms(s);
  /** The loudest 25 ms window of `s` over the quietest: 11 cycles of A-4 each. */
  const wobble = (s: Float32Array) => {
    const w = Math.round(RATE / 40);
    const levels = Array.from({ length: Math.floor(s.length / w) }, (_, k) => rms(s.subarray(k * w, (k + 1) * w)));
    return Math.max(...levels) / Math.min(...levels);
  };

  it('plays a saw at the note frequency, centred on zero', () => {
    const out = render(superSynth(), 69);
    expect(risingCrossings(out)).toBeGreaterThanOrEqual(439);
    expect(risingCrossings(out)).toBeLessThanOrEqual(441);
    expect(Math.abs(mean(out))).toBeLessThan(0.01);
    expect(peak(out)).toBeGreaterThan(0.9 * SYNTH_LEVEL);
  });

  it('morphs from sine through triangle and saw to square and a thin pulse', () => {
    const dt = 1 / 64;
    const t = 0.3;
    expect(morph(0x00, t, dt)).toBeCloseTo(Math.sin(2 * Math.PI * t), 10);
    expect(morph(0x10, t, dt)).toBeCloseTo(4 * t - 1, 10);
    expect(morph(0x20, t, dt)).toBeCloseTo(2 * t - 1, 10);
    expect(morph(0x30, t, dt)).toBeCloseTo(1, 10);
    expect(morph(0x30, 0.7, dt)).toBeCloseTo(-1, 10);
    // Halfway from sine to triangle is half of each.
    expect(morph(0x08, t, dt)).toBeCloseTo((Math.sin(2 * Math.PI * t) + 4 * t - 1) / 2, 10);
    // At 40 the pulse is high for a tenth of the cycle, and still centred.
    const thin = render(superSynth({ shape: 0x40 }), 60);
    expect(Math.abs(mean(thin))).toBeLessThan(0.01);
    expect(thin.filter((v) => v > 0.5 * SYNTH_LEVEL).length / thin.length).toBeCloseTo(0.1, 1);
  });

  it('tunes the unison stack evenly across the spread', () => {
    expect(unisonCents(1, 0x40)).toEqual([0]);
    expect(unisonCents(3, 0x40)).toEqual([-50, 0, 50]);
    expect(unisonCents(5, 0x20)).toEqual([-25, -12.5, 0, 12.5, 25]);
    expect(unisonCents(7, 0)).toEqual(new Array(7).fill(0));
  });

  it('beats when the stack is spread, and keeps about the same loudness', () => {
    const one = render(superSynth({ shape: 0 }), 69);
    const stack = render(superSynth({ shape: 0, unison: 5, spread: 0x20 }), 69);
    expect(wobble(one)).toBeLessThan(1.05);
    expect(wobble(stack)).toBeGreaterThan(1.5);
    expect(rms(stack) / rms(one)).toBeGreaterThan(0.6);
    expect(rms(stack) / rms(one)).toBeLessThan(1.6);
  });

  it('adds a sine an octave below with SUB', () => {
    const dry = render(superSynth({ shape: 0 }), 69);
    const sub = render(superSynth({ shape: 0, sub: 0x40 }), 69);
    expect(amplitudeAt(dry, 220)).toBeLessThan(0.01);
    expect(amplitudeAt(sub, 220)).toBeCloseTo((SYNTH_LEVEL * 1) / 1.5, 2);
    expect(amplitudeAt(sub, 440)).toBeCloseTo(SYNTH_LEVEL / 1.5, 2);
  });

  it('runs through the filter, moved by the filter envelope', () => {
    // The volume holds, while the filter envelope falls to nothing in 50 ms.
    const pluck = superSynth({ filter: 'lowpass', cutoff: 0x10, filterEnv: 0x40, cutoffEnv: { attack: 0, decay: 0.05, sustain: 0, release: 0 } });
    const out = render(pluck, 45);
    const early = edge(out.subarray(0, RATE / 100));
    const late = edge(out.subarray(RATE / 2, RATE / 2 + RATE / 100));
    expect(early).toBeGreaterThan(3 * late);
    // With a filter envelope that holds, the sound stays bright.
    const open = render({ ...pluck, cutoffEnv: HOLD }, 45);
    expect(edge(open.subarray(RATE / 2, RATE / 2 + RATE / 100))).toBeGreaterThan(3 * late);
  });

  it('closes the filter envelope on note off along with the volume', () => {
    const inst = superSynth({ env: { attack: 0, decay: 0, sustain: 1, release: 0.5 }, filter: 'lowpass', cutoff: 0x10, filterEnv: 0x40, cutoffEnv: { attack: 0, decay: 0, sustain: 1, release: 0.05 } });
    const voice = createVoice(inst, RATE)!;
    voice.noteOn(45);
    const out = new Float32Array(RATE / 2);
    voice.render(out, 0, RATE / 4);
    voice.noteOff();
    voice.render(out, RATE / 4, RATE / 4);
    const before = edge(out.subarray(RATE / 4 - RATE / 100, RATE / 4));
    const after = edge(out.subarray(RATE / 4 + RATE / 10, RATE / 4 + RATE / 10 + RATE / 100));
    expect(voice.active).toBe(true);
    expect(before).toBeGreaterThan(3 * after);
  });
});

describe('settings every synth voice shares', () => {
  it('scales by the instrument volume', () => {
    const full = peak(render(SQUARE, 60));
    const half = peak(render({ ...SQUARE, volume: 0x20 }, 60));
    expect(half / full).toBeCloseTo(0.5, 2);
  });

  it('transposes by semitones and detunes by cents', () => {
    expect(risingCrossings(render({ ...SQUARE, transpose: 12 }, 57))).toBeGreaterThanOrEqual(439); // A-3 up an octave
    expect(risingCrossings(render({ ...SQUARE, transpose: 12 }, 57))).toBeLessThanOrEqual(441);
    const sharp = risingCrossings(render({ ...SQUARE, detune: 50 }, 69, RATE * 2));
    expect(sharp).toBeGreaterThanOrEqual(905); // 440 × 2^(0.5/12) ≈ 452.9 Hz over 2 s
    expect(sharp).toBeLessThanOrEqual(907);
  });

  it('wobbles the pitch at 6 Hz with vibrato, keeping the average', () => {
    const out = render({ ...SQUARE, vibrato: 15 }, 69);
    const total = risingCrossings(out);
    expect(total).toBeGreaterThanOrEqual(436);
    expect(total).toBeLessThanOrEqual(444);
    // Over a twelfth of a second (half a wobble), the rate differs from the next half.
    const half = Math.round(RATE / VIBRATO_HZ / 2);
    const a = risingCrossings(out, 0, half);
    const b = risingCrossings(out, half, half * 2);
    expect(a - b).toBeGreaterThan(2);
  });

  it('applies to every synth kind', () => {
    for (const kind of ['pulse', 'wave', 'fm', 'super'] as const) {
      const base = { ...createInstrument(kind, kind), env: HOLD };
      expect(peak(render({ ...base, volume: 0 } as Instrument, 60)), kind).toBe(0);
    }
  });
});
