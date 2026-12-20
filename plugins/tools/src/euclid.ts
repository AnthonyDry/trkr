// Spreads a number of hits as evenly as possible over a number of steps
// (a Euclidean rhythm, as in "tresillo" = 3 hits over 8 steps), repeated
// down the block. Each hit is the column's first note, with its instrument
// and volume, or C-4 when the column has no note.

import type { PatternTool } from '@termtrkr/plugin-api';
import { byColumn, DEFAULT_NOTE, emptyCell, isNote } from './cells';

/** Whether step `i` of a `pulses`-over-`steps` rhythm, turned `rotate` steps later, is a hit. */
export function euclidHit(i: number, pulses: number, steps: number, rotate: number): boolean {
  const at = (((i - rotate) % steps) + steps) % steps;
  return (at * pulses) % steps < pulses;
}

export const euclid: PatternTool = {
  id: 'euclid',
  name: 'Euclid',
  description: 'Spreads hits evenly over the steps, repeated down the block. Uses the first note in each track, or C-4. Replaces what was there.',
  params: [
    { kind: 'number', id: 'pulses', name: 'hits', min: 1, max: 64, default: 4 },
    { kind: 'number', id: 'steps', name: 'steps', min: 1, max: 64, default: 16 },
    { kind: 'number', id: 'rotate', name: 'rotate', min: 0, max: 63, default: 0 },
  ],
  run: ({ cells, params }) => {
    const steps = params.steps as number;
    const pulses = Math.min(params.pulses as number, steps);
    const rotate = params.rotate as number;
    return byColumn(cells, (column) => {
      const first = column.find(isNote);
      const hit = first ? { ...first } : { ...emptyCell(), note: DEFAULT_NOTE };
      return column.map((_, i) => (euclidHit(i, pulses, steps, rotate) ? { ...hit } : emptyCell()));
    });
  },
};
