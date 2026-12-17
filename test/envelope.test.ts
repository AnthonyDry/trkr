import { describe, expect, it } from 'vitest';
import { EnvelopeGenerator } from '../src/engine/envelope';

const RATE = 1000; // 1 sample = 1 ms keeps the arithmetic readable

function run(env: EnvelopeGenerator, frames: number): number[] {
  return Array.from({ length: frames }, () => env.next());
}

describe('EnvelopeGenerator', () => {
  it('is silent and inactive until gated on', () => {
    const env = new EnvelopeGenerator({ attack: 0.01, decay: 0, sustain: 1, release: 0 }, RATE);
    expect(env.active).toBe(false);
    expect(run(env, 5)).toEqual([0, 0, 0, 0, 0]);
  });

  it('ramps up over the attack, falls to sustain over the decay, then holds', () => {
    const env = new EnvelopeGenerator({ attack: 0.004, decay: 0.004, sustain: 0.5, release: 0 }, RATE);
    env.gateOn();
    const levels = run(env, 12);
    expect(levels.slice(0, 4)).toEqual([0.25, 0.5, 0.75, 1]);
    levels.slice(4, 8).forEach((v, i) => expect(v).toBeCloseTo(1 - 0.125 * (i + 1), 10));
    expect(levels.slice(8)).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect(env.active).toBe(true);
  });

  it('releases linearly from the current level and becomes inactive', () => {
    const env = new EnvelopeGenerator({ attack: 0, decay: 0, sustain: 0.8, release: 0.004 }, RATE);
    env.gateOn();
    run(env, 3);
    env.gateOff();
    const levels = run(env, 5);
    levels.slice(0, 4).forEach((v, i) => expect(v).toBeCloseTo(0.8 - 0.2 * (i + 1), 10));
    expect(levels[4]).toBe(0);
    expect(env.active).toBe(false);
  });

  it('jumps straight to full level with zero attack', () => {
    const env = new EnvelopeGenerator({ attack: 0, decay: 0, sustain: 1, release: 0 }, RATE);
    env.gateOn();
    expect(env.next()).toBe(1);
  });

  it('cuts at once with zero release', () => {
    const env = new EnvelopeGenerator({ attack: 0, decay: 0, sustain: 1, release: 0 }, RATE);
    env.gateOn();
    env.next();
    env.gateOff();
    expect(env.active).toBe(false);
    expect(env.next()).toBe(0);
  });

  it('finishes on its own when it decays to a zero sustain', () => {
    const env = new EnvelopeGenerator({ attack: 0, decay: 0.002, sustain: 0, release: 0.1 }, RATE);
    env.gateOn();
    run(env, 4);
    expect(env.active).toBe(false);
  });

  it('restarts the attack from the current level when retriggered', () => {
    const env = new EnvelopeGenerator({ attack: 0.004, decay: 0, sustain: 1, release: 0.004 }, RATE);
    env.gateOn();
    run(env, 2); // 0.5
    env.gateOn();
    expect(env.next()).toBe(0.75);
  });
});
