// A rounded box with a title in its top border, as on the mockups.

import { Painter, type Segment } from './painter';
import type { CellBuffer } from './screen';
import { theme as T } from './theme';

/** A row inside a box: its segments, and the background the rest of the row gets. */
export interface BoxRow {
  segs: Segment[];
  bg?: string;
}

/** The title and border colours of a box that has the keys, and of one that doesn't. */
export function boxColours(active: boolean): { title: string; border: string } {
  return active ? { title: T.bright, border: T.accent } : { title: T.label, border: T.border };
}

export function drawBox(
  buf: CellBuffer,
  x: number,
  y: number,
  width: number,
  title: string,
  titleColour: string,
  rows: BoxRow[],
  border: string = T.border,
): void {
  const line = (i: number) => {
    const p = new Painter(buf, y + i, T.text, T.bg);
    p.x = x;
    return p;
  };
  line(0).put('╭─ ', border).put(title, titleColour, T.bg, true).put(` ${'─'.repeat(Math.max(0, width - 5 - [...title].length))}╮`, border);
  rows.forEach((row, i) => {
    const p = line(i + 1).put('│ ', border);
    for (const [text, fg, bg, bold] of row.segs) p.put(text, fg, bg, bold);
    if (p.x < x + width - 2) p.put(' '.repeat(x + width - 2 - p.x), T.text, row.bg ?? T.bg);
    p.x = x + width - 2;
    p.put(' │', border);
  });
  line(rows.length + 1).put(`╰${'─'.repeat(width - 2)}╯`, border);
}
