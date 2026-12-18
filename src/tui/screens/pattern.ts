// The pattern screen: the track grid with its cursor, note and hex entry,
// selection, and the playhead, plus the info line and sidebar around it.
// Terminals too narrow for every track show at least 4 and scroll sideways
// to keep the cursor's track in view.
// Layout and colours follow the Editing and Playing mockups.

import { setCell, setCells, setTrack, type Command } from '../../core/commands';
import { noteName } from '../../core/notes';
import { createEmptyCell, MAX_VOLUME, NOTE_OFF, TRACK_COUNT, type Cell, type Pattern, type Song } from '../../core/song';
import { EFFECT_NAMES } from '../../engine/effects';
import type { SongPosition } from '../../engine/sequencer';
import type { EngineStatus } from '../../audio/protocol';
import { hexDigit, instrumentKey, isNoteOffKey, octaveKey, pianoOffset } from '../keymap';
import type { Key } from '../input';
import { Painter, type Segment } from '../painter';
import type { CellBuffer } from '../screen';
import { instrumentColour, theme as T } from '../theme';

export const FIELDS = ['note', 'inst', 'vol', 'fx'] as const;
export type Field = (typeof FIELDS)[number];

const ROW_NUMBERS = 4;
const TRACK_WIDTH = 16;
const SIDEBAR_WIDTH = 22;
/** The fewest tracks the grid shows; trkr needs room for these. */
export const MIN_VISIBLE_TRACKS = 4;

/** Columns used by a grid of `tracks` tracks: 4 for row numbers, 16 per track, 1 for the last border. */
export function panelWidth(tracks: number): number {
  return ROW_NUMBERS + tracks * TRACK_WIDTH + 1;
}

export const MIN_PANEL_WIDTH = panelWidth(MIN_VISIBLE_TRACKS);

/**
 * How many tracks the grid shows at this width, and whether the sidebar
 * fits beside them: every track with the sidebar, else every track without
 * it, else at least 4 with the sidebar, else as many as fit.
 */
export function gridLayout(width: number): { tracks: number; sidebar: boolean } {
  const fit = (w: number) => clamp(Math.floor((w - ROW_NUMBERS - 1) / TRACK_WIDTH), 1, TRACK_COUNT);
  const beside = fit(width - 1 - SIDEBAR_WIDTH);
  if (beside === TRACK_COUNT) return { tracks: TRACK_COUNT, sidebar: true };
  if (fit(width) === TRACK_COUNT) return { tracks: TRACK_COUNT, sidebar: false };
  if (beside >= MIN_VISIBLE_TRACKS) return { tracks: beside, sidebar: true };
  return { tracks: fit(width), sidebar: false };
}
const SCOPE_WIDTH = 21;
const PAGE_ROWS = 16;
const MAX_OCTAVE = 8;
const MAX_STEP = 16;

export type PatternAction =
  | { type: 'command'; command: Command }
  | { type: 'play'; from: SongPosition; patternLoop: boolean }
  | { type: 'message'; text: string; error?: boolean };

/** Copied cells, rows[row][track]; kept across patterns. */
export type Block = Cell[][];

/** What the pattern screen needs to know about the rest of the app to draw itself. */
export interface PatternView {
  playing: boolean;
  follow: boolean;
  status: EngineStatus | null;
  scope: number[];
}

export class PatternScreen {
  order = 0;
  row = 0;
  track = 0;
  field: Field = 'note';
  octave = 4;
  step = 1;
  instrument = 1;
  clipboard: Block | null = null;
  /** The other corner of the selection; the cursor is the first. */
  anchor: { row: number; track: number } | null = null;
  /** Which of the effect field's three characters the next key types. */
  fxPosition = 0;
  /** The leftmost track shown when not all of them fit. */
  firstTrack = 0;

  constructor(private readonly song: Song) {}

  /** Keeps the cursor inside the song after the order list or a pattern's length changed. */
  clampCursor(): void {
    this.order = clamp(this.order, 0, Math.max(0, this.song.order.length - 1));
    this.row = clamp(this.row, 0, this.pattern.length - 1);
  }

