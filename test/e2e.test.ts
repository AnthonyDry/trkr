// Builds the real bundles and runs them as a user would, through the audio
// worker and the real output paths, with no sound card needed: webaudio
// plays to its silent device, and the pipe output goes to a stand-in sox.

import { execFile, execFileSync, spawn } from 'node:child_process';
import { chmod, mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serializeSong } from '../src/core/serialize';
import { songWithSquare } from './helpers';

const run = promisify(execFile);
const ROOT = join(import.meta.dirname, '..');
// Inside node_modules, so the bundle still finds node-web-audio-api.
const OUT = join(ROOT, 'node_modules', '.cache', 'trkr-e2e');
const DEMO = join(ROOT, 'test', 'songs', 'demo.json');
const unix = process.platform !== 'win32';
// GitHub's macOS and Windows runners are slow, shared machines: playback
// there drops out whatever the code does (Windows has shown 3 engine
// underruns in a 3 s run), so only check for 0 underruns on Linux CI and
// on real machines.
const strictTiming = !(process.env.CI && (process.platform === 'darwin' || process.platform === 'win32'));

let dir: string;

beforeAll(async () => {
  execFileSync(process.execPath, [join(ROOT, 'node_modules', 'tsup', 'dist', 'cli-default.js'), '--out-dir', OUT, '--silent'], {
    cwd: ROOT,
  });
  dir = await mkdtemp(join(tmpdir(), 'trkr-e2e-'));
}, 60_000);

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function trkr(args: string[], env: NodeJS.ProcessEnv = {}) {
  try {
    const { stdout, stderr } = await run(process.execPath, [join(OUT, 'cli.js'), ...args], {
      env: { ...process.env, XDG_CONFIG_HOME: dir, APPDATA: dir, ...env },
    });
    return { code: 0, stdout, stderr };
  } catch (err) {
    const e = err as { code: number; stdout: string; stderr: string };
    return { code: e.code, stdout: e.stdout, stderr: e.stderr };
  }
}

/** Runs `fn` with a trkr config file in place. */
async function withConfig<T>(config: object, fn: () => Promise<T>): Promise<T> {
  await mkdir(join(dir, 'trkr'), { recursive: true });
  await writeFile(join(dir, 'trkr', 'config.json'), JSON.stringify(config));
  try {
    return await fn();
  } finally {
    await rm(join(dir, 'trkr'), { recursive: true });
  }
}

/** A directory holding a fake `sox` that runs the given shell script. */
async function fakeSox(script: string): Promise<string> {
  const bin = await mkdtemp(join(dir, 'bin-'));
  await writeFile(join(bin, 'sox'), `#!/bin/sh\n${script}\n`);
  await chmod(join(bin, 'sox'), 0o755);
  return bin;
}

describe('trkr play, end to end', () => {
  // The silent device has no hardware clock: after the machine stalls it
  // races to catch up, draining the buffer faster than real time. Other test
  // files running in parallel can cause such stalls, so give it a 4096-frame
  // buffer (93 ms). That is still far shorter than the 200 ms the main thread
  // is blocked for, so this still shows the worker does not depend on it.
  it('plays through webaudio without dropouts while the main thread is kept busy', async () => {
    const { code, stdout, stderr } = await withConfig({ audio: { bufferFrames: 4096 } }, () =>
      trkr(['play', DEMO, '--device', 'none', '--seconds', '3', '--stress']),
    );
    expect(code, stderr).toBe(0);
    expect(stdout).toMatch(/through webaudio \(no device\)/);
    expect(stdout).toMatch(strictTiming ? /: 0 underruns \(engine 0, device n\/a\)/ : /: \d+ underruns/);
  }, 20_000);

  it('stops by itself with --once at the end of the song', async () => {
    const song = songWithSquare();
    song.bpm = 300;
    song.patterns[0]!.length = 8;
    song.patterns[0]!.rows.length = 8;
    song.patterns[0]!.rows[0]![0] = { note: 60, inst: 1, vol: null, fx: null };
    const path = join(dir, 'short.json');
    await writeFile(path, serializeSong(song));
    const started = performance.now();
    const { code, stdout, stderr } = await trkr(['play', path, '--once', '--device', 'none']);
    expect(code, stderr).toBe(0);
    expect(stdout).toMatch(/Played 0:0\d\.\d{3}/);
    expect(performance.now() - started).toBeLessThan(5000);
  }, 20_000);

  it.runIf(unix)('falls back to piping PCM into sox', async () => {
    const out = join(dir, 'piped.raw');
    const bin = await fakeSox(`cat > "${out}"`);
    const { code, stdout, stderr } = await trkr(['play', DEMO, '--backend', 'sox', '--seconds', '1.5', '--stress'], {
      PATH: `${bin}:${process.env.PATH}`,
    });
    expect(code, stderr).toBe(0);
    expect(stdout).toMatch(strictTiming ? /through sox: 0 underruns/ : /through sox: \d+ underruns/);
    const { size } = await stat(out);
    // About 1.5 s of 16-bit stereo, plus the buffer rendered ahead.
    expect(size).toBeGreaterThan(44100 * 4 * 1.2);
    expect(size).toBeLessThan(44100 * 4 * 2);
  }, 20_000);

  it.runIf(unix)('reports a player that quits', async () => {
    const bin = await fakeSox('exit 3');
    const { code, stderr } = await trkr(['play', DEMO, '--backend', 'sox', '--seconds', '5'], { PATH: `${bin}:${process.env.PATH}` });
    expect(code).toBe(1);
    expect(stderr).toMatch(/Playback failed: sox stopped unexpectedly \(exit code 3\)/);
  }, 20_000);

  it('explains when no output can be opened', async () => {
    const bin = join(dir, 'empty-bin');
    await mkdir(bin, { recursive: true });
    const { code, stderr } = await trkr(['play', DEMO, '--backend', 'sox'], { PATH: bin });
    expect(code).toBe(1);
    expect(stderr).toMatch(/Could not open an audio output/);
  }, 20_000);

  it('reads the device from the config file', async () => {
    const { code, stdout, stderr } = await withConfig({ audio: { device: 'none' } }, () => trkr(['play', DEMO, '--seconds', '0.5']));
    expect(code, stderr).toBe(0);
    expect(stdout).toMatch(/webaudio \(no device\)/);
  }, 20_000);

  it('stops quietly when the reader closes the pipe early', async () => {
    const child = spawn(process.execPath, [join(OUT, 'cli.js'), 'examples'], {
      env: { ...process.env, XDG_CONFIG_HOME: dir, APPDATA: dir },
    });
    // Like `trkr examples | head -1`: the reader goes away at once.
    child.stdout.destroy();
    let stderr = '';
    child.stderr.on('data', (chunk) => (stderr += chunk));
    const code = await new Promise((resolve) => child.on('close', resolve));
    expect(stderr).not.toMatch(/EPIPE/);
    expect(code).toBe(0);
  }, 20_000);
});
