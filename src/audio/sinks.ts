// Where the engine host writes rendered audio. Each sink says how many
// frames it can take now, and how many the listener has heard so far, which
// is how the host reports the playhead that is actually audible.

import type { Writable } from 'node:stream';
import { floatToInt16 } from '../core/serialize';
import { RingBuffer } from './ring';

export interface Sink {
  /** Frames that can be written now. */
  writable(): number;
  write(interleaved: Float32Array, frames: number): void;
  /** Frames the listener has heard so far. */
  playedFrames(): number;
  /** Times the output ran short. */
  underruns(): number;
  close(): void;
}

/** Feeds the audio thread through a shared ring buffer. */
export class RingSink implements Sink {
  private readonly ring: RingBuffer;
  private written = 0;

  constructor(buffer: SharedArrayBuffer) {
    this.ring = new RingBuffer(buffer);
  }

  writable(): number {
    return this.ring.space;
  }

  write(interleaved: Float32Array, frames: number): void {
    this.written += this.ring.write(interleaved, frames);
  }

  playedFrames(): number {
    return this.written - this.ring.available;
  }

  underruns(): number {
    return this.ring.underruns;
  }

  close(): void {}
}

/**
 * Paced by a clock instead of a sound card: keeps `bufferFrames` ahead of
 * real time. On its own it is the silent "none" output; PipeSink builds on it.
 */
export class ClockSink implements Sink {
  private start: number | null = null;
  protected written = 0;
  private shortfalls = 0;

  constructor(
    private readonly sampleRate: number,
    private readonly bufferFrames: number,
    private readonly now: () => number = () => performance.now(),
  ) {}

  writable(): number {
    if (this.start === null) return this.bufferFrames;
    let ahead = this.written - this.elapsedFrames();
    if (ahead < 0) {
      // Real time overtook the writer: that is a dropout. Re-anchor the
      // clock so one late wake-up counts once, not on every later call.
      this.shortfalls++;
      this.start += (-ahead / this.sampleRate) * 1000;
      ahead = 0;
    }
    return Math.max(0, this.bufferFrames - ahead);
  }

  write(_interleaved: Float32Array, frames: number): void {
    if (this.start === null) this.start = this.now();
    this.written += frames;
  }

  playedFrames(): number {
    return this.start === null ? 0 : Math.min(this.written, this.elapsedFrames());
  }

  underruns(): number {
    return this.shortfalls;
  }

  close(): void {}

  private elapsedFrames(): number {
    return Math.floor((((this.now() - (this.start ?? 0)) / 1000) * this.sampleRate));
  }
}

/** Streams 16-bit PCM into a player such as sox or aplay, paced by the clock. */
export class PipeSink extends ClockSink {
  private blocked = false;

  constructor(
    private readonly stream: Writable,
    sampleRate: number,
    bufferFrames: number,
    private readonly onClose: () => void = () => {},
    now?: () => number,
  ) {
    super(sampleRate, bufferFrames, now);
    stream.on('drain', () => (this.blocked = false));
  }

  override writable(): number {
    return this.blocked ? 0 : super.writable();
  }

  override write(interleaved: Float32Array, frames: number): void {
    const pcm = Buffer.alloc(frames * 4);
    for (let i = 0; i < frames * 2; i++) pcm.writeInt16LE(floatToInt16(interleaved[i] ?? 0), i * 2);
    if (!this.stream.write(pcm)) this.blocked = true;
    super.write(interleaved, frames);
  }

  override close(): void {
    this.stream.end();
    this.onClose();
  }
}
