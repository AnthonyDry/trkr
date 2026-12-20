// Every change the UI makes to a song is a command: the edits that make the
// change and the edits that undo it. The UI applies the edits to its own song
// and sends the same edits to the audio worker.

import { applyEdit, type SongEdit, type SongInfo } from './edits';
import {
  createEmptyCell,
  createEmptyPattern,
  MAX_PATTERN_LENGTH,
  type Cell,
  type Instrument,
  type Pattern,
  type Sample,
  type Song,
  type TrackSettings,
} from './song';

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

export function setSongInfo(song: Song, info: Partial<SongInfo>): Command {
  const old: Partial<SongInfo> = {};
  for (const key of Object.keys(info) as (keyof SongInfo)[]) (old as Record<string, unknown>)[key] = song[key];
  return { edits: [{ kind: 'setSongInfo', info: { ...info } }], inverse: [{ kind: 'setSongInfo', info: old }], undoable: true };
}

export function setOrder(song: Song, order: number[], loop: [number, number] | null): Command {
  return {
    edits: [{ kind: 'setOrder', order: [...order], loop }],
    inverse: [{ kind: 'setOrder', order: [...song.order], loop: song.loop }],
    undoable: true,
  };
}

/**
 * Points order entry `at` at `pattern`, first adding empty patterns up to it
 * if it doesn't exist yet. Undo removes the added patterns again.
 */
export function setOrderPattern(song: Song, at: number, pattern: number): Command {
  const order = [...song.order];
  order[at] = pattern;
  const edits: SongEdit[] = [];
  const inverse: SongEdit[] = [];
  const length = song.patterns[song.order[at] ?? 0]?.length;
  for (let index = song.patterns.length; index <= pattern; index++) {
    edits.push({ kind: 'setPattern', index, pattern: createEmptyPattern(length) });
    inverse.push({ kind: 'setPattern', index, pattern: null });
  }
  edits.push({ kind: 'setOrder', order, loop: song.loop });
  // Undo applies the inverse edits last to first, so each sits beside the edit it undoes.
  inverse.push({ kind: 'setOrder', order: [...song.order], loop: song.loop });
  return { edits, inverse, undoable: true };
}

/** Adds `pattern` after the last one and sets the order list and loop in one step; undo takes both back. */
export function addPattern(song: Song, pattern: Pattern, order: number[], loop: [number, number] | null): Command {
  const index = song.patterns.length;
  return {
    edits: [
      { kind: 'setPattern', index, pattern: structuredClone(pattern) },
      { kind: 'setOrder', order: [...order], loop },
    ],
    // Undo applies these last to first: the order first, then the pattern goes.
    inverse: [
      { kind: 'setPattern', index, pattern: null },
      { kind: 'setOrder', order: [...song.order], loop: song.loop },
    ],
    undoable: true,
  };
}

/** Renames a pattern or changes its length. Shortening drops the rows past the end; undo brings them back. */
export function setPatternInfo(song: Song, index: number, info: { name?: string; length?: number }): Command {
  const old = song.patterns[index];
  if (!old) return { edits: [], inverse: [], undoable: false };
  const next: Pattern = structuredClone(old);
  if (info.name !== undefined) next.name = info.name;
  if (info.length !== undefined) {
    next.length = Math.max(1, Math.min(MAX_PATTERN_LENGTH, info.length));
    const blank = createEmptyPattern(next.length);
    while (next.rows.length < next.length) next.rows.push(blank.rows[next.rows.length]!);
    next.rows.length = next.length;
  }
  return {
    edits: [{ kind: 'setPattern', index, pattern: next }],
    inverse: [{ kind: 'setPattern', index, pattern: structuredClone(old) }],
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

/** Writes several cells of one pattern as one undo step. */
export function setCells(song: Song, pattern: number, cells: { row: number; track: number; cell: Cell }[], mergeKey?: string): Command {
  const rows = song.patterns[pattern]?.rows ?? [];
  return {
    edits: cells.map(({ row, track, cell }) => ({ kind: 'setCell', pattern, row, track, cell: { ...cell } })),
    inverse: cells.map(({ row, track }) => ({ kind: 'setCell', pattern, row, track, cell: { ...(rows[row]?.[track] ?? createEmptyCell()) } })),
    undoable: true,
    mergeKey,
  };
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

/** The track settings that are part of the mix. */
export type TrackMix = Pick<TrackSettings, 'volume' | 'pan' | 'duckFrom' | 'duckDepth' | 'duckRelease'>;

/**
 * A track's volume, pan or ducking. Unlike mute and solo, these are part of
 * the mix: undoable, and saved with the song. `mergeKey` makes a run of
 * steps on one setting undo as one. `duckFrom: undefined` turns ducking off.
 */
export function setTrackMix(song: Song, track: number, settings: Partial<TrackMix>, mergeKey?: string): Command {
  return { ...setTrack(song, track, settings), undoable: true, mergeKey };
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

  /** Forgets everything, for a newly opened song. */
  clear(): void {
    this.done = [];
    this.undone = [];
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
