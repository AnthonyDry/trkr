// Lo-fi Dust, version 1: the 808's drums filtered, bit-reduced, held at a
// lower rate and laid on a little noise. Ten drums: no cowbell, no conga.

import { kit808 } from './kit808';
import { crush, filter, finish, holdSamples, mix, noise, saturate } from './synth';
import { standardDrums, type KitDefinition } from './drums';

const MISSING = new Set([7, 9]);

function dusty(render: (rate: number) => Float32Array, seed: number) {
  return (rate: number) => {
    const s = filter(render(rate), rate, ['lowpass', 3800, 0.8]);
    holdSamples(s, Math.max(1, Math.round(rate / 14000)));
    crush(saturate(s, 1.6), 7);
    mix(s, filter(noise(rate, s.length / rate, seed), rate, ['bandpass', 2500, 0.5]), 0.015);
    return finish(s, rate, 0.85);
  };
}

export const lofi: KitDefinition = {
  id: 'lofi',
  version: 1,
  name: 'Lo-fi Dust',
  drums: standardDrums(kit808.drums.map((drum, i) => (drum && !MISSING.has(i) ? dusty(drum.render, 100 + i) : null))),
};
