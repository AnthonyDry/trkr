// Chip, version 1: Game Boy style drums from pulse waves with pitch sweeps
// and LFSR noise, with 16-step volume envelopes.

import { filter, finish, lfsrNoise, mix, shape, squares, steppedEnvelope, sweptPulse } from './synth';
import { standardDrums, type KitDefinition } from './drums';

const pulseDrum = (start: number, end: number, drop: number, decaySeconds: number) => (rate: number) =>
  finish(shape(sweptPulse(rate, { start, end, drop, seconds: decaySeconds * 5 }), rate, steppedEnvelope(decaySeconds)), rate);

const noiseDrum = (clock: number, short: boolean, decaySeconds: number) => (rate: number) =>
  finish(shape(lfsrNoise(rate, decaySeconds * 5, clock, short), rate, steppedEnvelope(decaySeconds)), rate);

export const chip: KitDefinition = {
  id: 'chip',
  version: 1,
  name: 'Chip',
  drums: standardDrums([
    pulseDrum(220, 40, 0.03, 0.12),
    noiseDrum(120000, true, 0.012),
    (rate) => {
      const body = shape(lfsrNoise(rate, 0.6, 16000, false), rate, steppedEnvelope(0.12));
      mix(body, shape(sweptPulse(rate, { start: 320, end: 160, drop: 0.02, seconds: 0.6 }), rate, steppedEnvelope(0.04)), 0.6);
      return finish(body, rate);
    },
    (rate) => {
      const bursts = shape(lfsrNoise(rate, 0.5, 24000, false), rate, (t) => (t < 0.03 ? (Math.floor(t * 100) % 2 === 0 ? 1 : 0.3) : 0));
      return finish(mix(bursts, shape(lfsrNoise(rate, 0.5, 24000, false), rate, (t) => (t < 0.03 ? 0 : steppedEnvelope(0.08)(t - 0.03)))), rate);
    },
    pulseDrum(180, 90, 0.06, 0.15),
    pulseDrum(280, 140, 0.05, 0.12),
    noiseDrum(60000, false, 0.025),
    (rate) => finish(shape(squares(rate, 0.8, [540, 800]), rate, steppedEnvelope(0.12)), rate),
    noiseDrum(50000, false, 0.05),
    (rate) => {
      const tri = sweptPulse(rate, { start: 440, end: 400, drop: 0.02, seconds: 0.5, width: 0.25 });
      return finish(shape(filter(tri, rate, ['lowpass', 2500, 0.7]), rate, steppedEnvelope(0.08)), rate);
    },
    noiseDrum(60000, false, 0.2),
    noiseDrum(90000, true, 0.6),
  ]),
};
