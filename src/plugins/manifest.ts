// A plugin is an npm package whose package.json has a "trkr" field:
//
//   "trkr": { "api": 1, "main": "dist/index.js", "contributes": { "patternTools": ["euclid"] } }
//
// `contributes` is what `trkr plugin list` shows before the plugin is
// loaded; what the plugin registers when it runs is what counts.

import { isAbsolute, normalize } from 'node:path';
import { PLUGIN_API_VERSION } from './api';

export class PluginError extends Error {}

export interface PluginManifest {
  name: string;
  version: string;
  description: string;
  api: number;
  /** The module trkr imports, relative to the package folder. */
  main: string;
  patternTools: string[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Reads a plugin's parsed package.json. Throws a PluginError saying what is wrong. */
export function parseManifest(pkg: unknown): PluginManifest {
  if (!isObject(pkg) || typeof pkg.name !== 'string') throw new PluginError('package.json has no name');
  const { name } = pkg;
  const trkr = pkg.trkr;
  if (!isObject(trkr)) throw new PluginError(`${name} is not a trkr plugin (its package.json has no "trkr" field)`);
  if (trkr.api !== PLUGIN_API_VERSION) {
    const newer = typeof trkr.api === 'number' && trkr.api > PLUGIN_API_VERSION;
    throw new PluginError(
      `${name} is built for plugin API ${String(trkr.api)}, but this trkr speaks API ${PLUGIN_API_VERSION}. ` +
        (newer ? 'Update trkr (npx termtrkr@latest).' : `Update the plugin (trkr plugin update).`),
    );
  }
  const main = trkr.main ?? pkg.main ?? 'index.js';
  if (typeof main !== 'string' || isAbsolute(main) || normalize(main).startsWith('..')) {
    throw new PluginError(`${name}: "trkr.main" must be a path inside the package`);
  }
  const contributes = isObject(trkr.contributes) ? trkr.contributes : {};
  const tools = contributes.patternTools;
  return {
    name,
    version: typeof pkg.version === 'string' ? pkg.version : '0.0.0',
    description: typeof pkg.description === 'string' ? pkg.description : '',
    api: trkr.api,
    main,
    patternTools: Array.isArray(tools) ? tools.filter((t): t is string => typeof t === 'string') : [],
  };
}
