// Builds trkr-plughost in release mode and puts it where the plugin looks
// for it: bin/<platform>-<arch>/. With --target <rust triple> it builds for
// that target instead of this machine, as the release workflow does.
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { helperFile } from '../src/helper.js';

const TARGETS = {
  'aarch64-apple-darwin': ['darwin', 'arm64'],
  'x86_64-apple-darwin': ['darwin', 'x64'],
  'x86_64-unknown-linux-gnu': ['linux', 'x64'],
  'x86_64-pc-windows-msvc': ['win32', 'x64'],
};

const at = process.argv.indexOf('--target');
const target = at >= 0 ? process.argv[at + 1] : undefined;
if (target !== undefined && !TARGETS[target]) {
  process.stderr.write(`Unknown target ${target}. Known: ${Object.keys(TARGETS).join(', ')}\n`);
  process.exit(1);
}
const [platform, arch] = target ? TARGETS[target] : [process.platform, process.arch];
const helper = join(import.meta.dirname, '..', 'helper');
const args = ['build', '--release', '--locked', '--bins', '--manifest-path', join(helper, 'Cargo.toml'), ...(target ? ['--target', target] : [])];
const build = spawnSync('cargo', args, { stdio: 'inherit', shell: process.platform === 'win32' });
if (build.status !== 0) process.exit(build.status ?? 1);

const name = platform === 'win32' ? 'trkr-plughost.exe' : 'trkr-plughost';
const built = join(helper, 'target', ...(target ? [target] : []), 'release', name);
const file = helperFile(platform, arch);
mkdirSync(dirname(file), { recursive: true });
copyFileSync(built, file);
if (platform !== 'win32') chmodSync(file, 0o755);
process.stdout.write(`Built ${file}\n`);
