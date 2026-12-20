export interface Voice {
  /** False once the envelope has finished; the voice can then be dropped. */
  readonly active: boolean;
  /** Semitones added to the note, for slides, vibrato and arpeggio; set between renders. */
  bend: number;
  /**
   * Starts `note`. `from` is the note the track was playing, for a voice
   * that glides from it (the analog instrument); others ignore it.
   */
  noteOn(note: number, from?: number): void;
  noteOff(): void;
  /** Writes `frames` mono samples into `out`, starting at `offset`. */
  render(out: Float32Array, offset: number, frames: number): void;
}
