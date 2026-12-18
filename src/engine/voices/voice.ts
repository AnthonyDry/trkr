export interface Voice {
  /** False once the envelope has finished; the voice can then be dropped. */
  readonly active: boolean;
  /** Semitones added to the note, for slides, vibrato and arpeggio; set between renders. */
  bend: number;
  noteOn(note: number): void;
  noteOff(): void;
  /** Writes `frames` mono samples into `out`, starting at `offset`. */
  render(out: Float32Array, offset: number, frames: number): void;
}
