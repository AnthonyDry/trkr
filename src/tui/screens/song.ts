// The Song screen: the order list with its loop range on the left; on the
// right the song's and the current pattern's settings, an arrangement view
// (each order entry as a column of activity bars per track, coloured by
// instrument), the OUTPUT box (scope and meters) and the pattern list. Tab
// moves between the order list and the two settings boxes.

import { addPattern, setOrder, setOrderPattern, setPatternInfo, setSongInfo, type Command } from '../../core/commands';
import { createEmptyPattern, MAX_BPM, MAX_PATTERN_LENGTH, MAX_VOLUME, MIN_BPM, type Pattern, type Song } from '../../core/song';
import type { SongPosition } from '../../engine/sequencer';
import { songLengthFrames } from '../../engine/sequencer';
import { boxColours, drawBox, type BoxRow } from '../box';
import type { Key } from '../input';
import { Painter, type Segment } from '../painter';
import type { CellBuffer } from '../screen';
import { OUTPUT_BOX_HEIGHT, outputBoxRows, type OutputView } from '../output-view';
import { instrumentColour, theme as T } from '../theme';
import { hex2 } from './instrument-params';
import type { PatternScreen } from './pattern';

export type SongAction =
  | { type: 'command'; command: Command }
  | { type: 'play'; from: SongPosition }
  | { type: 'message'; text: string; error?: boolean }
  | { type: 'ask'; label: string; text: string; submit: (text: string) => void }
  | { type: 'seal' };

export const MAX_ORDER_LENGTH = 256;
export const MAX_PATTERNS = 256;
const ORDER_WIDTH = 26;
const NAME_LENGTH = 16;
const MAX_ROWS_PER_BEAT = 32;
const BLOCKS = '▁▂▃▄▅▆▇█';
/** Key hints under the order list; short terminals get the first 2 lines only. */
const HINTS: [string, string, string, string][] = [
  ['A', ' add       ', 'Del', ' remove'],
  ['D', ' duplicate ', 'L', ' loop'],
  ['+/−', ' pattern ', 'Tab', ' edit'],
];
const SHORT_HINTS = 2;
/** Entries that must still fit beside the full hints. */
const ENTRIES_BESIDE_HINTS = 12;
/** Lines the SONG and PATTERN boxes take, borders included. */
const SETTINGS_HEIGHT = 7;

export type SongArea = 'order' | 'song' | 'pattern';
const AREAS: SongArea[] = ['order', 'song', 'pattern'];

type FieldId = 'name' | 'bpm' | 'rowsPerBeat' | 'patternName' | 'rows';

interface Field {
  id: FieldId;
  label: string;
  value: () => string;
  /** ←→: a step up or down; Shift makes it bigger. */
  change?: (dir: 1 | -1, big: boolean) => Command | null;
  /** Enter: type a new value. */
  ask: () => void;
}

export class SongScreen {
  /** Which part has the keys: the order list or one of the settings boxes. */
  area: SongArea = 'order';
  /** The settings field with the cursor, per box. */
  focus: Record<'song' | 'pattern', FieldId> = { song: 'bpm', pattern: 'rows' };
  /** The cursor is on the "add" line after the last order entry. */
  onAdd = false;

  constructor(
    private readonly song: Song,
    private readonly pattern: PatternScreen,
  ) {}

  /** The order entry under the cursor; shared with the Pattern screen. */
  get cursor(): number {
    return Math.min(this.pattern.order, this.song.order.length - 1);
  }

  private moveTo(at: number): void {
    this.onAdd = false;
    this.pattern.order = Math.max(0, Math.min(this.song.order.length - 1, at));
    this.pattern.row = 0;
  }

  handleKey(key: Key, act: (action: SongAction) => void): boolean {
    if (key.ctrl || key.alt) return false;
    if (key.name === 'tab') {
      this.area = AREAS[(AREAS.indexOf(this.area) + (key.shift ? AREAS.length - 1 : 1)) % AREAS.length]!;
      act({ type: 'seal' });
      return true;
    }
    if (this.area !== 'order' && this.handleFieldKey(this.area, key, act)) return true;
    if (this.area === 'order' && this.handleOrderKey(key, act)) return true;
    return this.handleLetter(key, act);
  }

