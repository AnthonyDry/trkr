import { describe, expect, it } from 'vitest';
import { BLOCK_FRAMES, EngineHost, PREVIEW_SECONDS } from '../src/audio/host';
import { createKitInstrument } from '../src/core/instruments';
import { MASTER_GAIN } from '../src/engine/engine';
import { LIMIT_CEILING } from '../src/engine/limiter';
import { clearKitCache } from '../src/engine/kits/bank';
import type { Sink } from '../src/audio/sinks';
import { NOTE_OFF, type Song } from '../src/core/song';
import { tickBoundary } from '../src/engine/sequencer';
import { SCOPE_FRAMES, SCOPE_POINTS } from '../src/audio/protocol';
import { channel, peak, songWithSquare } from './helpers';

const RATE = 44100;

class FakeSink implements Sink {
  played = 0;
  closed = false;
  total = 0;
  private chunks: Float32Array[] = [];
  constructor(private readonly capacity: number) {}
  writable(): number {
    return this.capacity - (this.total - this.played);
  }
  write(interleaved: Float32Array, frames: number): void {
    this.chunks.push(interleaved.slice(0, frames * 2));
    this.total += frames;
  }
  playedFrames(): number {
    return this.played;
  }
  underruns(): number {
    return 0;
  }
  close(): void {
    this.closed = true;
  }
  /** Everything written so far, then forgets it. */
  take(): Float32Array {
    const all = new Float32Array(this.chunks.reduce((n, c) => n + c.length, 0));
    let o = 0;
    for (const c of this.chunks) {
      all.set(c, o);
      o += c.length;
    }
    this.chunks = [];
    return all;
  }
}

function setup(capacity = BLOCK_FRAMES * 64) {
  const song = songWithSquare();
  song.bpm = 120; // a row is 5512.5 frames
  song.patterns[0]!.rows[0]![0] = { note: 60, inst: 1, vol: null, fx: null };
  const sink = new FakeSink(capacity);
  const host = new EngineHost(sink, RATE);
  host.handle({ type: 'load', song });
  return { song, sink, host };
}

const rowFrame = (song: Song, row: number) => tickBoundary(row * song.ticksPerRow, song, RATE);

it('yields between batches when a slow instrument cannot fill the sink', () => {
  const { host, sink } = setup(6 * BLOCK_FRAMES);
  host.handle({ type: 'play' });
  expect(host.pump(4)).toBe(true);
  expect(sink.total).toBe(4 * BLOCK_FRAMES);
  host.handle({ type: 'stop' });
  sink.take();
  expect(host.pump(4)).toBe(false);
  expect(peak(sink.take())).toBe(0);
});

describe('the master limiter, live', () => {
  it('holds the song and a preview on top of it under the ceiling', () => {
    const { song, sink, host } = setup();
    for (let t = 0; t < 6; t++) song.patterns[0]!.rows[0]![t] = { note: 48 + t, inst: 1, vol: null, fx: null };
    host.handle({ type: 'load', song });
    host.handle({ type: 'play' });
    host.handle({ type: 'preview', slot: 1, note: 36 });
    host.pump();
    const out = sink.take();
    expect(peak(out)).toBeGreaterThan(0.8);
    expect(peak(out)).toBeLessThanOrEqual(LIMIT_CEILING + 1e-6);
  });

  it('reports how far the limiter turned a loud song down, then 1 once nothing has played', () => {
    const { song, sink, host } = setup();
    for (let t = 0; t < 6; t++) song.patterns[0]!.rows[0]![t] = { note: 48 + t, inst: 1, vol: null, fx: null };
    host.handle({ type: 'load', song });
    host.handle({ type: 'play' });
    host.pump();
    const status = host.status();
    expect(status.limiterGain).toBeLessThan(0.9);
    expect(status.limiterGain).toBeGreaterThan(0);
    // The meters see the limited output, right up to the ceiling.
    expect(Math.max(status.peakLeft, status.peakRight)).toBeGreaterThan(0.8);
    expect(Math.max(status.peakLeft, status.peakRight)).toBeLessThanOrEqual(LIMIT_CEILING + 1e-6);
    // After a few seconds of silence the limiter has recovered, and the
    // next status, covering silence only, says so.
    host.handle({ type: 'stop' });
    for (let i = 0; i < 20; i++) {
      sink.played = sink.total;
      host.pump();
    }
    host.status();
    sink.played = sink.total;
    host.pump();
    expect(host.status().limiterGain).toBeGreaterThan(0.9999);
  });
});

