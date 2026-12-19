import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exportSong, playingTracks, soloTrack, stemPath } from '../src/audio/export';
import { decodeWav, encodeWav } from '../src/audio/wav';
import { createDemoSong } from '../src/core/demo';
import { renderSong, SongRenderer } from '../src/engine/engine';
import { renameRetrying, writeFileSafely } from '../src/main';
import { peak } from './helpers';

describe('SongRenderer', () => {
  it('renders in pieces exactly what renderSong renders in one go', () => {
    const song = createDemoSong();
    const whole = renderSong(song, 22050);
    const r = new SongRenderer(song, 22050);
    expect(r.progress).toBe(0);
    while (!r.finished) r.step(1000);
    expect(r.progress).toBe(1);
    expect(r.out).toEqual(whole);
  });
});

describe('24-bit WAV', () => {
  it('writes 24-bit PCM that reads back within one step', () => {
    const samples = Float32Array.from([0, 0.5, -0.5, 1, -1, 0.123456]);
    const buf = encodeWav(samples, 2, 48000, 24);
    expect(buf.readUInt16LE(34)).toBe(24);
    expect(buf.readUInt16LE(32)).toBe(6);
    expect(buf.length).toBe(44 + samples.length * 3);
    const back = decodeWav(buf);
    expect(back.sampleRate).toBe(48000);
    // decodeWav mixes to mono: (left + right) / 2.
    expect(back.data[0]).toBeCloseTo(0.25, 6);
    expect(back.data[1]).toBeCloseTo((-0.5 + 1) / 2, 6);
    expect(back.data[2]).toBeCloseTo((-1 + 0.123456) / 2, 6);
  });
});

describe('exportSong', () => {
  it('writes the mix and, with stems, one file per track that add up to it', async () => {
    const written = new Map<string, Uint8Array>();
    const progress: number[] = [];
    const song = createDemoSong();
    const result = await exportSong(song, '/x/demo.wav', { sampleRate: 22050, bits: 16, stems: true }, {
      write: async (p, d) => void written.set(p, d),
      progress: (f) => progress.push(f),
      pause: async () => {},
    });
    expect(result.files).toEqual(['/x/demo.wav', '/x/demo-1.wav', '/x/demo-2.wav', '/x/demo-3.wav', '/x/demo-4.wav']);
    expect(progress.at(-1)).toBe(1);
    expect(progress.every((p, i) => i === 0 || p >= progress[i - 1]!)).toBe(true);
    const mix = decodeWav(Buffer.from(written.get('/x/demo.wav')!)).data;
    const stems = [1, 2, 3, 4].map((t) => decodeWav(Buffer.from(written.get(`/x/demo-${t}.wav`)!)).data);
    expect(stems.filter((s) => peak(s) > 0).length).toBeGreaterThan(1);
    // The limiter can turn loud peaks down, so compare where the mix is quiet.
    let checked = 0;
    for (let i = 0; i < mix.length; i += 97) {
      if (Math.abs(mix[i]!) > 0.3) continue;
      expect(stems.reduce((sum, s) => sum + s[i]!, 0)).toBeCloseTo(mix[i]!, 2);
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('names stems after the mix, and solos one track without touching the song', () => {
    expect(stemPath('/a/song.wav', 0)).toBe('/a/song-1.wav');
    expect(stemPath('/a/song.WAV', 3)).toBe('/a/song-4.WAV');
    expect(stemPath('/a/song', 1)).toBe('/a/song-2');
    const song = createDemoSong();
    song.tracks[2]!.solo = true;
    const solo = soloTrack(song, 1);
    expect(solo.tracks.map((t) => [t.mute, t.solo])).toEqual([[true, false], [false, false], [true, false], [true, false], [true, false], [true, false]]);
    expect(song.tracks[2]!.solo).toBe(true);
  });
});

describe('playingTracks', () => {
  it('lists the tracks with a note in a pattern the song plays', () => {
    const song = createDemoSong();
    expect(playingTracks(song)).toEqual([0, 1, 2, 3]);
    song.patterns.push(structuredClone(song.patterns[0]!));
    song.patterns[2]!.rows[0]![5] = { note: 60, inst: 1, vol: null, fx: null };
    expect(playingTracks(song)).toEqual([0, 1, 2, 3]); // pattern 02 is not in the order
    song.order.push(2);
    expect(playingTracks(song)).toEqual([0, 1, 2, 3, 5]);
    song.patterns[2]!.rows[0]![5] = { note: -1, inst: null, vol: null, fx: null };
    expect(playingTracks(song)).toEqual([0, 1, 2, 3]); // a note-off plays nothing
  });
});

describe('writeFileSafely', () => {
  it('creates folders, replaces the file whole, and leaves no temporary file behind', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'trkr-'));
    try {
      const path = join(dir, 'a', 'b', 'song.json');
      await writeFileSafely(path, 'one');
      await writeFileSafely(path, 'two');
      expect(await readFile(path, 'utf8')).toBe('two');
      expect(await readdir(join(dir, 'a', 'b'))).toEqual(['song.json']);
      await writeFile(join(dir, 'blocker'), '');
      await expect(writeFileSafely(join(dir, 'blocker', 'x.json'), 'x')).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('renameRetrying', () => {
  const busy = (code: string) => Object.assign(new Error(code), { code });
  // A rename that fails with `code` the first `times` calls, then succeeds.
  function flaky(code: string, times: number) {
    const calls: string[] = [];
    const rename = async (from: string, to: string) => {
      calls.push(`${from}->${to}`);
      if (calls.length <= times) throw busy(code);
    };
    return { rename, calls };
  }
  const waits: number[] = [];
  const wait = async (ms: number) => void waits.push(ms);

  it('tries again on Windows while the target is open elsewhere', async () => {
    for (const code of ['EPERM', 'EACCES', 'EBUSY']) {
      const { rename, calls } = flaky(code, 3);
      await renameRetrying('a.tmp', 'a', { rename, platform: 'win32', wait });
      expect(calls).toHaveLength(4);
    }
  });

  it('gives up on Windows after about a second', async () => {
    waits.length = 0;
    const { rename } = flaky('EPERM', Infinity);
    await expect(renameRetrying('a.tmp', 'a', { rename, platform: 'win32', wait })).rejects.toThrow('EPERM');
    const total = waits.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(900);
    expect(total).toBeLessThanOrEqual(1500);
  });

  it('fails at once on other errors, and on other systems', async () => {
    const enoent = flaky('ENOENT', 1);
    await expect(renameRetrying('a.tmp', 'a', { rename: enoent.rename, platform: 'win32', wait })).rejects.toThrow('ENOENT');
    expect(enoent.calls).toHaveLength(1);
    const linux = flaky('EPERM', 1);
    await expect(renameRetrying('a.tmp', 'a', { rename: linux.rename, platform: 'linux', wait })).rejects.toThrow('EPERM');
    expect(linux.calls).toHaveLength(1);
  });
});
