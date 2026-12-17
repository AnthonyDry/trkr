// The sequencer clock. Tick boundaries are computed from a whole tick count
// rather than by adding up a fractional samples-per-tick, so a song never
// drifts, however long it is.

import type { Song } from '../core/song';

export type Timing = Pick<Song, 'bpm' | 'rowsPerBeat' | 'ticksPerRow'>;

export interface TickEvent {
  order: number; // index into song.order
  pattern: number;
  row: number;
  tick: number; // 0 = the tick where the row's cells trigger
}

export function samplesPerTick(timing: Timing, sampleRate: number): number {
  return (sampleRate * 60) / (timing.bpm * timing.rowsPerBeat * timing.ticksPerRow);
}

/** The first frame of tick `tick`, counted from the start of a tempo segment. */
export function tickBoundary(tick: number, timing: Timing, sampleRate: number): number {
  return Math.round((tick * sampleRate * 60) / (timing.bpm * timing.rowsPerBeat * timing.ticksPerRow));
}

export function songLengthTicks(song: Song): number {
  let rows = 0;
  for (const p of song.order) rows += song.patterns[p]?.length ?? 0;
  return rows * song.ticksPerRow;
}

/** The length of one pass through the order list, in frames. */
export function songLengthFrames(song: Song, sampleRate: number): number {
  return tickBoundary(songLengthTicks(song), song, sampleRate);
}

export interface SongPosition {
  order: number; // index into song.order
  row: number;
}

export class Sequencer {
  private orderIndex: number;
  private row: number;
  private tick = 0;
  private isEnded = false;
  // The current tempo segment: tick boundaries are measured from its start,
  // so a tempo change takes effect from the next tick without a jump.
  private segmentFrame = 0;
  private segmentTicks = 0;
  private timing: Timing;
  /** The frame at which the next call to advance() is due. */
  nextTickFrame = 0;

  constructor(
    private readonly song: Song,
    private readonly sampleRate: number,
    private readonly loop: boolean,
    start: SongPosition = { order: 0, row: 0 },
    /** Repeat the starting order entry's pattern instead of moving on. */
    private readonly patternLoop = false,
  ) {
    this.timing = currentTiming(song);
    this.orderIndex = start.order;
    this.row = start.row;
  }

  get ended(): boolean {
    return this.isEnded;
  }

  /** Steps one tick. Returns null once the song is over. */
  advance(): TickEvent | null {
    if (this.isEnded) return null;
    const patternIndex = this.song.order[this.orderIndex];
    const pattern = patternIndex === undefined ? undefined : this.song.patterns[patternIndex];
    if (patternIndex === undefined || !pattern) {
      this.isEnded = true;
      return null;
    }
    if (this.row >= pattern.length) {
      // The pattern was shortened under the playhead.
      this.row = 0;
      this.nextOrder();
      return this.advance();
    }

    this.retime();
    const event: TickEvent = { order: this.orderIndex, pattern: patternIndex, row: this.row, tick: this.tick };

    if (++this.tick >= this.song.ticksPerRow) {
      this.tick = 0;
      if (++this.row >= pattern.length) {
        this.row = 0;
        this.nextOrder();
      }
    }
    this.segmentTicks++;
    this.nextTickFrame = this.segmentFrame + tickBoundary(this.segmentTicks, this.timing, this.sampleRate);
    return event;
  }

  private nextOrder(): void {
    if (this.patternLoop) return;
    this.orderIndex++;
    if (!this.loop) return;
    const range = this.song.loop;
    if (range && this.orderIndex > range[1]) this.orderIndex = range[0];
    else if (this.orderIndex >= this.song.order.length) this.orderIndex = range ? range[0] : 0;
  }

  private retime(): void {
    const t = currentTiming(this.song);
    if (t.bpm === this.timing.bpm && t.rowsPerBeat === this.timing.rowsPerBeat && t.ticksPerRow === this.timing.ticksPerRow) {
      return;
    }
    this.segmentFrame = this.nextTickFrame;
    this.segmentTicks = 0;
    this.timing = t;
  }
}

function currentTiming(song: Song): Timing {
  return { bpm: song.bpm, rowsPerBeat: song.rowsPerBeat, ticksPerRow: song.ticksPerRow };
}
