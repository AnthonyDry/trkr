// The OUTPUT display shared by the Pattern sidebar and the Song screen: an
// oscilloscope of the final mixed output drawn in braille, left and right
// meters with a peak-hold marker, and how hard the master limiter is
// working. The audio worker sends the data with each status (see
// EngineStatus in src/audio/protocol.ts); the peak hold lives here, on the
// UI side, because it only matters for drawing.

import type { EngineStatus } from '../audio/protocol';
import type { BoxRow } from './box';
import type { Segment } from './painter';
import { theme as T } from './theme';

/** Text rows the scope takes; each braille cell is 2 dots wide and 4 high. */
export const SCOPE_ROWS = 4;
/** The meters' range: -36 dB to full scale, as the track meters. */
export const METER_FLOOR_DB = -36;
/** How long a peak-hold marker stays put before it falls. */
export const PEAK_HOLD_MS = 1000;
/** How fast it falls after that. */
export const PEAK_FALL_DB_PER_SECOND = 24;
/** Below this the limiter is taken as idle; it would show as -0.0 dB. */
const LIMIT_SHOWN_DB = 0.05;
/** At this much gain reduction or more the readout turns red. */
const LIMIT_RED_DB = 3;

const SIDEBAR_SCOPE_COLUMNS = 21;
/** 2 dB a cell, 3 cells to each 6 dB step of the track meters. */
const SIDEBAR_METER_CELLS = 18;
/** 1.5 dB a cell, 4 cells to each 6 dB step. */
const BOX_METER_CELLS = 24;
/** Lines the Song screen's OUTPUT box takes, borders included. */
export const OUTPUT_BOX_HEIGHT = SCOPE_ROWS + 2;

/** What the output display needs to draw itself. */
export interface OutputView {
  playing: boolean;
  status: EngineStatus | null;
  /** Peak-hold levels for left and right, 0–1. */
  hold: [number, number];
}

// Braille dot bits by [dot row][dot column] within a cell (U+2800 + bits).
const DOTS = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
];

/**
 * Draws `samples` (-1 to 1, oldest first) as a line in braille, `columns`
 * cells wide and `rows` high, zero in the middle and full scale at the
 * edges. Each dot column takes the sample at its place, interpolated, and
 * the gap to the previous dot column is filled so the line never breaks.
 * Empty cells are spaces.
 */
export function brailleScope(samples: ArrayLike<number>, columns: number, rows = SCOPE_ROWS): string[] {
  const width = columns * 2;
  const height = rows * 4;
  const cells = new Array<number>(columns * rows).fill(0);
  const last = samples.length - 1;
  let prev: number | null = null;
  for (let x = 0; x < width; x++) {
    const v = sampleAt(samples, width > 1 ? (x * last) / (width - 1) : 0);
    const y = Math.round(((1 - v) / 2) * (height - 1));
    const from = prev === null ? y : Math.min(prev, y);
    const to = prev === null ? y : Math.max(prev, y);
    for (let d = from; d <= to; d++) {
      const cell = Math.floor(d / 4) * columns + Math.floor(x / 2);
      cells[cell] = cells[cell]! | DOTS[d % 4]![x % 2]!;
    }
    prev = y;
  }
  return Array.from({ length: rows }, (_, r) =>
    cells
      .slice(r * columns, (r + 1) * columns)
      .map((bits) => (bits === 0 ? ' ' : String.fromCharCode(0x2800 + bits)))
      .join(''),
  );
}

/** The sample at fractional index `at`, linearly interpolated and kept within ±1. */
function sampleAt(samples: ArrayLike<number>, at: number): number {
  if (samples.length === 0) return 0;
  const i = Math.floor(at);
  const a = samples[i] ?? 0;
  const b = samples[Math.min(i + 1, samples.length - 1)] ?? a;
  const v = a + (b - a) * (at - i);
  return Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
}

/** How many of a meter's `cells` a level lights, on the -36 to 0 dB scale. */
export function meterCells(level: number, cells: number): number {
  if (!(level > 0)) return 0;
  const db = 20 * Math.log10(level);
  return Math.max(0, Math.min(cells, Math.ceil(((db - METER_FLOOR_DB) * cells) / -METER_FLOOR_DB)));
}

/**
 * The colour of cell `index` of a meter `cells` long. In six equal steps,
 * as the track meters: three green, two amber, then red for the top 6 dB.
 */
export function meterColour(index: number, cells: number): string {
  const step = Math.floor((index * 6) / cells);
  return step < 3 ? T.green : step < 5 ? T.amber : T.red;
}

/** A meter bar: lit cells up to `level`, and one lit cell for the peak hold above it. */
export function meterBar(level: number, hold: number, cells: number): Segment[] {
  const lit = meterCells(level, cells);
  const peak = meterCells(hold, cells) - 1;
  return Array.from({ length: cells }, (_, k): Segment => ['■', k < lit || k === peak ? meterColour(k, cells) : T.meterOff, T.bg]);
}

