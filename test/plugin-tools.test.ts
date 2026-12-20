import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyCell, NOTE_OFF, type Cell } from '../src/core/song';
import { createStarterSong } from '../src/core/demo';
import { PLUGIN_API_VERSION, type PatternTool } from '../src/plugins/api';
import { loadPlugins } from '../src/plugins/loader';
import { PluginRegistry } from '../src/plugins/registry';
import { cellProblem, defaultParams, runPatternTool } from '../src/plugins/run';
import { describeTarget, ToolsOverlay, wrap } from '../src/tui/tools-overlay';
import { harness, KEYS, screenText, statusBar, type } from './app-harness';

const CTRL_T = '\x14';
const SHIFT_RIGHT = '\x1b[1;2C';
const SHIFT_DOWN = '\x1b[1;2B';

/** Puts a C-4 on every row of the block. */
const fill: PatternTool = {
  id: 'fill',
  name: 'Fill',
  description: 'Puts a note on every row.',
  params: [
    { kind: 'number', id: 'note', name: 'note', min: 0, max: 127, default: 48, bigStep: 12 },
    { kind: 'choice', id: 'mode', name: 'mode', options: ['all', 'odd'] },
  ],
  run: ({ cells, params }) =>
    cells.map((row, r) => row.map((cell) => (params.mode === 'odd' && r % 2 === 0 ? cell : { ...cell, note: params.note as number, inst: 1 }))),
};

function registryWith(...tools: PatternTool[]): PluginRegistry {
  const registry = new PluginRegistry();
  const host = registry.hostFor('@termtrkr/plugin-test');
  for (const tool of tools) host.registerPatternTool(tool);
  return registry;
}

describe('PluginRegistry', () => {
  it('rejects malformed tools when the plugin registers them', () => {
    const host = new PluginRegistry().hostFor('p');
    expect(() => host.registerPatternTool({ ...fill, run: undefined } as never)).toThrow(/fill needs a run\(\) function/);
    expect(() => host.registerPatternTool({ ...fill, id: '' })).toThrow(/needs an id/);
    const badParam = { kind: 'number', id: 'n', name: 'n', min: 5, max: 1, default: 3 } as const;
    expect(() => host.registerPatternTool({ ...fill, params: [badParam] })).toThrow(/param n needs whole numbers/);
    expect(() => host.registerPatternTool({ ...fill, params: [{ kind: 'choice', id: 'c', name: 'c', options: ['a'], default: 'b' }] })).toThrow(
      /not one of its options/,
    );
    host.registerPatternTool(fill);
    expect(() => host.registerPatternTool(fill)).toThrow(/twice/);
  });
});

describe('loadPlugins', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'trkr-plugins-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /** Lays a plugin out in the folder the way npm would install it. */
  async function install(name: string, code: string, trkr: object = { api: PLUGIN_API_VERSION, main: 'index.js' }) {
    const folder = join(dir, 'node_modules', ...name.split('/'));
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, 'package.json'), JSON.stringify({ name, version: '1.0.0', type: 'module', trkr }));
    await writeFile(join(folder, 'index.js'), code);
  }
  async function project(...names: string[]) {
    await writeFile(join(dir, 'package.json'), JSON.stringify({ dependencies: Object.fromEntries(names.map((n) => [n, '^1.0.0'])) }));
  }
  const toolCode = (id: string) =>
    `export default { activate(host) { host.registerPatternTool({ id: '${id}', name: '${id}', description: '', run: ({ cells }) => cells }); } };`;

  it('loads nothing from a folder that does not exist yet', async () => {
    const registry = await loadPlugins(join(dir, 'missing'));
    expect(registry.tools).toEqual([]);
    expect(registry.errors).toEqual([]);
  });

  it('imports each plugin and collects its tools', async () => {
    await install('@termtrkr/plugin-a', toolCode('one'));
    await install('trkr-plugin-b', `export function activate(host) { host.registerPatternTool({ id: 'two', name: 'Two', description: '', run: (i) => i.cells }); }`);
    await project('@termtrkr/plugin-a', 'trkr-plugin-b');
    const registry = await loadPlugins(dir);
    expect(registry.errors).toEqual([]);
    expect(registry.tools.map((t) => `${t.plugin}/${t.tool.id}`)).toEqual(['@termtrkr/plugin-a/one', 'trkr-plugin-b/two']);
  });

  it('skips a broken plugin with a message and loads the rest', async () => {
    await install('trkr-plugin-throws', `throw new Error('boom');`);
    await install('trkr-plugin-half', `export default { activate(host) { ${toolCode('x').match(/host\.register[^;]+;/)![0]} throw new Error('then fails'); } };`);
    await install('trkr-plugin-none', `export const nothing = 1;`);
    await install('trkr-plugin-old', toolCode('y'), { api: 0 });
    await install('trkr-plugin-good', toolCode('good'));
    await project('trkr-plugin-throws', 'trkr-plugin-half', 'trkr-plugin-none', 'trkr-plugin-old', 'trkr-plugin-good');
    const registry = await loadPlugins(dir);
    expect(registry.tools.map((t) => t.tool.id)).toEqual(['good']);
    expect(registry.errors).toEqual([
      expect.stringMatching(/trkr-plugin-half failed to load: then fails/),
      expect.stringMatching(/trkr-plugin-none failed to load: it has no activate\(\) function/),
      expect.stringMatching(/trkr-plugin-old is built for plugin API 0/),
      expect.stringMatching(/trkr-plugin-throws failed to load: boom/),
    ]);
  });
});

