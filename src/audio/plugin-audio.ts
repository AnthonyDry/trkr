// Plugin instruments' sound: loads each plugin's audio module and gives
// the engine voices from it (PluginVoices). The worker uses it for
// playback and the main thread for exports, so both sound the same.
//
// A plugin runs inside the audio thread, so a plugin that throws must not
// stop the block: its voices go silent for the rest of the session, and
// the user gets one warning.

import { MAX_VOLUME, type PluginInstrument, type Song } from '../core/song';
import type { PluginVoices, Voice, VoiceContext } from '../engine/voices';
import type { PluginAudio, PluginVoice } from '../plugins/api';

/** A plugin's audio module: the package it belongs to and a file URL to import. */
export interface PluginAudioEntry {
  plugin: string;
  url: string;
}

/** Imports a module by URL. Tests pass their own. */
export type ImportModule = (url: string) => Promise<unknown>;

const importModule: ImportModule = (url) => import(url);

export class PluginAudioHost implements PluginVoices {
  private readonly modules = new Map<string, PluginAudio>();
  private readonly failed = new Set<string>();
  private readonly live = new Map<string, AbortController>();
  private inWorker = false;

  constructor(private readonly onWarning: (message: string) => void = () => {}) {}

  /** The plugins whose audio is loaded and still working. */
  get plugins(): string[] {
    return [...this.modules.keys()].filter((p) => !this.failed.has(p));
  }

  add(plugin: string, audio: PluginAudio): void {
    this.modules.set(plugin, audio);
  }

  has(plugin: string): boolean {
    return this.modules.has(plugin) && !this.failed.has(plugin);
  }

  /** Prepare only modules used by this song, without passing them the song itself. */
  prepareLive(song: Song, sampleRate: number): Promise<void> | undefined {
    this.closeLive();
    this.inWorker = true;
    const pending: Promise<void>[] = [];
    for (const [plugin, audio] of this.modules) {
      if (!audio.prepareLive || this.failed.has(plugin)) continue;
      const uses = (slot: number) => {
        const inst = song.instruments[slot];
        return inst?.kind === 'plugin' && inst.plugin === plugin;
      };
      if (!song.instruments.some((_, slot) => uses(slot))) continue;
      const tracks = new Set<number>();
      const sources = new Map<number, { slot: number; id: string; state?: string }>();
      for (const pattern of song.patterns) {
        for (const row of pattern.rows) {
          row.forEach((cell, track) => {
            if (cell.inst === null || !uses(cell.inst)) return;
            tracks.add(track);
            const inst = song.instruments[cell.inst];
            if (inst?.kind === 'plugin' && typeof inst.params.id === 'string' && !sources.has(track)) {
              sources.set(track, { slot: cell.inst, id: inst.params.id, state: inst.state });
            }
          });
        }
      }
      const setup = this.beginLive(plugin, audio, sampleRate, [...tracks], sources);
      if (setup) pending.push(setup);
    }
    if (pending.length) return Promise.all(pending).then(() => {});
  }

  private beginLive(plugin: string, audio: PluginAudio, sampleRate: number, tracks: number[], ids = new Map<number, { slot: number; id: string; state?: string }>()): Promise<void> | undefined {
    const session = new AbortController();
    this.live.set(plugin, session);
    const warn = (message: string) => {
      if (!session.signal.aborted) this.onWarning(`${plugin}: ${message}`);
    };
    try {
      const sources = Array.from(ids, ([track, source]) => ({ track, ...source }));
      const setup = audio.prepareLive?.({ sampleRate, tracks, sources, warn });
      if (!setup) return;
      // Don't let a stalled plugin hold up the rest of the song forever.
      return new Promise<void>((resolve) => {
        const timer = setTimeout(() => failed(new Error('live setup timed out')), 5000);
        const finish = () => {
          clearTimeout(timer);
          resolve();
        };
        const failed = (err: unknown) => {
          if (!session.signal.aborted) this.fail(plugin, err);
          finish();
        };
        session.signal.addEventListener('abort', finish, { once: true });
        void setup.then(finish, failed);
      });
    } catch (err) {
      this.fail(plugin, err);
    }
  }

  closeLive(): void {
    this.inWorker = false;
    for (const [plugin, session] of this.live) {
      session.abort();
      try {
        this.modules.get(plugin)?.closeLive?.();
      } catch (err) {
        this.fail(plugin, err);
      }
    }
    this.live.clear();
  }