  private handleOrderKey(key: Key, act: (action: SongAction) => void): boolean {
    const at = this.cursor;
    const last = this.song.order.length - 1;
    switch (key.name) {
      case 'up':
        if (this.onAdd) this.onAdd = false;
        else this.moveTo(at - 1);
        return true;
      case 'down':
        // Past the last entry is the "add" line.
        if (at === last) this.onAdd = true;
        else this.moveTo(at + 1);
        return true;
      case 'pageup':
      case 'pagedown':
        this.moveTo(at + (key.name === 'pagedown' ? 8 : -8));
        return true;
      case 'home':
      case 'end':
        this.moveTo(key.name === 'end' ? last : 0);
        return true;
      case 'insert':
        this.insert(act);
        return true;
      case 'delete':
      case 'backspace':
        if (!this.onAdd) this.remove(act);
        return true;
      case 'enter':
        if (this.onAdd) this.addNew(act);
        else act({ type: 'play', from: { order: at, row: 0 } });
        return true;
    }
    switch (key.text?.toLowerCase()) {
      case 'a':
        if (this.onAdd) this.addNew(act);
        else this.insert(act);
        return true;
      case 'd':
        this.duplicate(act);
        return true;
      case '+':
      case '=':
        if (!this.onAdd) this.changePattern(1, act);
        return true;
      case '-':
      case '_':
        if (!this.onAdd) this.changePattern(-1, act);
        return true;
      case 'l':
        if (!this.onAdd) this.loop(act);
        return true;
    }
    return false;
  }

  /** The letters that change a setting work from every area. */
  private handleLetter(key: Key, act: (action: SongAction) => void): boolean {
    const id = ({ n: 'patternName', r: 'rows', t: 'bpm', b: 'rowsPerBeat', s: 'name' } as const)[key.text?.toLowerCase() ?? ''];
    if (!id) return false;
    this.fields(act).find((f) => f.id === id)!.ask();
    return true;
  }

  private handleFieldKey(box: 'song' | 'pattern', key: Key, act: (action: SongAction) => void): boolean {
    const fields = this.fields(act).filter((f) => this.boxOf(f.id) === box);
    const at = Math.max(0, fields.findIndex((f) => f.id === this.focus[box]));
    const field = fields[at]!;
    switch (key.name) {
      case 'up':
      case 'down':
        this.focus[box] = fields[Math.max(0, Math.min(fields.length - 1, at + (key.name === 'down' ? 1 : -1)))]!.id;
        act({ type: 'seal' });
        return true;
      case 'left':
      case 'right': {
        const command = field.change?.(key.name === 'right' ? 1 : -1, key.shift);
        if (command) act({ type: 'command', command });
        else if (!field.change) act({ type: 'message', text: `Press Enter to type the ${field.label.toLowerCase()}` });
        return true;
      }
      case 'enter':
        field.ask();
        return true;
    }
    return false;
  }

  private boxOf(id: FieldId): 'song' | 'pattern' {
    return id === 'patternName' || id === 'rows' ? 'pattern' : 'song';
  }