describe('runPatternTool', () => {
  const target = { pattern: 0, rows: [0, 3] as [number, number], tracks: [1, 1] as [number, number] };

  it('turns the changed cells into one undoable command', () => {
    const song = createStarterSong();
    const { command, changed } = runPatternTool(song, fill, target, { note: 60, mode: 'odd' });
    expect(changed).toBe(2);
    expect(command!.edits).toEqual([
      { kind: 'setCell', pattern: 0, row: 1, track: 1, cell: { note: 60, inst: 1, vol: null, fx: null } },
      { kind: 'setCell', pattern: 0, row: 3, track: 1, cell: { note: 60, inst: 1, vol: null, fx: null } },
    ]);
    expect(command!.inverse.map((e) => (e.kind === 'setCell' ? e.cell : null))).toEqual([createEmptyCell(), createEmptyCell()]);
    expect(command!.undoable).toBe(true);
  });

  it('gives the tool a copy, so it cannot change the song itself', () => {
    const song = createStarterSong();
    const meddle: PatternTool = { ...fill, run: ({ cells }) => (cells.forEach((row) => (row[0]!.note = 1)), cells) };
    const { command } = runPatternTool(song, meddle, target, {});
    expect(song.patterns[0]!.rows[0]![1]!.note).toBeNull();
    expect(command!.edits).toHaveLength(4);
  });

  it('returns no command when nothing changed', () => {
    expect(runPatternTool(createStarterSong(), { ...fill, run: ({ cells }) => cells }, target, {})).toEqual({ command: null, changed: 0 });
  });

  it('keeps only the cell fields', () => {
    const extra: PatternTool = { ...fill, run: ({ cells }) => cells.map((row) => row.map((c) => ({ ...c, note: 50, junk: true }) as Cell)) };
    const { command } = runPatternTool(createStarterSong(), extra, target, {});
    expect(command!.edits[0]).toMatchObject({ cell: { note: 50, inst: null, vol: null, fx: null } });
    expect(Object.keys((command!.edits[0] as { cell: object }).cell)).toEqual(['note', 'inst', 'vol', 'fx']);
  });

  it('rejects a tool that throws or returns the wrong thing', () => {
    const song = createStarterSong();
    const run = (fn: PatternTool['run']) => () => runPatternTool(song, { ...fill, run: fn }, target, {});
    expect(run(() => { throw new Error('nope'); })).toThrow('Fill failed: nope');
    expect(run(({ cells }) => cells.slice(1))).toThrow(/wrong shape \(expected 4 rows of 1\)/);
    expect(run(({ cells }) => cells.map((row) => row.map((c) => ({ ...c, note: 200 }))))).toThrow(/note outside 0–127 \(row 0, track 0\)/);
  });

  it('checks every cell field', () => {
    expect(cellProblem({ note: NOTE_OFF, inst: 0xff, vol: 0x40, fx: { cmd: 'A', arg: 0xff } })).toBeNull();
    expect(cellProblem({ note: null, inst: 256, vol: null, fx: null })).toMatch(/instrument/);
    expect(cellProblem({ note: null, inst: null, vol: 0x41, fx: null })).toMatch(/volume/);
    expect(cellProblem({ note: null, inst: null, vol: null, fx: { cmd: 'Z', arg: 1 } })).toMatch(/unknown effect/);
    expect(cellProblem({ note: null, inst: null, vol: null, fx: { cmd: '1', arg: 1.5 } })).toMatch(/effect value/);
    expect(cellProblem({ note: 1.5, inst: null, vol: null, fx: null })).toMatch(/note/);
    expect(cellProblem(null)).toMatch(/not a cell/);
  });

  it('starts each param at its default', () => {
    expect(defaultParams(fill)).toEqual({ note: 48, mode: 'all' });
  });
});

