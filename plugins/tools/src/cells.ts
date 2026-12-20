// Helpers the tools share. Each tool works on one track at a time: a
// column of the block, top to bottom.

import type { Cell } from '@termtrkr/plugin-api';

export const NOTE_OFF = -1;
export const MAX_VOLUME = 0x40;
/** C-4, for tools that need a note when the block has none. */
export const DEFAULT_NOTE = 60;

export const emptyCell = (): Cell => ({ note: null, inst: null, vol: null, fx: null });

export const isNote = (cell: Cell): boolean => cell.note !== null && cell.note !== NOTE_OFF;

/** Runs `fn` on each track's column and puts the results back as rows. */
export function byColumn(cells: Cell[][], fn: (column: Cell[]) => Cell[]): Cell[][] {
  const width = cells[0]?.length ?? 0;
  const columns = Array.from({ length: width }, (_, t) => fn(cells.map((row) => row[t]!)));
  return cells.map((_, r) => columns.map((column) => column[r]!));
}

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
