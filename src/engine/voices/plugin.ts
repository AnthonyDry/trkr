// Voices for plugin instruments come from outside the engine: the audio
// layer loads each plugin's audio module and hands the engine this
// interface, so the engine itself still does no I/O.

import type { PluginInstrument } from '../../core/song';
import type { Voice } from './voice';

/** Where a voice plays, so a plugin can keep one instance per track and instrument. */
export interface VoiceContext {
  sampleRate: number;
  /** The track, 0–5, or -1 for a preview from the Instr screen. */
  track: number;
  /** The instrument slot. */
  slot: number;
}

export interface PluginVoices {
  /** A voice for one note, or null when the plugin isn't loaded (the note is silent). */
  createVoice(inst: PluginInstrument, ctx: VoiceContext): Voice | null;
}