  createVoice(inst: PluginInstrument, ctx: VoiceContext): Voice | null {
    const audio = this.modules.get(inst.plugin);
    if (!audio || this.failed.has(inst.plugin)) return null;
    try {
      // An edit can introduce a plugin that wasn't present at load time.
      if (this.inWorker && audio.prepareLive && !this.live.has(inst.plugin)) {
        void this.beginLive(inst.plugin, audio, ctx.sampleRate, ctx.track < 0 ? [] : [ctx.track]);
        if (this.failed.has(inst.plugin)) return null;
      }
      // A copy, so a plugin can't change the song through what it is given.
      const voice = audio.createVoice({ instrument: inst.instrument, params: { ...inst.params }, state: inst.state }, { ...ctx });
      return voice ? new PluginVoiceAdapter(voice, inst.plugin, inst.transpose ?? 0, (inst.volume ?? MAX_VOLUME) / MAX_VOLUME, this) : null;
    } catch (err) {
      this.fail(inst.plugin, err);
      return null;
    }
  }

  /** Silences a plugin that threw, and says so once. */
  fail(plugin: string, err: unknown): void {
    if (this.failed.has(plugin)) return;
    this.failed.add(plugin);
    const reason = err instanceof Error ? err.message : String(err);
    this.onWarning(`Plugin ${plugin} stopped: ${reason}. Its instruments are silent until trkr restarts.`);
  }

  isFailed(plugin: string): boolean {
    return this.failed.has(plugin);
  }
}

/** A plugin's voice as the engine's stereo Voice: transpose added, errors caught. */
class PluginVoiceAdapter implements Voice {
  constructor(
    private readonly voice: PluginVoice,
    private readonly plugin: string,
    private readonly transpose: number,
    private readonly gain: number,
    private readonly host: PluginAudioHost,
  ) {}

  get active(): boolean {
    if (this.host.isFailed(this.plugin)) return false;
    try {
      return this.voice.active;
    } catch (err) {
      this.host.fail(this.plugin, err);
      return false;
    }
  }

  get bend(): number {
    return this.voice.bend;
  }

  set bend(semitones: number) {
    this.guard(() => (this.voice.bend = semitones));
  }

  noteOn(note: number, from?: number): void {
    this.guard(() => this.voice.noteOn(note + this.transpose, from === undefined ? undefined : from + this.transpose));
  }

  noteOff(): void {
    this.guard(() => this.voice.noteOff());
  }

  /** Never called for a stereo voice; silence, to be safe. */
  render(out: Float32Array, offset: number, frames: number): void {
    out.fill(0, offset, offset + frames);
  }

  renderStereo(left: Float32Array, right: Float32Array, offset: number, frames: number): void {
    const l = left.subarray(offset, offset + frames);
    const r = right.subarray(offset, offset + frames);
    l.fill(0);
    r.fill(0);
    if (this.host.isFailed(this.plugin)) return;
    if (!this.guard(() => this.voice.render(l, r, frames))) {
      l.fill(0);
      r.fill(0);
    } else if (this.gain !== 1) {
      for (let i = 0; i < frames; i++) {
        l[i] = l[i]! * this.gain;
        r[i] = r[i]! * this.gain;
      }
    }
  }

  /** Runs a call into the plugin; returns false (and silences the plugin) if it threw. */
  private guard(call: () => void): boolean {
    if (this.host.isFailed(this.plugin)) return false;
    try {
      call();
      return true;
    } catch (err) {
      this.host.fail(this.plugin, err);
      return false;
    }
  }
}

/** Imports each plugin's audio module. One that fails to load is skipped with a warning. */
export async function loadPluginAudio(
  entries: readonly PluginAudioEntry[],
  onWarning: (message: string) => void = () => {},
  load: ImportModule = importModule,
): Promise<PluginAudioHost> {
  const host = new PluginAudioHost(onWarning);
  for (const { plugin, url } of entries) {
    try {
      const mod = (await load(url)) as Partial<PluginAudio> & { default?: Partial<PluginAudio> };
      const audio = typeof mod.default?.createVoice === 'function' ? mod.default : mod;
      if (typeof audio.createVoice !== 'function') throw new Error('its audio module has no createVoice()');
      host.add(plugin, audio as PluginAudio);
    } catch (err) {
      onWarning(`Plugin ${plugin} has no sound: ${(err as Error).message}`);
    }
  }
  return host;
}
