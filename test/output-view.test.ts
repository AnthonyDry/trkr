import { describe, expect, it } from 'vitest';
import {
  brailleScope,
  limiterReduction,
  limiterSegment,
  meterBar,
  meterCells,
  meterColour,
  meterScale,
  outputBoxRows,
  outputSidebarLines,
  PEAK_HOLD_MS,
  PeakHold,
  type OutputView,
} from '../src/tui/output-view';
import { meterSegments } from '../src/tui/screens/pattern';
import { NIGHT } from '../src/tui/theme';
import { engineStatus } from './app-harness';

const width = (segs: [string, ...unknown[]][]) => segs.reduce((w, [t]) => w + [...t].length, 0);

describe('brailleScope', () => {
  it('draws silence as a flat line across the middle, 4 rows of the width asked for', () => {
    const rows = brailleScope(new Array(64).fill(0), 21);
    expect(rows).toEqual([' '.repeat(21), ' '.repeat(21), '⠉'.repeat(21), ' '.repeat(21)]);
    // No samples at all is silence too.
    expect(brailleScope([], 21)).toEqual(rows);
  });

  it('puts full scale at the top and bottom edges, and clips past it', () => {
    expect(brailleScope([1, 1], 3)[0]).toBe('⠉⠉⠉');
    expect(brailleScope([-1, -1], 3)[3]).toBe('⣀⣀⣀');
    expect(brailleScope([5, 5], 3)).toEqual(brailleScope([1, 1], 3));
    expect(brailleScope([NaN, NaN], 3)).toEqual(brailleScope([0, 0], 3));
  });

  it('fills the gap between neighbouring points, so a jump from top to bottom is one unbroken column', () => {
    const rows = brailleScope([1, -1], 1);
    expect(rows).toEqual(['⢹', '⢸', '⢸', '⢸']);
  });

  it('draws a sine as one continuous line: every dot column has a dot, and steps connect', () => {
    const sine = Array.from({ length: 128 }, (_, i) => Math.sin((i / 128) * 4 * Math.PI));
    const rows = brailleScope(sine, 21);
    expect(rows.every((r) => [...r].length === 21)).toBe(true);
    // Read the dots back: each dot column's lit dot rows must touch the previous column's.
    const lit = (x: number) => {
      const out: number[] = [];
      for (let d = 0; d < 16; d++) {
        const code = rows[Math.floor(d / 4)]!.codePointAt(Math.floor(x / 2))! - 0x2800;
        const bit = [[0x01, 0x08], [0x02, 0x10], [0x04, 0x20], [0x40, 0x80]][d % 4]![x % 2]!;
        if (code > 0 && code & bit) out.push(d);
      }
      return out;
    };
    for (let x = 0; x < 42; x++) {
      expect(lit(x).length).toBeGreaterThan(0);
      if (x > 0) {
        const [a, b] = [lit(x - 1), lit(x)];
        expect(Math.min(...b)).toBeLessThanOrEqual(Math.max(...a) + 1);
        expect(Math.max(...b)).toBeGreaterThanOrEqual(Math.min(...a) - 1);
      }
    }
    // It reaches near both edges.
    expect(rows[0]!.trim()).not.toBe('');
    expect(rows[3]!.trim()).not.toBe('');
  });
});