  get patternIndex(): number {
    return this.song.order[this.order] ?? 0;
  }

  get pattern(): Pattern {
    return this.song.patterns[this.patternIndex] ?? this.song.patterns[0]!;
  }

  get selection(): { rows: [number, number]; tracks: [number, number] } | null {
    if (!this.anchor) return null;
    return {
      rows: [Math.min(this.anchor.row, this.row), Math.max(this.anchor.row, this.row)],
      tracks: [Math.min(this.anchor.track, this.track), Math.max(this.anchor.track, this.track)],
    };
  }

  /** Handles a key, or returns false so the app can. */
  handleKey(key: Key, act: (action: PatternAction) => void): boolean {
    const typed = key.text !== undefined && !key.ctrl && !key.alt;
    if (!(typed && this.field === 'fx')) this.fxPosition = 0;
    const len = this.pattern.length;
    if (key.shift && ['up', 'down', 'left', 'right'].includes(key.name) && !key.ctrl && !key.alt) {
      this.anchor ??= { row: this.row, track: this.track };
      if (key.name === 'up') this.row = Math.max(0, this.row - 1);
      if (key.name === 'down') this.row = Math.min(len - 1, this.row + 1);
      if (key.name === 'left') this.track = Math.max(0, this.track - 1);
      if (key.name === 'right') this.track = Math.min(TRACK_COUNT - 1, this.track + 1);
      return true;
    }
    if (key.name === 'tab' && !key.ctrl && !key.alt) {
      // Track to track, wrapping, as in FastTracker 2.
      this.track = (this.track + (key.shift ? TRACK_COUNT - 1 : 1)) % TRACK_COUNT;
      this.field = 'note';
      this.anchor = null;
      return true;
    }
    // Alt+←→ goes to the previous or next pattern in the song. macOS
    // Terminal sends Option+←→ as Alt+B and Alt+F (word left and right).
    if (key.alt && !key.ctrl && ['left', 'right', 'b', 'f'].includes(key.name)) {
      this.switchPattern(key.name === 'right' || key.name === 'f' ? 1 : -1, act);
      return true;
    }
    if (key.alt && !key.ctrl && (key.name === 'up' || key.name === 'down')) {
      this.transpose(key.name === 'up' ? 1 : -1, act);
      return true;
    }
    if (key.ctrl && !key.alt && (key.name === 'c' || key.name === 'x' || key.name === 'v')) {
      if (key.name === 'v') this.paste(act);
      else this.copy(key.name === 'x', act);
      return true;
    }
    if (key.ctrl && (key.name === 'up' || key.name === 'down')) {
      this.step = clamp(this.step + (key.name === 'up' ? 1 : -1), 0, MAX_STEP);
      return true;
    }

    const moves: Record<string, () => void> = {
      up: () => (this.row = (this.row - 1 + len) % len),
      down: () => (this.row = (this.row + 1) % len),
      left: () => this.moveField(-1),
      right: () => this.moveField(1),
      pageup: () => (this.row = Math.max(0, this.row - PAGE_ROWS)),
      pagedown: () => (this.row = Math.min(len - 1, this.row + PAGE_ROWS)),
      home: () => (this.row = 0),
      end: () => (this.row = len - 1),
    };
    const move = !key.ctrl && !key.alt ? moves[key.name] : undefined;
    if (move) {
      this.anchor = null;
      move();
      return true;
    }

    if (key.name === 'enter' && !key.ctrl && !key.alt) {
      act({ type: 'play', from: { order: this.order, row: this.row }, patternLoop: true });
      return true;
    }
    if (key.name === 'f9' || key.name === 'f10') {
      const settings = this.song.tracks[this.track]!;
      const change = key.name === 'f9' ? { mute: !settings.mute } : { solo: !settings.solo };
      act({ type: 'command', command: setTrack(this.song, this.track, change) });
      return true;
    }
    if (key.name === 'delete' || key.name === 'backspace') {
      // Both keys clear without moving anything: just the column in the
      // instrument, volume and effect columns, the whole cell on the note.
      this.write(act, this.field === 'note' ? createEmptyCell() : { ...this.cell, [this.field]: null });
      return true;
    }
    if (key.ctrl || key.alt || key.text === undefined) return false;

    const ch = key.text;
    // In the note column piano keys come first: on AZERTY, - is one.
    if (this.field === 'note' && this.typeNote(ch, act)) return true;
    const octave = octaveKey(ch);
    if (octave) return ((this.octave = clamp(this.octave + octave, 0, MAX_OCTAVE)), true);
    const instrument = instrumentKey(ch);
    if (instrument) {
      this.cycleInstrument(instrument, act);
      return true;
    }
    return this.field === 'note' ? false : this.typeHex(ch, act);
  }

