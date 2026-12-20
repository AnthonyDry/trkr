import { describe, expect, it } from 'vitest';
import { PluginRegistry } from '../../../src/plugins/registry';
import { runPatternTool, defaultParams } from '../../../src/plugins/run';
import { createStarterSong } from '../../../src/core/demo';
import type { Cell, PatternTool, ToolParams } from '@termtrkr/plugin-api';
import plugin, { TOOLS } from '../src/index';
import { arpeggiate, arpeggioSteps } from '../src/arpeggiate';
import { emptyCell, NOTE_OFF } from '../src/cells';
import { euclid, euclidHit } from '../src/euclid';
import { humanize, seeded } from '../src/humanize';
import { reverse } from '../src/reverse';

const note = (n: number, extra: Partial<Cell> = {}): Cell => ({ ...emptyCell(), note: n, ...extra });
/** A one-track block from a list of notes (null = empty row). */
const column = (...notes: (number | null)[]): Cell[][] => notes.map((n) => [n === null ? emptyCell() : note(n)]);
const run = (tool: PatternTool, cells: Cell[][], params: ToolParams = {}) =>
  tool.run({ cells, rowsPerBeat: 4, bpm: 120, params: { ...defaultParams(tool), ...params } });
const notes = (cells: Cell[][], track = 0) => cells.map((row) => row[track]!.note);

describe('the tools plugin', () => {
  it('registers every tool, and each passes trkr’s checks', () => {
    const registry = new PluginRegistry();
    plugin.activate(registry.hostFor('@termtrkr/plugin-tools'));
    expect(registry.tools.map((t) => t.tool.id)).toEqual(['euclid', 'arpeggiate', 'humanize', 'reverse']);
  });

  it('lists the same tools in its manifest', async () => {
    const pkg = (await import('../package.json', { with: { type: 'json' } })).default;
    expect(pkg.trkr.contributes.patternTools).toEqual(TOOLS.map((t) => t.id));
  });

  it('gives trkr a block it accepts, for every tool on a real pattern', () => {
    const song = createStarterSong();
    const target = { pattern: 0, rows: [0, 15] as [number, number], tracks: [0, 5] as [number, number] };
    for (const tool of TOOLS) expect(() => runPatternTool(song, tool, target, defaultParams(tool))).not.toThrow();
  });
});

describe('Euclid', () => {
  const pattern = (pulses: number, steps: number, rotate = 0) =>
    Array.from({ length: steps }, (_, i) => (euclidHit(i, pulses, steps, rotate) ? 'x' : '.')).join('');

  it('spreads hits evenly', () => {
    expect(pattern(4, 16)).toBe('x...x...x...x...');
    expect(pattern(3, 8)).toBe('x..x..x.');
    expect(pattern(5, 8)).toBe('x.x.xx.x');
    expect(pattern(3, 8, 1)).toBe('.x..x..x');
  });

  it('repeats the rhythm with the first note of each track', () => {
    const cells = column(null, 62, null, null, null, null, null, null);
    cells[1]![0]!.inst = 3;
    const out = run(euclid, cells, { pulses: 2, steps: 4 });
    expect(notes(out)).toEqual([62, null, 62, null, 62, null, 62, null]);
    expect(out[0]![0]).toEqual({ note: 62, inst: 3, vol: null, fx: null });
  });

  it('uses C-4 in an empty track', () => {
    expect(notes(run(euclid, column(null, null), { pulses: 1, steps: 2 }))).toEqual([60, null]);
  });
});

describe('Arpeggiate', () => {
  it('fills the rows after a note with its chord until the next note or note-off', () => {
    const cells = column(60, null, null, null, 50, null, null, null);
    cells[6]![0] = note(NOTE_OFF);
    expect(notes(run(arpeggiate, cells))).toEqual([60, 64, 67, 60, 50, 54, NOTE_OFF, null]);
  });

  it('steps every few rows, in the chosen direction', () => {
    expect(notes(run(arpeggiate, column(60, null, null, null, null), { rate: 2, chord: 'minor', direction: 'down' }))).toEqual([60, null, 67, null, 63]);
    expect(arpeggioSteps([0, 4, 7, 11], 'up-down')).toEqual([0, 4, 7, 11, 7, 4]);
    expect(arpeggioSteps([0, 4, 7, 11], 'down')).toEqual([0, 11, 7, 4]);
  });

  it('keeps the instrument of the note it builds on and leaves rows that have something', () => {
    const cells = column(60, null);
    cells[0]![0]!.inst = 5;
    expect(run(arpeggiate, cells)[1]![0]).toEqual({ note: 64, inst: 5, vol: null, fx: null });
  });

  it('skips notes above the top of the range', () => {
    expect(notes(run(arpeggiate, column(124, null, null), { chord: 'major' }))).toEqual([124, null, null]);
  });
});

describe('Humanize', () => {
  it('moves note volumes by up to the amount, the same way for the same seed', () => {
    const cells = column(60, null, 60, 60, 60, 60);
    const a = run(humanize, cells, { amount: 6, seed: 7 });
    expect(a).toEqual(run(humanize, cells, { amount: 6, seed: 7 }));
    expect(a).not.toEqual(run(humanize, cells, { amount: 6, seed: 8 }));
    expect(a[1]![0]!.vol).toBeNull(); // not a note
    for (const row of [a[0]!, ...a.slice(2)]) expect(row[0]!.vol).toBeGreaterThanOrEqual(0x40 - 6);
  });

  it('stays inside 00–40', () => {
    const cells = Array.from({ length: 50 }, () => [note(60, { vol: 1 })]);
    const vols = run(humanize, cells, { amount: 32 }).map((r) => r[0]!.vol!);
    expect(Math.min(...vols)).toBe(0);
    expect(Math.max(...vols)).toBeLessThanOrEqual(0x40);
  });

  it('gives numbers from 0 up to 1', () => {
    const random = seeded(1);
    const values = Array.from({ length: 200 }, random);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
  });
});

describe('Reverse', () => {
  it('reverses each track on its own', () => {
    const cells = [
      [note(1), note(4)],
      [note(2), emptyCell()],
      [note(3), note(6)],
    ];
    const out = run(reverse, cells);
    expect(notes(out, 0)).toEqual([3, 2, 1]);
    expect(notes(out, 1)).toEqual([6, null, 4]);
  });
});
