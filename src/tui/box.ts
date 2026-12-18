// A rounded box with a title in its top border, as on the mockups.

import { Painter, type Segment } from './painter';
import type { CellBuffer } from './screen';
import { theme as T } from './theme';

/** A row inside a box: its segments, and the background the rest of the row gets. */
export interface BoxRow {
  segs: Segment[];
  bg?: string;
}

export function drawBox(buf: CellBuffer, x: number, y: number, width: number, title: string, titleColour: string, rows: BoxRow[]): void {
  const line = (i: number) => {
    const p = new Painter(buf, y + i, T.text, T.bg);
    p.x = x;
    return p;
  };
  line(0).put('╭─ ', T.border).put(title, titleColour, T.bg, true).put(` ${'─'.repeat(Math.max(0, width - 5 - [...title].length))}╮`, T.border);
  rows.forEach((row, i) => {
    const p = line(i + 1).put('│ ', T.border);
    for (const [text, fg, bg, bold] of row.segs) p.put(text, fg, bg, bold);
    if (p.x < x + width - 2) p.put(' '.repeat(x + width - 2 - p.x), T.text, row.bg ?? T.bg);
    p.x = x + width - 2;
    p.put(' │', T.border);
  });
  line(rows.length + 1).put(`╰${'─'.repeat(width - 2)}╯`, T.border);
}
