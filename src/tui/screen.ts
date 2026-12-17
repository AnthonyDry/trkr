// A grid of styled cells, and a renderer that sends a terminal only the
// cells that changed since the last frame.

export interface Style {
  fg: string; // #rrggbb
  bg: string;
  bold: boolean;
}

export class CellBuffer {
  readonly chars: string[];
  readonly fg: string[];
  readonly bg: string[];
  readonly bold: Uint8Array;

  constructor(
    readonly width: number,
    readonly height: number,
    fill: Style = { fg: '#ffffff', bg: '#000000', bold: false },
  ) {
    const n = width * height;
    this.chars = new Array<string>(n).fill(' ');
    this.fg = new Array<string>(n).fill(fill.fg);
    this.bg = new Array<string>(n).fill(fill.bg);
    this.bold = new Uint8Array(n).fill(fill.bold ? 1 : 0);
  }

  set(x: number, y: number, ch: string, fg: string, bg: string, bold: boolean): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = y * this.width + x;
    this.chars[i] = ch;
    this.fg[i] = fg;
    this.bg[i] = bg;
    this.bold[i] = bold ? 1 : 0;
  }

  get(x: number, y: number): { ch: string } & Style {
    const i = y * this.width + x;
    return { ch: this.chars[i] ?? ' ', fg: this.fg[i] ?? '', bg: this.bg[i] ?? '', bold: this.bold[i] === 1 };
  }

  /** The characters only, one string per line. */
  lines(): string[] {
    const out: string[] = [];
    for (let y = 0; y < this.height; y++) out.push(this.chars.slice(y * this.width, (y + 1) * this.width).join(''));
    return out;
  }
}

/**
 * The ANSI output that turns `prev` into `next` on screen. With no `prev`
 * (the first frame, or after a resize) every cell is drawn.
 */
export function renderDiff(prev: CellBuffer | null, next: CellBuffer): string {
  const same = prev && prev.width === next.width && prev.height === next.height ? prev : null;
  let out = '';
  let style = '';
  let atX = -1;
  let atY = -1;
  for (let y = 0; y < next.height; y++) {
    for (let x = 0; x < next.width; x++) {
      const i = y * next.width + x;
      if (
        same &&
        same.chars[i] === next.chars[i] &&
        same.fg[i] === next.fg[i] &&
        same.bg[i] === next.bg[i] &&
        same.bold[i] === next.bold[i]
      ) {
        continue;
      }
      if (x !== atX || y !== atY) out += `\x1b[${y + 1};${x + 1}H`;
      const sgr = sgrFor(next.fg[i]!, next.bg[i]!, next.bold[i] === 1);
      if (sgr !== style) {
        out += sgr;
        style = sgr;
      }
      out += next.chars[i];
      atX = x + 1;
      atY = y;
    }
  }
  return out ? `${out}\x1b[0m` : '';
}

function sgrFor(fg: string, bg: string, bold: boolean): string {
  return `\x1b[0;${bold ? '1;' : ''}38;2;${rgb(fg)};48;2;${rgb(bg)}m`;
}

function rgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255};${(n >> 8) & 255};${n & 255}`;
}