  /** Moves to the order entry before or after this one, keeping the row where it fits. */
  private switchPattern(dir: 1 | -1, act: (action: PatternAction) => void): void {
    const next = this.order + dir;
    if (next < 0 || next >= this.song.order.length) {
      act({
        type: 'message',
        text: dir > 0 ? 'This is the last pattern in the song: add one on the Song screen (A repeats, D copies)' : 'This is the first pattern in the song',
      });
      return;
    }
    this.order = next;
    this.anchor = null;
    this.row = Math.min(this.row, this.pattern.length - 1);
    act({ type: 'message', text: `Order entry ${hex2(next)} of ${hex2(this.song.order.length)}: pattern ${hex2(this.patternIndex)}` });
  }

  /** The selection, or the cell under the cursor when nothing is selected. */
  private get block(): { rows: [number, number]; tracks: [number, number] } {
    return this.selection ?? { rows: [this.row, this.row], tracks: [this.track, this.track] };
  }

  private blockCells(): { row: number; track: number; cell: Cell }[] {
    const { rows, tracks } = this.block;
    const cells = [];
    for (let row = rows[0]; row <= rows[1]; row++) {
      for (let track = tracks[0]; track <= tracks[1]; track++) cells.push({ row, track, cell: this.pattern.rows[row]?.[track] ?? createEmptyCell() });
    }
    return cells;
  }

  private copy(cut: boolean, act: (action: PatternAction) => void): void {
    const { rows, tracks } = this.block;
    this.clipboard = [];
    for (let row = rows[0]; row <= rows[1]; row++) {
      this.clipboard.push((this.pattern.rows[row] ?? []).slice(tracks[0], tracks[1] + 1).map((c) => ({ ...c, fx: c.fx && { ...c.fx } })));
    }
    if (cut) act({ type: 'command', command: setCells(this.song, this.patternIndex, this.blockCells().map((c) => ({ ...c, cell: createEmptyCell() }))) });
    act({ type: 'message', text: `${cut ? 'Cut' : 'Copied'} ${describeBlock(rows, tracks)}` });
  }

  /** Pastes the copied block with its top left corner at the cursor; what doesn't fit is left out. */
  private paste(act: (action: PatternAction) => void): void {
    const block = this.clipboard;
    if (!block) {
      act({ type: 'message', text: 'Nothing copied yet: select with Shift+arrows, then Ctrl+C', error: true });
      return;
    }
    const cells: { row: number; track: number; cell: Cell }[] = [];
    block.forEach((line, r) =>
      line.forEach((cell, t) => {
        const row = this.row + r;
        const track = this.track + t;
        if (row < this.pattern.length && track < TRACK_COUNT) cells.push({ row, track, cell });
      }),
    );
    act({ type: 'command', command: setCells(this.song, this.patternIndex, cells) });
    this.anchor = null;
  }

  /** Moves the notes in the block up or down a semitone; note-offs and empty cells stay. */
  private transpose(dir: 1 | -1, act: (action: PatternAction) => void): void {
    const { rows, tracks } = this.block;
    const cells = this.blockCells()
      .filter(({ cell }) => cell.note !== null && cell.note >= 0 && cell.note + dir >= 0 && cell.note + dir <= 127)
      .map(({ row, track, cell }) => ({ row, track, cell: { ...cell, note: cell.note! + dir } }));
    if (cells.length === 0) return;
    const key = `transpose:${this.patternIndex}:${rows.join('-')}:${tracks.join('-')}`;
    act({ type: 'command', command: setCells(this.song, this.patternIndex, cells, key) });
  }

