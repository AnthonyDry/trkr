// Loads the installed plugins at startup. A plugin that can't be read,
// imported or activated is skipped with a message; it never stops trkr.

import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { TrkrPlugin } from './api';
import { PluginStore } from './install';
import { PluginRegistry } from './registry';

/** Imports a module by URL. Tests pass their own. */
export type ImportModule = (url: string) => Promise<unknown>;

const importModule: ImportModule = (url) => import(url);

export async function loadPlugins(dir: string, load: ImportModule = importModule): Promise<PluginRegistry> {
  const registry = new PluginRegistry();
  const store = new PluginStore(dir);
  let plugins;
  try {
    plugins = await store.list();
  } catch (err) {
    registry.errors.push(`Could not read the plugins folder: ${(err as Error).message}`);
    return registry;
  }
  for (const { name, manifest, error } of plugins) {
    if (!manifest) {
      registry.errors.push(error ?? `${name} can't be loaded`);
      continue;
    }
    // The sound doesn't depend on the main module, so songs still play if that fails.
    for (const doc of manifest.docs) registry.guides.push({ plugin: name, name: doc.name });
    if (manifest.audio) registry.audio.push({ plugin: name, url: pathToFileURL(join(store.packageDir(name), manifest.audio)).href });
    // Rolls back whatever a failing plugin registered before it failed.
    const before = registry.tools.length;
    const beforeInstruments = registry.instruments.length;
    try {
      // Windows paths aren't valid import specifiers; file URLs are.
      const mod = (await load(pathToFileURL(join(store.packageDir(name), manifest.main)).href)) as Partial<TrkrPlugin> & { default?: Partial<TrkrPlugin> };
      const plugin = typeof mod.default?.activate === 'function' ? mod.default : mod;
      if (typeof plugin.activate !== 'function') throw new Error('it has no activate() function');
      plugin.activate(registry.hostFor(name, manifest.audio !== null));
    } catch (err) {
      registry.tools.splice(before);
      registry.instruments.splice(beforeInstruments);
      registry.errors.push(`Plugin ${name} failed to load: ${(err as Error).message}`);
    }
  }
  return registry;
}

/**
 * Just the audio modules of the installed plugins, from their manifests,
 * without running any plugin code: what `trkr play` and `trkr render` need.
 */
/** An installed plugin's guide, with the path of its markdown file. */
export interface InstalledGuide {
  plugin: string;
  name: string;
  title: string;
  path: string;
}

/** The guides the installed plugins ship, from their manifests, without running plugin code. */
export async function pluginGuides(dir: string): Promise<InstalledGuide[]> {
  const store = new PluginStore(dir);
  const plugins = await store.list().catch(() => []);
  return plugins.flatMap(({ name, manifest }) =>
    (manifest?.docs ?? []).map((doc) => ({ plugin: name, name: doc.name, title: doc.title, path: join(store.packageDir(name), doc.file) })),
  );
}

export async function pluginAudioEntries(dir: string): Promise<{ plugin: string; url: string }[]> {
  const store = new PluginStore(dir);
  const plugins = await store.list().catch(() => []);
  return plugins.flatMap(({ name, manifest }) =>
    manifest?.audio ? [{ plugin: name, url: pathToFileURL(join(store.packageDir(name), manifest.audio)).href }] : [],
  );
}
