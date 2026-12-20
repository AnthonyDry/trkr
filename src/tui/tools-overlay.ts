// The pattern tools overlay (Ctrl+T on Pattern): the tools plugins added,
// the chosen tool's description and settings, and Enter to run it on the
// selection. It has the keys while it is open; Esc closes it.

import type { ToolParam, ToolParams } from '../plugins/api';
import type { RegisteredTool } from '../plugins/registry';
import { defaultValue, type ToolTarget } from '../plugins/run';
import { drawBox, type BoxRow } from './box';
import type { Key } from './input';
import type { Segment } from './painter';
import type { CellBuffer } from './screen';
import { theme as T } from './theme';

export type ToolsOutcome = { type: 'close' } | { type: 'run'; tool: RegisteredTool; params: ToolParams } | null;

const MAX_WIDTH = 64;
const NAME_WIDTH = 22;
const DEFAULT_BIG_STEP = 4;

const hex2 = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');

/** "rows 00–0F · track 2", or "tracks 1–3". */
export function describeTarget(target: ToolTarget): string {
  const [r0, r1] = target.rows;
  const [t0, t1] = target.tracks;
  const tracks = t0 === t1 ? `track ${t0 + 1}` : `tracks ${t0 + 1}–${t1 + 1}`;
  return `rows ${hex2(r0)}–${hex2(r1)} · ${tracks}`;
}

export class ToolsOverlay {
  index = 0;
  focus: 'list' | 'params' = 'list';
  param = 0;

  constructor(
    readonly tools: readonly RegisteredTool[],
    readonly target: ToolTarget,
    /** Settings by tool, kept by the app so a tool remembers them between runs. */
    private readonly values: Map<string, ToolParams>,
    /** Plugins that failed to load, shown when there are no tools. */
    private readonly errors: readonly string[] = [],
  ) {}

  get current(): RegisteredTool | undefined {
    return this.tools[this.index];
  }

  /** The current settings of a tool: what was last used, with defaults for the rest. */
  paramsOf(entry: RegisteredTool): ToolParams {
    const key = `${entry.plugin}/${entry.tool.id}`;
    const saved = this.values.get(key) ?? {};
    const params: ToolParams = {};
    for (const p of entry.tool.params ?? []) params[p.id] = valid(p, saved[p.id]) ? saved[p.id]! : defaultValue(p);
    this.values.set(key, params);
    return params;
  }

  handleKey(key: Key): ToolsOutcome {
    const entry = this.current;
    const params = entry?.tool.params ?? [];
    if (key.name === 'escape') return { type: 'close' };
    if (key.name === 'enter') return entry ? { type: 'run', tool: entry, params: this.paramsOf(entry) } : null;
    if (key.name === 'tab' && params.length) {
      this.focus = this.focus === 'list' ? 'params' : 'list';
      return null;
    }
    if (key.name === 'up' || key.name === 'down') {
      const dir = key.name === 'up' ? -1 : 1;
      if (this.focus === 'list') {
        this.index = clamp(this.index + dir, 0, Math.max(0, this.tools.length - 1));
        this.param = 0;
      } else {
        this.param = clamp(this.param + dir, 0, params.length - 1);
      }
      return null;
    }
    if ((key.name === 'left' || key.name === 'right') && this.focus === 'params' && entry) {
      const p = params[this.param];
      if (p) this.adjust(entry, p, key.name === 'left' ? -1 : 1, key.shift);
    }
    return null; // everything else is ignored while the overlay is open
  }

  private adjust(entry: RegisteredTool, p: ToolParam, dir: -1 | 1, big: boolean): void {
    const params = this.paramsOf(entry);
    if (p.kind === 'number') {
      params[p.id] = clamp((params[p.id] as number) + dir * (big ? (p.bigStep ?? DEFAULT_BIG_STEP) : 1), p.min, p.max);
    } else {
      const at = p.options.indexOf(params[p.id] as string);
      params[p.id] = p.options[(at + dir + p.options.length) % p.options.length]!;
    }
  }

