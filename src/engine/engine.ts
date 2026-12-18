// The engine: render(out, frames) fills an interleaved stereo buffer and
// moves the sequencer forward while it does. Timing is counted in samples
// here, so nothing outside this function can push the groove off. Live
// playback and WAV export both call it.

import { MAX_VOLUME, NOTE_OFF, type Song } from '../core/song';
import { Sequencer, songLengthFrames, type SongPosition, type TickEvent } from './sequencer';
import { TrackEffects } from './effects';
import { createVoice, type Voice } from './voices';
import { renderedKit } from './kits/bank';
import { KitPlayer } from './kits/player';
import { panGains } from './pan';
import { findKit } from './kits/registry';

export const MASTER_GAIN = 0.5;
const SOFT_CLIP_THRESHOLD = 0.8;
const EXPORT_BLOCK_FRAMES = 4096;

export interface EngineOptions {
  sampleRate: number;
  /** Loop the song's loop range (or the whole song) instead of stopping at the end. */
  loop?: boolean;
  /** Where to start playing; the default is the top of the song. */
  start?: SongPosition;
  /** Repeat the starting order entry's pattern instead of playing the song. */
  patternLoop?: boolean;
}

interface TrackState {
  voice: Voice | null;
  kit: KitPlayer;
  fx: TrackEffects;
  /** The note the voice started on, which slides are measured from. */
  note: number | null;
  /** The last drum hit, for retriggering it. */
  kitNote: number | null;
  inst: number | null; // the last instrument this track played
  vol: number; // 00–40, the volume of the current note
}

export class Engine {
  readonly sampleRate: number;
  private readonly sequencer: Sequencer;
  private readonly tracks: TrackState[];
  private scratch = new Float32Array(0);
  private frame = 0;
  private lastEvent: TickEvent | null = null;
  private readonly peaks: number[];

  constructor(
    private readonly song: Song,
    options: EngineOptions,
  ) {
    this.sampleRate = options.sampleRate;
    this.sequencer = new Sequencer(song, options.sampleRate, options.loop ?? false, options.start, options.patternLoop);
    this.tracks = song.tracks.map(() => ({ voice: null, kit: new KitPlayer(), fx: new TrackEffects(), note: null, kitNote: null, inst: null, vol: MAX_VOLUME }));
    this.peaks = song.tracks.map(() => 0);
  }

  get ended(): boolean {
    return this.sequencer.ended;
  }

  /** The order entry and row last triggered, or null before the first tick. */
  get position(): SongPosition | null {
    return this.lastEvent && { order: this.lastEvent.order, row: this.lastEvent.row };
  }

  /** Each track's peak level since the last call, after volume, before pan. */
  takeLevels(): number[] {
    const levels = [...this.peaks];
    this.peaks.fill(0);
    return levels;
  }

  /**
   * Fills `out` (interleaved stereo, at least frames * 2 long) and returns the
   * number of frames written. It returns fewer than `frames` only when the
   * song ends; the rest of the buffer is silence.
   */
  render(out: Float32Array, frames: number): number {
    if (this.scratch.length < frames) this.scratch = new Float32Array(frames);
    out.fill(0, 0, frames * 2);

    let written = 0;
    while (written < frames) {
      if (this.frame === this.sequencer.nextTickFrame) {
        const event = this.sequencer.advance();
        if (!event) break;
        this.lastEvent = event;
        if (event.tick === 0) this.triggerRow(event);
        this.runEffects(event.tick);
      }
      const n = Math.min(frames - written, this.sequencer.nextTickFrame - this.frame);
      this.mix(out, written, n);
      written += n;
      this.frame += n;
    }

    for (let i = 0; i < written * 2; i++) out[i] = softClip((out[i] ?? 0) * MASTER_GAIN);
    return written;
  }

  private triggerRow(event: TickEvent): void {
    const row = this.song.patterns[event.pattern]?.rows[event.row];
    if (!row) return;
    row.forEach((cell, t) => {
      const track = this.tracks[t];
      if (!track) return;
      track.fx.setRow(cell.fx);
      if (cell.inst !== null) track.inst = cell.inst;
      if (cell.note === NOTE_OFF) {
        track.voice?.noteOff();
      } else if (cell.note !== null) {
        const inst = track.inst === null ? null : this.song.instruments[track.inst];
        if (inst?.kind === 'kit') {
          // Drums ring out over each other, so a kit hit cuts nothing but its choke group.
          track.kitNote = cell.note;
          track.note = null; // a retrigger now hits the drum, not an earlier synth note
          track.vol = cell.vol ?? MAX_VOLUME;
          this.hitDrum(track);
          return;
        }
        if (track.fx.slidesToNote && track.voice?.active && track.note !== null) {
          // 3xx: the playing note slides to this one instead of starting over.
          track.fx.slideTo(cell.note - track.note);
        } else {
          // One note per track: a new note cuts the previous one.
          track.voice = createVoice(inst, this.sampleRate, this.song.samples);
          track.voice?.noteOn(cell.note);
          track.note = cell.note;
          track.kitNote = null;
          track.fx.noteStarted();
          track.vol = MAX_VOLUME;
        }
      }
      if (cell.vol !== null) track.vol = cell.vol;
    });
  }