/** How much the limiter turned the output down, in dB (0 when it did nothing). */
export function limiterReduction(gain: number): number {
  return gain > 0 && gain < 1 ? -20 * Math.log10(gain) : 0;
}

/** `LIMIT −2.4 dB` in amber, or red from 3 dB, while limiting; a dim `LIMIT  —` otherwise. */
export function limiterSegment(view: OutputView): Segment {
  const db = view.playing && view.status ? limiterReduction(view.status.limiterGain) : 0;
  if (db < LIMIT_SHOWN_DB) return ['LIMIT  —', T.dim, T.bg];
  return [`LIMIT −${Math.min(db, 99.9).toFixed(1)} dB`, db >= LIMIT_RED_DB ? T.red : T.amber, T.bg, true];
}

/** The scope's rows: the output in accent2 while playing, a dim centre line while stopped. */
export function scopeRows(view: OutputView, columns: number): Segment[] {
  const live = view.playing && view.status !== null;
  const rows = brailleScope(live ? view.status!.wave : [], columns);
  return rows.map((text): Segment => [text, live ? T.accent2 : T.dim, T.bg]);
}

function meterLevels(view: OutputView): { left: number; right: number; hold: [number, number] } {
  if (!view.playing || !view.status) return { left: 0, right: 0, hold: [0, 0] };
  return { left: view.status.peakLeft, right: view.status.peakRight, hold: view.hold };
}

/**
 * The Pattern sidebar's OUTPUT section, 22 columns wide: the title with the
 * limiter readout at its right, the 4-row scope, then the L and R meters.
 */
export function outputSidebarLines(view: OutputView, width: number): Segment[][] {
  const limit = limiterSegment(view);
  const title = ' OUTPUT';
  const pad = Math.max(1, width - [...title].length - [...limit[0]].length);
  const { left, right, hold } = meterLevels(view);
  return [
    [[title, T.label, T.bg, true], [' '.repeat(pad), T.text, T.bg], limit],
    ...scopeRows(view, SIDEBAR_SCOPE_COLUMNS).map((row): Segment[] => [[' ', T.text, T.bg], row]),
    [[' L ', T.label, T.bg], ...meterBar(left, hold[0], SIDEBAR_METER_CELLS)],
    [[' R ', T.label, T.bg], ...meterBar(right, hold[1], SIDEBAR_METER_CELLS)],
  ];
}

/** dB labels under a meter `cells` long, at -36, -24, -12 and 0. */
export function meterScale(cells: number): string {
  const line = new Array<string>(cells).fill(' ');
  for (const db of [-36, -24, -12, 0]) {
    const label = db === 0 ? '0' : `−${-db}`;
    const at = Math.min(cells - label.length, Math.round(((db - METER_FLOOR_DB) / -METER_FLOOR_DB) * cells));
    [...label].forEach((ch, i) => (line[at + i] = ch));
  }
  return line.join('');
}

/**
 * The rows inside the Song screen's OUTPUT box, `inner` columns wide: the
 * scope on the left, and beside it the L and R meters, their dB scale and
 * the limiter readout.
 */
export function outputBoxRows(view: OutputView, inner: number): BoxRow[] {
  const side = 2 + BOX_METER_CELLS;
  const gap = 3;
  const scope = scopeRows(view, Math.max(8, inner - side - gap));
  const { left, right, hold } = meterLevels(view);
  const beside: Segment[][] = [
    [['L ', T.label, T.bg], ...meterBar(left, hold[0], BOX_METER_CELLS)],
    [['R ', T.label, T.bg], ...meterBar(right, hold[1], BOX_METER_CELLS)],
    [['  ', T.text, T.bg], [meterScale(BOX_METER_CELLS), T.dim, T.bg]],
    [['  ', T.text, T.bg], limiterSegment(view)],
  ];
  return scope.map((row, i) => ({ segs: [row, [' '.repeat(gap), T.text, T.bg], ...beside[i]!] }));
}

/**
 * Peak-hold markers for the left and right meters: each holds the highest
 * level for PEAK_HOLD_MS, then falls at PEAK_FALL_DB_PER_SECOND until a
 * louder level catches it.
 */
export class PeakHold {
  private peaks: [number, number] = [0, 0];
  private at: [number, number] = [0, 0];

  update(levels: [number, number], now: number): void {
    for (const i of [0, 1] as const) {
      if (levels[i] >= this.level(i, now)) {
        this.peaks[i] = levels[i];
        this.at[i] = now;
      }
    }
  }

  levels(now: number): [number, number] {
    return [this.level(0, now), this.level(1, now)];
  }

  reset(): void {
    this.peaks = [0, 0];
    this.at = [0, 0];
  }

  private level(i: 0 | 1, now: number): number {
    const falling = (now - this.at[i] - PEAK_HOLD_MS) / 1000;
    if (falling <= 0) return this.peaks[i];
    return this.peaks[i] * 10 ** ((-PEAK_FALL_DB_PER_SECOND * falling) / 20);
  }
}
