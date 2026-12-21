// `trkr plugin add|remove|list|update`.

import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { PluginError, type PluginManifest } from './manifest';
import { npmRunner, PluginStore, resolveSpec, type NpmRunner } from './install';
import { pluginsDir } from './paths';

export const PLUGIN_USAGE = `  trkr plugin list                    list installed plugins
  trkr plugin add <name> [--yes]      install a plugin: a short name (tools),
                                      an npm package, a folder or a .tgz
  trkr plugin remove <name>           uninstall a plugin
  trkr plugin update                  update every installed plugin`;

export interface PluginIo {
  out(text: string): void;
  err(text: string): void;
}

export interface PluginDeps {
  /** The plugins folder. Missing means pluginsDir(). */
  dir?: string;
  /** Missing means the npm on the PATH. */
  npm?: NpmRunner;
  /** Asks a yes/no question. Missing means ask on the terminal, or no without one. */
  confirm?: (question: string) => Promise<boolean>;
  cwd?: string;
}

export function describeContributions(m: PluginManifest): string {
  const parts = [
    ...(m.instruments.length ? [`instruments: ${m.instruments.join(', ')}`] : []),
    ...(m.patternTools.length ? [`pattern tools: ${m.patternTools.join(', ')}`] : []),
    ...(m.docs.length ? [`guides: ${m.docs.map((d) => d.name).join(', ')}`] : []),
  ];
  return parts.length ? parts.join('; ') : 'no contributions listed';
}

/** Runs a plugin subcommand and returns the exit code. */
export async function pluginCommand(args: string[], io: PluginIo, deps: PluginDeps = {}): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({ args, allowPositionals: true, options: { yes: { type: 'boolean', short: 'y' } } });
  } catch (err) {
    throw new PluginError(`${(err as Error).message}\n${PLUGIN_USAGE}`);
  }
  const { values, positionals } = parsed;
  const [sub, target, ...extra] = positionals;
  const store = new PluginStore(deps.dir ?? pluginsDir(), deps.npm ?? npmRunner());
  const needs = (what: string) => {
    if (!target || extra.length) throw new PluginError(`Usage: trkr plugin ${sub} <${what}>`);
    return target;
  };
  switch (sub) {
    case undefined:
    case 'list': {
      const plugins = await store.list();
      if (plugins.length === 0) io.out('No plugins installed. Try: trkr plugin add tools');
      for (const p of plugins) {
        if (p.manifest) io.out(`${p.name} ${p.manifest.version}  ${describeContributions(p.manifest)}`);
        else io.out(`${p.name}  (can't load: ${p.error})`);
      }
      io.out(`Folder: ${store.dir}`);
      return 0;
    }
    case 'add': {
      const spec = resolveSpec(needs('name'), deps.cwd);
      if (!spec.official && !spec.local && !values.yes) {
        const ok = await (deps.confirm ?? askOnTerminal)(
          `${spec.name} is not an official trkr plugin. Plugins run code on your computer. Install it?`,
        );
        if (!ok) {
          io.err('Not installed. Add --yes to install it without asking.');
          return 1;
        }
      }
      io.out(`Installing ${spec.spec}…`);
      const manifest = await store.add(spec);
      io.out(`Added ${manifest.name} ${manifest.version} (${describeContributions(manifest)})`);
      for (const doc of manifest.docs) io.out(`Read the guide: trkr docs ${doc.name}`);
      return 0;
    }
    case 'remove': {
      const name = await store.remove(needs('name'));
      io.out(`Removed ${name}`);
      return 0;
    }
    case 'update':
      if (target) throw new PluginError('Usage: trkr plugin update');
      await store.update();
      io.out('Plugins are up to date');
      return 0;
    default:
      throw new PluginError(`Unknown plugin command: ${sub}\n${PLUGIN_USAGE}`);
  }
}

async function askOnTerminal(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return /^y(es)?$/i.test((await rl.question(`${question} [y/N] `)).trim());
  } finally {
    rl.close();
  }
}
