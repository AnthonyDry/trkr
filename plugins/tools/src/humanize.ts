// Nudges the volume of each note up or down by a random amount, so a run
// of identical hits sounds less mechanical. The randomness comes from the
// seed, so the same seed always gives the same result.

import type { PatternTool } from '@termtrkr/plugin-api';
import { byColumn, clamp, isNote, MAX_VOLUME } from './cells';

/** A small seeded random number generator (mulberry32): numbers from 0 up to 1. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const humanize: PatternTool = {
  id: 'humanize',
  name: 'Humanize',
  description: 'Moves the volume of each note up or down by up to the amount. A note with no volume counts as 40. Change the seed for a different result.',
  params: [
    { kind: 'number', id: 'amount', name: 'amount', min: 0, max: 32, default: 8 },
    { kind: 'number', id: 'seed', name: 'seed', min: 0, max: 999, default: 1, bigStep: 10 },
  ],
  run: ({ cells, params }) => {
    const amount = params.amount as number;
    const random = seeded(params.seed as number);
    return byColumn(cells, (column) =>
      column.map((cell) => {
        if (!isNote(cell)) return cell;
        const offset = Math.round((random() * 2 - 1) * amount);
        return { ...cell, vol: clamp((cell.vol ?? MAX_VOLUME) + offset, 0, MAX_VOLUME) };
      }),
    );
  },
};
