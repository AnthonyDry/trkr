// The engine: render(out, frames) fills an interleaved stereo buffer and
// moves the sequencer forward while it does. Timing is counted in samples
// here, so nothing outside this function can push the groove off. Live
// playback and WAV export both call it.

import { duckSource, MAX_VOLUME, NOTE_OFF, type Song } from '../core/song';
import { Sequencer, songLengthFrames, type SongPosition, type TickEvent } from './sequencer';
import { TrackEffects } from './effects';
import { createVoice, type PluginVoices, type Voice } from './voices';
import { renderedKit } from './kits/bank';
import { KitPlayer } from './kits/player';
import { balanceGains, panGains } from './pan';
import { findKit } from './kits/registry';
import { Limiter } from './limiter';
import { delayFrames, hasTails, Sends } from './sends';
import { Ducker, duckReleaseFrames } from './duck';

export const MASTER_GAIN = 0.5;
const EXPORT_BLOCK_FRAMES = 4096;

export interface EngineOptions {
  sampleRate: number;
  /** Loop the song's loop range (or the whole song) instead of stopping at the end. */
  loop?: boolean;
  /** Where to start playing; the default is the top of the song. */
  start?: SongPosition;
  /** Repeat the starting order entry's pattern instead of playing the song. */
  patternLoop?: boolean;
  /**
   * Run the master limiter on the output (the default). Live playback turns
   * it off here and limits after mixing in previews instead.
   */
  limit?: boolean;
  /** Voices for plugin instruments. Missing means they are silent. */
  plugins?: PluginVoices;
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
  /** The instrument the voice was made from, whose bus it feeds. */
  voiceInst: number | null;
  vol: number; // 00–40, the volume of the current note
  /** Follows the key track's level, when this track ducks. */
  ducker: Ducker;
}

/** One track's sound for a block, kept apart until ducking is applied. */
interface TrackBuffers {
  /** Kit hits, interleaved stereo, after volume and pan. */
  kit: Float32Array;
  /** The synth voice, mono, after volume and before pan; the left channel of a stereo voice. */
  voice: Float32Array;
  /** A stereo voice's right channel, after volume. */
  voiceRight: Float32Array;
  /** The key level per frame (pan doesn't change it), when another track listens. */
  key: Float32Array;
  /** The track's duck gain per frame. */
  gain: Float32Array;
}

export class Engine {
  readonly sampleRate: number;
  private readonly sequencer: Sequencer;
  private readonly tracks: TrackState[];
  private scratch = new Float32Array(0);
  /** The right channel of a stereo voice; `scratch` holds its left. */
  private scratchRight = new Float32Array(0);
  private readonly plugins: PluginVoices | undefined;
  private frame = 0;
  private lastEvent: TickEvent | null = null;
  private readonly peaks: number[];
  private readonly limiter: Limiter | null;
  /** Chorus, delay and reverb, which ring on after their notes. */
  private readonly sends: Sends;
  /** Per-track buffers for mixing with ducking; empty until a track ducks. */
  private buffers: TrackBuffers[] = [];
  /** Each track's lowest duck gain since the last takeDucks(). */
  private readonly ducks: number[];