describe('the output picture in each status', () => {
  it('is silence while stopped: a flat picture, no peaks, no limiting', () => {
    const { host } = setup();
    host.pump();
    const status = host.status();
    expect(status.wave).toEqual(new Array(SCOPE_POINTS).fill(0));
    expect(status).toMatchObject({ peakLeft: 0, peakRight: 0, limiterGain: 1 });
  });

  it('shows the last frames written, after the limiter, and the left and right peaks since the last status', () => {
    const { sink, host } = setup();
    host.handle({ type: 'play' });
    host.pump();
    const out = sink.take();
    const status = host.status();
    expect(status.peakLeft).toBeCloseTo(peak(channel(out, 0)), 6);
    expect(status.peakRight).toBeCloseTo(peak(channel(out, 1)), 6);
    expect(status.peakLeft).toBeGreaterThan(0.1);

    // Each point is the sample furthest from zero in its stretch of the last
    // SCOPE_FRAMES frames, as mono, so the picture keeps their peak.
    expect(status.wave).toHaveLength(SCOPE_POINTS);
    const frames = out.length / 2;
    const mono = Array.from({ length: SCOPE_FRAMES }, (_, i) => {
      const f = frames - SCOPE_FRAMES + i;
      return (out[f * 2]! + out[f * 2 + 1]!) / 2;
    });
    const biggest = (xs: number[]) => Math.max(...xs.map(Math.abs));
    expect(biggest(status.wave)).toBeCloseTo(biggest(mono), 6);
    const per = SCOPE_FRAMES / SCOPE_POINTS;
    expect(status.wave[SCOPE_POINTS - 1]).toBeCloseTo(mono.slice(-per).reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0), 6);

    // Nothing rendered since: no peaks, and the picture stays the last one.
    const next = host.status();
    expect(next).toMatchObject({ peakLeft: 0, peakRight: 0, limiterGain: 1 });
    expect(next.wave).toEqual(status.wave);
  });
});