describe('meters', () => {
  it('use the track meters’ scale: -36 dB to 0 dB, so 6 cells agree with meterSegments', () => {
    for (let db = -48; db <= 3; db += 0.5) {
      const level = 10 ** (db / 20);
      expect(meterCells(level, 6)).toBe(meterSegments(level));
      // 18 cells are 2 dB each, 3 to each segment.
      expect(Math.ceil(meterCells(level, 18) / 3)).toBe(meterSegments(level));
    }
    expect(meterCells(0, 18)).toBe(0);
    expect(meterCells(10 ** (-37 / 20), 18)).toBe(0);
    expect(meterCells(1, 18)).toBe(18);
    expect(meterCells(2, 18)).toBe(18);
    expect(meterCells(10 ** (-6 / 20), 18)).toBe(15);
  });

  it('go green, then amber, then red for the top 6 dB', () => {
    const colours = Array.from({ length: 18 }, (_, k) => meterColour(k, 18));
    expect(colours).toEqual([...new Array(9).fill(NIGHT.green), ...new Array(6).fill(NIGHT.amber), ...new Array(3).fill(NIGHT.red)]);
  });

  it('light a peak-hold cell above the level', () => {
    const bar = meterBar(10 ** (-30 / 20), 10 ** (-10 / 20), 18);
    expect(bar).toHaveLength(18);
    const lit = bar.map(([, fg]) => fg !== NIGHT.meterOff);
    // 3 cells for -30 dB, then the hold marker alone in the 13th cell, -12 to -10 dB.
    expect(lit.map((on) => (on ? '■' : '·')).join('')).toBe('■■■·········■·····');
    expect(bar[12]![1]).toBe(NIGHT.amber);
  });

  it('labels the scale at -36, -24, -12 and 0 dB', () => {
    expect(meterScale(24)).toBe('−36     −24     −12    0');
  });
});

describe('the limiter readout', () => {
  const view = (limiterGain: number, playing = true): OutputView => ({ playing, status: engineStatus({ playing, limiterGain }), hold: [0, 0] });

  it('turns gain into dB of reduction', () => {
    expect(limiterReduction(1)).toBe(0);
    expect(limiterReduction(0.5)).toBeCloseTo(6.02, 2);
  });

  it('shows the reduction in amber, red from 3 dB, and a dim dash when idle or stopped', () => {
    expect(limiterSegment(view(10 ** (-2.4 / 20)))).toEqual(['LIMIT −2.4 dB', NIGHT.amber, NIGHT.bg, true]);
    expect(limiterSegment(view(0.5))).toEqual(['LIMIT −6.0 dB', NIGHT.red, NIGHT.bg, true]);
    expect(limiterSegment(view(1))).toEqual(['LIMIT  —', NIGHT.dim, NIGHT.bg]);
    expect(limiterSegment(view(0.9999))[0]).toBe('LIMIT  —');
    expect(limiterSegment(view(0.5, false))[0]).toBe('LIMIT  —');
  });
});

describe('layout', () => {
  const loud: OutputView = {
    playing: true,
    status: engineStatus({ playing: true, wave: [1, -1, 1, -1], peakLeft: 1, peakRight: 1, limiterGain: 0.01 }),
    hold: [1, 1],
  };

  it('keeps the sidebar lines within 22 columns, even at the widest readout', () => {
    const lines = outputSidebarLines(loud, 22);
    expect(lines).toHaveLength(7);
    for (const line of lines) expect(width(line)).toBeLessThanOrEqual(22);
    expect(width(lines[0]!)).toBe(22);
  });

  it('fits the Song box rows to the inner width, the meters reaching its right edge', () => {
    for (const inner of [39, 61, 93]) {
      const rows = outputBoxRows(loud, inner);
      expect(rows).toHaveLength(4);
      for (const row of rows) expect(width(row.segs)).toBeLessThanOrEqual(inner);
      expect(width(rows[0]!.segs)).toBe(inner);
    }
  });
});

describe('PeakHold', () => {
  it('holds the highest level for a second, then falls until a louder level catches it', () => {
    const hold = new PeakHold();
    hold.update([0.8, 0.2], 0);
    hold.update([0.1, 0.1], 500);
    expect(hold.levels(PEAK_HOLD_MS)).toEqual([0.8, 0.2]);
    // Half a second into the fall: 12 dB lower.
    const [left] = hold.levels(PEAK_HOLD_MS + 500);
    expect(20 * Math.log10(left / 0.8)).toBeCloseTo(-12, 5);
    hold.update([0.5, 0.1], PEAK_HOLD_MS + 500);
    expect(hold.levels(PEAK_HOLD_MS + 500)[0]).toBe(0.5);
    hold.reset();
    expect(hold.levels(5000)).toEqual([0, 0]);
  });
});
