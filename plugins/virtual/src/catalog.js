// Native libraries are selected from local configuration only. Songs carry IDs.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readdir, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import process from 'node:process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const env = process.env;
const home = homedir();
const data = process.platform === 'win32'
  ? env.LOCALAPPDATA || join(home, 'AppData/Local')
  : env.XDG_DATA_HOME || join(home, '.local/share');
const directory = join(data, 'trkr', 'virtual');
const file = join(directory, 'instruments.json');
const formats = ['CLAP', 'VST3'];
const overrides = formats.filter((format) => env[`TRKR_${format}_PATH`]);

const mac = process.platform === 'darwin';
const auId = mac && env.TRKR_AU_ID;
const isolated = overrides.length > 0 || !!auId;
const validAU = (id) => /^au:aumu:[0-9a-f]{8}:[0-9a-f]{8}$/.test(id);

function roots(format) {
  const extra = (env[`${format}_PATH`] || '').split(delimiter).filter(isAbsolute);
  if (process.platform === 'darwin') return [...extra, join(home, 'Library/Audio/Plug-Ins', format), join('/Library/Audio/Plug-Ins', format)];
  if (process.platform === 'win32') return [...extra, join(data, 'Programs/Common', format), join(env.CommonProgramFiles || 'C:/Program Files/Common Files', format)];
  const folder = format.toLowerCase();
  return [...extra, join(home, '.' + folder), join('/usr/lib', folder), join('/usr/local/lib', folder)];
}

async function collect(dir, paths, format) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.name.toLowerCase().endsWith('.' + format.toLowerCase())) paths.set(path, format);
    else if (entry.isDirectory()) await collect(path, paths, format);
  }
}

export function cached() {
  try {
    // Existing CLAP-only installs can keep playing before their first rescan.
    const text = readFileSync(existsSync(file) ? file : join(directory, 'clap.json'), 'utf8');
    return JSON.parse(text).filter((e) => e.format === 'AU'
      ? mac && validAU(e.id) && (!isolated || e.id === auId)
      : formats.includes(e.format) && isAbsolute(e.path) && (!isolated || e.path === env[`TRKR_${e.format}_PATH`]));
  } catch {
    return [];
  }
}

export function library(id) {
  if (env.TRKR_CLAP_PATH && id === env.TRKR_CLAP_ID) return { path: env.TRKR_CLAP_PATH, format: 'CLAP' };
  return cached().find((entry) => entry.id === id);
}

const clean = (s) => String(s ?? '').replace(/[\p{Cc}\p{Cf}]/gu, '').trim();

async function discover() {
  if (!isAbsolute(env.TRKR_PLUGHOST ?? '')) throw new Error('Set TRKR_PLUGHOST to the absolute helper path.');
  const paths = new Map();
  if (isolated) {
    for (const format of overrides) {
      const path = env[`TRKR_${format}_PATH`];
      if (!isAbsolute(path)) throw new Error(`TRKR_${format}_PATH must be absolute.`);
      paths.set(path, format);
    }
  } else {
    for (const format of formats) {
      for (const root of roots(format)) await collect(root, paths, format);
    }
  }
  const found = new Map();
  let failed = 0;
  const probes = [...paths].map(([path, format]) => ({ path, format }));
  async function query(arg, format, path, id) {
    const { stdout } = await run(env.TRKR_PLUGHOST, [arg], {
      env: { ...env, TRKR_PLUGIN_PATH: path, TRKR_PLUGIN_FORMAT: format, TRKR_PLUGIN_ID: id },
      timeout: 5000, killSignal: 'SIGKILL', windowsHide: true,
    });
    return JSON.parse(stdout);
  }
  if (mac && (!isolated || auId)) {
    if (auId && !validAU(auId)) throw new Error('Invalid TRKR_AU_ID.');
    try {
      const ids = await query('--list', 'AU');
      for (const id of new Set(ids)) {
        if (validAU(id) && (!auId || id === auId)) probes.push({ format: 'AU', id });
      }
      if (auId && !ids.includes(auId)) failed++;
    } catch {
      failed++;
    }
  }
  for (const { path, format, id } of probes) {
    try {
      // Each library or registered component gets its own process and deadline.
      for (const item of await query('--scan', format, path, id)) {
        if (format === 'AU' && item.id !== id) continue;
        if (!item.id || clean(item.id) !== item.id || !clean(item.name) || found.has(item.id)) continue;
        found.set(item.id, {
          id: item.id, name: clean(item.name), vendor: clean(item.vendor), format, path,
          params: item.params.map((p) => ({ ...p, name: clean(p.name) })),
        });
      }
    } catch {
      failed++;
    }
  }
  if (failed && !found.size) throw new Error('Scan failed. Check TRKR_PLUGHOST and the plugin libraries.');
  const entries = [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
  await mkdir(dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid;
  await writeFile(tmp, JSON.stringify(entries), { mode: 0o600 });
  await rename(tmp, file);
  return { entries, failed };
}

// Reopening a picker during a scan shares the in-flight request.
let pending;
export function scan() {
  return pending ??= discover().finally(() => { pending = undefined; });
}
