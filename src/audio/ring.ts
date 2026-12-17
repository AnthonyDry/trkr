// A single-producer, single-consumer ring of interleaved stereo frames in a
// SharedArrayBuffer. The engine worker writes; the audio thread reads. The
// read and write counters only ever grow (wrapping at 2^32), and the
// capacity is a power of two, so a counter masked by capacity - 1 is a slot.

const WRITE = 0;
const READ = 1;
const UNDERRUNS = 2;
const HEADER_INTS = 4;
const CHANNELS = 2;

export function createRingBuffer(minFrames: number): SharedArrayBuffer {
  const frames = 2 ** Math.ceil(Math.log2(Math.max(2, minFrames)));
  return new SharedArrayBuffer(HEADER_INTS * 4 + frames * CHANNELS * 4);
}

export class RingBuffer {
  readonly capacity: number;
  private readonly header: Int32Array;
  private readonly data: Float32Array;
  private readonly mask: number;

  constructor(buffer: SharedArrayBuffer) {
    this.header = new Int32Array(buffer, 0, HEADER_INTS);
    this.data = new Float32Array(buffer, HEADER_INTS * 4);
    this.capacity = this.data.length / CHANNELS;
    this.mask = this.capacity - 1;
  }

  /** Frames written but not yet read. */
  get available(): number {
    return (Atomics.load(this.header, WRITE) - Atomics.load(this.header, READ)) >>> 0;
  }

  get space(): number {
    return this.capacity - this.available;
  }

  /** Times the reader needed more frames than there were. */
  get underruns(): number {
    return Atomics.load(this.header, UNDERRUNS);
  }

  /** Writes up to `frames` interleaved frames and returns how many fit. */
  write(source: Float32Array, frames: number): number {
    const count = Math.min(frames, this.space);
    const start = Atomics.load(this.header, WRITE);
    for (let i = 0; i < count; i++) {
      const slot = ((start + i) & this.mask) * CHANNELS;
      this.data[slot] = source[i * CHANNELS] ?? 0;
      this.data[slot + 1] = source[i * CHANNELS + 1] ?? 0;
    }
    Atomics.store(this.header, WRITE, (start + count) | 0);
    return count;
  }

  /**
   * Fills `left` and `right` from the ring. When there are not enough frames
   * the rest is silence, and an underrun is counted, unless nothing has ever
   * been written (the writer has not started yet).
   */
  readPlanar(left: Float32Array, right: Float32Array): number {
    const wanted = left.length;
    const count = Math.min(wanted, this.available);
    const start = Atomics.load(this.header, READ);
    for (let i = 0; i < count; i++) {
      const slot = ((start + i) & this.mask) * CHANNELS;
      left[i] = this.data[slot] ?? 0;
      right[i] = this.data[slot + 1] ?? 0;
    }
    left.fill(0, count);
    right.fill(0, count);
    Atomics.store(this.header, READ, (start + count) | 0);
    if (count < wanted && Atomics.load(this.header, WRITE) !== 0) Atomics.add(this.header, UNDERRUNS, 1);
    return count;
  }
}
