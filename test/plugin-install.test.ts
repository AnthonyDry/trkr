import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main, type Deps } from '../src/main';
import { PLUGIN_API_VERSION } from '../src/plugins/api';
import { PluginStore, quoteForCmd, resolveSpec, type NpmResult } from '../src/plugins/install';
import { parseManifest, PluginError } from '../src/plugins/manifest';
import { pluginsDir } from '../src/plugins/paths';

describe('pluginsDir', () => {
  it('uses the data folder, not the config folder', () => {
    expect(pluginsDir({}, 'darwin', '/Users/a')).toBe(join('/Users/a', '.local', 'share', 'trkr', 'plugins'));
    expect(pluginsDir({ XDG_DATA_HOME: '/d' }, 'linux', '/home/a')).toBe(join('/d', 'trkr', 'plugins'));
    expect(pluginsDir({ XDG_DATA_HOME: '' }, 'linux', '/home/a')).toBe(join('/home/a', '.local', 'share', 'trkr', 'plugins'));
  });

  it('uses LOCALAPPDATA on Windows', () => {
    expect(pluginsDir({ LOCALAPPDATA: 'C:\\L', XDG_DATA_HOME: '/d' }, 'win32', 'C:\\Users\\a')).toBe(join('C:\\L', 'trkr', 'plugins'));
    expect(pluginsDir({}, 'win32', 'C:\\Users\\a')).toBe(join('C:\\Users\\a', 'AppData', 'Local', 'trkr', 'plugins'));
  });
});

describe('parseManifest', () => {
  const pkg = (trkr: unknown, extra = {}) => ({ name: 'p', version: '1.2.3', description: 'd', trkr, ...extra });

  it('reads the trkr field', () => {
    expect(parseManifest(pkg({ api: PLUGIN_API_VERSION, main: 'dist/index.js', contributes: { patternTools: ['euclid', 7] } }))).toEqual({
      name: 'p',
      version: '1.2.3',
      description: 'd',
      api: PLUGIN_API_VERSION,
      main: 'dist/index.js',
      audio: null,
      patternTools: ['euclid'],
      instruments: [],
      docs: [],
    });
  });

  it('reads the audio module and instruments of an API 2 plugin', () => {
    const m = parseManifest(pkg({ api: 2, main: 'index.js', audio: 'audio.js', contributes: { instruments: ['sine'] } }));
    expect(m).toMatchObject({ api: 2, audio: 'audio.js', instruments: ['sine'] });
    expect(() => parseManifest(pkg({ api: 2, audio: '../x.js' }))).toThrow(/"trkr.audio" must be a path inside/);
  });

  it('still loads API 1 plugins', () => {
    expect(parseManifest(pkg({ api: 1 })).api).toBe(1);
  });

  it('falls back to the package main, then index.js', () => {
    expect(parseManifest(pkg({ api: 1 }, { main: 'lib/x.js' })).main).toBe('lib/x.js');
    expect(parseManifest(pkg({ api: 1 })).main).toBe('index.js');
  });

  it('rejects packages that are not plugins', () => {
    expect(() => parseManifest({ name: 'lodash' })).toThrow(/not a trkr plugin/);
    expect(() => parseManifest(null)).toThrow(PluginError);
  });

  it('says which side to update when the API version differs', () => {
    expect(() => parseManifest(pkg({ api: PLUGIN_API_VERSION + 1 }))).toThrow(/Update trkr/);
    expect(() => parseManifest(pkg({ api: 0 }))).toThrow(/Update the plugin/);
  });

  it('keeps main inside the package', () => {
    expect(() => parseManifest(pkg({ api: 1, main: '../evil.js' }))).toThrow(/inside the package/);
    expect(() => parseManifest(pkg({ api: 1, main: resolve('/evil.js') }))).toThrow(/inside the package/);
  });
});

