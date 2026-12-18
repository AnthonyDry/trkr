// Every change the UI makes to a song is a command: the edits that make the
// change and the edits that undo it. The UI applies the edits to its own song
// and sends the same edits to the audio worker.

import { applyEdit, type SongEdit } from './edits';
import { createEmptyCell, type Cell, type Instrument, type Sample, type Song, type TrackSettings } from './song';

export interface Command {
  edits: SongEdit[];
  inverse: SongEdit[];
  /** False for changes such as mute and solo, which are not content edits. */
  undoable: boolean;
  /**
   * Commands with the same key in a row become one undo step, so holding an
   * arrow key on a slider undoes in one go. Only for commands whose edits
   * replace the whole target, so the newest edits stand for all of them.
   */
  mergeKey?: string;
}

export function setInstrument(song: Song, slot: number, instrument: Instrument | null, mergeKey?: string): Command {
  const old = song.instruments[slot] ?? null;
  return {
    edits: [{ kind: 'setInstrument', slot, instrument: structuredClone(instrument) }],
    inverse: [{ kind: 'setInstrument', slot, instrument: structuredClone(old) }],
    undoable: true,
    mergeKey,
  };
}

/**
 * Adds a sample and points the instrument in `slot` at it. Undo points the
 * instrument back; the sample itself stays in the song, unused.
 */
export function loadSample(song: Song, slot: number, sample: Sample, instrument: Instrument): Command {
  const index = song.samples.length;
  return {
    edits: [
      { kind: 'addSample', index, sample },
      { kind: 'setInstrument', slot, instrument: structuredClone({ ...instrument, sample: index }) as Instrument },
    ],
    inverse: [{ kind: 'setInstrument', slot, instrument: structuredClone(song.instruments[slot] ?? null) }],
    undoable: true,
  };
}

export function setCell(song: Song, pattern: number, row: number, track: number, cell: Cell): Command {
  const old = song.patterns[pattern]?.rows[row]?.[track] ?? createEmptyCell();
  return {
    edits: [{ kind: 'setCell', pattern, row, track, cell: { ...cell } }],
    inverse: [{ kind: 'setCell', pattern, row, track, cell: { ...old } }],
    undoable: true,
  };
}

/** Removes one track's cell at `row` and pulls the cells below it up one row. */
export function pullUp(song: Song, pattern: number, row: number, track: number): Command {
  const rows = song.patterns[pattern]?.rows ?? [];
  const edits: SongEdit[] = [];
  const inverse: SongEdit[] = [];
  for (let r = row; r < rows.length; r++) {
    const old = rows[r]?.[track] ?? createEmptyCell();
    const next = rows[r + 1]?.[track] ?? createEmptyCell();
    edits.push({ kind: 'setCell', pattern, row: r, track, cell: { ...next } });
    inverse.push({ kind: 'setCell', pattern, row: r, track, cell: { ...old } });
  }
  return { edits, inverse, undoable: true };
}

export function setTrack(song: Song, track: number, settings: Partial<TrackSettings>): Command {
  const current = song.tracks[track];
  const old: Partial<TrackSettings> = {};
  for (const key of Object.keys(settings) as (keyof TrackSettings)[]) {
    if (current) (old as Record<string, unknown>)[key] = current[key];
  }
  return {
    edits: [{ kind: 'setTrack', track, settings: { ...settings } }],
    inverse: [{ kind: 'setTrack', track, settings: old }],
    undoable: false,
  };
}

export class History {
  private done: Command[] = [];
  private undone: Command[] = [];

  /** Applies the command and returns the edits to pass on to the audio worker. */
  execute(song: Song, command: Command): SongEdit[] {
    command.edits.forEach((e) => applyEdit(song, e));
    if (command.undoable) {
      const last = this.done.at(-1);
      if (command.mergeKey !== undefined && last?.mergeKey === command.mergeKey && this.undone.length === 0) {
        this.done[this.done.length - 1] = { ...command, inverse: last.inverse };
      } else {
        this.done.push(command);
      }
      this.undone = [];
    }
    return command.edits;
  }

  /** Ends any run of merging commands, so the next one is its own undo step. */
  seal(): void {
    const last = this.done.at(-1);
    if (last) last.mergeKey = undefined;
  }

  undo(song: Song): SongEdit[] | null {
    const command = this.done.pop();
    if (!command) return null;
    const edits = [...command.inverse].reverse();
    edits.forEach((e) => applyEdit(song, e));
    this.undone.push(command);
    return edits;
  }

  redo(song: Song): SongEdit[] | null {
    const command = this.undone.pop();
    if (!command) return null;
    command.edits.forEach((e) => applyEdit(song, e));
    this.done.push(command);
    return command.edits;
  }

  get canUndo(): boolean {
    return this.done.length > 0;
  }

  get canRedo(): boolean {
    return this.undone.length > 0;
  }
}