  private fields(act: (action: SongAction) => void): Field[] {
    const song = this.song;
    const index = song.order[this.cursor] ?? 0;
    const pattern = song.patterns[index];
    const length = pattern?.length ?? 0;
    const merged = (key: string, command: Command): Command => ({ ...command, mergeKey: `song:${key}:${index}` });
    return [
      {
        id: 'name',
        label: 'Name',
        value: () => song.name,
        ask: () =>
          act({
            type: 'ask',
            label: 'Song name',
            text: song.name,
            submit: (text) => act({ type: 'command', command: setSongInfo(song, { name: text.trim().slice(0, 32) || 'untitled' }) }),
          }),
      },
      {
        id: 'bpm',
        label: 'BPM',
        value: () => String(song.bpm),
        change: (dir, big) => {
          const bpm = clamp(song.bpm + dir * (big ? 10 : 1), MIN_BPM, MAX_BPM);
          return bpm === song.bpm ? null : merged('bpm', setSongInfo(song, { bpm }));
        },
        ask: () => this.askNumber(act, `BPM (${MIN_BPM}–${MAX_BPM})`, song.bpm, MIN_BPM, MAX_BPM, (bpm) => setSongInfo(song, { bpm })),
      },
      {
        id: 'rowsPerBeat',
        label: 'Rows/beat',
        value: () => String(song.rowsPerBeat),
        change: (dir) => {
          const rowsPerBeat = clamp(song.rowsPerBeat + dir, 1, MAX_ROWS_PER_BEAT);
          return rowsPerBeat === song.rowsPerBeat ? null : merged('rpb', setSongInfo(song, { rowsPerBeat }));
        },
        ask: () =>
          this.askNumber(act, `Rows per beat (1–${MAX_ROWS_PER_BEAT})`, song.rowsPerBeat, 1, MAX_ROWS_PER_BEAT, (rowsPerBeat) =>
            setSongInfo(song, { rowsPerBeat }),
          ),
      },
      {
        id: 'patternName',
        label: 'Name',
        value: () => pattern?.name || '(none)',
        ask: () =>
          act({
            type: 'ask',
            label: `Name of pattern ${hex2(index)}`,
            text: pattern?.name ?? '',
            submit: (text) => act({ type: 'command', command: setPatternInfo(song, index, { name: text.trim().slice(0, NAME_LENGTH) }) }),
          }),
      },
      {
        id: 'rows',
        label: 'Rows',
        value: () => String(length),
        // Shift steps a bar at a time.
        change: (dir, big) => {
          const rows = clamp(length + dir * (big ? song.rowsPerBeat * 4 : 1), 1, MAX_PATTERN_LENGTH);
          return rows === length ? null : merged('rows', setPatternInfo(song, index, { length: rows }));
        },
        ask: () =>
          this.askNumber(act, `Rows in pattern ${hex2(index)} (1–${MAX_PATTERN_LENGTH})`, length, 1, MAX_PATTERN_LENGTH, (n) =>
            setPatternInfo(song, index, { length: n }),
          ),
      },
    ];
  }

  private changePattern(dir: 1 | -1, act: (action: SongAction) => void): void {
    const at = this.cursor;
    const next = (this.song.order[at] ?? 0) + dir;
    if (next < 0 || next >= MAX_PATTERNS) return;
    const isNew = next >= this.song.patterns.length;
    act({ type: 'command', command: setOrderPattern(this.song, at, next) });
    if (isNew) act({ type: 'message', text: `Pattern ${hex2(next)} is new and empty` });
  }

  /** The order list and loop with `pattern` put in after the cursor, or null (with a message) when the list is full. */
  private withEntry(pattern: number, act: (action: SongAction) => void): { order: number[]; loop: [number, number] | null; at: number } | null {
    const { order, loop } = this.song;
    if (order.length >= MAX_ORDER_LENGTH) {
      act({ type: 'message', text: `The order list is full (${MAX_ORDER_LENGTH} entries)`, error: true });
      return null;
    }
    const at = this.onAdd ? order.length : this.cursor + 1;
    const next = [...order.slice(0, at), pattern, ...order.slice(at)];
    let nextLoop = loop;
    if (loop) nextLoop = at <= loop[0] ? [loop[0] + 1, loop[1] + 1] : at <= loop[1] ? [loop[0], loop[1] + 1] : loop;
    return { order: next, loop: nextLoop, at };
  }

  /** A: repeats the entry's pattern in a new entry after it. */
  private insert(act: (action: SongAction) => void): void {
    const entry = this.withEntry(this.song.order[this.cursor] ?? 0, act);
    if (!entry) return;
    act({ type: 'command', command: setOrder(this.song, entry.order, entry.loop) });
    this.moveTo(entry.at);
  }