describe('resolveSpec', () => {
  it('turns a short name into the official package', () => {
    expect(resolveSpec('virtual').spec).toBe('@termtrkr/plugin-virtual');
    expect(resolveSpec('tools')).toEqual({ spec: '@termtrkr/plugin-tools', name: '@termtrkr/plugin-tools', local: false, official: true });
    expect(resolveSpec('tools@0.2.0').spec).toBe('@termtrkr/plugin-tools@0.2.0');
  });

  it('keeps scoped and trkr-plugin- names as they are', () => {
    expect(resolveSpec('@me/drums@^1')).toEqual({ spec: '@me/drums@^1', name: '@me/drums', local: false, official: false });
    expect(resolveSpec('@termtrkr/plugin-virtual').official).toBe(true);
    expect(resolveSpec('trkr-plugin-foo')).toMatchObject({ name: 'trkr-plugin-foo', official: false });
  });

  it('resolves folders and tarballs against the working folder', () => {
    const cwd = resolve('/work');
    expect(resolveSpec('./plugins/tools', cwd)).toEqual({ spec: join(cwd, 'plugins', 'tools'), name: null, local: true, official: false });
    expect(resolveSpec('x-1.0.0.tgz', cwd).spec).toBe(join(cwd, 'x-1.0.0.tgz'));
    expect(resolveSpec('C:\\p\\tools').local).toBe(true);
  });

  it('rejects names npm would not accept', () => {
    expect(() => resolveSpec('Tools!')).toThrow(/not a plugin name/);
    expect(() => resolveSpec('@bad')).toThrow(/not a package name/);
  });
});

it('quotes arguments for the Windows shell', () => {
  expect(quoteForCmd('C:\\My Plugins\\trkr')).toBe('"C:\\My Plugins\\trkr"');
  expect(quoteForCmd('a"b')).toBe('"a""b"');
});

/**
 * A stand-in for npm that installs from `registry` (name -> package.json)
 * into the --prefix folder the way npm lays it out, and records each call.
 */
function fakeNpm(registry: Record<string, object>, fail?: NpmResult) {
  const calls: string[][] = [];
  const run = async (args: string[]): Promise<NpmResult> => {
    calls.push(args);
    if (fail) return fail;
    const dir = args[args.indexOf('--prefix') + 1]!;
    const projectPath = join(dir, 'package.json');
    const project = JSON.parse(await readFile(projectPath, 'utf8')) as { dependencies: Record<string, string> };
    const [command, , target] = args;
    if (command === 'install') {
      const local = !target!.startsWith('@') && !/^[a-z]/.test(target!);
      const name = local ? Object.keys(registry)[0]! : target!.replace(/(.)@.*$/, '$1');
      const pkg = registry[name];
      if (!pkg) return { code: 1, output: `npm error 404 Not Found - ${name}` };
      await mkdir(join(dir, 'node_modules', ...name.split('/')), { recursive: true });
      await writeFile(join(dir, 'node_modules', ...name.split('/'), 'package.json'), JSON.stringify({ name, ...pkg }));
      project.dependencies[name] = local ? `file:${target}` : '^1.0.0';
    } else if (command === 'uninstall') {
      delete project.dependencies[target!];
      await rm(join(dir, 'node_modules', ...target!.split('/')), { recursive: true, force: true });
    }
    await writeFile(projectPath, JSON.stringify(project));
    return { code: 0, output: '' };
  };
  return { run, calls };
}

const TOOLS = { version: '1.0.0', trkr: { api: PLUGIN_API_VERSION, main: 'index.js', contributes: { patternTools: ['euclid'] } } };

