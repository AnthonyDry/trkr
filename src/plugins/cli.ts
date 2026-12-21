// `trkr plugin add|remove|list|update`.

import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { PluginError, type PluginManifest } from './manifest';
import { npmRunner, OFFICIAL_PLUGINS, officialPackage, PluginStore, resolveSpec, type InstalledPlugin, type NpmRunner } from './install';
import { pluginsDir } from './paths';

export const PLUGIN_USAGE = `  trkr plugin list                    list official plugins and installed ones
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

/**
 * What `trkr plugin list` prints: every official plugin, installed or not
 * (with the command to add it), then any other installed plugins.
 */
export function listPlugins(plugins: readonly InstalledPlugin[]): string[] {
  const describe = (p: InstalledPlugin) => (p.manifest ? describeContributions(p.manifest) : `can't load: ${p.error}`);
  const version = (p: InstalledPlugin | undefined) => (p ? (p.manifest?.version ?? '?') : 'not installed');
  const width = Math.max(...OFFICIAL_PLUGINS.map((o) => o.short.length));
  const lines = ['Official plugins:'];
  const rows = OFFICIAL_PLUGINS.map((o) => {
    const installed = plugins.find((p) => p.name === officialPackage(o.short));
    return { o, installed, status: installed ? `installed ${version(installed)}` : 'not installed' };
  });
  const statusWidth = Math.max(...rows.map((r) => r.status.length));
  for (const { o, installed, status } of rows) {
    const what = installed ? describe(installed) : `${o.summary} · trkr plugin add ${o.short}`;
    lines.push(`  ${o.short.padEnd(width)}  ${status.padEnd(statusWidth)}  ${what}`);
  }
  const official = new Set(OFFICIAL_PLUGINS.map((o) => officialPackage(o.short)));
  const others = plugins.filter((p) => !official.has(p.name));
  if (others.length) {
    lines.push('', 'Other plugins:');
    for (const p of others) lines.push(`  ${p.name} ${p.manifest ? p.manifest.version + '  ' : ''}${describe(p)}`);
  }
  if (!plugins.length) lines.push('', 'No plugins installed. Add one with: trkr plugin add <name>');
  lines.push('');
  return lines;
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
      for (const line of listPlugins(plugins)) io.out(line);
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