  /** Puts a new pattern in a new entry after the cursor: a copy of the entry's pattern, or an empty one as long. */
  private addPatternEntry(copy: boolean, act: (action: SongAction) => void): void {
    const index = this.song.patterns.length;
    if (index >= MAX_PATTERNS) {
      act({ type: 'message', text: `There are already ${MAX_PATTERNS} patterns`, error: true });
      return;
    }
    const source = this.song.patterns[this.song.order[this.cursor] ?? 0];
    const entry = this.withEntry(index, act);
    if (!entry) return;
    const pattern = copy && source ? structuredClone(source) : createEmptyPattern(source?.length);
    act({ type: 'command', command: addPattern(this.song, pattern, entry.order, entry.loop) });
    this.moveTo(entry.at);
    act({ type: 'message', text: copy ? `Pattern ${hex2(index)} is a copy to change` : `Pattern ${hex2(index)} is new and empty` });
  }

  /** D: a copy of the entry's pattern, as a new pattern in a new entry after it. */
  private duplicate(act: (action: SongAction) => void): void {
    this.addPatternEntry(!this.onAdd, act);
  }

  /** Enter or A on the add line: a new, empty pattern at the end. */
  private addNew(act: (action: SongAction) => void): void {
    this.addPatternEntry(false, act);
  }

  private remove(act: (action: SongAction) => void): void {
    const { order, loop } = this.song;
    if (order.length === 1) {
      act({ type: 'message', text: 'A song needs at least one order entry', error: true });
      return;
    }
    const at = this.cursor;
    const next = order.filter((_, i) => i !== at);
    let nextLoop = loop;
    if (loop) {
      if (loop[0] === at && loop[1] === at) nextLoop = null;
      else if (at < loop[0]) nextLoop = [loop[0] - 1, loop[1] - 1];
      else if (at <= loop[1]) nextLoop = [loop[0], loop[1] - 1];
    }
    act({ type: 'command', command: setOrder(this.song, next, nextLoop) });
    this.moveTo(Math.min(at, next.length - 1));
  }

  /** L: starts a loop on this entry, stretches the loop to reach it, or (inside the loop) turns it off. */
  private loop(act: (action: SongAction) => void): void {
    const at = this.cursor;
    const loop = this.song.loop;
    let next: [number, number] | null;
    if (!loop) next = [at, at];
    else if (at < loop[0]) next = [at, loop[1]];
    else if (at > loop[1]) next = [loop[0], at];
    else next = null;
    act({ type: 'command', command: setOrder(this.song, this.song.order, next) });
    act({
      type: 'message',
      text: next ? `Loop ${hex2(next[0])}–${hex2(next[1])}: L outside it stretches it, L inside turns it off` : 'Loop off: the song plays through and starts over',
    });
  }

  private askNumber(act: (action: SongAction) => void, label: string, now: number, min: number, max: number, command: (n: number) => Command): void {
    act({
      type: 'ask',
      label,
      text: String(now),
      submit: (text) => {
        const n = Number(text.trim());
        if (!Number.isInteger(n) || n < min || n > max) {
          act({ type: 'message', text: `${label.replace(/ \(.*\)$/, '')} must be a whole number from ${min} to ${max}`, error: true });
          return;
        }
        if (n !== now) act({ type: 'command', command: command(n) });
      },
    });
  }

  // --- Drawing ---------------------------------------------------------------

  hints(): [string, string][] {
    if (this.area !== 'order') return [['Tab', 'next box'], ['↑↓', 'setting'], ['←→', 'change'], ['Enter', 'type'], ['?', 'help']];
    return [['↑↓', 'order'], ['A', 'add'], ['D', 'duplicate'], ['Tab', 'edit'], ['Space', 'play'], ['?', 'help']];
  }

  statusChip(): Segment {
    return [` ORD ${hex2(this.cursor)} · PAT ${hex2(this.song.order[this.cursor] ?? 0)} `, T.bright, T.chip, true];
  }

