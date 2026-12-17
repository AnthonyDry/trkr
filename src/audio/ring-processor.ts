// Runs on the audio thread inside an AudioWorklet. It only copies frames from
// the ring buffer the engine worker fills; no rendering happens here.

import { RING_PROCESSOR } from './protocol';
import { RingBuffer } from './ring';

declare class AudioWorkletProcessor {}
declare function registerProcessor(name: string, processor: unknown): void;

class RingProcessor extends AudioWorkletProcessor {
  private readonly ring: RingBuffer;

  constructor(options: { processorOptions: { buffer: SharedArrayBuffer } }) {
    super();
    this.ring = new RingBuffer(options.processorOptions.buffer);
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const [left, right] = outputs[0] ?? [];
    if (left && right) this.ring.readPlanar(left, right);
    return true;
  }
}

registerProcessor(RING_PROCESSOR, RingProcessor);