  private moveField(delta: number): void {
    const index = this.track * FIELDS.length + FIELDS.indexOf(this.field) + delta;
    const clamped = clamp(index, 0, TRACK_COUNT * FIELDS.length - 1);
    this.track = Math.floor(clamped / FIELDS.length);
    this.field = FIELDS[clamped % FIELDS.length]!;
  }

  private get cell(): Cell {
    return this.pattern.rows[this.row]?.[this.track] ?? createEmptyCell();
  }

  private write(act: (action: PatternAction) => void, cell: Cell): void {
    act({ type: 'command', command: setCell(this.song, this.patternIndex, this.row, this.track, cell) });
  }

  private typeNote(ch: string, act: (action: PatternAction) => void): boolean {
    let note: number;
    let inst: number | null;
    if (isNoteOffKey(ch)) {
      note = NOTE_OFF;
      inst = null;
    } else {
      const offset = pianoOffset(ch);
      if (offset === null) return false;
      note = (this.octave + 1) * 12 + offset;
      if (note > 127) return true;
      inst = this.instrument; // typing a note also writes the current instrument
    }
    this.write(act, { ...this.cell, note, inst });
    if (this.step > 0) this.row = (this.row + this.step) % this.pattern.length;
    return true;
  }

  private typeHex(ch: string, act: (action: PatternAction) => void): boolean {
    const cell = this.cell;
    if (this.field === 'fx') {
      // One character at a time, as in FastTracker 2: the command (a letter
      // or digit), then the two hex digits of its value.
      const fx = cell.fx ?? { cmd: '0', arg: 0 };
      const upper = ch.toUpperCase();
      if (this.fxPosition === 0) {
        if (!/^[0-9A-Z]$/.test(upper)) return false;
        this.write(act, { ...cell, fx: { cmd: upper, arg: fx.arg } });
      } else {
        const digit = hexDigit(ch);
        if (digit === null) return false;
        const arg = this.fxPosition === 1 ? (digit << 4) | (fx.arg & 0x0f) : (fx.arg & 0xf0) | digit;
        this.write(act, { ...cell, fx: { cmd: fx.cmd, arg } });
      }
      this.fxPosition = (this.fxPosition + 1) % 3;
      return true;
    }
    const digit = hexDigit(ch);
    if (digit === null) return false;
    if (this.field === 'inst') {
      // The typed instrument is the current one too, so the next note gets it.
      this.instrument = (((cell.inst ?? 0) << 4) | digit) & 0xff;
      this.write(act, { ...cell, inst: this.instrument });
    }
    if (this.field === 'vol') this.write(act, { ...cell, vol: Math.min(MAX_VOLUME, (((cell.vol ?? 0) << 4) | digit) & 0xff) });
    return true;
  }

  /** On a note, changes that row's instrument; elsewhere, the instrument new notes get. */
  /** [ ]: picks the next instrument; on a note it also changes that note's. Either way the next note gets it. */
  private cycleInstrument(delta: number, act: (action: PatternAction) => void): void {
    const cell = this.cell;
    const onNote = cell.note !== null && cell.note !== NOTE_OFF;
    this.instrument = this.nextInstrument(onNote ? cell.inst ?? this.instrument : this.instrument, delta);
    if (onNote) this.write(act, { ...cell, inst: this.instrument });
  }

  /** The next slot with an instrument in it, or simply the next slot if there are none. */
  private nextInstrument(from: number, delta: number): number {
    const slots = this.song.instruments.length;
    for (let i = 1; i <= slots; i++) {
      const slot = (from + delta * i + slots) % slots;
      if (this.song.instruments[slot]) return slot;
    }
    return (from + delta + slots) % slots;
  }

  // --- Drawing ---------------------------------------------------------------

  hints(): [key: string, label: string][] {
    return [['Space', 'play'], ['Tab', 'track'], ['Alt+←→', 'pattern'], ['Ctrl+N', 'screen'], ['?', 'help']];
  }

