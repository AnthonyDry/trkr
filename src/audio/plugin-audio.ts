// Plugin instruments' sound: loads each plugin's audio module and gives
// the engine voices from it (PluginVoices). The worker uses it for
// playback and the main thread for exports, so both sound the same.
//
// A plugin runs inside the audio thread, so a plugin that throws must not
// stop the block: its voices go silent for the rest of the session, and
// the user gets one warning.

import type { PluginInstrument } from '../core/song';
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

  createVoice(inst: PluginInstrument, ctx: VoiceContext): Voice | null {
    const audio = this.modules.get(inst.plugin);
    if (!audio || this.failed.has(inst.plugin)) return null;
    try {
      // A copy, so a plugin can't change the song through what it is given.
      const voice = audio.createVoice({ instrument: inst.instrument, params: { ...inst.params }, state: inst.state }, { ...ctx });
      return voice ? new PluginVoiceAdapter(voice, inst.plugin, inst.transpose ?? 0, this) : null;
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
