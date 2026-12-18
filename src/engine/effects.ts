// The effect column, as in FastTracker 2. An effect works on the track's
// current note for the whole row: tick 0 is when the row's cells trigger,
// and slides move on every tick after that.
//
//   0xy  arpeggio: the note, then +x, then +y semitones, cycling each tick
//   1xx  slide up xx/16 semitone per tick
//   2xx  slide down xx/16 semitone per tick
//   3xx  slide to the row's note at xx/16 semitone per tick, without restarting it
//   4xy  vibrato: speed x, depth y eighths of a semitone
//   Axy  volume slide: up x or down y per tick
//   Rxy  retrigger the note every y ticks; x changes the volume each time
//
// A value of 00 repeats the last value used with that effect on the track.

import { MAX_VOLUME, type Effect } from '../core/song';

export const EFFECT_NAMES: Record<string, string> = {
  '0': 'arpeggio',
  '1': 'slide up',
  '2': 'slide down',
  '3': 'slide to note',
  '4': 'vibrato',
  A: 'volume slide',
  R: 'retrigger',
};

/** Semitones per unit of a slide's value. */
export const SLIDE_UNIT = 1 / 16;
/** Semitones per unit of vibrato depth. */
export const VIBRATO_DEPTH_UNIT = 1 / 8;
/** Vibrato cycles per tick per unit of speed. */
export const VIBRATO_SPEED_UNIT = 1 / 64;
/** The lowest and highest a slide can take a note, relative to where it started. */
const SLIDE_LIMIT = 96;

/** How Rxy's x changes the volume on each retrigger. */
const RETRIGGER_VOLUME: ((v: number) => number)[] = [
  (v) => v,
  (v) => v - 1,
  (v) => v - 2,
  (v) => v - 4,
  (v) => v - 8,
  (v) => v - 16,
  (v) => (v * 2) / 3,
  (v) => v / 2,
  (v) => v,
  (v) => v + 1,
  (v) => v + 2,
  (v) => v + 4,
  (v) => v + 8,
  (v) => v + 16,
  (v) => (v * 3) / 2,
  (v) => v * 2,
];

/** What a track's effects ask of its voice on one tick. */
export interface TickResult {
  /** Semitones to add to the note. */
  bend: number;
  /** The track's volume, 00–40. */
  volume: number;
  /** Restart the note now. */
  retrigger: boolean;
}

export class TrackEffects {
  private fx: Effect | null = null;
  /** Semitones the slides have moved the note from where it started. */
  private slide = 0;
  /** Where 3xx is sliding to, relative to where the note started. */
  private target = 0;
  private vibratoPhase = 0;
  private readonly memory = new Map<string, number>();

  /** A new note started: slides and vibrato start over. */
  noteStarted(): void {
    this.slide = 0;
    this.target = 0;
    this.vibratoPhase = 0;
  }

  /** For 3xx with a note: slide to `semitones` above where the playing note started. */
  slideTo(semitones: number): void {
    this.target = semitones;
  }

  /** The row's effect, read at tick 0. */
  setRow(fx: Effect | null): void {
    if (fx && fx.arg === 0 && fx.cmd !== '0' && this.memory.has(fx.cmd)) fx = { cmd: fx.cmd, arg: this.memory.get(fx.cmd)! };
    if (fx && fx.arg !== 0) this.memory.set(fx.cmd, fx.arg);
    this.fx = fx;
  }

  /** Runs the row's effect for `tick` and says what the voice should do. */
  tick(tick: number, volume: number): TickResult {
    let bend = 0;
    let retrigger = false;
    const fx = this.fx;
    const x = fx ? fx.arg >> 4 : 0;
    const y = fx ? fx.arg & 0x0f : 0;
    switch (fx?.cmd) {
      case '0':
        bend = [0, x, y][tick % 3]!;
        break;
      case '1':
        if (tick > 0) this.slide = Math.min(SLIDE_LIMIT, this.slide + fx.arg * SLIDE_UNIT);
        break;
      case '2':
        if (tick > 0) this.slide = Math.max(-SLIDE_LIMIT, this.slide - fx.arg * SLIDE_UNIT);
        break;
      case '3':
        if (tick > 0) {
          const step = fx.arg * SLIDE_UNIT;
          this.slide = this.slide < this.target ? Math.min(this.target, this.slide + step) : Math.max(this.target, this.slide - step);
        }
        break;
      case '4':
        if (tick > 0) this.vibratoPhase = (this.vibratoPhase + x * VIBRATO_SPEED_UNIT) % 1;
        bend = y * VIBRATO_DEPTH_UNIT * Math.sin(2 * Math.PI * this.vibratoPhase);
        break;
      case 'A':
        if (tick > 0) volume = Math.max(0, Math.min(MAX_VOLUME, volume + (x > 0 ? x : -y)));
        break;
      case 'R':
        if (tick > 0 && y > 0 && tick % y === 0) {
          retrigger = true;
          volume = Math.max(0, Math.min(MAX_VOLUME, Math.round(RETRIGGER_VOLUME[x]!(volume))));
        }
        break;
    }
    return { bend: this.slide + bend, volume, retrigger };
  }

  /** True when the row's effect is 3xx, so a note in it slides instead of restarting. */
  get slidesToNote(): boolean {
    return this.fx?.cmd === '3';
  }
}