  /** The chip at the right of the status bar. */
  statusChip(view: PatternView): Segment | null {
    const sel = this.selection;
    if (sel && !(view.playing && view.follow)) {
      const rows = sel.rows[1] - sel.rows[0] + 1;
      const tracks = sel.tracks[1] - sel.tracks[0] + 1;
      return [` ${rows}×${tracks} SELECTED `, T.bright, T.sel, true];
    }
    if (view.follow) return view.playing ? [' ● FOLLOW ', T.bg, T.accent2, true] : [' FOLLOW ', T.label, T.chip, true];
    return null;
  }

  infoLine(p: Painter, fileName: string, dirty: boolean): void {
    const inst = this.song.instruments[this.instrument];
    p.put(' PAT ', T.label).put(hex2(this.patternIndex), T.bright, T.bg, true);
    p.put('   LEN ', T.label).put(hex2(this.pattern.length), T.bright, T.bg, true);
    p.put('   OCT ', T.label).put(String(this.octave), T.bright, T.bg, true);
    p.put('   STEP ', T.label).put(String(this.step), T.bright, T.bg, true);
    p.put('   INST ', T.label).put(` ${hex2(this.instrument)} `, T.bg, instrumentColour(this.instrument), true);
    p.put(` ${inst ? inst.name : '(empty)'}`, inst ? T.text : T.dim);
    p.right(dirty ? [[`${fileName} `, T.label, T.bg], ['● ', T.amber, T.bg]] : [[`${fileName} `, T.label, T.bg]]);
  }

