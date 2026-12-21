// The virtual plugin as it ships: where it finds its native helper, what
// the package holds, and that its guide matches the picker.
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseManifest } from '../../../src/plugins/manifest';
import { InstrumentPicker } from '../../../src/tui/instrument-picker';
// @ts-expect-error plain JavaScript with no types
import { HELPER_TARGETS, helperFile, helperPath } from '../src/helper.js';

const root = join(import.meta.dirname, '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { files: string[]; scripts: Record<string, string> };

describe('helperPath', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'trkr-virtual-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('uses TRKR_PLUGHOST first, and only as an absolute path', () => {
    const own = join(dir, 'my-helper');
    expect(helperPath({ env: { TRKR_PLUGHOST: own }, dir })).toBe(own);
    expect(() => helperPath({ env: { TRKR_PLUGHOST: 'relative/helper' }, dir })).toThrow(/must be an absolute path/);
  });

  it('finds the prebuilt helper for the platform', () => {
    expect(helperFile('darwin', 'arm64', dir)).toBe(join(dir, 'bin', 'darwin-arm64', 'trkr-plughost'));
    expect(helperFile('win32', 'x64', dir)).toBe(join(dir, 'bin', 'win32-x64', 'trkr-plughost.exe'));
    const exists = (file: string) => file === helperFile('linux', 'x64', dir);
    expect(helperPath({ env: {}, platform: 'linux', arch: 'x64', dir, exists })).toBe(helperFile('linux', 'x64', dir));
  });

  it('says Intel Macs need their own helper', () => {
    expect(() => helperPath({ env: {}, platform: 'darwin', arch: 'x64', dir })).toThrow(/needs an Apple Silicon Mac/);
  });

  it('says what to do when there is no helper for the platform', () => {
    expect(() => helperPath({ env: {}, platform: 'freebsd', arch: 'riscv64', dir })).toThrow(
      'Virtual has no helper for freebsd-riscv64. Build one and set TRKR_PLUGHOST (see trkr docs virtual).',
    );
  });

  it.skipIf(process.platform === 'win32')('puts back a lost executable bit', () => {
    const file = helperFile(process.platform, process.arch, dir);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, '#!/bin/sh\n', { mode: 0o644 });
    expect(helperPath({ env: {}, dir })).toBe(file);
    expect(statSync(file).mode & 0o111).not.toBe(0);
  });
});

describe('the package', () => {
  const manifest = parseManifest(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')));

  it('ships the plugin, the helpers and the guide', () => {
    expect(pkg.files).toEqual(['src', 'bin', 'docs']);
    expect(manifest).toMatchObject({ api: 2, main: 'src/index.js', audio: 'src/audio.js', instruments: ['virtual'] });
    expect(manifest.docs).toEqual([{ name: 'virtual', title: expect.stringMatching(/^Virtual instruments/), file: 'docs/virtual.md' }]);
    expect(pkg.scripts.helper).toBe('node scripts/build-helper.js');
  });

  it('has a release build for every platform it ships', () => {
    const release = readFileSync(join(root, '..', '..', '.github', 'workflows', 'release.yml'), 'utf8');
    const build = readFileSync(join(root, 'scripts', 'build-helper.js'), 'utf8');
    const platforms: Record<string, string> = {
      'darwin-arm64': 'aarch64-apple-darwin',
      'linux-x64': 'x86_64-unknown-linux-gnu',
      'win32-x64': 'x86_64-pc-windows-msvc',
    };
    expect(HELPER_TARGETS).toEqual(Object.keys(platforms));
    const built = [...release.matchAll(/targets: (.+?) \}/g)].flatMap((m) => m[1]!.split(' '));
    expect(built.sort()).toEqual(Object.values(platforms).sort());
    for (const target of Object.values(platforms)) {
      expect(build).toContain(`'${target}'`);
    }
  });
});

describe('the guide', () => {
  const text = readFileSync(join(root, 'docs', 'virtual.md'), 'utf8');

  it('says how to install it and covers each format', () => {
    expect(text).toContain('trkr plugin add virtual');
    for (const format of ['VST3', 'CLAP', 'Audio Unit']) expect(text).toContain(format);
  });

  it('lists every key the picker shows', () => {
    const entries = ['AU', 'CLAP', 'VST3'].map((format) => ({ id: format, name: format, vendor: '', format, path: '/x' }));
    const picker = new InstrumentPicker({ entries, scan: async () => ({ entries }) }, '', 'Virtual');
    const rows = [...text.matchAll(/^\| ([^|]+) \|/gm)].map((m) => m[1]!.trim().split(' '));
    for (const [key] of picker.hints()) expect(rows.some((keys) => keys.includes(key)), key).toBe(true);
  });

  it('names the folders the scanner reads', () => {
    for (const folder of ['~/Library/Audio/Plug-Ins/VST3', '~/.clap', '/usr/local/lib/vst3', '%CommonProgramFiles%\\VST3']) {
      expect(text).toContain(folder);
    }
  });
});
