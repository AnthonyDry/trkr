import { describe, expect, it } from 'vitest';
import { createRingBuffer, RingBuffer } from '../src/audio/ring';

function frames(...values: number[]): Float32Array {
  // [1, 2] -> left 1, right -1; left 2, right -2
  return new Float32Array(values.flatMap((v) => [v, -v]));
}

function read(ring: RingBuffer, count: number): { left: number[]; right: number[]; got: number } {
  const left = new Float32Array(count);
  const right = new Float32Array(count);
  const got = ring.readPlanar(left, right);
  return { left: [...left], right: [...right], got };
}

describe('RingBuffer', () => {
  it('rounds its capacity up to a power of two', () => {
    expect(new RingBuffer(createRingBuffer(1000)).capacity).toBe(1024);
    expect(new RingBuffer(createRingBuffer(1024)).capacity).toBe(1024);
  });

  it('reads back what was written, split into left and right', () => {
    const ring = new RingBuffer(createRingBuffer(8));
    expect(ring.write(frames(1, 2, 3), 3)).toBe(3);
    expect(ring.available).toBe(3);
    expect(ring.space).toBe(5);
    expect(read(ring, 3)).toEqual({ left: [1, 2, 3], right: [-1, -2, -3], got: 3 });
    expect(ring.available).toBe(0);
  });

  it('writes only what fits', () => {
    const ring = new RingBuffer(createRingBuffer(4));
    expect(ring.write(frames(1, 2, 3, 4, 5, 6), 6)).toBe(4);
    expect(read(ring, 4).left).toEqual([1, 2, 3, 4]);
  });

  it('wraps around the end of the buffer', () => {
    const ring = new RingBuffer(createRingBuffer(4));
    for (let round = 0; round < 10; round++) {
      ring.write(frames(round, round + 0.5, round + 0.25), 3);
      expect(read(ring, 3).left).toEqual([round, round + 0.5, round + 0.25]);
    }
  });

  it('keeps working when the counters wrap past 2^31', () => {
    const buffer = createRingBuffer(4);
    const header = new Int32Array(buffer, 0, 4);
    header[0] = 0x7ffffffe; // write
    header[1] = 0x7ffffffe; // read
    const ring = new RingBuffer(buffer);
    ring.write(frames(1, 2, 3), 3);
    expect(ring.available).toBe(3);
    expect(read(ring, 3).left).toEqual([1, 2, 3]);
    expect(ring.available).toBe(0);
  });

  it('pads with silence and counts an underrun when short', () => {
    const ring = new RingBuffer(createRingBuffer(8));
    ring.write(frames(1, 2), 2);
    expect(read(ring, 4)).toEqual({ left: [1, 2, 0, 0], right: [-1, -2, 0, 0], got: 2 });
    expect(ring.underruns).toBe(1);
  });

  it('does not count underruns before anything has been written', () => {
    const ring = new RingBuffer(createRingBuffer(8));
    read(ring, 4);
    read(ring, 4);
    expect(ring.underruns).toBe(0);
  });

  it('shares state between two views of one buffer, as the two threads do', () => {
    const buffer = createRingBuffer(8);
    const writer = new RingBuffer(buffer);
    const reader = new RingBuffer(buffer);
    writer.write(frames(7), 1);
    expect(read(reader, 1).left).toEqual([7]);
    expect(writer.available).toBe(0);
  });
});