  /** Draws the grid and the sidebar from line `top` down to `bottom` (exclusive). */
  drawPanel(buf: CellBuffer, top: number, bottom: number, view: PatternView): void {
    const song = this.song;
    const pattern = this.pattern;
    const visible = Math.max(1, bottom - top - 4);
    const editing = !(view.playing && view.follow);
    const position = view.playing ? view.status?.position ?? null : null;
    const playRow = position && song.order[position.order] === this.patternIndex ? position.row : null;
    const focus = !editing && playRow !== null ? playRow : this.row;
    const first = clamp(focus - Math.floor(visible / 2), 0, Math.max(0, pattern.length - visible));
    const count = Math.min(visible, pattern.length - first);
    const sel = editing ? this.selection : null;
    const anySolo = song.tracks.some((t) => t.solo);
    const silent = song.tracks.map((t) => t.mute || (anySolo && !t.solo));
    const levels = view.playing ? view.status?.levels ?? [] : [];
    const layout = gridLayout(buf.width);
    // Scroll just enough to show the cursor's track.
    if (this.track < this.firstTrack) this.firstTrack = this.track;
    if (this.track >= this.firstTrack + layout.tracks) this.firstTrack = this.track - layout.tracks + 1;
    this.firstTrack = clamp(this.firstTrack, 0, TRACK_COUNT - layout.tracks);
    const shown = Array.from({ length: layout.tracks }, (_, i) => this.firstTrack + i);
    const width = panelWidth(layout.tracks);

    const lines: Painter[] = [];
    const line = () => {
      const p = new Painter(buf, top + lines.length, T.text, T.bg);
      lines.push(p);
      return p;
    };
    const border = (l: string, m: string, r: string) =>
      line().put('    ').put(l + shown.map(() => '─'.repeat(TRACK_WIDTH - 1)).join(m) + r, T.border);

    border('╭', '┬', '╮');
    // Arrows beside the top border say there are more tracks that way.
    const hiddenRight = this.firstTrack + layout.tracks < TRACK_COUNT;
    if (this.firstTrack > 0) buf.set(1, top, '◂', T.accent, T.bg, true);
    if (hiddenRight && width < buf.width) buf.set(width, top, '▸', T.accent, T.bg, true);
    const header = line().put(' row', T.label);
    for (const t of shown) {
      const settings = song.tracks[t]!;
      // The cursor's track number is in the accent colour, like an active box.
      const number = silent[t] ? T.muted : editing && t === this.track ? T.accent : T.bright;
      header.put('│', T.border).put(' ').put(String(t + 1), number, T.bg, true).put(' ');
      const lit = meterSegments(levels[t] ?? 0);
      for (let k = 0; k < 6; k++) header.put('■', k < lit ? (k < 3 ? T.green : k < 5 ? T.amber : T.red) : T.meterOff);
      header.put(' ');
      if (settings.mute) header.put('M', T.bg, T.red, true);
      else header.put('M', T.dim);
      header.put(' ');
      if (settings.solo) header.put('S', T.bg, T.amber, true);
      else header.put('S', T.dim);
      header.put('  ');
    }
    header.put('│', T.border);
    border('├', '┼', '┤');

    for (let i = 0; i < count; i++) {
      const r = first + i;
      const p = line();
      const beat = Math.max(1, this.song.rowsPerBeat);
      const kind = r % (beat * 4) === 0 ? 'bar' : r % beat === 0 ? 'beat' : 'row';
      const isPlay = r === playRow;
      const isCursorRow = editing && r === this.row;
      const rowBg = isPlay ? T.play : isCursorRow ? T.edit : T[kind];
      if (isPlay) p.put(`▶ ${hex2(r)}`, T.accent2, T.bg, true);
      else p.put(` ${hex2(r)} `, kind === 'bar' ? T.accent : kind === 'beat' ? T.text : T.label, T.bg, kind !== 'row');

      for (const t of shown) {
        const cell = pattern.rows[r]?.[t] ?? createEmptyCell();
        const inSel = sel !== null && r >= sel.rows[0] && r <= sel.rows[1] && t >= sel.tracks[0] && t <= sel.tracks[1];
        const bg = inSel ? (kind === 'row' ? T.sel : T.selBeat) : rowBg;
        const dim = inSel ? T.selDim : T.dim;
        const col = (c: string) => (silent[t] ? T.muted : c);
        const field = (name: Field, text: string, fg: string, bold = false) => {
          if (isCursorRow && t === this.track && name === this.field) p.put(text, T.bg, T.bright, true);
          else p.put(text, fg, bg, bold);
        };

        p.put('│', T.border, rowBg).put(' ', T.text, bg);
        if (cell.note === null) field('note', '---', dim);
        else if (cell.note === NOTE_OFF) field('note', '===', col(T.off), true);
        else field('note', noteName(cell.note), col(isPlay ? T.playNote : T.bright), true);
        p.put(' ', T.text, bg);
        if (cell.inst === null) field('inst', '..', dim);
        else field('inst', hex2(cell.inst), col(instrumentColour(cell.inst)), true);
        p.put(' ', T.text, bg);
        if (cell.vol === null) field('vol', '..', dim);
        else field('vol', hex2(cell.vol), col(T.vol));
        p.put(' ', T.text, bg);
        if (cell.fx === null) field('fx', '...', dim);
        else if (isCursorRow && t === this.track && this.field === 'fx') field('fx', `${cell.fx.cmd}${hex2(cell.fx.arg)}`, T.text);
        else p.put(cell.fx.cmd, col(T.fx), bg, true).put(hex2(cell.fx.arg), col(T.fxArg), bg);
        p.put(' ', T.text, bg);
      }
      p.put('│', T.border, rowBg);
    }
    border('╰', '┴', '╯');

    if (layout.sidebar) this.drawSidebar(buf, width + 1, top, bottom, view, editing, position);
  }

