// Installing and removing plugins. trkr doesn't download anything itself:
// it runs npm with --prefix pointing at the plugins folder, so npm handles
// versions, integrity checks and dependencies (such as a plugin's prebuilt
// native binary for this platform).

import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { parseManifest, PluginError, type PluginManifest } from './manifest';

/** Official plugins are published under this scope, and can be added by their short name. */
export const OFFICIAL_SCOPE = '@termtrkr/';
const OFFICIAL_PREFIX = `${OFFICIAL_SCOPE}plugin-`;
/** Third-party plugins without a scope use this prefix, so a bare word can mean an official plugin. */
export const THIRD_PARTY_PREFIX = 'trkr-plugin-';

/** An official plugin, listed by `trkr plugin list` whether it is installed or not. */
export interface OfficialPlugin {
  /** What to type after `trkr plugin add`. */
  short: string;
  summary: string;
}

/**
 * The official plugins this trkr knows about, so `trkr plugin list` can
 * offer the ones not installed yet. Each is plugins/<short> in the repo,
 * published as @termtrkr/plugin-<short>; test/package.test.ts checks the
 * two lists match. A newer one still installs by name.
 */
export const OFFICIAL_PLUGINS: readonly OfficialPlugin[] = [
  { short: 'tools', summary: 'pattern tools: Euclid, Arpeggiate, Humanize and Reverse' },
  { short: 'virtual', summary: 'Virtual instruments: play your VST3, CLAP and AU synths' },
];

export const officialPackage = (short: string) => `${OFFICIAL_PREFIX}${short}`;

/** What to type after `trkr plugin add`: `tools` for `@termtrkr/plugin-tools`, the full name otherwise. */
export function shortPluginName(name: string): string {
  return name.startsWith(OFFICIAL_PREFIX) ? name.slice(OFFICIAL_PREFIX.length) : name;
}

/** The plugins a song needs that aren't loaded, and a line saying how to get them; null when nothing is missing. */
export function missingPluginsMessage(needed: readonly string[], loaded: Iterable<string>): string | null {
  const have = new Set(loaded);
  const missing = needed.filter((p) => !have.has(p));
  if (!missing.length) return null;
  const commands = missing.map((p) => `trkr plugin add ${shortPluginName(p)}`).join(', ');
  return `This song uses ${missing.join(', ')}, which ${missing.length === 1 ? "isn't" : "aren't"} installed; its instruments stay silent. Install with: ${commands}`;
}

export interface PluginSpec {
  /** What to pass to npm install. */
  spec: string;
  /** The package name, when it is known before installing (not for a folder or tarball). */
  name: string | null;
  local: boolean;
  official: boolean;
}

const BARE_NAME = /^[a-z0-9][a-z0-9._-]*$/;

/**
 * Turns what the user typed into an npm spec: `tools` is the official
 * `@termtrkr/plugin-tools`, `tools@0.2` a version of it, a scoped name or a
 * `trkr-plugin-*` name is used as it is, and a folder or .tgz path is
 * resolved against `cwd`.
 */
