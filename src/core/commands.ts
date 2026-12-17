// Every change the UI makes to a song is a command: the edits that make the
// change and the edits that undo it. The UI applies the edits to its own song
// and sends the same edits to the audio worker.

import { applyEdit, type SongEdit } from './edits';
import { createEmptyCell, type Cell, type Song, type TrackSettings } from './song';

export interface Command {
  edits: SongEdit[];
  inverse: SongEdit[];
  /** False for changes such as mute and solo, which are not content edits. */
  undoable: boolean;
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
      this.done.push(command);
      this.undone = [];
    }
    return command.edits;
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