  private hitDrum(track: TrackState): void {
    const inst = track.inst === null ? null : this.song.instruments[track.inst];
    if (inst?.kind !== 'kit' || track.kitNote === null) return;
    const kit = findKit(inst.kit.id, inst.kit.version);
    const rendered = renderedKit(inst.kit, this.sampleRate);
    if (kit && rendered) track.kit.trigger(inst, kit, rendered, track.kitNote, track.vol);
  }

  /** Runs each track's effect for this tick. */
  private runEffects(tick: number): void {
    for (const track of this.tracks) {
      const result = track.fx.tick(tick, track.vol);
      track.vol = result.volume;
      if (track.voice) track.voice.bend = result.bend;
      if (!result.retrigger) continue;
      if (track.note !== null) {
        // The voice may have finished and been dropped; a retrigger starts it again.
        track.voice ??= createVoice(track.inst === null ? null : this.song.instruments[track.inst], this.sampleRate, this.song.samples);
        track.voice?.noteOn(track.note);
        if (track.voice) track.voice.bend = result.bend;
      } else {
        this.hitDrum(track);
      }
    }
  }

  private mix(out: Float32Array, offset: number, frames: number): void {
    const anySolo = this.song.tracks.some((t) => t.solo);
    this.tracks.forEach((track, t) => {
      const settings = this.song.tracks[t];
      if (!settings) return;
      const silent = settings.mute || (anySolo && !settings.solo);
      if (track.kit.active) {
        const kitPeak = track.kit.render(silent ? null : out, offset, frames, settings.volume / MAX_VOLUME, settings.pan);
        if (!silent) this.peaks[t] = Math.max(this.peaks[t] ?? 0, kitPeak);
      }
      const voice = track.voice;
      if (!voice) return;
      // Muted voices still run, so unmuting comes back in time.
      voice.render(this.scratch, 0, frames);
      if (!voice.active) track.voice = null;
      if (silent) return;

      const gain = (track.vol / MAX_VOLUME) * (settings.volume / MAX_VOLUME);
      const [left, right] = panGains(settings.pan);
      const l = gain * left;
      const r = gain * right;
      let peak = this.peaks[t] ?? 0;
      for (let i = 0; i < frames; i++) {
        const s = this.scratch[i] ?? 0;
        const o = (offset + i) * 2;
        out[o] = (out[o] ?? 0) + s * l;
        out[o + 1] = (out[o + 1] ?? 0) + s * r;
        peak = Math.max(peak, Math.abs(s * gain));
      }
      this.peaks[t] = peak;
    });
  }
}

export { panGains };

/** Linear below the threshold, then eases towards ±1 without reaching it. */
export function softClip(x: number): number {
  const a = Math.abs(x);
  if (a <= SOFT_CLIP_THRESHOLD) return x;
  const headroom = 1 - SOFT_CLIP_THRESHOLD;
  return Math.sign(x) * (SOFT_CLIP_THRESHOLD + headroom * Math.tanh((a - SOFT_CLIP_THRESHOLD) / headroom));
}

/**
 * Renders one pass of a song a piece at a time, so a caller can show
 * progress or let other work run in between. WAV export and `trkr render`
 * both go through this, using the same engine as live playback.
 */
export class SongRenderer {
  readonly frames: number;
  readonly out: Float32Array;
  private done = 0;
  private readonly engine: Engine;
  private readonly block = new Float32Array(EXPORT_BLOCK_FRAMES * 2);

  constructor(song: Song, sampleRate: number) {
    this.frames = songLengthFrames(song, sampleRate);
    this.out = new Float32Array(this.frames * 2);
    this.engine = new Engine(song, { sampleRate });
  }

  get finished(): boolean {
    return this.done >= this.frames;
  }

  /** 0 to 1. */
  get progress(): number {
    return this.frames === 0 ? 1 : this.done / this.frames;
  }

  /** Renders up to `maxFrames` more frames. */
  step(maxFrames: number): void {
    const until = Math.min(this.frames, this.done + maxFrames);
    while (this.done < until) {
      const n = this.engine.render(this.block, Math.min(EXPORT_BLOCK_FRAMES, until - this.done));
      if (n === 0) {
        this.done = this.frames; // the song ended early; the rest stays silent
        return;
      }
      this.out.set(this.block.subarray(0, n * 2), this.done * 2);
      this.done += n;
    }
  }
}

/** Renders one pass of the song, exactly songLengthFrames long. */
export function renderSong(song: Song, sampleRate: number): Float32Array {
  const renderer = new SongRenderer(song, sampleRate);
  renderer.step(renderer.frames);
  return renderer.out;
}