export function resolveSpec(arg: string, cwd = process.cwd()): PluginSpec {
  if (/^\.\.?([\\/]|$)/.test(arg) || isAbsolute(arg) || /^[A-Za-z]:[\\/]/.test(arg) || arg.endsWith('.tgz')) {
    return { spec: resolve(cwd, arg), name: null, local: true, official: false };
  }
  let name = arg;
  let version = '';
  const at = arg.indexOf('@', 1);
  if (at > 0) {
    name = arg.slice(0, at);
    version = arg.slice(at);
  }
  if (name.startsWith('@')) {
    if (!/^@[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/.test(name)) throw new PluginError(`${arg} is not a package name`);
  } else {
    if (!BARE_NAME.test(name)) throw new PluginError(`${arg} is not a plugin name`);
    if (!name.startsWith(THIRD_PARTY_PREFIX)) name = OFFICIAL_PREFIX + name;
  }
  return { spec: name + version, name, local: false, official: name.startsWith(OFFICIAL_SCOPE) };
}

export interface NpmResult {
  code: number;
  /** stdout and stderr together, for error messages. */
  output: string;
}

export type NpmRunner = (args: string[]) => Promise<NpmResult>;

/** Runs the npm on the PATH. */
export function npmRunner(platform: NodeJS.Platform = process.platform): NpmRunner {
  return (args) =>
    new Promise((done) => {
      // On Windows npm is npm.cmd, which Node only runs through the shell,
      // and the shell needs each argument quoted (paths may have spaces).
      const win = platform === 'win32';
      const child = spawn(win ? 'npm.cmd' : 'npm', win ? args.map(quoteForCmd) : args, { shell: win, stdio: ['ignore', 'pipe', 'pipe'] });
      let output = '';
      child.stdout.on('data', (d: Buffer) => (output += d.toString()));
      child.stderr.on('data', (d: Buffer) => (output += d.toString()));
      child.once('error', (err) => done({ code: 127, output: `could not run npm: ${err.message}` }));
      child.once('close', (code) => done({ code: code ?? 1, output }));
    });
}

export function quoteForCmd(arg: string): string {
  return `"${arg.replace(/"/g, '""')}"`;
}

export interface InstalledPlugin {
  name: string;
  /** Missing when the package isn't a usable plugin; `error` says why. */
  manifest?: PluginManifest;
  error?: string;
}

/** The plugins folder: a private npm project whose dependencies are the installed plugins. */
export class PluginStore {
  constructor(
    readonly dir: string,
    private readonly npm: NpmRunner = npmRunner(),
  ) {}

  /** Installed package names and the spec each was installed from. */
  async installed(): Promise<Record<string, string>> {
    let text: string;
    try {
      text = await readFile(join(this.dir, 'package.json'), 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw err;
    }
    const deps = (JSON.parse(text) as { dependencies?: unknown }).dependencies;
    return typeof deps === 'object' && deps !== null ? { ...(deps as Record<string, string>) } : {};
  }

  /** The folder an installed package is in. */
  packageDir(name: string): string {
    return join(this.dir, 'node_modules', ...name.split('/'));
  }

  async manifest(name: string): Promise<PluginManifest> {
    let text: string;
    try {
      text = await readFile(join(this.packageDir(name), 'package.json'), 'utf8');
    } catch {
      throw new PluginError(`${name} is listed but not installed; run trkr plugin add ${name} again`);
    }
    return parseManifest(JSON.parse(text));
  }

  async list(): Promise<InstalledPlugin[]> {
    const names = Object.keys(await this.installed()).sort();
    return Promise.all(
      names.map(async (name) => {
        try {
          return { name, manifest: await this.manifest(name) };
        } catch (err) {
          return { name, error: (err as Error).message };
        }
      }),
    );
  }

  /** Installs a plugin and checks it is one this trkr can load; if not, removes it again. */
  async add(plugin: PluginSpec): Promise<PluginManifest> {
    await this.ensureFolder();
    const before = await this.installed();
    await this.run(['install', '--save', plugin.spec], `install ${plugin.spec}`);
    const after = await this.installed();
    const name = plugin.name ?? Object.keys(after).find((n) => after[n] !== before[n]);
    if (!name || !(name in after)) throw new PluginError(`npm installed ${plugin.spec}, but trkr can't tell which package it was`);
    try {
      return await this.manifest(name);
    } catch (err) {
      // Put things back as they were: drop a new package, keep an old one.
      if (before[name] === undefined) await this.npm(this.args(['uninstall', '--save', name]));
      throw err;
    }
  }

  /** Removes a plugin by its package name or short name. Returns the package name. */
  async remove(arg: string): Promise<string> {
    const installed = await this.installed();
    const name = arg in installed ? arg : resolveSpec(arg).name;
    if (!name || !(name in installed)) {
      const names = Object.keys(installed);
      throw new PluginError(`${arg} is not installed. ${names.length ? `Installed: ${names.join(', ')}` : 'No plugins are installed.'}`);
    }
    await this.run(['uninstall', '--save', name], `remove ${name}`);
    return name;
  }

  async update(): Promise<void> {
    if (Object.keys(await this.installed()).length === 0) return;
    await this.run(['update', '--save'], 'update the plugins');
  }

  private args(args: string[]): string[] {
    return [...args, '--prefix', this.dir, '--no-audit', '--no-fund'];
  }

  private async run(args: string[], what: string): Promise<void> {
    const result = await this.npm(this.args(args));
    if (result.code !== 0) {
      const tail = result.output.trim().split('\n').slice(-12).join('\n');
      // A mistyped short name reaches npm as an official package that doesn't exist.
      const known = /\bE404\b|404 Not Found/.test(result.output) ? `\nOfficial plugins: ${OFFICIAL_PLUGINS.map((p) => p.short).join(', ')}` : '';
      throw new PluginError(`npm could not ${what}${tail ? `:\n${tail}` : ''}${known}`);
    }
  }

  private async ensureFolder(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const path = join(this.dir, 'package.json');
    const project = { name: 'trkr-plugins', private: true, description: 'Plugins installed with trkr plugin add', dependencies: {} };
    await writeFile(path, `${JSON.stringify(project, null, 2)}\n`, { flag: 'wx' }).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== 'EEXIST') throw err;
    });
  }
}
