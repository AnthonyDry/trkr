// Fills the empty rows after each note with the notes of a chord built on
// it, until the next note or note-off: a tracker arpeggio written out as
// real notes, so each one can be edited afterwards.

import type { Cell, PatternTool } from '@termtrkr/plugin-api';
import { byColumn, isNote, NOTE_OFF } from './cells';

export const CHORDS: Record<string, number[]> = {
  major: [0, 4, 7],
  minor: [0, 3, 7],
  maj7: [0, 4, 7, 11],
  min7: [0, 3, 7, 10],
  power: [0, 7, 12],
  octave: [0, 12],
};

export const DIRECTIONS = ['up', 'down', 'up-down'] as const;

/**
 * The semitone offsets an arpeggio steps through, in order, before it
 * repeats. Each starts on the root, which is the note already in the
 * pattern: down goes root, top, then down through the rest.
 */
export function arpeggioSteps(chord: number[], direction: string): number[] {
  if (direction === 'down') return [chord[0]!, ...chord.slice(1).reverse()];
  if (direction === 'up-down') return chord.length > 2 ? [...chord, ...chord.slice(1, -1).reverse()] : chord;
  return chord;
}

export const arpeggiate: PatternTool = {
  id: 'arpeggiate',
  name: 'Arpeggiate',
  description: 'Fills the empty rows after each note with the notes of a chord on it, until the next note or note-off.',
  params: [
    { kind: 'choice', id: 'chord', name: 'chord', options: Object.keys(CHORDS) },
    { kind: 'choice', id: 'direction', name: 'direction', options: [...DIRECTIONS] },
    { kind: 'number', id: 'rate', name: 'rows per note', min: 1, max: 16, default: 1 },
  ],
  run: ({ cells, params }) => {
    const steps = arpeggioSteps(CHORDS[params.chord as string] ?? CHORDS.major!, params.direction as string);
    const rate = params.rate as number;
    return byColumn(cells, (column) => {
      const out = column.map((c) => ({ ...c }));
      let root: Cell | null = null;
      let since = 0;
      for (const cell of out) {
        if (isNote(cell)) {
          root = cell;
          since = 0;
        } else if (cell.note === NOTE_OFF) {
          root = null;
        } else if (root && cell.note === null) {
          since += 1;
          if (since % rate !== 0) continue;
          const note = root.note! + steps[(since / rate) % steps.length]!;
          if (note <= 127) Object.assign(cell, { note, inst: root.inst });
        }
      }
      return out;
    });
  },
};
