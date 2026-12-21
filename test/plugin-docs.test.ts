// Plugins ship guides that `trkr docs` lists and reads beside the built-in
// ones, `trkr plugin add` points to, and the help overlay mentions.

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main, type Deps } from '../src/main';
import { describeContributions } from '../src/plugins/cli';
import { loadPlugins, pluginGuides } from '../src/plugins/loader';
import { parseManifest } from '../src/plugins/manifest';
import { PluginRegistry } from '../src/plugins/registry';
import { helpSections } from '../src/tui/help';
import { harness, KEYS, screenText, type } from './app-harness';

const pkg = (docs: unknown) => ({ name: '@termtrkr/plugin-x', version: '1.0.0', trkr: { api: 2, main: 'index.js', contributes: { docs } } });

function capture() {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (t: string) => out.push(t), err: (t: string) => err.push(t) }, out, err };
}

describe('guides in the manifest', () => {
  it('reads each guide', () => {
    const m = parseManifest(pkg([{ name: 'x-guide', title: ' All about X ', file: 'docs/x.md' }]));
    expect(m.docs).toEqual([{ name: 'x-guide', title: 'All about X', file: 'docs/x.md' }]);
    expect(describeContributions(m)).toBe('guides: x-guide');
  });

  it('rejects bad names, titles and paths', () => {
    expect(() => parseManifest(pkg([{ name: 'Bad Name', title: 't', file: 'a.md' }]))).toThrow(/lowercase letters/);
    expect(() => parseManifest(pkg([{ name: 'ok', title: '', file: 'a.md' }]))).toThrow(/needs a title/);
    expect(() => parseManifest(pkg([{ name: 'ok', title: 't', file: '../a.md' }]))).toThrow(/contributes.docs ok" must be a path inside/);
    expect(() => parseManifest(pkg(['ok']))).toThrow(/needs a name/);
  });
});

describe('installed plugins with guides', () => {
  let dir: string;
  const install = async (name: string, docs: { name: string; title: string; file: string }[], files: Record<string, string>) => {
    const folder = join(dir, 'node_modules', ...name.split('/'));
    await mkdir(join(folder, 'docs'), { recursive: true });
    await writeFile(join(folder, 'package.json'), JSON.stringify({ name, version: '1.0.0', trkr: { api: 2, main: 'index.js', contributes: { docs } } }));
    await writeFile(join(folder, 'index.js'), 'export function activate() {}');
    for (const [file, text] of Object.entries(files)) await writeFile(join(folder, file), text);
  };
  const deps = () => ({ pluginGuides: () => pluginGuides(dir), page: async () => false }) as unknown as Deps;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'trkr-plugin-docs-'));
    await install('@termtrkr/plugin-virtual', [{ name: 'virtual', title: 'Virtual instruments', file: 'docs/virtual.md' }], {
      'docs/virtual.md': '# Virtual instruments\n\nPick a synth.\n',
    });
    await install(
      'trkr-plugin-copycat',
      [
        { name: 'first-song', title: 'Not the tutorial', file: 'docs/a.md' },
        { name: 'virtual', title: 'Not virtual either', file: 'docs/a.md' },
        { name: 'gone', title: 'A missing file', file: 'docs/gone.md' },
      ],
      { 'docs/a.md': 'impostor' },
    );
    const deps = { '@termtrkr/plugin-virtual': '^1.0.0', 'trkr-plugin-copycat': '^1.0.0' };
    await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'trkr-plugins', private: true, dependencies: deps }));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('are listed by trkr docs after the built-in guides, never replacing one', async () => {
    const { io, out } = capture();
    expect(await main(['docs'], io, deps())).toBe(0);
    const text = out.join('\n');
    expect(text).toMatch(/Guides:[\s\S]*first-song[\s\S]*From plugins:/);
    expect(text).toMatch(/ {2}virtual +Virtual instruments \(virtual\)/);
    expect(text).toMatch(/ {2}gone +A missing file \(trkr-plugin-copycat\)/);
    expect(text).not.toContain('Not the tutorial');
    expect(text).not.toContain('Not virtual either');
  });

  it('are read by trkr docs <name>', async () => {
    const { io, out } = capture();
    expect(await main(['docs', 'virtual'], io, deps())).toBe(0);
    expect(out).toEqual(['# Virtual instruments\n\nPick a synth.']);
    const tutorial = capture();
    expect(await main(['docs', 'first-song'], tutorial.io, deps())).toBe(0);
    expect(tutorial.out[0]).toMatch(/^# Your first song/);
  });

  it('say when a listed guide file is missing', async () => {
    const { io, err } = capture();
    expect(await main(['docs', 'gone'], io, deps())).toBe(1);
    expect(err[0]).toMatch(/trkr-plugin-copycat lists the guide gone, but its file is missing \(ENOENT\)/);
  });

  it('name plugin guides when a guide does not exist', async () => {
    const { io, err } = capture();
    expect(await main(['docs', 'nope'], io, deps())).toBe(1);
    expect(err[0]).toMatch(/The guides are: first-song, .*, virtual, gone/);
  });

  it('go into the registry for the help overlay', async () => {
    const registry = await loadPlugins(dir);
    expect(registry.guides).toEqual([
      { plugin: '@termtrkr/plugin-virtual', name: 'virtual' },
      { plugin: 'trkr-plugin-copycat', name: 'first-song' },
      { plugin: 'trkr-plugin-copycat', name: 'virtual' },
      { plugin: 'trkr-plugin-copycat', name: 'gone' },
    ]);
  });
});

