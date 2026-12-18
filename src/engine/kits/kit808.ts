// 808, version 1: a deep boomy kick, snappy snare, classic six-square hats.
// Modelled on how the original circuits behave, not on samples.

import { clapEnvelope, decay, droppingSine, filter, finish, METAL_808, mix, noise, saturate, shape, squares } from './synth';
import { standardDrums, type KitDefinition } from './drums';

function hat(rate: number, decaySeconds: number, seconds: number): Float32Array {
  const s = filter(squares(rate, seconds, METAL_808), rate, ['bandpass', 10000, 0.9], ['highpass', 7000, 0.7]);
  return finish(shape(s, rate, decay(decaySeconds)), rate);
}

function tom(rate: number, freq: number, decaySeconds: number): Float32Array {
  const body = droppingSine(rate, { start: freq * 1.35, end: freq, drop: 0.05, decay: decaySeconds, seconds: decaySeconds * 4 });
  mix(body, filter(noise(rate, 0.1, 31, 0.015), rate, ['lowpass', 3000, 0.7]), 0.15);
  return finish(body, rate);
}

export const kit808: KitDefinition = {
  id: '808',
  version: 1,
  name: '808',
  drums: standardDrums([
    // Kick: a sine that falls quickly from about 150 Hz to 49 Hz, with a long boom and a soft click.
    (rate) => {
      const body = droppingSine(rate, { start: 150, end: 49, drop: 0.012, decay: 0.35, seconds: 1.4 });
      mix(body, filter(noise(rate, 0.004, 1, 0.001), rate, ['bandpass', 3000, 0.8]), 0.25);
      return finish(saturate(body, 1.4), rate);
    },
    // Rim: two short ringing tones.
    (rate) => {
      const s = mix(droppingSine(rate, { start: 1667, end: 1667, drop: 1, decay: 0.008, seconds: 0.06 }),
        droppingSine(rate, { start: 455, end: 455, drop: 1, decay: 0.012, seconds: 0.06 }), 0.6);
      return finish(filter(s, rate, ['highpass', 300, 0.7]), rate);
    },
    // Snare: two tuned tones under bright noise.
    (rate) => {
      const tone = mix(droppingSine(rate, { start: 190, end: 180, drop: 0.01, decay: 0.12, seconds: 0.45 }),
        droppingSine(rate, { start: 340, end: 330, drop: 0.01, decay: 0.08, seconds: 0.45 }), 0.7);
      const snap = filter(noise(rate, 0.45, 2, 0.15), rate, ['highpass', 1800, 0.7], ['lowpass', 9000, 0.7]);
      return finish(mix(shape(tone, rate, () => 0.6), snap, 0.75), rate);
    },
    // Clap: four bursts of band-passed noise, then a tail.
    (rate) => {
      const s = filter(noise(rate, 0.5, 3), rate, ['bandpass', 1100, 1.5], ['highpass', 500, 0.7]);
      return finish(shape(s, rate, clapEnvelope([0, 0.010, 0.020, 0.031], 0.006, 0.12)), rate);
    },
    (rate) => tom(rate, 95, 0.3),
    (rate) => tom(rate, 165, 0.22),
    (rate) => hat(rate, 0.025, 0.2),
    // Cowbell: two squares at 540 and 800 Hz, a sharp drop, then a slower fade.
    (rate) => {
      const s = filter(squares(rate, 0.6, [540, 800]), rate, ['bandpass', 1300, 1.2]);
      return finish(shape(s, rate, (t) => 0.7 * Math.exp(-t / 0.015) + 0.3 * Math.exp(-t / 0.15)), rate);
    },
    (rate) => hat(rate, 0.06, 0.35),
    // Conga: a high sine with a slight pitch drop.
    (rate) => finish(droppingSine(rate, { start: 410, end: 370, drop: 0.02, decay: 0.12, seconds: 0.5 }), rate),
    (rate) => hat(rate, 0.25, 1.2),
    // Cymbal: the metallic tone through two bands, with a long decay.
    (rate) => {
      const metal = squares(rate, 3, METAL_808);
      const high = filter(Float32Array.from(metal), rate, ['bandpass', 8000, 0.8], ['highpass', 5000, 0.7]);
      const low = filter(Float32Array.from(metal), rate, ['bandpass', 3500, 1.2]);
      return finish(shape(mix(high, low, 0.4), rate, (t) => 0.6 * Math.exp(-t / 0.3) + 0.4 * Math.exp(-t / 0.9)), rate);
    },
  ]),
};
