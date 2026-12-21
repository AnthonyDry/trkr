// A plugin is an npm package whose package.json has a "trkr" field:
//
//   "trkr": { "api": 2, "main": "dist/index.js", "audio": "dist/audio.js",
//             "contributes": { "patternTools": ["euclid"], "instruments": ["sine"],
//                              "docs": [{ "name": "sine", "title": "…", "file": "docs/sine.md" }] } }
//
// `audio` is the module that makes an instrument's sound, loaded on the
// audio thread and for exports; `main` runs on the UI thread.
//
// `contributes` is what `trkr plugin list` shows before the plugin is
// loaded; what the plugin registers when it runs is what counts. `docs`
// are markdown guides that `trkr docs` lists beside the built-in ones; they
// are read as text, so no plugin code runs.

import { isAbsolute, normalize } from 'node:path';
import { MIN_PLUGIN_API, PLUGIN_API_VERSION } from './api';

export class PluginError extends Error {}

export interface PluginManifest {
  name: string;
  version: string;
  description: string;
  api: number;
  /** The module trkr imports, relative to the package folder. */
  main: string;
  /** The module that makes instruments' sound (API 2), relative to the package folder. */
  audio: string | null;
  patternTools: string[];
  instruments: string[];
  docs: PluginDoc[];
}

/** A guide a plugin ships, for `trkr docs <name>`. */
export interface PluginDoc {
  name: string;
  title: string;
  /** Relative to the package folder. */
  file: string;
}

/** Guide names: what you type after `trkr docs`. */
export const GUIDE_NAME = /^[a-z0-9][a-z0-9-]{0,31}$/;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Reads a plugin's parsed package.json. Throws a PluginError saying what is wrong. */
export function parseManifest(pkg: unknown): PluginManifest {
  if (!isObject(pkg) || typeof pkg.name !== 'string') throw new PluginError('package.json has no name');
  const { name } = pkg;
  const trkr = pkg.trkr;
  if (!isObject(trkr)) throw new PluginError(`${name} is not a trkr plugin (its package.json has no "trkr" field)`);
  const api = trkr.api;
  if (typeof api !== 'number' || !Number.isInteger(api) || api < MIN_PLUGIN_API || api > PLUGIN_API_VERSION) {
    const newer = typeof api === 'number' && api > PLUGIN_API_VERSION;
    const speaks = `APIs ${MIN_PLUGIN_API} to ${PLUGIN_API_VERSION}`;
    throw new PluginError(
      `${name} is built for plugin API ${String(api)}, but this trkr speaks ${speaks}. ` +
        (newer ? 'Update trkr (npx termtrkr@latest).' : `Update the plugin (trkr plugin update).`),
    );
  }
  const inside = (path: unknown, field: string): string => {
    if (typeof path !== 'string' || isAbsolute(path) || normalize(path).startsWith('..')) {
      throw new PluginError(`${name}: "trkr.${field}" must be a path inside the package`);
    }
    return path;
  };
  const main = inside(trkr.main ?? pkg.main ?? 'index.js', 'main');
  const audio = trkr.audio === undefined ? null : inside(trkr.audio, 'audio');
  const contributes = isObject(trkr.contributes) ? trkr.contributes : {};
  const names = (list: unknown) => (Array.isArray(list) ? list.filter((t): t is string => typeof t === 'string') : []);
  const docs = (Array.isArray(contributes.docs) ? contributes.docs : []).map((doc: unknown): PluginDoc => {
    if (!isObject(doc) || typeof doc.name !== 'string' || !GUIDE_NAME.test(doc.name)) {
      throw new PluginError(`${name}: each "trkr.contributes.docs" entry needs a name of lowercase letters, digits and -`);
    }
    if (typeof doc.title !== 'string' || !doc.title.trim()) throw new PluginError(`${name}: the guide ${doc.name} needs a title`);
    return { name: doc.name, title: doc.title.trim(), file: inside(doc.file, `contributes.docs ${doc.name}`) };
  });
  return {
    name,
    version: typeof pkg.version === 'string' ? pkg.version : '0.0.0',
    description: typeof pkg.description === 'string' ? pkg.description : '',
    api,
    main,
    audio,
    patternTools: names(contributes.patternTools),
    instruments: names(contributes.instruments),
    docs,
  };
}