  private drawSidebar(
    buf: CellBuffer,
    x: number,
    top: number,
    bottom: number,
    view: PatternView,
    editing: boolean,
    position: SongPosition | null,
  ): void {
    const song = this.song;
    const lines: Segment[][] = [];
    const add = (...segments: Segment[]) => lines.push(segments);
    const blank = () => lines.push([]);

    // Instruments that exist, windowed around the current one if they don't all fit.
    const slots = song.instruments.flatMap((inst, slot) => (inst ? [slot] : []));
    const room = Math.max(0, bottom - top - 11);
    const at = Math.max(0, slots.indexOf(this.instrument));
    const start = clamp(at - Math.floor(room / 2), 0, Math.max(0, slots.length - room));
    add([' INSTRUMENTS', T.label, T.bg, true]);
    blank();
    for (const slot of slots.slice(start, start + room)) {
      const inst = song.instruments[slot]!;
      const on = slot === this.instrument;
      const bg = on ? T.chip : T.bg;
      add(
        [on ? '▸' : ' ', T.accent, bg, true],
        [hex2(slot), instrumentColour(slot), bg, true],
        [` ${inst.name.slice(0, 8).padEnd(9)}`, on ? T.bright : T.text, bg],
        [inst.kind.padEnd(7), T.label, bg],
      );
    }
    blank();
    add([' OUTPUT', T.label, T.bg, true]);
    if (view.playing) add([` ${scopeText(view.scope)}`, T.accent2, T.bg]);
    else add([` ${'▁'.repeat(SCOPE_WIDTH)}`, T.dim, T.bg]);
    blank();
    blank();

    const muted = song.tracks.flatMap((t, i) => (t.mute ? [String(i + 1)] : []));
    const mutedLine: Segment = [
      muted.length === 0 ? '' : ` track${muted.length > 1 ? 's' : ''} ${muted.join(', ')} muted`,
      T.red,
      T.bg,
    ];
    const sel = editing ? this.selection : null;
    if (sel) {
      const rows = sel.rows[1] - sel.rows[0] + 1;
      const tracks = sel.tracks[1] - sel.tracks[0] + 1;
      add([' SELECTION', T.label, T.bg, true]);
      add([` rows ${hex2(sel.rows[0])}–${hex2(sel.rows[1])}`, T.text, T.bg]);
      add([` tracks ${sel.tracks[0] + 1}–${sel.tracks[1] + 1}`, T.text, T.bg]);
      add([` ${rows} row${rows > 1 ? 's' : ''} × ${tracks} track${tracks > 1 ? 's' : ''}`, T.label, T.bg]);
    } else {
      const where = position ?? { order: this.order, row: this.row };
      add([position ? ' NOW PLAYING' : ' CURSOR', T.label, T.bg, true]);
      add([` ord ${hex2(where.order)} · pat ${hex2(song.order[where.order] ?? 0)}`, T.text, T.bg]);
      add([` row ${hex2(where.row)} · bar ${barBeat(where.row, song.rowsPerBeat)}`, T.text, T.bg]);
      add(mutedLine);
      const fx = editing && this.field === 'fx' ? this.cell.fx : null;
      if (fx) {
        const name = EFFECT_NAMES[fx.cmd];
        add([` ${fx.cmd}${hex2(fx.arg)} `, T.fx, T.bg, true], [name ?? 'not an effect', name ? T.fxArg : T.red, T.bg]);
      }
    }

    lines.slice(0, bottom - top).forEach((segments, i) => {
      const p = new Painter(buf, top + i, T.text, T.bg);
      p.x = x;
      for (const [text, fg, bg, bold] of segments) p.put(text, fg, bg, bold);
    });
  }
}

function describeBlock(rows: [number, number], tracks: [number, number]): string {
  const r = rows[1] - rows[0] + 1;
  const t = tracks[1] - tracks[0] + 1;
  return `${r} row${r > 1 ? 's' : ''} × ${t} track${t > 1 ? 's' : ''}`;
}

export function hex2(n: number): string {
  return n.toString(16).toUpperCase().padStart(2, '0');
}

/** Six meter segments, one per 6 dB from -36 dB to full scale. */
export function meterSegments(level: number): number {
  if (level <= 0) return 0;
  return clamp(Math.ceil((20 * Math.log10(level) + 36) / 6), 0, 6);
}

const BLOCKS = '▁▂▃▄▅▆▇█';

export function scopeText(history: number[]): string {
  const recent = history.slice(-SCOPE_WIDTH);
  const padded = [...new Array<number>(SCOPE_WIDTH - recent.length).fill(0), ...recent];
  return padded.map((v) => (v <= 0 ? ' ' : BLOCKS[clamp(Math.ceil(v * 8), 1, 8) - 1])).join('');
}

function barBeat(row: number, rowsPerBeat: number): string {
  const rowsPerBar = rowsPerBeat * 4;
  return `${Math.floor(row / rowsPerBar) + 1}.${Math.floor((row % rowsPerBar) / rowsPerBeat) + 1}`;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