  draw(buf: CellBuffer, top: number, bottom: number, output: OutputView): void {
    const song = this.song;
    const info = new Painter(buf, top, T.text, T.bg);
    info.put(' SONG ', T.label).put(song.name, T.bright, T.bg, true);
    info.put('   BPM ', T.label).put(String(song.bpm), T.bright, T.bg, true);
    info.put('   ROWS/BEAT ', T.label).put(String(song.rowsPerBeat), T.bright, T.bg, true);
    info.put('   LENGTH ', T.label).put(formatLength(songLengthFrames(song, 44100) / 44100), T.bright, T.bg, true);
    info.right([song.loop ? [` LOOP ${hex2(song.loop[0])}–${hex2(song.loop[1])} `, T.bg, T.accent2, true] : [' NO LOOP ', T.label, T.chip, true]]);

    const boxTop = top + 2;
    // The order list reaches the bottom; the right side stacks the settings,
    // the arrangement, the output and the pattern list, dropping what
    // doesn't fit: the output goes before the arrangement does.
    const inner = Math.max(SHORT_HINTS + 4, bottom - boxTop - 2);
    const order = boxColours(this.area === 'order');
    drawBox(buf, 0, boxTop, ORDER_WIDTH, 'ORDER', order.title, this.orderRows(inner), order.border);

    const x = ORDER_WIDTH + 1;
    const width = buf.width - x;
    let y = boxTop;
    const arrangement = this.arrangementRows(width - 4);
    const showSettings = this.area !== 'order' || bottom - y >= SETTINGS_HEIGHT + arrangement.length + 2;
    if (showSettings) {
      const left = Math.floor(width / 2);
      for (const [box, bx, bw] of [['song', x, left], ['pattern', x + left, width - left]] as const) {
        const colours = boxColours(this.area === box);
        const title = box === 'song' ? 'SONG' : `PATTERN ${hex2(song.order[this.cursor] ?? 0)}`;
        drawBox(buf, bx, y, bw, title, colours.title, this.settingsRows(box), colours.border);
      }
      y += SETTINGS_HEIGHT;
    }
    const arrangementRoom = Math.max(1, bottom - y - 2);
    drawBox(buf, x, y, width, 'ARRANGEMENT', T.label, arrangement.slice(0, arrangementRoom));
    y += Math.min(arrangement.length, arrangementRoom) + 2;
    if (bottom - y >= OUTPUT_BOX_HEIGHT) {
      drawBox(buf, x, y, width, 'OUTPUT', T.label, outputBoxRows(output, width - 4));
      y += OUTPUT_BOX_HEIGHT;
    }
    if (bottom - y >= 3) drawBox(buf, x, y, width, 'PATTERNS', T.label, this.patternRows(width - 4, bottom - y - 2));
  }

  private orderRows(inner: number): BoxRow[] {
    const { order, loop, patterns } = this.song;
    const at = this.cursor;
    const full = inner - 2 - HINTS.length >= ENTRIES_BESIDE_HINTS;
    const hints = full ? HINTS : HINTS.slice(0, SHORT_HINTS);
    // One line more than the entries for the "add" line.
    const room = Math.max(1, inner - 2 - hints.length);
    const lines = order.length + 1;
    const first = windowStart(this.onAdd ? order.length : at, room, lines);
    const active = this.area === 'order';
    const rows: BoxRow[] = [{ segs: [['  ORD  PAT  NAME', T.label, T.bg, true]] }];
    for (let i = first; i < Math.min(lines, first + room); i++) {
      if (i === order.length) {
        const on = this.onAdd;
        const bg = on ? T.chip : T.bg;
        rows.push({ bg, segs: [[' ', T.text, T.bg], [on ? '▸' : ' ', T.accent, bg, true], ['+  add a new pattern', on ? T.bright : T.dim, bg, on]] });
        continue;
      }
      const on = i === at && !this.onAdd;
      const bg = on ? (active ? T.chip : T.row) : T.bg;
      const p = order[i]!;
      const inLoop = loop !== null && i >= loop[0] && i <= loop[1];
      rows.push({
        bg,
        segs: [
          [inLoop ? '┃' : ' ', T.accent2, T.bg, true],
          [on ? '▸' : ' ', T.accent, bg, true],
          [`${hex2(i)}   `, on ? T.bright : T.label, bg],
          [hex2(p), on ? T.bg : T.bright, on ? T.bright : bg, true],
          [`   ${(patterns[p]?.name ?? '').slice(0, 10)}`, on ? T.bright : T.text, bg],
        ],
      });
    }
    while (rows.length < inner - hints.length) rows.push({ segs: [] });
    for (const [k1, l1, k2, l2] of hints) rows.push({ segs: [[k1, T.bright, T.bg, true], [l1, T.label, T.bg], [k2, T.bright, T.bg, true], [l2, T.label, T.bg]] });
    return rows;
  }

