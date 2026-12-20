// The trkr logo: a small "term" over the name, then the name as pixel
// letters, with a colour gradient from top to bottom, faint scanlines and
// a drop shadow, and a row of pattern cells under it. "term" makes the
// logo read as termtrkr, the name trkr has on npm.
//
// The letters are drawn on a pixel grid twice as tall as the text rows:
// each character cell shows two pixels with ▀, ▄ or █, using the text
// colour for the top pixel and the background colour for the bottom one,
// so the gradient and shadow stay sharp. LOGO is the plain-text version
// (the letters, no colour or shadow) for reuse anywhere; drawLogo()
// paints the full logo in the theme's colours.

import type { CellBuffer } from './screen';
import { instrumentColour, theme as T } from './theme';

/** The letters, 10 pixels tall; # is a filled pixel. */
const LETTERS: Record<'t' | 'r' | 'k', string[]> = {
  t: ['##########', '##########', '   ####   ', '   ####   ', '   ####   ', '   ####   ', '   ####   ', '   ####   ', '   ####   ', '   ####   '],
  r: ['#######  ', '######## ', '###   ###', '###   ###', '######## ', '#######  ', '###  ### ', '###   ###', '###   ###', '###   ###'],
  k: ['###   ###', '###  ### ', '### ###  ', '######   ', '#####    ', '######   ', '### ###  ', '###  ### ', '###   ###', '###   ###'],
};
const NAME = [LETTERS.t, LETTERS.r, LETTERS.k, LETTERS.r];
const LETTER_GAP = 2;
const PIXEL_ROWS = 10;
/** Every fourth pixel row of the letters is darker, like rows in a pattern. */
const SCANLINE = 4;

/** The word over the name, spaced out like a label. */
const HEADER = 't e r m';
/** Text rows above the pixel art: the header. */
export const LOGO_ART_TOP = 1;

/** Three tracks of one pattern row: note, instrument, volume, effect. */
const PATTERN = 'C-4 01 40 ...  E-4 02 .. 304  G-4 03 .. ...';

type Pixel = 'letter' | 'shadow' | null;

function buildPixels(): Pixel[][] {
  const nameWidth = NAME.reduce((w, l) => w + l[0]!.length, 0) + LETTER_GAP * (NAME.length - 1);
  // One more row and column than the letters, for their shadow.
  const width = nameWidth + 1;
  const grid: Pixel[][] = Array.from({ length: PIXEL_ROWS + 1 }, () => new Array<Pixel>(width).fill(null));
  let x = 0;
  for (const letter of NAME) {
    letter.forEach((row, y) => {
      [...row].forEach((c, i) => {
        if (c === '#') grid[y]![x + i] = 'letter';
      });
    });
    x += letter[0]!.length + LETTER_GAP;
  }
  // A shadow one pixel down and right of the letters, where nothing else is.
  for (let y = PIXEL_ROWS - 1; y >= 0; y--) {
    for (let px = width - 2; px >= 0; px--) {
      if (grid[y]![px] === 'letter' && !grid[y + 1]![px + 1]) grid[y + 1]![px + 1] = 'shadow';
    }
  }
  return grid;
}

const PIXELS = buildPixels();
const PIXEL_WIDTH = PIXELS[0]!.length;
/** Text rows the pixel art takes: two pixel rows each. */
const ART_ROWS = Math.ceil(PIXELS.length / 2);

const pixel = (x: number, y: number): Pixel => PIXELS[y]?.[x] ?? null;
const solid = (p: Pixel) => p !== null && p !== 'shadow';

function build(): string[] {
  // The header sits over the T, centred on its bar.
  const headerPad = Math.floor((LETTERS.t[0]!.length - HEADER.length) / 2);
  const rows: string[] = [(' '.repeat(headerPad) + HEADER).padEnd(PIXEL_WIDTH)];
  for (let row = 0; row < ART_ROWS; row++) {
    let line = '';
    for (let x = 0; x < PIXEL_WIDTH; x++) {
      const top = solid(pixel(x, row * 2));
      const bottom = solid(pixel(x, row * 2 + 1));
      line += top && bottom ? '█' : top ? '▀' : bottom ? '▄' : ' ';
    }
    rows.push(line);
  }
  rows.push(' '.repeat(PIXEL_WIDTH));
  const pad = Math.floor((PIXEL_WIDTH - PATTERN.length) / 2);
  rows.push((' '.repeat(pad) + PATTERN).padEnd(PIXEL_WIDTH));
  return rows;
}

/** The logo as plain text, every line the same width. */
export const LOGO: readonly string[] = build();
export const LOGO_WIDTH = PIXEL_WIDTH;
export const LOGO_HEIGHT = LOGO.length;

/** `a` moved `t` of the way towards `b`; both are #rrggbb. */
export function mixHex(a: string, b: string, t: number): string {
  const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * t).toString(16).padStart(2, '0')).join('')}`;
}

/** The colour of one pixel of the art, or null for none. Read at draw time, so it follows the theme. */
export function pixelColour(x: number, y: number): string | null {
  const p = pixel(x, y);
  switch (p) {
    case null:
      return null;
    case 'shadow':
      return T.chip;
    case 'letter': {
      const colour = mixHex(T.accent2, T.accent, y / (PIXEL_ROWS - 1));
      return y % SCANLINE === SCANLINE - 1 ? mixHex(colour, T.bg, 0.35) : colour;
    }
  }
}

/** The colour of a character in the pattern row under the art. */
function patternColour(x: number, line: string): string {
  const start = line.length - line.trimStart().length;
  const col = (x - start) % 15; // each track is 13 characters and a 2-space gap
  const track = Math.floor((x - start) / 15);
  if ((line[x] ?? ' ') === '.') return T.dim;
  if (col < 3) return T.bright;
  if (col < 6) return instrumentColour(track + 1);
  if (col < 9) return T.vol;
  return col === 10 ? T.fx : T.fxArg;
}

/** What the logo shows at text cell (x, y): a character with its colours, or null for an empty cell. */
export function logoCell(x: number, y: number): { ch: string; fg: string; bg: string } | null {
  if (y < LOGO_ART_TOP) {
    const ch = [...(LOGO[y] ?? '')][x] ?? ' ';
    // The top colour of the letters' gradient, so "term" leads into them.
    return ch === ' ' ? null : { ch, fg: T.accent2, bg: T.bg };
  }
  const art = y - LOGO_ART_TOP;
  if (art < ART_ROWS) {
    const top = pixelColour(x, art * 2);
    const bottom = pixelColour(x, art * 2 + 1);
    if (!top && !bottom) return null;
    if (top === bottom) return { ch: '█', fg: top!, bg: T.bg };
    if (!bottom) return { ch: '▀', fg: top!, bg: T.bg };
    if (!top) return { ch: '▄', fg: bottom, bg: T.bg };
    return { ch: '▀', fg: top, bg: bottom };
  }
  const line = LOGO[y] ?? '';
  const ch = [...line][x] ?? ' ';
  return ch === ' ' ? null : { ch, fg: patternColour(x, line), bg: T.bg };
}

/** Paints the logo with its top left corner at (x, y). */
export function drawLogo(buf: CellBuffer, x: number, y: number): void {
  for (let row = 0; row < LOGO_HEIGHT; row++) {
    for (let col = 0; col < LOGO_WIDTH; col++) {
      const cell = logoCell(col, row);
      if (cell) buf.set(x + col, y + row, cell.ch, cell.fg, cell.bg, false);
    }
  }
}