describe('EngineHost', () => {
  it('keeps the sink full of silence while stopped', () => {
    const { sink, host } = setup();
    host.pump();
    expect(sink.writable()).toBe(0);
    expect(peak(sink.take())).toBe(0);
    expect(host.status().playing).toBe(false);
  });

  it('writes whole blocks only', () => {
    const { sink, host } = setup(BLOCK_FRAMES * 4 + 50);
    host.pump();
    expect(sink.total).toBe(BLOCK_FRAMES * 4);
  });

  it('plays from the top, and goes quiet again after stop', () => {
    const { sink, host } = setup();
    host.handle({ type: 'play' });
    host.pump();
    expect(peak(sink.take())).toBeGreaterThan(0.1);
    host.handle({ type: 'stop' });
    sink.played = sink.total;
    host.pump();
    expect(peak(sink.take())).toBe(0);
  });

  it('reports the row being heard, not the row being rendered', () => {
    const { song, sink, host } = setup(BLOCK_FRAMES * 256); // about 6 rows ahead
    host.handle({ type: 'play' });
    host.pump();
    expect(host.status()).toMatchObject({ playing: true, position: { order: 0, row: 0 } });
    sink.played = rowFrame(song, 2) + BLOCK_FRAMES;
    expect(host.status().position).toEqual({ order: 0, row: 2 });
    sink.played = rowFrame(song, 5) + BLOCK_FRAMES;
    expect(host.status().position).toEqual({ order: 0, row: 5 });
  });

  it('reports stopped once the stop is heard', () => {
    const { sink, host } = setup();
    host.handle({ type: 'play' });
    host.pump();
    host.handle({ type: 'stop' });
    expect(host.status().playing).toBe(true); // still draining what was rendered
    sink.played = sink.total;
    host.pump();
    sink.played = sink.total;
    expect(host.status().playing).toBe(false);
  });

  it('reports each track’s peak level since the last status', () => {
    const { host } = setup();
    host.handle({ type: 'play' });
    host.pump();
    const levels = host.status().levels;
    expect(levels).toHaveLength(6);
    expect(levels[0]).toBeGreaterThan(0.45);
    expect(levels.slice(1)).toEqual([0, 0, 0, 0, 0]);
    expect(host.status().levels).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('stops by itself at the end of the song when not looping', () => {
    const { song, sink, host } = setup();
    song.patterns[0]!.length = 2;
    song.patterns[0]!.rows.length = 2;
    host.handle({ type: 'play', loop: false });
    for (let i = 0; i < 4; i++) {
      host.pump();
      sink.played = sink.total;
    }
    expect(host.status().playing).toBe(false);
  });

  it('loops one pattern when asked to', () => {
    const { song, sink, host } = setup();
    song.patterns[0]!.length = 2;
    song.patterns[0]!.rows.length = 2;
    song.patterns.push(structuredClone(song.patterns[0]!));
    song.order = [0, 1];
    host.handle({ type: 'load', song });
    host.handle({ type: 'play', from: { order: 1, row: 0 }, patternLoop: true });
    const orders = new Set<number>();
    for (let i = 0; i < 20; i++) {
      host.pump();
      sink.played = sink.total;
      const position = host.status().position;
      if (position) orders.add(position.order);
    }
    expect(sink.total).toBeGreaterThan(rowFrame(song, 6));
    expect([...orders]).toEqual([1]);
  });

  it('starts from a seek position, and restarts there if already playing', () => {
    const { song, sink, host } = setup(BLOCK_FRAMES * 2);
    host.handle({ type: 'seek', to: { order: 0, row: 8 } });
    host.handle({ type: 'play' });
    host.pump();
    expect(host.status().position).toEqual({ order: 0, row: 8 });

    sink.played = sink.total;
    host.handle({ type: 'seek', to: { order: 0, row: 20 } });
    host.pump();
    sink.played = sink.total - 1;
    expect(host.status().position).toEqual({ order: 0, row: 20 });
    expect(song.bpm).toBe(120);
  });

  it('applies edits to its own song while playing', () => {
    const { song, sink, host } = setup();
    host.handle({ type: 'play' });
    host.handle({ type: 'edit', edit: { kind: 'setTrack', track: 0, settings: { mute: true } } });
    host.pump();
    expect(song.tracks[0]!.mute).toBe(true);
    expect(peak(sink.take())).toBe(0);
  });

  it('plays an edited cell when the playhead reaches it', () => {
    const { song, sink, host } = setup(BLOCK_FRAMES * 512);
    host.handle({ type: 'edit', edit: { kind: 'setCell', pattern: 0, row: 0, track: 0, cell: { note: null, inst: null, vol: null, fx: null } } });
    host.handle({ type: 'edit', edit: { kind: 'setCell', pattern: 0, row: 4, track: 1, cell: { note: 64, inst: 1, vol: null, fx: null } } });
    host.handle({ type: 'edit', edit: { kind: 'setCell', pattern: 0, row: 6, track: 1, cell: { note: NOTE_OFF, inst: null, vol: null, fx: null } } });
    host.handle({ type: 'play' });
    host.pump();
    const out = sink.take();
    expect(peak(out, 0, 2 * rowFrame(song, 4))).toBe(0);
    expect(peak(out, 2 * rowFrame(song, 4), 2 * rowFrame(song, 6))).toBeGreaterThan(0.1);
  });

  it('closes the sink', () => {
    const { sink, host } = setup();
    host.handle({ type: 'close' });
    expect(sink.closed).toBe(true);
  });
});

describe('EngineHost preview notes', () => {
  it('plays a preview note while stopped, releases it, and goes quiet', () => {
    const sink = new FakeSink(BLOCK_FRAMES * 8);
    const host = new EngineHost(sink, RATE);
    const song = songWithSquare();
    song.instruments[1] = { ...song.instruments[1]!, env: { attack: 0, decay: 0, sustain: 1, release: 0.05 } } as never;
    host.handle({ type: 'load', song });
    host.handle({ type: 'preview', slot: 1, note: 60 });
    const frames = Math.round((PREVIEW_SECONDS + 0.2) * RATE);
    const out: Float32Array[] = [];
    while (sink.total < frames) {
      host.pump();
      sink.played = sink.total;
      out.push(sink.take());
    }
    const all = Float32Array.from(out.flatMap((c) => Array.from(c)));
    const at = (s: number) => Math.round(s * RATE) * 2;
    expect(peak(all, 0, at(0.1))).toBeGreaterThan(0.1);
    expect(peak(all, at(PREVIEW_SECONDS - 0.05), at(PREVIEW_SECONDS))).toBeGreaterThan(0.1);
    expect(peak(all, at(PREVIEW_SECONDS + 0.06), at(PREVIEW_SECONDS + 0.2))).toBe(0);
    expect(host.status().playing).toBe(false);
  });

  it('plays over the song, and stop cuts both', () => {
    const { song, sink, host } = setup();
    song.instruments[2] = song.instruments[1]!;
    host.handle({ type: 'play' });
    host.pump();
    sink.played = sink.total;
    const songOnly = peak(sink.take());
    host.handle({ type: 'preview', slot: 2, note: 72 });
    host.pump();
    sink.played = sink.total;
    expect(peak(sink.take())).toBeGreaterThan(songOnly);
    host.handle({ type: 'stop' });
    host.pump();
    sink.played = sink.total;
    expect(peak(sink.take())).toBe(0);
  });

  it('plays a kit drum, from the song or from an instrument sent with the preview', () => {
    const { song, sink, host } = setup();
    song.instruments[8] = createKitInstrument({ id: '808', version: 1 }, 'drums');
    host.handle({ type: 'load', song });
    for (const message of [
      { type: 'preview', slot: 8, note: 24 + 10 },
      { type: 'preview', slot: 3, note: 24 + 2, instrument: createKitInstrument({ id: 'chip', version: 1 }, '') },
    ] as const) {
      host.handle({ type: 'stop' });
      host.pump();
      sink.played = sink.total;
      sink.take();
      host.handle(message);
      host.pump();
      sink.played = sink.total;
      expect(peak(sink.take())).toBeGreaterThan(0.1);
    }
  });

  it('uses drums rendered by the UI thread', () => {
    const { sink, host } = setup();
    const drums = new Array(12).fill(null);
    drums[0] = new Float32Array(RATE).fill(0.5);
    host.handle({ type: 'kit', id: 'test-kit', version: 7, drums });
    // A kit only the UI thread knows about can't play here: findKit has no
    // definition for it, so a stored render alone is not enough.
    host.handle({ type: 'preview', slot: 0, note: 24, instrument: createKitInstrument({ id: 'test-kit', version: 7 }, '') });
    host.pump();
    sink.played = sink.total;
    expect(peak(sink.take())).toBe(0);
    // The built-in 808 at this rate now plays from the stored drums.
    host.handle({ type: 'kit', id: '808', version: 1, drums });
    host.handle({ type: 'preview', slot: 0, note: 24, instrument: createKitInstrument({ id: '808', version: 1 }, '') });
    host.pump();
    sink.played = sink.total;
    expect(peak(sink.take())).toBeCloseTo(0.5 * MASTER_GAIN * Math.SQRT1_2, 2);
    clearKitCache();
  });

  it('ignores a preview of an empty slot', () => {
    const { sink, host } = setup();
    host.handle({ type: 'preview', slot: 200, note: 60 });
    host.pump();
    expect(peak(sink.take())).toBe(0);
  });
});
