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
    // Rolls back whatever a failing plugin registered before it failed.
    const before = registry.tools.length;
    try {
      // Windows paths aren't valid import specifiers; file URLs are.
      const mod = (await load(pathToFileURL(join(store.packageDir(name), manifest.main)).href)) as Partial<TrkrPlugin> & { default?: Partial<TrkrPlugin> };
      const plugin = typeof mod.default?.activate === 'function' ? mod.default : mod;
      if (typeof plugin.activate !== 'function') throw new Error('it has no activate() function');
      plugin.activate(registry.hostFor(name));
    } catch (err) {
      registry.tools.splice(before);
      registry.errors.push(`Plugin ${name} failed to load: ${(err as Error).message}`);
    }
  }
  return registry;
}
