// The Song screen: the order list with its loop range on the left; on the
// right an arrangement view (each order entry as a column of activity bars
// per track, coloured by instrument) and the pattern list. Layout and
// colours follow the Song mockup.

import { setOrder, setOrderPattern, setPatternInfo, setSongInfo, type Command } from '../../core/commands';
import { MAX_BPM, MAX_PATTERN_LENGTH, MAX_VOLUME, MIN_BPM, type Pattern, type Song } from '../../core/song';
import type { SongPosition } from '../../engine/sequencer';
import { songLengthFrames } from '../../engine/sequencer';
import { drawBox, type BoxRow } from '../box';
import type { Key } from '../input';
import { Painter, type Segment } from '../painter';
import type { CellBuffer } from '../screen';
import { instrumentColour, theme as T } from '../theme';
import { hex2 } from './instrument-params';
import type { PatternScreen } from './pattern';

export type SongAction =
  | { type: 'command'; command: Command }
  | { type: 'play'; from: SongPosition }
  | { type: 'message'; text: string; error?: boolean }
  | { type: 'ask'; label: string; text: string; submit: (text: string) => void };

export const MAX_ORDER_LENGTH = 256;
export const MAX_PATTERNS = 256;
const ORDER_WIDTH = 26;
const NAME_LENGTH = 16;
const BLOCKS = '▁▂▃▄▅▆▇█';
/** Key hints under the order list; short terminals get the first 2 lines only. */
const HINTS: [string, string, string, string][] = [
  ['I', ' add     ', 'Del', ' remove'],
  ['L', ' loop   ', '+/−', ' pattern'],
  ['N', ' name   ', 'R', ' rows'],
  ['T', ' tempo  ', 'B', ' rows/beat'],
  ['S', ' song name', '', ''],
];
const SHORT_HINTS = 2;
/** Entries that must still fit beside the full hints. */
const ENTRIES_BESIDE_HINTS = 12;

export class SongScreen {
  constructor(
    private readonly song: Song,
    private readonly pattern: PatternScreen,
  ) {}

  /** The order entry under the cursor; shared with the Pattern screen. */
  get cursor(): number {
    return Math.min(this.pattern.order, this.song.order.length - 1);
  }

  private moveTo(at: number): void {
    this.pattern.order = Math.max(0, Math.min(this.song.order.length - 1, at));
    this.pattern.row = 0;
  }

  handleKey(key: Key, act: (action: SongAction) => void): boolean {
    if (key.ctrl || key.alt) return false;
    const at = this.cursor;
    switch (key.name) {
      case 'up':
      case 'down':
        this.moveTo(at + (key.name === 'down' ? 1 : -1));
        return true;
      case 'pageup':
      case 'pagedown':
        this.moveTo(at + (key.name === 'pagedown' ? 8 : -8));
        return true;
      case 'home':
      case 'end':
        this.moveTo(key.name === 'end' ? this.song.order.length - 1 : 0);
        return true;
      case 'insert':
      case 'i': // for keyboards without Insert, like most Mac ones
        this.insert(act);
        return true;
      case 'delete':
      case 'backspace':
        this.remove(act);
        return true;
      case 'enter':
        act({ type: 'play', from: { order: at, row: 0 } });
        return true;
    }
    switch (key.text?.toLowerCase()) {
      case '+':
      case '=':
        this.changePattern(1, act);
        return true;
      case '-':
      case '_':
        this.changePattern(-1, act);
        return true;
      case 'l':
        this.loop(act);
        return true;
      case 'n':
        this.askName(act);
        return true;
      case 'r':
        this.askRows(act);
        return true;
      case 't':
        this.askNumber(act, `BPM (${MIN_BPM}–${MAX_BPM})`, this.song.bpm, MIN_BPM, MAX_BPM, (bpm) => setSongInfo(this.song, { bpm }));
        return true;
      case 'b':
        this.askNumber(act, 'Rows per beat (1–32)', this.song.rowsPerBeat, 1, 32, (rowsPerBeat) => setSongInfo(this.song, { rowsPerBeat }));
        return true;
      case 's':
        act({
          type: 'ask',
          label: 'Song name',
          text: this.song.name,
          submit: (text) => act({ type: 'command', command: setSongInfo(this.song, { name: text.trim().slice(0, 32) || 'untitled' }) }),
        });
        return true;
    }
    return false;
  }