  private settingsRows(box: 'song' | 'pattern'): BoxRow[] {
    const song = this.song;
    const active = this.area === box;
    const rows: BoxRow[] = this.fields(() => {})
      .filter((f) => this.boxOf(f.id) === box)
      .map((f) => {
        const on = active && this.focus[box] === f.id;
        return {
          segs: [
            [on ? '▸' : ' ', T.accent, T.bg, true],
            [f.label.padEnd(11), on ? T.bright : T.label, T.bg, on],
            [f.value().slice(0, 16), on ? T.bg : T.bright, on ? T.bright : T.bg, true],
          ],
        };
      });
    if (box === 'song') {
      rows.push({ segs: [[' ', T.text, T.bg], ['Length'.padEnd(11), T.label, T.bg], [formatLength(songLengthFrames(song, 44100) / 44100), T.text, T.bg]] });
      const loop = song.loop;
      rows.push({
        segs: [
          [' ', T.text, T.bg],
          ['Loop'.padEnd(11), T.label, T.bg],
          [loop ? `${hex2(loop[0])}–${hex2(loop[1])}` : 'off', loop ? T.accent2 : T.text, T.bg, loop !== null],
          ['  L sets it', T.dim, T.bg],
        ],
      });
    } else {
      const index = song.order[this.cursor] ?? 0;
      const uses = song.order.filter((o) => o === index).length;
      rows.push({ segs: [[' ', T.text, T.bg], ['Used'.padEnd(11), T.label, T.bg], [`×${uses} in the order`, T.text, T.bg]] });
      rows.push({ segs: [] });
      rows.push({ segs: [[' ', T.text, T.bg], ['Alt+←→ on Pattern switches', T.dim, T.bg]] });
    }
    return rows;
  }

  private arrangementRows(width: number): BoxRow[] {
    const { order, loop, patterns } = this.song;
    const at = this.onAdd ? order.length : this.cursor;
    const columns = Math.max(1, Math.floor((width - 4) / 4));
    // One column more than the entries, for the "add" column.
    const first = windowStart(at, columns, order.length + 1);
    const visible = [...order, -1].map((p, i) => ({ p, i })).slice(first, first + columns);
    const inLoop = (i: number) => loop !== null && i >= loop[0] && i <= loop[1];
    const colBg = (i: number) => (i === at ? T.edit : inLoop(i) ? T.row : T.bg);

    const loopLine: Segment[] = [['    ', T.text, T.bg]];
    const ordLine: Segment[] = [['ORD ', T.label, T.bg, true]];
    const patLine: Segment[] = [['PAT ', T.label, T.bg, true]];
    for (const { p, i } of visible) {
      loopLine.push([inLoop(i) ? (i === loop![1] ? '━━━ ' : '━━━━') : '    ', T.accent2, T.bg]);
      if (p < 0) {
        ordLine.push(['    ', T.label, colBg(i)]);
        patLine.push([' +  ', i === at ? T.bright : T.dim, colBg(i), true]);
        continue;
      }
      ordLine.push([hex2(i).padEnd(4), i === at ? T.bright : T.label, colBg(i), i === at]);
      patLine.push([hex2(p).padEnd(4), i === at ? T.bright : T.text, colBg(i), true]);
    }
    const rows: BoxRow[] = [{ segs: loopLine }, { segs: ordLine }, { segs: patLine }];
    for (let t = 0; t < this.song.tracks.length; t++) {
      const segs: Segment[] = [[` ${t + 1}  `, T.bright, T.bg, true]];
      for (const { p, i } of visible) {
        const { text, colour } = p < 0 ? { text: '   ', colour: T.dim } : activity(patterns[p], t);
        segs.push([text, colour, colBg(i)], [' ', T.text, colBg(i)]);
      }
      rows.push({ segs });
    }
    rows.push({ segs: [['one column per order entry · colour = instrument', T.label, T.bg]] });
    return rows;
  }

