// What the loaded plugins added to trkr. Each plugin registers through
// its own PluginHost, which checks what it is given, so a malformed
// contribution fails when the plugin loads, not when someone uses it.

import { PLUGIN_API_VERSION, type PatternTool, type PluginHost, type ToolParam } from './api';
import { PluginError } from './manifest';

export interface RegisteredTool {
  /** The package that registered it. */
  plugin: string;
  tool: PatternTool;
}

export class PluginRegistry {
  readonly tools: RegisteredTool[] = [];
  /** A line per plugin that failed to load, for the status bar. */
  readonly errors: string[] = [];

  /** The host one plugin's `activate()` gets. */
  hostFor(plugin: string): PluginHost {
    return {
      apiVersion: PLUGIN_API_VERSION,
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
