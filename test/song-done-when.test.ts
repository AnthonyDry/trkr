import { join } from 'node:path';
// Phase 6 is done when a full song can be written, saved, reopened and
// exported, and the export sounds identical to live playback.

import { describe, expect, it } from 'vitest';
import { BLOCK_FRAMES, EngineHost } from '../src/audio/host';
import type { Sink } from '../src/audio/sinks';
import { createStarterSong } from '../src/core/demo';
import { parseSong } from '../src/core/serialize';
import { songLengthFrames } from '../src/engine/sequencer';
import { flush, harness, KEYS, type } from './app-harness';
import { rms } from './helpers';

/** Records what the audio worker plays, in stereo. */
class RecordingSink implements Sink {
  frames: number[] = [];
  room = 0;
  total = 0;
  writable() {
    return this.room;
  }
  write(b: Float32Array, n: number) {
    for (let i = 0; i < n * 2; i++) this.frames.push(b[i]!);
    this.total += n;
    this.room -= n;
  }
  playedFrames() {
    return this.total;
  }
  underruns() {
    return 0;
  }
  close() {}
}

/** Reads a 16-bit stereo WAV's samples as they are, without mixing channels. */
function wavSamples(buf: Buffer): Float32Array {
  expect(buf.readUInt16LE(22)).toBe(2);
  expect(buf.readUInt16LE(34)).toBe(16);
  const data = buf.subarray(44);
  return Float32Array.from({ length: data.length / 2 }, (_, i) => data.readInt16LE(i * 2) / 32768);
}

describe('done when: a full song can be written, saved, reopened and exported, and the export sounds identical to live playback', () => {
  it('writes a song with the keyboard, saves it, reopens it, and exports exactly what plays live', async () => {
    // --- Write: a new song, with a kit, two patterns, a tempo, names and a loop.
    const { app, files } = harness({ path: null });
    type(app, '\x1b[13~'); // F3: Kits
    app.pattern.instrument = 8;
    type(app, KEYS.enter); // 08 is a synth, so the 808 goes into the first free slot after it
    expect(app.pattern.instrument).toBe(9);
    type(app, '\x1b[14~'); // F4: Song
    type(app, 't' + KEYS.clearLine + '140' + KEYS.enter);
    type(app, 'r' + KEYS.clearLine + '16' + KEYS.enter);
    type(app, 'n' + KEYS.clearLine + 'verse' + KEYS.enter);
    type(app, 's' + KEYS.clearLine + 'first song' + KEYS.enter);

    type(app, '\x1bOP'); // F1: Pattern, on track 1
    type(app, 'zcbn'); // C E G A on the lead, one row apart
    type(app, '\x1b[C'.repeat(5)); // to track 2's note column
    app.pattern.instrument = 9;
    for (const drum of 'zgxgzgxg') type(app, drum); // kick, hat, snare, hat …

    type(app, '\x1b[14~'); // Song: a second entry with a new pattern
    type(app, KEYS.insert + '+');
    type(app, 'r' + KEYS.clearLine + '16' + KEYS.enter);
    type(app, 'n' + KEYS.clearLine + 'chorus' + KEYS.enter);
    type(app, '\x1bOP');
    app.pattern.track = 0;
    app.pattern.field = 'note';
    app.pattern.instrument = 3;
    type(app, 'zz1');
    type(app, '\x1b[14~' + KEYS.home + 'l' + KEYS.end + 'l'); // loop both entries

    const written = structuredClone(app.song);
    expect(written).toMatchObject({ name: 'first song', bpm: 140, order: [0, 1], loop: [0, 1] });
    expect(written.patterns.map((p) => [p.name, p.length])).toEqual([['verse', 16], ['chorus', 16]]);
    expect(written.instruments[9]).toMatchObject({ kind: 'kit', kit: { id: '808' } });
    expect(written.instruments[8]).toMatchObject({ kind: 'pulse', name: 'blip kick' });

    // --- Save under a new name.
    type(app, KEYS.save);
    type(app, KEYS.clearLine + '~/songs/first' + KEYS.enter);
    await flush();
    expect(app.dirty).toBe(false);
    const path = join('/home/me', 'songs', 'first.json');
    expect(parseSong(files.text(path))).toEqual(written);

    // --- Reopen it in a fresh tracker, as after a restart.
    const later = harness({ path: null, song: createStarterSong() });
    later.files.files.set(path, files.files.get(path)!);
    type(later.app, KEYS.open + KEYS.clearLine + '~/songs/first.json' + KEYS.enter);
    await flush();
    expect(later.app.song).toEqual(written);
    expect(later.app.path).toBe(path);

    // --- Export it.
    type(later.app, KEYS.export + KEYS.enter);
    await flush();
    const exported = wavSamples(later.files.files.get(join('/home/me', 'songs', 'first.wav'))!);
    const frames = songLengthFrames(written, 44100);
    expect(exported.length).toBe(frames * 2);

    // --- Play it live, through the audio worker, from the song the player was sent.
    const sink = new RecordingSink();
    const host = new EngineHost(sink, 44100);
    host.handle({ type: 'load', song: later.player.loads[0]! });
    host.handle({ type: 'play', from: { order: 0, row: 0 }, loop: false, patternLoop: false });
    sink.room = Math.ceil(frames / BLOCK_FRAMES) * BLOCK_FRAMES;
    host.pump();
    const live = Float32Array.from(sink.frames.slice(0, frames * 2));

    expect(rms(live)).toBeGreaterThan(0.02);
    let worst = 0;
    for (let i = 0; i < live.length; i++) worst = Math.max(worst, Math.abs(live[i]! - exported[i]!));
    expect(worst).toBeLessThanOrEqual(0.5 / 32768 + 1e-9); // the same, apart from rounding to 16 bits
  });
});