  hints(): [key: string, label: string][] {
    if (this.focus === 'params') return [['↑↓', 'setting'], ['←→', 'change'], ['Shift+←→', 'big step'], ['Enter', 'run'], ['Tab', 'tools'], ['Esc', 'close']];
    if (!this.tools.length) return [['Esc', 'close']];
    return [['↑↓', 'tool'], ...(this.current?.tool.params?.length ? [['Tab', 'settings'] as [string, string]] : []), ['Enter', 'run'], ['Esc', 'close']];
  }

  draw(buf: CellBuffer): void {
    const width = Math.min(MAX_WIDTH, buf.width - 2);
    const inner = width - 4;
    const rows: BoxRow[] = [];
    const line = (segs: Segment[]) => rows.push({ segs: cut(segs, inner) });
    if (!this.tools.length) {
      line([['No pattern tools yet. To add some, run this in a shell:', T.text, T.bg]]);
      line([]);
      line([['  trkr plugin add tools', T.bright, T.bg, true]]);
      line([]);
      line([['then start trkr again.', T.text, T.bg]]);
      for (const e of this.errors) line([[e, T.red, T.bg]]);
    } else {
      this.tools.forEach((entry, i) => {
        const chosen = i === this.index;
        const name = `${chosen ? '▸' : ' '} ${entry.tool.name}`.padEnd(NAME_WIDTH);
        const style: Segment = chosen
          ? this.focus === 'list'
            ? [name, T.bg, T.accent, true]
            : [name, T.bright, T.chip, true]
          : [name, T.text, T.bg];
        line([style, [`  ${shortPlugin(entry.plugin)}`, T.dim, T.bg]]);
      });
      const entry = this.current!;
      line([]);
      for (const text of wrap(entry.tool.description ?? '', inner)) line([[text, T.label, T.bg]]);
      const params = entry.tool.params ?? [];
      if (params.length) line([]);
      const values = this.paramsOf(entry);
      params.forEach((p, i) => {
        const focused = this.focus === 'params' && i === this.param;
        // Padded to the widest value, so the arrows stay put as it changes.
        const value = p.kind === 'number' ? String(values[p.id]).padStart(String(p.max).length) : String(values[p.id]).padEnd(Math.max(...p.options.map((o) => o.length)));
        line([
          [p.name.padEnd(NAME_WIDTH), focused ? T.bright : T.text, T.bg, focused],
          focused ? ['◂ ', T.accent, T.bg] : ['  ', T.text, T.bg],
          [value, focused ? T.bg : T.bright, focused ? T.bright : T.bg, true],
          focused ? [' ▸', T.accent, T.bg] : ['  ', T.text, T.bg],
        ]);
      });
    }
    const height = Math.min(rows.length, Math.max(1, buf.height - 4));
    const shown = rows.slice(0, height);
    const x = Math.max(0, Math.floor((buf.width - width) / 2));
    const y = Math.max(0, Math.floor((buf.height - height - 2) / 2));
    drawBox(buf, x, y, width, `PATTERN TOOLS · ${describeTarget(this.target)}`, T.bright, shown, T.accent);
  }
}

function valid(p: ToolParam, v: number | string | undefined): v is number | string {
  if (p.kind === 'number') return typeof v === 'number' && v >= p.min && v <= p.max;
  return typeof v === 'string' && p.options.includes(v);
}

/** `@termtrkr/plugin-tools` reads as `tools`. */
function shortPlugin(name: string): string {
  return name.replace(/^@termtrkr\/plugin-/, '').replace(/^trkr-plugin-/, '');
}

function cut(segs: Segment[], max: number): Segment[] {
  const out: Segment[] = [];
  let left = max;
  for (const [text, fg, bg, bold] of segs) {
    const chars = [...text].slice(0, Math.max(0, left));
    if (chars.length) out.push([chars.join(''), fg, bg, bold]);
    left -= chars.length;
  }
  return out;
}

/** Splits text into lines of at most `width` characters, at spaces where it can. */
export function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (current && current.length + 1 + word.length > width) {
      lines.push(current);
      current = '';
    }
    current = current ? `${current} ${word}` : word;
    while (current.length > width) {
      lines.push(current.slice(0, width));
      current = current.slice(width);
    }
  }
  if (current) lines.push(current);
  return lines;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
