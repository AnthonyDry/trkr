// What `npm pack` puts in the package: the CLI looks for the example songs
// and guides next to dist/, so they must ship with it.

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { OFFICIAL_PLUGINS, officialPackage } from '../src/plugins/install';
import { expect, it } from 'vitest';
import pkg from '../package.json';
import { EXAMPLE_SONGS, GUIDES } from '../src/resources';

it('packs the example songs and every guide alongside the CLI', () => {
  const out = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: join(import.meta.dirname, '..'),
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  // npm 11 prints an array of packages, npm 12 an object keyed by name.
  type Packed = { files: { path: string }[] };
  const parsed = JSON.parse(out) as Packed[] | Record<string, Packed>;
  const packed = Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0];
  const files = new Set(packed!.files.map((f) => f.path));
  for (const e of EXAMPLE_SONGS) expect(files).toContain(`examples/${e.name}.trkr`);
  for (const g of GUIDES) expect(files).toContain(g.file);
  expect(files).toContain('README.md');
  expect(files).toContain('LICENSE');
  // Nothing from the source or tests.
  expect([...files].filter((f) => f.startsWith('src/') || f.startsWith('test/'))).toEqual([]);
}, 30000);

// npm trusted publishing and provenance check the repository URL against
// the GitHub repo the workflow runs in, and release-please bumps both
// files together, so a mismatch would break a release.
it('has what the release workflow needs', () => {
  const root = join(import.meta.dirname, '..');
  const read = (f: string) => JSON.parse(readFileSync(join(root, f), 'utf8')) as Record<string, unknown>;
  expect(pkg.repository.url).toBe('git+https://github.com/AnthonyDry/trkr.git');
  expect(pkg.publishConfig.access).toBe('public');
  // `npx termtrkr` runs the package's only bin, whatever its name.
  expect(pkg.bin).toEqual({ trkr: 'dist/cli.js' });
  // A published tarball must never carry a stale dist/.
  expect(pkg.scripts.prepack).toBe('npm run build');
  expect(read('.release-please-manifest.json')['.']).toBe(pkg.version);
  const config = read('release-please-config.json') as { packages: Record<string, { 'package-name': string }> };
  expect(config.packages['.']!['package-name']).toBe(pkg.name);
});

// Each plugin package in plugins/* is released on its own, so
// release-please and the release workflow must know about every one.
it('releases every plugin package', () => {
  const root = join(import.meta.dirname, '..');
  const read = (f: string) => JSON.parse(readFileSync(join(root, f), 'utf8')) as Record<string, unknown>;
  const manifest = read('.release-please-manifest.json');
  const config = read('release-please-config.json') as { packages: Record<string, { 'package-name': string }> };
  const workflow = readFileSync(join(root, '.github', 'workflows', 'release.yml'), 'utf8');
  const rootLicense = pkg.license;
  const plugins = readdirSync(join(root, 'plugins'), { withFileTypes: true }).filter((d) => d.isDirectory());
  expect(plugins.length).toBeGreaterThan(0);
  for (const { name } of plugins) {
    const path = `plugins/${name}`;
    const pkg = read(`${path}/package.json`) as { name: string; version: string; license: string; publishConfig?: { access: string } };
    expect(config.packages[path]?.['package-name']).toBe(pkg.name);
    expect(manifest[path]).toBe(pkg.version);
    expect(workflow).toContain(`npm publish --workspace ${path}`);
    expect(pkg.name.startsWith('@termtrkr/')).toBe(true);
    expect(pkg.publishConfig?.access).toBe('public');
    expect(pkg.license).toBe(rootLicense);
  }
});

// package.json is what npm and the registry show, LICENSE is what ships:
// they must name the same licence.
it('is licensed under the GPL, version 3 or later', () => {
  const root = join(import.meta.dirname, '..');
  expect(pkg.license).toBe('GPL-3.0-or-later');
  const licence = readFileSync(join(root, 'LICENSE'), 'utf8');
  expect(licence).toContain('GNU GENERAL PUBLIC LICENSE');
  expect(licence).toContain('Version 3, 29 June 2007');
});

// `trkr plugin list` offers the official plugins that aren't installed,
// from a list in the app: it must name every plugin in plugins/* (except
// the API types package, which isn't a plugin), and nothing else.
it('lists every official plugin in the app', () => {
  const root = join(import.meta.dirname, '..');
  const plugins = readdirSync(join(root, 'plugins'), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .filter((d) => 'trkr' in (JSON.parse(readFileSync(join(root, 'plugins', d.name, 'package.json'), 'utf8')) as object))
    .map((d) => d.name)
    .sort();
  expect(OFFICIAL_PLUGINS.map((p) => p.short).sort()).toEqual(plugins);
  for (const { short } of OFFICIAL_PLUGINS) {
    const pkg = JSON.parse(readFileSync(join(root, 'plugins', short, 'package.json'), 'utf8')) as { name: string };
    expect(pkg.name).toBe(officialPackage(short));
  }
});
