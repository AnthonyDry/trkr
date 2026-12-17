// test/songs/demo.json is generated from createDemoSong(), and
// test/golden/demo.json holds measurements of its render. To regenerate both
// after an intended change: UPDATE_GOLDEN=1 npx vitest run test/demo.test.ts

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createDemoSong } from '../src/core/demo';
import { parseSong, serializeSong } from '../src/core/serialize';
import { renderSong } from '../src/engine/engine';
import { channel, peak, rms } from './helpers';

const UPDATE = process.env.UPDATE_GOLDEN === '1';
const SONG = join(import.meta.dirname, 'songs', 'demo.json');
const GOLDEN = join(import.meta.dirname, 'golden', 'demo.json');
const RATE = 44100;
// Float results can differ slightly between platforms, so compare measurements, not bytes.
const TOLERANCE = 1e-4;

interface Measurements {
  frames: number;
  left: { peak: number; rms: number };
  right: { peak: number; rms: number };
}

function measure(stereo: Float32Array): Measurements {
  const m = (ch: 0 | 1) => {
    const s = channel(stereo, ch);
    return { peak: Number(peak(s).toFixed(6)), rms: Number(rms(s).toFixed(6)) };
  };
  return { frames: stereo.length / 2, left: m(0), right: m(1) };
}

describe('demo song', () => {
  it('test/songs/demo.json matches createDemoSong()', async () => {
    const text = serializeSong(createDemoSong());
    if (UPDATE) await writeFile(SONG, text);
    expect(parseSong(await readFile(SONG, 'utf8'))).toEqual(createDemoSong());
  });

  it('renders to the golden measurements', async () => {
    const actual = measure(renderSong(parseSong(await readFile(SONG, 'utf8')), RATE));
    if (UPDATE) await writeFile(GOLDEN, `${JSON.stringify(actual, null, 2)}\n`);
    const golden = JSON.parse(await readFile(GOLDEN, 'utf8')) as Measurements;
    expect(actual.frames).toBe(golden.frames);
    for (const side of ['left', 'right'] as const) {
      expect(Math.abs(actual[side].peak - golden[side].peak)).toBeLessThan(TOLERANCE);
      expect(Math.abs(actual[side].rms - golden[side].rms)).toBeLessThan(TOLERANCE);
    }
  });
});