  private changePattern(dir: 1 | -1, act: (action: SongAction) => void): void {
    const at = this.cursor;
    const next = (this.song.order[at] ?? 0) + dir;
    if (next < 0 || next >= MAX_PATTERNS) return;
    const isNew = next >= this.song.patterns.length;
    act({ type: 'command', command: setOrderPattern(this.song, at, next) });
    if (isNew) act({ type: 'message', text: `Pattern ${hex2(next)} is new and empty` });
  }

  private insert(act: (action: SongAction) => void): void {
    const { order, loop } = this.song;
    if (order.length >= MAX_ORDER_LENGTH) {
      act({ type: 'message', text: `The order list is full (${MAX_ORDER_LENGTH} entries)`, error: true });
      return;
    }
    const at = this.cursor + 1;
    const next = [...order.slice(0, at), order[at - 1]!, ...order.slice(at)];
    let nextLoop = loop;
    if (loop) nextLoop = at <= loop[0] ? [loop[0] + 1, loop[1] + 1] : at <= loop[1] ? [loop[0], loop[1] + 1] : loop;
    act({ type: 'command', command: setOrder(this.song, next, nextLoop) });
    this.moveTo(at);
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

  private askName(act: (action: SongAction) => void): void {
    const index = this.song.order[this.cursor] ?? 0;
    act({
      type: 'ask',
      label: `Name of pattern ${hex2(index)}`,
      text: this.song.patterns[index]?.name ?? '',
      submit: (text) => act({ type: 'command', command: setPatternInfo(this.song, index, { name: text.trim().slice(0, NAME_LENGTH) }) }),
    });
  }

  private askRows(act: (action: SongAction) => void): void {
    const index = this.song.order[this.cursor] ?? 0;
    const length = this.song.patterns[index]?.length ?? 0;
    this.askNumber(act, `Rows in pattern ${hex2(index)} (1–${MAX_PATTERN_LENGTH})`, length, 1, MAX_PATTERN_LENGTH, (n) =>
      setPatternInfo(this.song, index, { length: n }),
    );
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
    return [['↑↓', 'order'], ['+/−', 'pattern'], ['I', 'add'], ['Space', 'play'], ['?', 'help']];
  }

  statusChip(): Segment {
    return [` ORD ${hex2(this.cursor)} · PAT ${hex2(this.song.order[this.cursor] ?? 0)} `, T.bright, T.chip, true];
  }

  draw(buf: CellBuffer, top: number, bottom: number): void {
    const song = this.song;
    const info = new Painter(buf, top, T.text, T.bg);
    info.put(' SONG ', T.label).put(song.name, T.bright, T.bg, true);
    info.put('   BPM ', T.label).put(String(song.bpm), T.bright, T.bg, true);
    info.put('   ROWS/BEAT ', T.label).put(String(song.rowsPerBeat), T.bright, T.bg, true);
    info.put('   LENGTH ', T.label).put(formatLength(songLengthFrames(song, 44100) / 44100), T.bright, T.bg, true);
    info.right([song.loop ? [` LOOP ${hex2(song.loop[0])}–${hex2(song.loop[1])} `, T.bg, T.accent2, true] : [' NO LOOP ', T.label, T.chip, true]]);

    const boxTop = top + 2;
    const inner = Math.max(SHORT_HINTS + 4, bottom - boxTop - 2);
    drawBox(buf, 0, boxTop, ORDER_WIDTH, 'ORDER', T.label, this.orderRows(inner));
    drawBox(buf, ORDER_WIDTH + 1, boxTop, buf.width - ORDER_WIDTH - 1, 'ARRANGEMENT', T.bright, this.arrangementRows(buf.width - ORDER_WIDTH - 5, inner));
  }

  private orderRows(inner: number): BoxRow[] {
    const { order, loop, patterns } = this.song;
    const at = this.cursor;
    const full = inner - 2 - HINTS.length >= ENTRIES_BESIDE_HINTS;
    const hints = full ? HINTS : HINTS.slice(0, SHORT_HINTS);
    const room = Math.max(1, inner - 2 - hints.length);
    const first = windowStart(at, room, order.length);
    const rows: BoxRow[] = [{ segs: [['  ORD  PAT  NAME', T.label, T.bg, true]] }];
    for (let i = first; i < Math.min(order.length, first + room); i++) {
      const on = i === at;
      const bg = on ? T.chip : T.bg;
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
    rows.push({ segs: [] });
    for (const [k1, l1, k2, l2] of hints) rows.push({ segs: [[k1, T.bright, T.bg, true], [l1, T.label, T.bg], [k2, T.bright, T.bg, true], [l2, T.label, T.bg]] });
    return rows;
  }

  private arrangementRows(width: number, inner: number): BoxRow[] {
    const { order, loop, patterns } = this.song;
    const at = this.cursor;
    const columns = Math.max(1, Math.floor((width - 4) / 4));
    const first = windowStart(at, columns, order.length);
    const visible = order.map((p, i) => ({ p, i })).slice(first, first + columns);
    const inLoop = (i: number) => loop !== null && i >= loop[0] && i <= loop[1];
    const colBg = (i: number) => (i === at ? T.edit : inLoop(i) ? T.row : T.bg);

    const loopLine: Segment[] = [['    ', T.text, T.bg]];
    const ordLine: Segment[] = [['ORD ', T.label, T.bg, true]];
    const patLine: Segment[] = [['PAT ', T.label, T.bg, true]];
    for (const { p, i } of visible) {
      loopLine.push([inLoop(i) ? (i === loop![1] ? '━━━ ' : '━━━━') : '    ', T.accent2, T.bg]);
      ordLine.push([hex2(i).padEnd(4), i === at ? T.bright : T.label, colBg(i), i === at]);
      patLine.push([hex2(p).padEnd(4), i === at ? T.bright : T.text, colBg(i), true]);
    }
    const rows: BoxRow[] = [{ segs: loopLine }, { segs: ordLine }, { segs: patLine }];
    for (let t = 0; t < this.song.tracks.length; t++) {
      const segs: Segment[] = [[` ${t + 1}  `, T.bright, T.bg, true]];
      for (const { p, i } of visible) {
        const { text, colour } = activity(patterns[p], t);
        segs.push([text, colour, colBg(i)], [' ', T.text, colBg(i)]);
      }
      rows.push({ segs });
    }
    rows.push({ segs: [] });
    rows.push({ segs: [['one column per order entry · colour = instrument', T.label, T.bg]] });
    rows.push({ segs: [] });
    rows.push({ segs: [['PATTERNS', T.label, T.bg, true]] });

    // Patterns in the order they first play, then the unused ones.
    const listed = [...new Set(order)];
    patterns.forEach((_, i) => listed.includes(i) || listed.push(i));
    const lines = Math.max(1, Math.min(Math.ceil(listed.length / 2), inner - rows.length));
    const current = order[at];
    for (let r = 0; r < lines; r++) {
      const segs: Segment[] = [];
      [listed[r], listed[r + lines]].forEach((p, j) => {
        if (p === undefined) return;
        const uses = order.filter((o) => o === p).length;
        const pattern = patterns[p]!;
        segs.push(
          [hex2(p), p === current ? T.bg : T.bright, p === current ? T.bright : T.bg, true],
          [` ${pattern.name.slice(0, 9).padEnd(9)}`, T.text, T.bg],
          [`${String(pattern.length).padStart(3)} rows`, T.label, T.bg],
          [`  ×${uses}`, uses ? T.accent2 : T.dim, T.bg],
        );
        if (j === 0) segs.push(['    ', T.text, T.bg]);
      });
      rows.push({ segs });
    }
    return rows;
  }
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
