// 909, version 1: a punchier kick with a click, brighter hats and claps.

import { clapEnvelope, decay, droppingSine, filter, finish, mix, noise, saturate, shape, squares } from './synth';
import { standardDrums, type KitDefinition } from './drums';

const METAL_909 = [263, 400, 421, 474, 587, 845].map((f) => f * 1.1);

function hat(rate: number, decaySeconds: number, seconds: number): Float32Array {
  const metal = filter(squares(rate, seconds, METAL_909), rate, ['highpass', 8000, 0.7]);
  mix(metal, filter(noise(rate, seconds, 41), rate, ['highpass', 9000, 0.7]), 0.5);
  return finish(shape(metal, rate, decay(decaySeconds)), rate);
}

function tom(rate: number, freq: number, decaySeconds: number): Float32Array {
  const body = droppingSine(rate, { start: freq * 1.6, end: freq, drop: 0.04, decay: decaySeconds, seconds: decaySeconds * 4 });
  mix(body, filter(noise(rate, 0.05, 43, 0.008), rate, ['bandpass', 2000, 0.8]), 0.2);
  return finish(saturate(body, 1.3), rate);
}

export const kit909: KitDefinition = {
  id: '909',
  version: 1,
  name: '909',
  drums: standardDrums([
    (rate) => {
      const body = droppingSine(rate, { start: 210, end: 52, drop: 0.02, decay: 0.22, seconds: 1 });
      mix(body, filter(noise(rate, 0.006, 11, 0.0015), rate, ['highpass', 2000, 0.7]), 0.6);
      return finish(saturate(body, 2), rate);
    },
    (rate) => {
      const s = mix(droppingSine(rate, { start: 1900, end: 1900, drop: 1, decay: 0.007, seconds: 0.05 }),
        droppingSine(rate, { start: 650, end: 650, drop: 1, decay: 0.01, seconds: 0.05 }), 0.5);
      mix(s, filter(noise(rate, 0.01, 12, 0.002), rate, ['highpass', 3000, 0.7]), 0.4);
      return finish(filter(s, rate, ['highpass', 400, 0.7]), rate);
    },
    (rate) => {
      const tone = mix(droppingSine(rate, { start: 220, end: 190, drop: 0.015, decay: 0.09, seconds: 0.5 }),
        droppingSine(rate, { start: 370, end: 350, drop: 0.015, decay: 0.06, seconds: 0.5 }), 0.7);
      const snap = filter(noise(rate, 0.5, 13, 0.18), rate, ['highpass', 1200, 0.7]);
      return finish(mix(shape(tone, rate, () => 0.5), snap, 1), rate);
    },
    (rate) => {
      const s = filter(noise(rate, 0.5, 14), rate, ['bandpass', 1500, 1.2], ['highpass', 700, 0.7]);
      return finish(shape(s, rate, clapEnvelope([0, 0.008, 0.017, 0.026], 0.005, 0.15)), rate);
    },
    (rate) => tom(rate, 110, 0.35),
    (rate) => tom(rate, 190, 0.25),
    (rate) => hat(rate, 0.03, 0.25),
    (rate) => {
      const s = filter(squares(rate, 0.6, [562, 845]), rate, ['bandpass', 1200, 1.4]);
      return finish(shape(s, rate, (t) => 0.6 * Math.exp(-t / 0.02) + 0.4 * Math.exp(-t / 0.2)), rate);
    },
    (rate) => hat(rate, 0.07, 0.4),
    (rate) => {
      const s = droppingSine(rate, { start: 360, end: 300, drop: 0.015, decay: 0.14, seconds: 0.6 });
      return finish(mix(s, filter(noise(rate, 0.02, 15, 0.004), rate, ['bandpass', 3000, 1]), 0.2), rate);
    },
    (rate) => hat(rate, 0.3, 1.4),
    // Crash: bright noise over the metallic tone.
    (rate) => {
      const s = filter(noise(rate, 3.5, 16), rate, ['highpass', 5000, 0.7]);
      mix(s, filter(squares(rate, 3.5, METAL_909), rate, ['bandpass', 6000, 0.8]), 0.5);
      return finish(shape(s, rate, (t) => 0.5 * Math.exp(-t / 0.15) + 0.5 * Math.exp(-t / 1.2)), rate);
    },
  ]),
};
