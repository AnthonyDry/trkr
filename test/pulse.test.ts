import { describe, expect, it } from 'vitest';
import type { PulseInstrument } from '../src/core/song';
import { polyBlep, PulseVoice } from '../src/engine/voices/pulse';
import { SQUARE } from './helpers';

const RATE = 44100;

function renderVoice(inst: PulseInstrument, note: number, frames: number): Float32Array {
  const voice = new PulseVoice(inst, RATE);
  voice.noteOn(note);
  const out = new Float32Array(frames);
  voice.render(out, 0, frames);
  return out;
}

function risingCrossings(samples: Float32Array): number {
  let n = 0;
  for (let i = 1; i < samples.length; i++) if (samples[i - 1]! < 0 && samples[i]! >= 0) n++;
  return n;
}

describe('PulseVoice', () => {
  it('plays at the note frequency', () => {
    const out = renderVoice(SQUARE, 69, RATE); // one second of A-4
    expect(risingCrossings(out)).toBeGreaterThanOrEqual(439);
    expect(risingCrossings(out)).toBeLessThanOrEqual(441);
  });

  it('removes the DC offset of narrow pulses', () => {
    const out = renderVoice({ ...SQUARE, width: 0.125 }, 60, RATE);
    const mean = out.reduce((a, b) => a + b, 0) / out.length;
    expect(Math.abs(mean)).toBeLessThan(0.01);
  });

  it('smooths the edges instead of jumping from -1 to 1 in one sample', () => {
    const out = renderVoice(SQUARE, 100, 2000); // a high note, where aliasing is worst
    const naiveStep = 2;
    let maxStep = 0;
    for (let i = 1; i < out.length; i++) maxStep = Math.max(maxStep, Math.abs(out[i]! - out[i - 1]!));
    expect(maxStep).toBeLessThan(naiveStep);
  });

  it('sweeps pitch down when sweep is negative', () => {
    const out = renderVoice({ ...SQUARE, sweep: -12 }, 69, RATE);
    const firstHalf = risingCrossings(out.subarray(0, RATE / 2));
    const secondHalf = risingCrossings(out.subarray(RATE / 2));
    expect(secondHalf).toBeLessThan(firstHalf * 0.85);
  });

  it('follows its envelope and stops being active after release', () => {
    const inst = { ...SQUARE, env: { attack: 0, decay: 0, sustain: 1, release: 0.001 } };
    const voice = new PulseVoice(inst, RATE);
    voice.noteOn(60);
    const buf = new Float32Array(100);
    voice.render(buf, 0, 100);
    expect(voice.active).toBe(true);
    voice.noteOff();
    voice.render(buf, 0, 100);
    expect(voice.active).toBe(false);
    expect(buf[99]).toBe(0);
  });
});

describe('polyBlep', () => {
  it('is zero away from the edge and odd-symmetric around it', () => {
    const dt = 0.01;
    expect(polyBlep(0.5, dt)).toBe(0);
    expect(polyBlep(0, dt)).toBe(-1);
    expect(polyBlep(0.005, dt)).toBeCloseTo(-polyBlep(0.995, dt), 10);
  });
});
