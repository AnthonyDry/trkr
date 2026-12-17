import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createRingBuffer, RingBuffer } from '../src/audio/ring';
import { ClockSink, PipeSink, RingSink } from '../src/audio/sinks';

const RATE = 1000; // 1 frame = 1 ms

function fakeClock() {
  let t = 0;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe('RingSink', () => {
  it('reports space in the ring and the frames the reader has taken', () => {
    const buffer = createRingBuffer(16);
    const sink = new RingSink(buffer);
    expect(sink.writable()).toBe(16);
    sink.write(new Float32Array(20), 10);
    expect(sink.writable()).toBe(6);
    expect(sink.playedFrames()).toBe(0);
    new RingBuffer(buffer).readPlanar(new Float32Array(4), new Float32Array(4));
    expect(sink.playedFrames()).toBe(4);
    expect(sink.writable()).toBe(10);
  });
});

describe('ClockSink', () => {
  it('stays bufferFrames ahead of real time', () => {
    const clock = fakeClock();
    const sink = new ClockSink(RATE, 100, clock.now);
    expect(sink.writable()).toBe(100);
    sink.write(new Float32Array(0), 100);
    expect(sink.writable()).toBe(0);
    clock.advance(30);
    expect(sink.writable()).toBe(30);
    expect(sink.playedFrames()).toBe(30);
  });

  it('counts a dropout once when the writer falls behind, then recovers', () => {
    const clock = fakeClock();
    const sink = new ClockSink(RATE, 100, clock.now);
    sink.write(new Float32Array(0), 100);
    clock.advance(150); // 50 ms with nothing to play
    expect(sink.writable()).toBe(100);
    expect(sink.underruns()).toBe(1);
    expect(sink.writable()).toBe(100);
    expect(sink.underruns()).toBe(1);
  });

  it('never reports more played than written', () => {
    const clock = fakeClock();
    const sink = new ClockSink(RATE, 100, clock.now);
    sink.write(new Float32Array(0), 10);
    clock.advance(50);
    expect(sink.playedFrames()).toBe(10);
  });
});

describe('PipeSink', () => {
  function fakeStream(accept: boolean) {
    const chunks: Buffer[] = [];
    const stream = new Writable({ highWaterMark: accept ? 1 << 20 : 1, write: (chunk, _enc, done) => (chunks.push(chunk), done()) });
    return { stream, chunks };
  }

  it('writes interleaved 16-bit little-endian PCM', async () => {
    const { stream, chunks } = fakeStream(true);
    const sink = new PipeSink(stream, RATE, 100, () => {}, fakeClock().now);
    sink.write(new Float32Array([0.5, -0.5, 1, -1]), 2);
    await new Promise((r) => setImmediate(r));
    const pcm = Buffer.concat(chunks);
    expect([0, 1, 2, 3].map((i) => pcm.readInt16LE(i * 2))).toEqual([16384, -16384, 32767, -32768]);
  });

  it('stops taking audio while the pipe is full, until it drains', () => {
    const stream = new Writable({ highWaterMark: 1, write: () => {} }); // never finishes a write
    const sink = new PipeSink(stream, RATE, 100, () => {}, fakeClock().now);
    sink.write(new Float32Array(20), 10);
    expect(sink.writable()).toBe(0);
    stream.emit('drain');
    expect(sink.writable()).toBe(90);
  });

  it('ends the stream and runs the close callback', () => {
    const { stream } = fakeStream(true);
    let closed = false;
    const sink = new PipeSink(stream, RATE, 100, () => (closed = true));
    sink.close();
    expect(stream.writableEnded).toBe(true);
    expect(closed).toBe(true);
  });
});