describe('PluginStore', () => {
  let dir: string;
  beforeEach(async () => {
    dir = join(await mkdtemp(join(tmpdir(), 'trkr-plugins-')), 'plugins');
  });
  afterEach(async () => {
    await rm(join(dir, '..'), { recursive: true, force: true });
  });

  it('installs into its own folder with npm --prefix', async () => {
    const npm = fakeNpm({ '@termtrkr/plugin-tools': TOOLS });
    const store = new PluginStore(dir, npm.run);
    const manifest = await store.add(resolveSpec('tools'));
    expect(manifest).toMatchObject({ name: '@termtrkr/plugin-tools', patternTools: ['euclid'] });
    expect(npm.calls[0]).toEqual(['install', '--save', '@termtrkr/plugin-tools', '--prefix', dir, '--no-audit', '--no-fund']);
    expect(await store.list()).toEqual([{ name: '@termtrkr/plugin-tools', manifest }]);
  });

  it('finds the name of a plugin installed from a folder', async () => {
    const npm = fakeNpm({ 'my-local-plugin': TOOLS });
    const store = new PluginStore(dir, npm.run);
    expect((await store.add(resolveSpec('./here', dir))).name).toBe('my-local-plugin');
  });

  it('removes a package that turns out not to be a plugin', async () => {
    const npm = fakeNpm({ '@termtrkr/plugin-nope': { version: '1.0.0' } });
    const store = new PluginStore(dir, npm.run);
    await expect(store.add(resolveSpec('nope'))).rejects.toThrow(/not a trkr plugin/);
    expect(await store.installed()).toEqual({});
    expect(npm.calls.map((c) => c[0])).toEqual(['install', 'uninstall']);
  });

  it("shows npm's error when the install fails", async () => {
    const store = new PluginStore(dir, fakeNpm({}, { code: 1, output: 'npm error 404 Not Found\nnpm error code E404' }).run);
    await expect(store.add(resolveSpec('missing'))).rejects.toThrow(/npm could not install @termtrkr\/plugin-missing:\nnpm error 404/);
  });

  it('removes by short name or package name', async () => {
    const store = new PluginStore(dir, fakeNpm({ '@termtrkr/plugin-tools': TOOLS }).run);
    await store.add(resolveSpec('tools'));
    expect(await store.remove('tools')).toBe('@termtrkr/plugin-tools');
    expect(await store.installed()).toEqual({});
    await expect(store.remove('tools')).rejects.toThrow(/not installed. No plugins/);
  });

  it('lists a broken plugin with the reason instead of failing', async () => {
    const store = new PluginStore(dir, fakeNpm({ '@termtrkr/plugin-tools': TOOLS }).run);
    await store.add(resolveSpec('tools'));
    await rm(join(dir, 'node_modules'), { recursive: true });
    expect(await store.list()).toEqual([{ name: '@termtrkr/plugin-tools', error: expect.stringMatching(/not installed/) }]);
  });
});