describe('the help overlay', () => {
  it('lists plugin guides on every screen', () => {
    const guides = [{ plugin: '@termtrkr/plugin-virtual', name: 'virtual' }];
    expect(helpSections('Instr', guides).at(-1)).toEqual({ title: 'PLUGIN GUIDES · in a shell', keys: [['trkr docs virtual', 'virtual']] });
    expect(helpSections('Pattern', guides).at(-1)!.title).toBe('PLUGIN GUIDES · in a shell');
    expect(helpSections('Instr').map((s) => s.title)).not.toContain('PLUGIN GUIDES · in a shell');
  });

  it('shows them in the app', () => {
    const plugins = new PluginRegistry();
    plugins.guides.push({ plugin: '@termtrkr/plugin-virtual', name: 'virtual' });
    const h = harness({ plugins });
    type(h.app, '?');
    expect(screenText(h.app, 120, 40).join('\n')).toContain('trkr docs virtual');
    type(h.app, KEYS.enter);
  });
});

describe('trkr plugin add', () => {
  it('points to the guides of a new plugin', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'trkr-plugin-docs-'));
    try {
      const plugins = join(dir, 'plugins');
      const npm = async (args: string[]) => {
        const folder = join(plugins, 'node_modules', '@termtrkr', 'plugin-virtual');
        await mkdir(folder, { recursive: true });
        await writeFile(join(folder, 'package.json'), JSON.stringify({ ...pkg([{ name: 'virtual', title: 'V', file: 'docs/v.md' }]), name: '@termtrkr/plugin-virtual' }));
        await writeFile(join(plugins, 'package.json'), JSON.stringify({ dependencies: { '@termtrkr/plugin-virtual': '^1.0.0' } }));
        return { code: args[0] === 'install' ? 0 : 1, output: '' };
      };
      const { io, out } = capture();
      expect(await main(['plugin', 'add', 'virtual'], io, { plugins: { dir: plugins, npm } } as unknown as Deps)).toBe(0);
      expect(out.at(-2)).toBe('Added @termtrkr/plugin-virtual 1.0.0 (guides: virtual)');
      expect(out.at(-1)).toBe('Read the guide: trkr docs virtual');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
