// Runs a pattern tool: hands it a copy of the target cells, checks what it
// returns, and turns the cells that changed into one setCells command, so
// the change undoes in one step and reaches the audio worker like any edit.

import { setCells, type Command } from '../core/commands';
import { INSTRUMENT_SLOTS, MAX_VOLUME, NOTE_OFF, type Cell, type Song } from '../core/song';
import { EFFECT_NAMES } from '../engine/effects';
import type { PatternTool, ToolParam, ToolParams } from './api';
import { PluginError } from './manifest';

/** The block a tool works on: inclusive row and track ranges of one pattern. */
export interface ToolTarget {
  pattern: number;
  rows: [number, number];
  tracks: [number, number];
}

export function defaultValue(param: ToolParam): number | string {
  return param.kind === 'number' ? param.default : (param.default ?? param.options[0]!);
}

/** Every param at its default, for a pattern tool or an instrument type. */
export function defaultParams(owner: { params?: readonly ToolParam[] }): ToolParams {
  return Object.fromEntries((owner.params ?? []).map((p) => [p.id, defaultValue(p)]));
}

const isInt = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

/** What is wrong with a cell a tool returned, or null if it is a valid cell. */
export function cellProblem(cell: unknown): string | null {
  if (typeof cell !== 'object' || cell === null) return 'is not a cell';
  const c = cell as Partial<Record<keyof Cell, unknown>>;
  if (!(c.note === null || c.note === NOTE_OFF || isInt(c.note, 0, 127))) return 'has a note outside 0–127';
  if (!(c.inst === null || isInt(c.inst, 0, INSTRUMENT_SLOTS - 1))) return 'has an instrument outside 00–FF';
  if (!(c.vol === null || isInt(c.vol, 0, MAX_VOLUME))) return 'has a volume outside 00–40';
  if (c.fx !== null) {
    const fx = c.fx as { cmd?: unknown; arg?: unknown } | undefined;
    if (typeof fx !== 'object' || typeof fx.cmd !== 'string' || !(fx.cmd in EFFECT_NAMES)) return 'has an unknown effect';
    if (!isInt(fx.arg, 0, 0xff)) return 'has an effect value outside 00–FF';
  }
  return null;
}

const sameCell = (a: Cell, b: Cell) => a.note === b.note && a.inst === b.inst && a.vol === b.vol && a.fx?.cmd === b.fx?.cmd && a.fx?.arg === b.fx?.arg;

export interface ToolResult {
  /** Null when the tool changed nothing. */
  command: Command | null;
  changed: number;
}

/** Runs `tool` on `target`. Throws a PluginError if the tool throws or returns something that isn't a block of cells the same shape. */
export function runPatternTool(song: Song, tool: PatternTool, target: ToolTarget, params: ToolParams): ToolResult {
  const rows = song.patterns[target.pattern]?.rows;
  if (!rows) throw new PluginError(`Pattern ${target.pattern} does not exist`);
  const [r0, r1] = target.rows;
  const [t0, t1] = target.tracks;
  const before = rows.slice(r0, r1 + 1).map((row) => row.slice(t0, t1 + 1));
  let after: unknown;
  try {
    after = tool.run({ cells: structuredClone(before), rowsPerBeat: song.rowsPerBeat, bpm: song.bpm, params: { ...params } });
  } catch (err) {
    throw new PluginError(`${tool.name} failed: ${(err as Error)?.message ?? String(err)}`);
  }
  const height = r1 - r0 + 1;
  const width = t1 - t0 + 1;
  if (!Array.isArray(after) || after.length !== height || !after.every((row) => Array.isArray(row) && row.length === width)) {
    throw new PluginError(`${tool.name} returned a block of the wrong shape (expected ${height} rows of ${width})`);
  }
  const cells: { row: number; track: number; cell: Cell }[] = [];
  for (let r = 0; r < height; r++) {
    for (let t = 0; t < width; t++) {
      const raw = (after[r] as unknown[])[t];
      const problem = cellProblem(raw);
      if (problem) throw new PluginError(`${tool.name} returned a cell that ${problem} (row ${r}, track ${t})`);
      const c = raw as Cell;
      // Only the cell's own fields, so stray properties never reach the song file.
      const cell: Cell = { note: c.note, inst: c.inst, vol: c.vol, fx: c.fx ? { cmd: c.fx.cmd, arg: c.fx.arg } : null };
      if (!sameCell(cell, before[r]![t]!)) cells.push({ row: r0 + r, track: t0 + t, cell });
    }
  }
  return { command: cells.length ? setCells(song, target.pattern, cells) : null, changed: cells.length };
}
