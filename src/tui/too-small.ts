// What the app shows instead of a screen when the terminal is too small.
// It says which way to resize (wider, taller or both), then a meter per
// size that fills up as the window grows, with how many more columns or
// rows it needs, and the keys that still work. It redraws on every
// resize, so the meters follow the window as it is dragged, and the app
// comes back by itself once both are full.
//
// It degrades in steps: the logo goes first, then the box round the
// meters (and the meters' bars shrink), and on a tiny terminal it is
// just the lines that fit, the most useful first.

import { drawBox, type BoxRow } from './box';
import { drawLogo, LOGO_HEIGHT, LOGO_WIDTH } from './logo';
import { Painter, type Segment } from './painter';
import type { CellBuffer } from './screen';
import { theme as T } from './theme';

export interface TooSmallState {
  need: { width: number; height: number };
  /** A message the app is showing (such as "Ctrl+Q again quits"), which has no status bar to go in here. */
  message?: { text: string; error: boolean } | null;
  /** For the zoom-out key: ⌘− on macOS, Ctrl− elsewhere. */
  platform?: NodeJS.Platform;
}

const BAR_MAX = 24;
const BAR_MIN = 8;

/** "Make the window wider", "taller" or "bigger", by what is short. */
export function tooSmallHeadline(have: { width: number; height: number }, need: { width: number; height: number }): string {
  const narrow = have.width < need.width;
  const short = have.height < need.height;
  return narrow && short ? 'Make the window bigger' : narrow ? 'Make the window wider' : 'Make the window taller';
}

const textWidth = (segs: Segment[]) => segs.reduce((n, [t]) => n + [...t].length, 0);

/** What a meter says after its numbers: ✓, or how much more it needs. */
function shortBy(have: number, need: number, unit: string): Segment {
  const more = need - have;
  // Padded to one width, so the box keeps its size while the window is dragged.
  return more <= 0 ? ['✓ ok'.padEnd(9), T.green, T.bg, true] : [`+${more} ${more === 1 ? unit.slice(0, -1) : unit}`.padEnd(9), T.amber, T.bg, true];
}

/** One size: "↔ width  ━━━━━━━━──── 60 / 70  +10 cols", the bar `bar` wide (0 leaves it out). */
function meter(arrow: string, label: string, have: number, need: number, unit: string, bar: number): Segment[] {
  const ok = have >= need;
  // Rounded down, so a bar is only full once the size is enough.
  const filled = ok ? bar : Math.min(bar - 1, Math.floor((have / need) * bar));
  const segs: Segment[] = [
    [`${arrow} `, ok ? T.green : T.amber, T.bg, true],
    [label.padEnd(8), T.label, T.bg],
  ];
  if (bar > 0) segs.push(['━'.repeat(filled), ok ? T.green : T.amber, T.bg], ['─'.repeat(bar - filled), T.dim, T.bg], ['  ', T.text, T.bg]);
  segs.push([String(have).padStart(3), ok ? T.bright : T.red, T.bg, true], [` / ${need}`.padEnd(6), T.label, T.bg], ['  ', T.text, T.bg], shortBy(have, need, unit));
  return segs;
}

/** The keys that still work, as chips like the status bar's. */
function keyChips(platform: NodeJS.Platform): Segment[] {
  const zoom = platform === 'darwin' ? '⌘ −' : 'Ctrl −';
  return [
    [` ${zoom} `, T.bright, T.chip, true],
    [' zoom out   ', T.label, T.bg],
    [' Ctrl+Q ', T.bright, T.chip, true],
    [' quit', T.label, T.bg],
  ];
}

/** Paints `segs` on row `y`, centred in the buffer (or from `x` when given). */
function line(buf: CellBuffer, y: number, segs: Segment[], x?: number): void {
  if (y < 0 || y >= buf.height) return;
  const p = new Painter(buf, y, T.text, T.bg);
  p.x = x ?? Math.max(0, Math.floor((buf.width - textWidth(segs)) / 2));
  for (const [text, fg, bg, bold] of segs) p.put(text, fg, bg, bold);
}

export function drawTooSmall(buf: CellBuffer, state: TooSmallState): void {
  const { need } = state;
  const have = { width: buf.width, height: buf.height };
  const headline: Segment[] = [[tooSmallHeadline(have, need), T.bright, T.bg, true]];
  const sub: Segment[] = [[`trkr's screens are laid out for ${need.width}×${need.height} or more.`, T.label, T.bg]];
  const keys = keyChips(state.platform ?? process.platform);
  const message: Segment[] | null = state.message
    ? [[` ${state.message.text} `, state.message.error ? T.bg : T.bright, state.message.error ? T.red : T.chip, true]]
    : null;

  // The meters' box: as wide as the bars allow, up to BAR_MAX, a column
  // clear of each edge. A row is a space, the meter, and two spaces before
  // the bar's numbers; the box adds its borders and padding (4) and two
  // spaces on the right.
  const fixed = 1 + textWidth(meter('↔', 'width', have.width, need.width, 'cols', 0)) + 2 + 6;
  const bar = Math.max(BAR_MIN, Math.min(BAR_MAX, buf.width - 2 - fixed));
  const rows: BoxRow[] = [
    { segs: [[' ', T.text, T.bg], ...meter('↔', 'width', have.width, need.width, 'cols', bar)] },
    { segs: [[' ', T.text, T.bg], ...meter('↕', 'height', have.height, need.height, 'rows', bar)] },
  ];
  const boxWidth = Math.max(...rows.map((r) => textWidth(r.segs))) + 6;

  // headline, sub, blank, box (4), blank, keys, and the message under them
  const body = 9 + (message ? 2 : 0);
  if (buf.width >= boxWidth && buf.height >= body) {
    const withLogo = buf.width >= LOGO_WIDTH + 2 && buf.height >= body + LOGO_HEIGHT + 1;
    let y = Math.floor((buf.height - body - (withLogo ? LOGO_HEIGHT + 1 : 0)) / 2);
    if (withLogo) {
      drawLogo(buf, Math.floor((buf.width - LOGO_WIDTH) / 2), y);
      y += LOGO_HEIGHT + 1;
    }
    line(buf, y, headline);
    line(buf, y + 1, sub);
    drawBox(buf, Math.floor((buf.width - boxWidth) / 2), y + 3, boxWidth, 'WINDOW SIZE', T.label, rows, T.border);
    line(buf, y + 8, keys);
    if (message) line(buf, y + 10, message);
    return;
  }

  // No room for the box: as many lines as fit, the most useful first.
  const meters = [meter('↔', 'width', have.width, need.width, 'cols', 0), meter('↕', 'height', have.height, need.height, 'rows', 0)];
  const lines = [headline, ...meters, ...(message ? [message] : []), keys].slice(0, Math.max(1, buf.height));
  const left = Math.max(0, Math.floor((buf.width - Math.max(...meters.map(textWidth))) / 2));
  const top = Math.max(0, Math.floor((buf.height - lines.length) / 2));
  lines.forEach((segs, i) => line(buf, top + i, segs, meters.includes(segs) ? left : undefined));
}