describe('ToolsOverlay', () => {
  const target = { pattern: 0, rows: [0, 0x0f] as [number, number], tracks: [0, 2] as [number, number] };

  it('describes its target', () => {
    expect(describeTarget(target)).toBe('rows 00–0F · tracks 1–3');
    expect(describeTarget({ ...target, tracks: [4, 4] })).toBe('rows 00–0F · track 5');
  });

  it('wraps descriptions at spaces', () => {
    expect(wrap('spread hits evenly over the block', 12)).toEqual(['spread hits', 'evenly over', 'the block']);
    expect(wrap('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
  });

  it('remembers settings between openings', () => {
    const values = new Map();
    const registry = registryWith(fill);
    const first = new ToolsOverlay(registry.tools, target, values);
    first.focus = 'params';
    first.handleKey({ name: 'right', shift: true, ctrl: false, alt: false } as never);
    const again = new ToolsOverlay(registry.tools, target, values);
    expect(again.paramsOf(registry.tools[0]!)).toEqual({ note: 60, mode: 'all' });
  });
});

describe('pattern tools in the app', () => {
  it('runs a tool on the selection with Ctrl+T, as one undo step', () => {
    const { app, player } = harness({ plugins: registryWith({ ...fill, id: 'other', name: 'Other' }, fill) });
    type(app, SHIFT_DOWN + SHIFT_DOWN + SHIFT_DOWN + SHIFT_RIGHT); // rows 00–03, tracks 1–2
    type(app, CTRL_T);
    expect(app.tools).not.toBeNull();
    const text = screenText(app).join('\n');
    expect(text).toContain('PATTERN TOOLS · rows 00–03 · tracks 1–2');
    expect(text).toContain('▸ Other');
    expect(statusBar(app)).toContain('Enter  run');

    type(app, KEYS.down); // Fill
    type(app, '\t' + KEYS.down + KEYS.right); // settings: mode -> odd
    expect(statusBar(app)).toContain('←→  change');
    type(app, KEYS.enter);
    expect(app.tools).toBeNull();
    expect(statusBar(app)).toContain('Fill: changed 4 cells');
    const rows = app.song.patterns[app.pattern.patternIndex]!.rows;
    expect(rows.slice(0, 4).map((r) => r[0]!.note)).toEqual([null, 48, null, 48]);
    expect(player.edits.filter((e) => e.kind === 'setCell')).toHaveLength(4);

    type(app, KEYS.undo);
    expect(rows.slice(0, 4).map((r) => r[0]!.note)).toEqual([null, null, null, null]);
  });

  it('works on the whole current track when nothing is selected', () => {
    const { app } = harness({ plugins: registryWith(fill) });
    type(app, '\t'); // track 2
    type(app, CTRL_T);
    expect(app.tools!.target).toEqual({ pattern: app.pattern.patternIndex, rows: [0, app.pattern.pattern.length - 1], tracks: [1, 1] });
  });

  it('keeps the keys while open, and Esc closes it without stopping anything else', () => {
    const { app } = harness({ plugins: registryWith(fill) });
    type(app, CTRL_T);
    type(app, ' '); // Space would play
    expect(app.playing).toBe(false);
    type(app, KEYS.escape);
    expect(app.tools).toBeNull();
    expect(app.screenName).toBe('Pattern');
  });

  it('shows a failing tool as an error and stays open', () => {
    const broken: PatternTool = { ...fill, params: [], run: () => { throw new Error('kaput'); } };
    const { app } = harness({ plugins: registryWith(broken) });
    type(app, CTRL_T + KEYS.enter);
    expect(app.tools).not.toBeNull();
    expect(statusBar(app)).toContain('Fill failed: kaput');
  });

  it('says how to get tools when none are installed', () => {
    const { app } = harness();
    type(app, CTRL_T);
    const text = screenText(app).join('\n');
    expect(text).toContain('No pattern tools yet');
    expect(text).toContain('trkr plugin add tools');
    type(app, KEYS.enter); // nothing to run
    expect(app.tools).not.toBeNull();
  });
});
