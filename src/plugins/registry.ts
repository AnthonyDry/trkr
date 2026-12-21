// What the loaded plugins added to trkr. Each plugin registers through
// its own PluginHost, which checks what it is given, so a malformed
// contribution fails when the plugin loads, not when someone uses it.

import { PLUGIN_API_VERSION, type InstrumentSource, type InstrumentType, type PatternTool, type PluginHost, type ToolParam } from './api';
import { PluginError } from './manifest';

export interface RegisteredTool {
  /** The package that registered it. */
  plugin: string;
  tool: PatternTool;
}

export interface RegisteredInstrument {
  /** The package that registered it; what a song's plugin instrument names. */
  plugin: string;
  type: InstrumentType;
}

/** The longest name a plugin instrument type can show on the TYPE row. */
export const MAX_TYPE_NAME = 8;

export class PluginRegistry {
  readonly tools: RegisteredTool[] = [];
  readonly instruments: RegisteredInstrument[] = [];
  /** The audio modules to load where sound is made (the worker, exports). */
  readonly audio: { plugin: string; url: string }[] = [];
  /** The guides plugins ship, for the help overlay (`trkr docs <name>`). */
  readonly guides: { plugin: string; name: string }[] = [];
  /** A line per plugin that failed to load, for the status bar. */
  readonly errors: string[] = [];

  /** The instrument type a plugin instrument in a song plays, if that plugin registered it. */
  instrumentType(plugin: string, id: string): InstrumentType | undefined {
    return this.instruments.find((i) => i.plugin === plugin && (i.type.id === id || i.type.aliases?.includes(id)))?.type;
  }

  /** The host one plugin's `activate()` gets. `hasAudio`: its manifest names an audio module. */
  hostFor(plugin: string, hasAudio = false): PluginHost {
    return {
      apiVersion: PLUGIN_API_VERSION,
      registerInstrument: (type) => {
        checkInstrument(type, plugin);
        if (!hasAudio) throw new PluginError(`${plugin} registered the instrument ${type.id}, but its package.json names no "trkr.audio" module`);
        const ids = new Set<string>();
        for (const id of [type.id, ...(type.aliases ?? [])]) {
          if (ids.has(id) || this.instrumentType(plugin, id)) throw new PluginError(`${plugin} registered the instrument ${id} twice`);
          ids.add(id);
        }
        this.instruments.push({ plugin, type });
      },
      registerPatternTool: (tool) => {
        checkTool(tool, plugin);
        if (this.tools.some((t) => t.plugin === plugin && t.tool.id === tool.id)) {
          throw new PluginError(`${plugin} registered the pattern tool ${tool.id} twice`);
        }
        this.tools.push({ plugin, tool });
      },
    };
  }
}

/** Check both the initial cache and the results of each rescan. */
export function checkSources(entries: InstrumentSource[]): void {
  if (!Array.isArray(entries)) throw new PluginError('Expected a list of instruments');
  const ids = new Set<string>();
  for (const entry of entries) {
    if (!entry?.id || !entry.name || ids.has(entry.id) ||
        [entry.id, entry.name, entry.vendor, entry.format].some((v) => typeof v !== 'string' || /\p{Cc}/u.test(v))) {
      throw new PluginError('Invalid or duplicate instrument in catalog');
    }
    ids.add(entry.id);
    if (entry.params !== undefined && !Array.isArray(entry.params)) throw new PluginError('Invalid parameter list');
    for (const p of entry.params ?? []) {
      if (paramProblem(p) || p.id === 'id') throw new PluginError('Invalid instrument parameter');
    }
  }
}

function checkInstrument(type: InstrumentType, plugin: string): void {
  const bad = (what: string) => new PluginError(`${plugin}: instrument ${typeof type?.id === 'string' ? type.id : '?'} ${what}`);
  if (typeof type !== 'object' || type === null) throw new PluginError(`${plugin}: registerInstrument needs an instrument object`);
  if (typeof type.id !== 'string' || !type.id) throw bad('needs an id');
  if (typeof type.name !== 'string' || !type.name) throw bad('needs a name');
  if ([...type.name].length > MAX_TYPE_NAME) throw bad(`has a name longer than ${MAX_TYPE_NAME} characters`);
  if (type.description !== undefined && typeof type.description !== 'string') throw bad('has a description that is not text');
  if (type.aliases !== undefined && (!Array.isArray(type.aliases) || type.aliases.some((id) => typeof id !== 'string' || !id))) {
    throw bad('needs a list of aliases');
  }
  if (type.catalog !== undefined) {
    if (typeof type.catalog?.scan !== 'function') throw bad('needs a catalog scan function');
    if (type.catalog.edit !== undefined && typeof type.catalog.edit !== 'function') throw bad('needs a callable editor');
    checkSources(type.catalog.entries);
  }
  if (type.params !== undefined && !Array.isArray(type.params)) throw bad('has params that are not a list');
  for (const param of type.params ?? []) {
    const problem = paramProblem(param);
    if (problem) throw bad(`param ${typeof param?.id === 'string' ? param.id : '?'} ${problem}`);
  }
}

function checkTool(tool: PatternTool, plugin: string): void {
  const bad = (what: string) => new PluginError(`${plugin}: pattern tool ${typeof tool?.id === 'string' ? tool.id : '?'} ${what}`);
  if (typeof tool !== 'object' || tool === null) throw new PluginError(`${plugin}: registerPatternTool needs a tool object`);
  if (typeof tool.id !== 'string' || !tool.id) throw bad('needs an id');
  if (typeof tool.name !== 'string' || !tool.name) throw bad('needs a name');
  if (typeof tool.run !== 'function') throw bad('needs a run() function');
  if (tool.description !== undefined && typeof tool.description !== 'string') throw bad('has a description that is not text');
  if (tool.params !== undefined && !Array.isArray(tool.params)) throw bad('has params that are not a list');
  for (const param of tool.params ?? []) {
    const problem = paramProblem(param);
    if (problem) throw bad(`param ${typeof param?.id === 'string' ? param.id : '?'} ${problem}`);
  }
}

function paramProblem(p: ToolParam): string | null {
  if (typeof p !== 'object' || p === null || typeof p.id !== 'string' || typeof p.name !== 'string') return 'needs an id and a name';
  if (p.kind === 'number') {
    const ints = [p.min, p.max, p.default].every(Number.isInteger);
    if (!ints || p.min > p.max || p.default < p.min || p.default > p.max) return 'needs whole numbers with min ≤ default ≤ max';
    if (p.bigStep !== undefined && !(Number.isInteger(p.bigStep) && p.bigStep > 0)) return 'has a bigStep that is not a whole number above 0';
    return null;
  }
  if (p.kind === 'choice') {
    if (!Array.isArray(p.options) || p.options.length === 0 || !p.options.every((o) => typeof o === 'string')) return 'needs a list of options';
    if (p.default !== undefined && !p.options.includes(p.default)) return 'has a default that is not one of its options';
    return null;
  }
  return "has a kind that isn't 'number' or 'choice'";
}
