// Edits are plain data, so the UI can apply one to its song and send the
// same object to the audio worker, which applies it to its own copy.

import { createEmptyCell, type Cell, type Instrument, type Sample, type Song, type TrackSettings } from './song';

export type SongEdit =
  | { kind: 'setCell'; pattern: number; row: number; track: number; cell: Cell }
  | { kind: 'setTrack'; track: number; settings: Partial<TrackSettings> }
  | { kind: 'setInstrument'; slot: number; instrument: Instrument | null }
  | { kind: 'setBpm'; bpm: number }
  // Samples are only ever added; `index` must be the next free index.
  | { kind: 'addSample'; index: number; sample: Sample };

export function applyEdit(song: Song, edit: SongEdit): void {
  switch (edit.kind) {
    case 'setCell': {
      const row = song.patterns[edit.pattern]?.rows[edit.row];
      if (row && edit.track >= 0 && edit.track < row.length) row[edit.track] = { ...createEmptyCell(), ...edit.cell };
      break;
    }
    case 'setTrack': {
      const track = song.tracks[edit.track];
      if (track) Object.assign(track, edit.settings);
      break;
    }
    case 'setInstrument':
      if (edit.slot >= 0 && edit.slot < song.instruments.length) song.instruments[edit.slot] = edit.instrument;
      break;
    case 'setBpm':
      song.bpm = edit.bpm;
      break;
    case 'addSample':
      if (edit.index === song.samples.length) song.samples.push(edit.sample);
      break;
  }
}
