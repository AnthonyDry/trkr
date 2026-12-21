// The audio worker's logic, kept free of threads and timers so it can be
// tested directly. The worker calls pump() often to keep the sink topped up,
// and status() about 30 times a second.

import { applyEdit } from '../core/edits';
import { MAX_VOLUME, type Instrument, type Song } from '../core/song';
import { renderedKit, storeRenderedKit } from '../engine/kits/bank';
import { KitPlayer } from '../engine/kits/player';
import { findKit } from '../engine/kits/registry';
import { Engine, MASTER_GAIN, panGains } from '../engine/engine';
import { balanceGains } from '../engine/pan';
import { Limiter } from '../engine/limiter';
import { delayFrames, hasTails, Sends } from '../engine/sends';
import { createVoice, type PluginVoices, type Voice } from '../engine/voices';
import type { SongPosition } from '../engine/sequencer';
import { SCOPE_FRAMES, SCOPE_POINTS, type EngineStatus, type ToEngine } from './protocol';
import type { Sink } from './sinks';

export const BLOCK_FRAMES = 128;
/** How long a preview note is held before its release; terminals don't report key releases. */
export const PREVIEW_SECONDS = 0.5;

export class EngineHost {
  private song: Song | null = null;
  private engine: Engine | null = null;
  private cursor: SongPosition = { order: 0, row: 0 };
  private loop = true;
  private patternLoop = false;
  private written = 0;
  private readonly block = new Float32Array(BLOCK_FRAMES * 2);
  // Where each rendered block started, so status() can report what is heard
  // rather than what was just rendered.
  private history: { frame: number; position: SongPosition | null; playing: boolean }[] = [];
  private levels: number[] = [];
  private ducks: number[] = [];
  private preview: { voice: Voice; gateFrames: number; released: boolean } | null = null;
  private readonly previewBlock = new Float32Array(BLOCK_FRAMES);
  /** A stereo preview's right channel; previewBlock holds its left. */
  private readonly previewRight = new Float32Array(BLOCK_FRAMES);
  private readonly previewStereo = new Float32Array(BLOCK_FRAMES * 2);
  private readonly previewKit = new KitPlayer();
  /** The previewed instrument's chorus, delay and reverb, which ring on after the note. */
  private readonly previewSends: Sends;
  private previewInst: Instrument | null = null;
  /** The master limiter, on everything the speakers get: the song and the previews. */
  private readonly limiter: Limiter;
  // What the output display shows, taken from each block after the limiter.
  // The scope ring holds the last SCOPE_FRAMES frames as mono, rendered
  // rather than heard: the scope is a picture, so being a buffer's length
  // ahead of the speakers doesn't matter.
  private readonly scopeRing = new Float32Array(SCOPE_FRAMES);
  private scopeAt = 0;
  private peakLeft = 0;
  private peakRight = 0;
  private limiterGain = 1;

  constructor(
    private readonly sink: Sink,
    private readonly sampleRate: number,
    /** Voices for plugin instruments; missing means they are silent. */
    private readonly plugins?: PluginVoices,
  ) {
    this.limiter = new Limiter(sampleRate);
    this.previewSends = new Sends(sampleRate);
  }

  handle(message: ToEngine): void {
    switch (message.type) {
      case 'load':
        this.song = message.song;
        this.engine = null;
        this.cursor = { order: 0, row: 0 };
        break;
      case 'edit':
        if (this.song) applyEdit(this.song, message.edit);
        break;
      case 'play':
        this.loop = message.loop ?? true;
        this.patternLoop = message.patternLoop ?? false;
        this.start(message.from ?? this.cursor);
        break;
      case 'stop':
        this.engine = null;
        this.preview = null;
        this.previewKit.stop();
        this.previewSends.reset();
        break;
      case 'preview':
        this.startPreview(message.instrument ?? this.song?.instruments[message.slot] ?? null, message.note, message.slot);
        break;
      case 'kit':
        storeRenderedKit(message, this.sampleRate, message.drums);
        break;
      case 'seek':
        this.cursor = message.to;
        if (this.engine) this.start(message.to);
        break;
      case 'close':
        this.engine = null;
        this.sink.close();
        break;
    }
  }

  /** Return true if the block budget ran out before the sink filled. */
  pump(maxBlocks = Infinity): boolean {
    while (this.sink.writable() >= BLOCK_FRAMES) {
      if (maxBlocks-- <= 0) return true;
      const engine = this.engine;
      if (engine) {
        const n = engine.render(this.block, BLOCK_FRAMES);
        if (n < BLOCK_FRAMES) this.engine = null; // the song ended
        this.mergeLevels(engine.takeLevels());
        engine.takeDucks().forEach((g, t) => (this.ducks[t] = Math.min(this.ducks[t] ?? 1, g)));
      } else {
        this.block.fill(0);
      }
      this.mixPreview();
      this.limiter.process(this.block, BLOCK_FRAMES);
      this.watchOutput();
      this.history.push({ frame: this.written, position: engine?.position ?? null, playing: engine !== null });
      this.sink.write(this.block, BLOCK_FRAMES);
      this.written += BLOCK_FRAMES;
    }
    return false;
  }

  status(): EngineStatus {
    const heard = this.sink.playedFrames();
    let current = this.history[0];
    let drop = 0;
    for (let i = 1; i < this.history.length && this.history[i]!.frame <= heard; i++) {
      current = this.history[i];
      drop = i;
    }
    this.history.splice(0, drop);

    const levels = this.levels;
    this.levels = [];
    const ducks = this.ducks;
    this.ducks = [];
    const output = { wave: this.scopePicture(), peakLeft: this.peakLeft, peakRight: this.peakRight, limiterGain: this.limiterGain };
    this.peakLeft = 0;
    this.peakRight = 0;
    this.limiterGain = 1;
    return {
      playing: current?.playing ?? false,
      position: current?.position ?? null,
      levels: this.song ? this.song.tracks.map((_, t) => levels[t] ?? 0) : [],
      ducks: this.song ? this.song.tracks.map((_, t) => ducks[t] ?? 1) : [],
      underruns: this.sink.underruns(),
      ...output,
    };
  }

