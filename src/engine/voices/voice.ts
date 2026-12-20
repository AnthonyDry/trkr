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
  /** Writes `frames` mono samples into `out`, starting at `offset`. Stereo voices leave `out` alone and use renderStereo. */
  render(out: Float32Array, offset: number, frames: number): void;
  /**
   * Only on voices with their own stereo picture (plugin instruments):
   * writes `frames` samples into each channel, starting at `offset`. The
   * engine calls this instead of render(), and track pan works as balance.
   */
  renderStereo?(left: Float32Array, right: Float32Array, offset: number, frames: number): void;
}
