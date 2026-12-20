// The plugin API: what a plugin's module gets and gives back. Plain data
// types only, so this file depends on nothing but the song model, and
// `@termtrkr/plugin-api` can publish it as types for plugin authors.
//
// A plugin never sees the song, the player or the UI. A pattern tool gets
// a copy of the cells it works on and returns new ones; trkr checks them
// and turns them into one undoable edit.

import type { Cell, Effect } from '../core/song';

export type { Cell, Effect };

/** The plugin API version this trkr speaks. A plugin's manifest names the one it was built for. */
export const PLUGIN_API_VERSION = 1;

/** What a plugin's main module exports, as its default export or as named `activate`. */
export interface TrkrPlugin {
  activate(host: PluginHost): void;
}

/** What trkr passes to `activate()`. */
export interface PluginHost {
  readonly apiVersion: typeof PLUGIN_API_VERSION;
  registerPatternTool(tool: PatternTool): void;
}

export interface NumberParam {
  kind: 'number';
  id: string;
  name: string;
  min: number;
  max: number;
  default: number;
  /** Shift+←→ steps this much; ←→ steps 1. Missing means 4. */
  bigStep?: number;
}

export interface ChoiceParam {
  kind: 'choice';
  id: string;
  name: string;
  options: string[];
  /** One of `options`. Missing means the first. */
  default?: string;
}

export type ToolParam = NumberParam | ChoiceParam;

export type ToolParams = Record<string, number | string>;

export interface PatternToolInput {
  /** The block the tool works on: `cells[row][track]`, a copy it may change. */
  cells: Cell[][];
  /** The song's rows per beat, for tools that think in beats. */
  rowsPerBeat: number;
  bpm: number;
  /** A value for every param the tool declares, by id. */
  params: ToolParams;
}

/**
 * A tool on the Pattern screen (Ctrl+T). It runs on the selection, or on
 * the current track of the pattern when nothing is selected, and returns
 * a block of the same shape. It must not keep state between runs: the
 * same input gives the same output.
 */
export interface PatternTool {
  /** Unique within the plugin, such as 'euclid'. */
  id: string;
  name: string;
  /** One line, shown in the tools overlay. */
  description: string;
  params?: ToolParam[];
  run(input: PatternToolInput): Cell[][];
}