  /** Notes the limited block's peaks and the limiter's gain, and keeps it for the scope. */
  private watchOutput(): void {
    let left = this.peakLeft;
    let right = this.peakRight;
    let at = this.scopeAt;
    for (let f = 0; f < BLOCK_FRAMES; f++) {
      const l = this.block[f * 2]!;
      const r = this.block[f * 2 + 1]!;
      left = Math.max(left, Math.abs(l));
      right = Math.max(right, Math.abs(r));
      this.scopeRing[at] = (l + r) / 2;
      at = (at + 1) % SCOPE_FRAMES;
    }
    this.scopeAt = at;
    this.peakLeft = left;
    this.peakRight = right;
    // The gain at the end of the block; it recovers less than 2% in a block.
    this.limiterGain = Math.min(this.limiterGain, this.limiter.gain);
  }

  /**
   * The scope ring, oldest first, cut down to SCOPE_POINTS points. Each point
   * is the sample furthest from zero in its stretch, so short peaks survive.
   */
  private scopePicture(): number[] {
    const per = SCOPE_FRAMES / SCOPE_POINTS;
    const out = new Array<number>(SCOPE_POINTS);
    for (let p = 0; p < SCOPE_POINTS; p++) {
      let v = 0;
      for (let k = 0; k < per; k++) {
        const s = this.scopeRing[(this.scopeAt + p * per + k) % SCOPE_FRAMES]!;
        if (Math.abs(s) > Math.abs(v)) v = s;
      }
      out[p] = v;
    }
    return out;
  }

  private start(from: SongPosition): void {
    if (!this.song) return;
    this.cursor = from;
    this.engine = new Engine(this.song, {
      sampleRate: this.sampleRate,
      loop: this.loop,
      start: from,
      patternLoop: this.patternLoop,
      // Limited in pump(), after the previews are mixed in.
      limit: false,
      plugins: this.plugins,
    });
  }

  private startPreview(inst: Instrument | null, note: number, slot = -1): void {
    this.preview = null;
    this.previewKit.stop();
    if (inst?.kind === 'kit') {
      const kit = findKit(inst.kit.id, inst.kit.version);
      const rendered = renderedKit(inst.kit, this.sampleRate);
      if (kit && rendered) this.previewKit.trigger(inst, kit, rendered, note, MAX_VOLUME);
      return;
    }
    this.previewInst = inst;
    const voice = this.song && createVoice(inst, this.sampleRate, this.song.samples, this.plugins, { track: -1, slot });
    voice?.noteOn(note);
    this.preview = voice ? { voice, gateFrames: Math.round(PREVIEW_SECONDS * this.sampleRate), released: false } : null;
  }

  private mixPreview(): void {
    if (this.previewKit.active) {
      this.previewBlock.fill(0);
      this.previewStereo.fill(0);
      this.previewKit.render(this.previewStereo, 0, BLOCK_FRAMES, MASTER_GAIN, 0);
      for (let i = 0; i < BLOCK_FRAMES * 2; i++) this.block[i] = this.block[i]! + this.previewStereo[i]!;
    }
    const preview = this.preview;
    const inst = this.previewInst;
    const tails = inst?.kind !== 'kit' && hasTails(inst) ? inst : null;
    this.previewSends.begin(BLOCK_FRAMES);
    this.previewStereo.fill(0);
    if (preview) {
      // Release the note part-way through the block when its time is up, once.
      const voice = preview.voice;
      const stereo = voice.renderStereo !== undefined;
      const render = (offset: number, frames: number) =>
        stereo ? voice.renderStereo!(this.previewBlock, this.previewRight, offset, frames) : voice.render(this.previewBlock, offset, frames);
      const held = Math.min(BLOCK_FRAMES, preview.gateFrames);
      if (held > 0) render(0, held);
      if (held < BLOCK_FRAMES) {
        if (!preview.released) voice.noteOff();
        preview.released = true;
        render(held, BLOCK_FRAMES - held);
      }
      preview.gateFrames -= held;
      const [left, right] = stereo ? balanceGains(0) : panGains(0);
      // A mono voice's one channel stands for both.
      const rightIn = stereo ? this.previewRight : this.previewBlock;
      const bus = tails && this.previewSends.bus(0);
      for (let i = 0; i < BLOCK_FRAMES; i++) {
        const v = this.previewBlock[i] ?? 0;
        const w = rightIn[i] ?? 0;
        if (bus) {
          bus.left[i] = bus.left[i]! + v * left;
          bus.right[i] = bus.right[i]! + w * right;
        } else {
          this.previewStereo[i * 2] = this.previewStereo[i * 2]! + v * left;
          this.previewStereo[i * 2 + 1] = this.previewStereo[i * 2 + 1]! + w * right;
        }
      }
      if (!preview.voice.active) this.preview = null;
    }
    const song = this.song;
    this.previewSends.finish(this.previewStereo, 0, () => tails, (rows) =>
      delayFrames(rows, song?.bpm ?? 125, song?.rowsPerBeat ?? 4, this.sampleRate),
    );
    for (let i = 0; i < BLOCK_FRAMES * 2; i++) this.block[i] = this.block[i]! + this.previewStereo[i]! * MASTER_GAIN;
  }

  private mergeLevels(levels: number[]): void {
    levels.forEach((v, t) => (this.levels[t] = Math.max(this.levels[t] ?? 0, v)));
  }
}