describe('trkr plugin', () => {
  let dir: string;
  beforeEach(async () => {
    dir = join(await mkdtemp(join(tmpdir(), 'trkr-plugins-')), 'plugins');
  });
  afterEach(async () => {
    await rm(join(dir, '..'), { recursive: true, force: true });
  });

  function capture() {
    const out: string[] = [];
    const err: string[] = [];
    return { io: { out: (t: string) => out.push(t), err: (t: string) => err.push(t) }, out, err };
  }
  // Plugin commands only read deps.plugins.
  const deps = (npm: ReturnType<typeof fakeNpm>, confirm: (question: string) => Promise<boolean> = async () => false) =>
    ({ plugins: { dir, npm: npm.run, confirm } }) as unknown as Deps;

  it('adds, lists and removes a plugin', async () => {
    const npm = fakeNpm({ '@termtrkr/plugin-tools': TOOLS });
    const { io, out } = capture();
    expect(await main(['plugin', 'list'], io, deps(npm))).toBe(0);
    expect(out).toEqual([
      'Official plugins:',
      '  tools    not installed  pattern tools: Euclid, Arpeggiate, Humanize and Reverse · trkr plugin add tools',
      '  virtual  not installed  Virtual instruments: play your VST3, CLAP and AU synths · trkr plugin add virtual',
      '',
      'No plugins installed. Add one with: trkr plugin add <name>',
      '',
      `Folder: ${dir}`,
    ]);

    out.length = 0;
    expect(await main(['plugin', 'add', 'tools'], io, deps(npm))).toBe(0);
    expect(out).toEqual(['Installing @termtrkr/plugin-tools…', 'Added @termtrkr/plugin-tools 1.0.0 (pattern tools: euclid)']);

    out.length = 0;
    await main(['plugin', 'list'], io, deps(npm));
    expect(out.slice(0, 4)).toEqual([
      'Official plugins:',
      '  tools    installed 1.0.0  pattern tools: euclid',
      '  virtual  not installed    Virtual instruments: play your VST3, CLAP and AU synths · trkr plugin add virtual',
      '',
    ]);

    out.length = 0;
    expect(await main(['plugin', 'remove', 'tools'], io, deps(npm))).toBe(0);
    expect(out).toEqual(['Removed @termtrkr/plugin-tools']);
  });

  it('lists other plugins after the official ones, and says which can’t load', async () => {
    const npm = fakeNpm({ 'trkr-plugin-foo': TOOLS, '@termtrkr/plugin-virtual': { version: '1.0.0', trkr: { api: 99 } } });
    await main(['plugin', 'add', 'trkr-plugin-foo', '--yes'], capture().io, deps(npm));
    // Break an installed plugin the way an old trkr sees a newer one.
    await mkdir(join(dir, 'node_modules', '@termtrkr', 'plugin-virtual'), { recursive: true });
    await writeFile(join(dir, 'node_modules', '@termtrkr', 'plugin-virtual', 'package.json'), JSON.stringify({ name: '@termtrkr/plugin-virtual', version: '1.0.0', trkr: { api: 99 } }));
    const project = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')) as { dependencies: Record<string, string> };
    project.dependencies['@termtrkr/plugin-virtual'] = '^1.0.0';
    await writeFile(join(dir, 'package.json'), JSON.stringify(project));

    const { io, out } = capture();
    await main(['plugin', 'list'], io, deps(npm));
    expect(out[2]).toMatch(/^ {2}virtual {2}installed \? +can't load: @termtrkr\/plugin-virtual is built for plugin API 99/);
    expect(out.slice(4, 7)).toEqual(['Other plugins:', '  trkr-plugin-foo 1.0.0  pattern tools: euclid', '']);
    expect(out).not.toContain('No plugins installed. Add one with: trkr plugin add <name>');
  });

  it('names the official plugins when a short name does not exist', async () => {
    const npm = fakeNpm({});
    const { io, err } = capture();
    expect(await main(['plugin', 'add', 'toolz'], io, deps(npm))).toBe(1);
    expect(err.join('\n')).toMatch(/404 Not Found - @termtrkr\/plugin-toolz\nOfficial plugins: tools, virtual$/);
  });

  it('asks before installing a third-party plugin', async () => {
    const npm = fakeNpm({ 'trkr-plugin-foo': TOOLS });
    const asked: string[] = [];
    const { io, err } = capture();
    const no = async (q: string) => (asked.push(q), false);
    expect(await main(['plugin', 'add', 'trkr-plugin-foo'], io, deps(npm, no))).toBe(1);
    expect(asked[0]).toMatch(/not an official trkr plugin/);
    expect(err[0]).toMatch(/--yes/);
    expect(npm.calls).toEqual([]);

    expect(await main(['plugin', 'add', 'trkr-plugin-foo', '--yes'], capture().io, deps(npm, no))).toBe(0);
    expect(asked).toHaveLength(1);
  });

  it('reports plugin errors without a stack trace', async () => {
    const { io, err } = capture();
    expect(await main(['plugin', 'remove', 'tools'], io, deps(fakeNpm({})))).toBe(1);
    expect(err[0]).toMatch(/not installed/);
    expect(await main(['plugin', 'add'], io, deps(fakeNpm({})))).toBe(1);
    expect(err[1]).toBe('Usage: trkr plugin add <name>');
    expect(await main(['plugin', 'frobnicate'], io, deps(fakeNpm({})))).toBe(1);
    expect(err[2]).toMatch(/Unknown plugin command: frobnicate/);
    expect(await main(['plugin', 'list', '--wat'], io, deps(fakeNpm({})))).toBe(1);
  });
});