  private patternRows(width: number, room: number): BoxRow[] {
    const { order, patterns } = this.song;
    // Patterns in the order they first play, then the unused ones.
    const listed = [...new Set(order)];
    patterns.forEach((_, i) => listed.includes(i) || listed.push(i));
    const perLine = Math.max(1, Math.floor((width + 4) / 34));
    const lines = Math.max(1, Math.min(Math.ceil(listed.length / perLine), room));
    const current = order[this.cursor];
    const rows: BoxRow[] = [];
    for (let r = 0; r < lines; r++) {
      const segs: Segment[] = [];
      for (let j = 0; j < perLine; j++) {
        const p = listed[r + j * lines];
        if (p === undefined) continue;
        const uses = order.filter((o) => o === p).length;
        const pattern = patterns[p]!;
        if (j > 0) segs.push(['    ', T.text, T.bg]);
        segs.push(
          [hex2(p), p === current ? T.bg : T.bright, p === current ? T.bright : T.bg, true],
          [` ${pattern.name.slice(0, 9).padEnd(9)}`, T.text, T.bg],
          [`${String(pattern.length).padStart(3)} rows`, T.label, T.bg],
          [`  ×${String(uses).padEnd(3)}`, uses ? T.accent2 : T.dim, T.bg],
        );
      }
      rows.push({ segs });
    }
    while (rows.length < room) rows.push({ segs: [] });
    return rows;
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** The first of `room` visible items, keeping `at` in view and centred where possible. */
function windowStart(at: number, room: number, count: number): number {
  return Math.max(0, Math.min(at - Math.floor(room / 2), count - room));
}

/**
 * How busy one track is across a pattern, as 3 bar characters (one per
 * third) in the colour of the instrument it uses most; '···' when it plays
 * nothing. Each note counts by its volume, so quiet parts draw lower.
 */
export function activity(pattern: Pattern | undefined, track: number): { text: string; colour: string } {
  if (!pattern) return { text: '···', colour: T.dim };
  const uses = new Map<number, number>();
  let text = '';
  let any = false;
  for (let third = 0; third < 3; third++) {
    const from = Math.floor((third * pattern.length) / 3);
    const to = Math.floor(((third + 1) * pattern.length) / 3);
    let notes = 0;
    let energy = 0;
    for (let r = from; r < to; r++) {
      const cell = pattern.rows[r]?.[track];
      if (!cell) continue;
      if (cell.note !== null && cell.note >= 0) {
        notes++;
        energy += (cell.vol ?? MAX_VOLUME) / MAX_VOLUME;
      }
      if (cell.inst !== null) uses.set(cell.inst, (uses.get(cell.inst) ?? 0) + 1);
    }
    if (notes > 0) any = true;
    const level = to > from ? Math.round((energy / (to - from)) * 8) : 0;
    // A third with any note shows at least the lowest bar.
    text += notes === 0 ? ' ' : BLOCKS[Math.min(7, Math.max(0, level - 1))];
  }
  if (!any) return { text: '···', colour: T.dim };
  const most = [...uses.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  return { text, colour: most ? instrumentColour(most[0]) : T.text };
}

export function formatLength(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