  constructor(
    private readonly song: Song,
    options: EngineOptions,
  ) {
    this.sampleRate = options.sampleRate;
    this.plugins = options.plugins;
    this.sequencer = new Sequencer(song, options.sampleRate, options.loop ?? false, options.start, options.patternLoop);
    this.tracks = song.tracks.map(() => ({ voice: null, kit: new KitPlayer(), fx: new TrackEffects(), note: null, kitNote: null, inst: null, voiceInst: null, vol: MAX_VOLUME, ducker: new Ducker(options.sampleRate) }));
    this.sends = new Sends(options.sampleRate);
    this.peaks = song.tracks.map(() => 0);
    this.ducks = song.tracks.map(() => 1);
    this.limiter = options.limit === false ? null : new Limiter(options.sampleRate);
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

  /** Each track's lowest duck gain since the last call: 1 when it didn't duck. */
  takeDucks(): number[] {
    const ducks = [...this.ducks];
    this.ducks.fill(1);
    return ducks;
  }

  /**
   * Fills `out` (interleaved stereo, at least frames * 2 long) and returns the
   * number of frames written. It returns fewer than `frames` only when the
   * song ends; the rest of the buffer is silence.
   */
  render(out: Float32Array, frames: number): number {
    if (this.scratch.length < frames) {
      this.scratch = new Float32Array(frames);
      this.scratchRight = new Float32Array(frames);
    }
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

    for (let i = 0; i < written * 2; i++) out[i] = (out[i] ?? 0) * MASTER_GAIN;
    this.limiter?.process(out, written);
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
          // One note per track: a new note cuts the previous one. A voice
          // with glide slides from it, if it was still sounding.
          const from = track.voice?.active && track.note !== null ? track.note : undefined;
          track.voice = this.voiceFor(track.inst, t);
          track.voiceInst = track.inst;
          track.voice?.noteOn(cell.note, from);
          track.note = cell.note;
          track.kitNote = null;
          track.fx.noteStarted();
          track.vol = MAX_VOLUME;
        }
      }
      if (cell.vol !== null) track.vol = cell.vol;
    });
  }

  /** A voice for instrument `slot` on track `t`, or null for an empty slot or a silent one. */
  private voiceFor(slot: number | null, t: number): Voice | null {
    if (slot === null) return null;
    return createVoice(this.song.instruments[slot], this.sampleRate, this.song.samples, this.plugins, { track: t, slot });
  }

  /** Renders a voice into `scratch` (and `scratchRight` when it is stereo). Returns whether it was stereo. */
  private renderVoice(voice: Voice, frames: number): boolean {
    if (voice.renderStereo) {
      voice.renderStereo(this.scratch, this.scratchRight, 0, frames);
      return true;
    }
    voice.render(this.scratch, 0, frames);
    return false;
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
    for (const [t, track] of this.tracks.entries()) {
      const result = track.fx.tick(tick, track.vol);
      track.vol = result.volume;
      if (track.voice) track.voice.bend = result.bend;
      if (!result.retrigger) continue;
      if (track.note !== null) {
        // The voice may have finished and been dropped; a retrigger starts it again.
        if (!track.voice) {
          track.voice = this.voiceFor(track.inst, t);
          track.voiceInst = track.inst;
        }
        track.voice?.noteOn(track.note);
        if (track.voice) track.voice.bend = result.bend;
      } else {
        this.hitDrum(track);
      }
    }
  }

  private mix(out: Float32Array, offset: number, frames: number): void {
    const anySolo = this.song.tracks.some((t) => t.solo);
    this.sends.begin(frames);
    const sources = this.tracks.map((_, t) => duckSource(this.song, t));
    if (sources.some((s) => s !== null)) this.mixDucked(out, offset, frames, anySolo, sources);
    else this.mixDirect(out, offset, frames, anySolo);
    this.sends.finish(
      out,
      offset,
      (slot) => {
        const inst = this.song.instruments[slot];
        return inst && inst.kind !== 'kit' ? inst : null;
      },
      (rows) => delayFrames(rows, this.song.bpm, this.song.rowsPerBeat, this.sampleRate),
    );
  }

  /** The bus a track's voice feeds, or null when it goes straight to the output. */
  private voiceBus(track: TrackState): { left: Float32Array; right: Float32Array } | null {
    const inst = track.voiceInst === null ? null : this.song.instruments[track.voiceInst];
    return track.voiceInst !== null && inst?.kind !== 'kit' && hasTails(inst) ? this.sends.bus(track.voiceInst) : null;
  }

  /** Mixes each track straight into the output: the path when no track ducks. */
  private mixDirect(out: Float32Array, offset: number, frames: number, anySolo: boolean): void {
    this.tracks.forEach((track, t) => {
      track.ducker.reset();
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
      const stereo = this.renderVoice(voice, frames);
      if (!voice.active) track.voice = null;
      if (silent) return;

      const gain = (track.vol / MAX_VOLUME) * (settings.volume / MAX_VOLUME);
      if (stereo) {
        this.mixStereoVoice(out, offset, frames, t, track, gain, settings.pan);
        return;
      }
      const [left, right] = panGains(settings.pan);
      const l = gain * left;
      const r = gain * right;
      let peak = this.peaks[t] ?? 0;
      const inst = track.voiceInst === null ? null : this.song.instruments[track.voiceInst];
      if (track.voiceInst !== null && inst?.kind !== 'kit' && hasTails(inst)) {
        // Into the instrument's bus, which adds it to the output with its tails.
        const bus = this.sends.bus(track.voiceInst);
        for (let i = 0; i < frames; i++) {
          const s = this.scratch[i] ?? 0;
          bus.left[i] = bus.left[i]! + s * l;
          bus.right[i] = bus.right[i]! + s * r;
          peak = Math.max(peak, Math.abs(s * gain));
        }
      } else {
        for (let i = 0; i < frames; i++) {
          const s = this.scratch[i] ?? 0;
          const o = (offset + i) * 2;
          out[o] = (out[o] ?? 0) + s * l;
          out[o + 1] = (out[o + 1] ?? 0) + s * r;
          peak = Math.max(peak, Math.abs(s * gain));
        }
      }
      this.peaks[t] = peak;
    });
  }

  /** Adds a stereo voice from `scratch` and `scratchRight` to the output or its bus, with pan as balance. */
  private mixStereoVoice(out: Float32Array, offset: number, frames: number, t: number, track: TrackState, gain: number, pan: number): void {
    const [left, right] = balanceGains(pan);
    const l = gain * left;
    const r = gain * right;
    const bus = this.voiceBus(track);
    let peak = this.peaks[t] ?? 0;
    for (let i = 0; i < frames; i++) {
      const sl = (this.scratch[i] ?? 0) * l;
      const sr = (this.scratchRight[i] ?? 0) * r;
      if (bus) {
        bus.left[i] = bus.left[i]! + sl;
        bus.right[i] = bus.right[i]! + sr;
      } else {
        const o = (offset + i) * 2;
        out[o] = (out[o] ?? 0) + sl;
        out[o + 1] = (out[o + 1] ?? 0) + sr;
      }
      peak = Math.max(peak, Math.abs((this.scratch[i] ?? 0) * gain), Math.abs((this.scratchRight[i] ?? 0) * gain));
    }
    this.peaks[t] = peak;
  }

  /**
   * Mixes with ducking. A track can duck under one that comes after it, so
   * every track renders into its own buffers first; then each ducked track
   * gets its gain from its key track's level, and all of them are added to
   * the output (or their bus). Keys are measured before their own ducking,
   * so chains work and nothing loops. They are also measured before mute
   * and solo, so a muted "ghost" kick still ducks, and so do solo'd stems.
   */
  private mixDucked(out: Float32Array, offset: number, frames: number, anySolo: boolean, sources: (number | null)[]): void {
    while (this.buffers.length < this.tracks.length) {
      this.buffers.push({ kit: new Float32Array(0), voice: new Float32Array(0), voiceRight: new Float32Array(0), key: new Float32Array(0), gain: new Float32Array(0) });
    }
    const pans: [number, number][] = [];
    const hasVoice: boolean[] = [];
    // A mono voice's one channel stands for both (b.voice), so its sums stay as they were.
    const stereo: boolean[] = [];

    this.tracks.forEach((track, t) => {
      const b = this.buffers[t]!;
      if (b.voice.length < frames) {
        b.kit = new Float32Array(frames * 2);
        b.voice = new Float32Array(frames);
        b.voiceRight = new Float32Array(frames);
        b.key = new Float32Array(frames);
        b.gain = new Float32Array(frames);
      }
      b.kit.fill(0, 0, frames * 2);
      b.voice.fill(0, 0, frames);
      const settings = this.song.tracks[t];
      pans[t] = panGains(settings?.pan ?? 0);
      hasVoice[t] = false;
      stereo[t] = false;
      if (!settings) return;
      if (track.kit.active) track.kit.render(b.kit, 0, frames, settings.volume / MAX_VOLUME, settings.pan);
      const voice = track.voice;
      if (!voice) return;
      stereo[t] = this.renderVoice(voice, frames);
      if (!voice.active) track.voice = null;
      const gain = (track.vol / MAX_VOLUME) * (settings.volume / MAX_VOLUME);
      for (let i = 0; i < frames; i++) b.voice[i] = (this.scratch[i] ?? 0) * gain;
      if (stereo[t]) {
        for (let i = 0; i < frames; i++) b.voiceRight[i] = (this.scratchRight[i] ?? 0) * gain;
        pans[t] = balanceGains(settings.pan);
      }
      hasVoice[t] = true;
    });

    // Equal-power pan keeps L² + R² the same, so this level ignores pan.
    const keyed = new Set(sources.filter((s): s is number => s !== null));
    for (const s of keyed) {
      const b = this.buffers[s]!;
      const [left, right] = pans[s]!;
      const vr = stereo[s] ? b.voiceRight : b.voice;
      for (let i = 0; i < frames; i++) {
        const l = b.kit[i * 2]! + b.voice[i]! * left;
        const r = b.kit[i * 2 + 1]! + vr[i]! * right;
        b.key[i] = Math.sqrt(l * l + r * r);
      }
    }

    this.tracks.forEach((track, t) => {
      const settings = this.song.tracks[t];
      const b = this.buffers[t]!;
      if (!settings) return;
      const source = sources[t] ?? null;
      if (source === null) {
        track.ducker.reset();
        b.gain.fill(1, 0, frames);
      } else {
        // Runs while muted too, so unmuting comes back in time.
        const release = duckReleaseFrames(settings.duckRelease, this.song.bpm, this.song.rowsPerBeat, this.sampleRate);
        const lowest = track.ducker.process(this.buffers[source]!.key, b.gain, frames, settings.duckDepth ?? 0, release);
        this.ducks[t] = Math.min(this.ducks[t] ?? 1, lowest);
      }
      if (settings.mute || (anySolo && !settings.solo)) return;

      const [left, right] = pans[t]!;
      const bus = hasVoice[t] ? this.voiceBus(track) : null;
      const vr = stereo[t] ? b.voiceRight : b.voice;
      let peak = this.peaks[t] ?? 0;
      for (let i = 0; i < frames; i++) {
        const g = b.gain[i]!;
        const kl = b.kit[i * 2]! * g;
        const kr = b.kit[i * 2 + 1]! * g;
        const v = b.voice[i]! * g;
        const w = vr[i]! * g;
        const o = (offset + i) * 2;
        out[o] = out[o]! + kl;
        out[o + 1] = out[o + 1]! + kr;
        if (bus) {
          bus.left[i] = bus.left[i]! + v * left;
          bus.right[i] = bus.right[i]! + w * right;
        } else {
          out[o] = out[o]! + v * left;
          out[o + 1] = out[o + 1]! + w * right;
        }
        const l = kl + v * left;
        const r = kr + w * right;
        peak = Math.max(peak, Math.sqrt(l * l + r * r));
      }
      this.peaks[t] = peak;
    });
  }
}

export { panGains };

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

  constructor(song: Song, sampleRate: number, plugins?: PluginVoices) {
    this.frames = songLengthFrames(song, sampleRate);
    this.out = new Float32Array(this.frames * 2);
    this.engine = new Engine(song, { sampleRate, plugins });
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
export function renderSong(song: Song, sampleRate: number, plugins?: PluginVoices): Float32Array {
  const renderer = new SongRenderer(song, sampleRate, plugins);
  renderer.step(renderer.frames);
  return renderer.out;
}
