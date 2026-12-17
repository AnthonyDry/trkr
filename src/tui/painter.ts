// Writes styled text along one line of a CellBuffer, left to right, the way
// the mockups are built: put() text, fillTo() a column, right() align.

import type { CellBuffer } from './screen';

export type Segment = [text: string, fg: string, bg: string, bold?: boolean];

export class Painter {
  x = 0;

  constructor(
    private readonly buf: CellBuffer,
    readonly y: number,
    private readonly text: string,
    private readonly bg: string,
  ) {}

  put(text: string, fg = this.text, bg = this.bg, bold = false): this {
    for (const ch of text) {
      this.buf.set(this.x, this.y, ch, fg, bg, bold);
      this.x++;
    }
    return this;
  }

  fillTo(column: number): this {
    if (column > this.x) this.put(' '.repeat(column - this.x));
    return this;
  }

  /**
   * Right-aligns the segments to end at `end`. Drops segments from the end
   * of the list until the rest fits after what is already on the line.
   */
  right(segments: Segment[], end = this.buf.width): this {
    for (let n = segments.length; n > 0; n--) {
      const part = segments.slice(0, n);
      const width = part.reduce((w, [t]) => w + [...t].length, 0);
      if (end - width >= this.x) {
        this.fillTo(end - width);
        for (const [t, fg, bg, bold] of part) this.put(t, fg, bg, bold);
        return this;
      }
    }
    return this;
  }
}
