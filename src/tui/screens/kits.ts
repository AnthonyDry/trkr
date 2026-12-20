// The Kits screen: the built-in kits on the left; on the right each drum of
// the kit with its key, note, sound shape, pitch, volume, pan and choke
// group, and a pad grid. Tab moves between the two. Layout and colours
// follow the Kits mockup.

import { setInstrument, type Command } from '../../core/commands';
import { createKitInstrument, firstFreeSlot, isKitInstrumentName, kitInstrumentName, MAX_CHOKE_GROUP, MAX_DRUM_PITCH } from '../../core/instruments';
import { noteName } from '../../core/notes';
import type { DrumTweak, Instrument, KitInstrument, Song } from '../../core/song';
import { anyRenderedKit } from '../../engine/kits/bank';
import {
  builtInKits,
  DRUM_COUNT,
  DRUM_ROLES,
  drumSettings,
  FIRST_DRUM_NOTE,
  PAD_LABELS,
  ROLE_CATEGORY,
  type KitDefinition,
} from '../../engine/kits/registry';
import { boxColours, drawBox, type BoxRow } from '../box';
import type { Key } from '../input';
import { instrumentKey, pianoKeyLabel, pianoOffset } from '../keymap';
import { Painter, type Segment } from '../painter';
import type { CellBuffer } from '../screen';
import { instrumentColour, theme as T } from '../theme';
import { hex2 } from './instrument-params';
import type { PatternScreen } from './pattern';

export type KitsAction =
  | { type: 'command'; command: Command }
  | { type: 'preview'; slot: number; note: number; instrument?: Instrument }
  | { type: 'message'; text: string; error?: boolean }
  | { type: 'seal' };

export const KIT_COLUMNS = ['pitch', 'volume', 'pan', 'choke'] as const;
export type KitColumn = (typeof KIT_COLUMNS)[number];

const LIST_WIDTH = 30;
/** The rate drum shapes are measured at when no rendering exists yet; the shape doesn't depend on it. */
const SHAPE_RATE = 44100;

export type KitsArea = 'kits' | 'drums';

export class KitsScreen {
  /** Where ↑ and ↓ go: the kit list or the drums. */
  area: KitsArea = 'kits';
  /** The kit highlighted in the list, an index into builtInKits(). */
  kitCursor = 0;
  /** The drum row selected, 0–11. */
  drum = 0;
  column: KitColumn = 'pitch';
  private syncedSlot = -1;
  private readonly kits = builtInKits();

  constructor(
    private readonly song: Song,
    private readonly pattern: PatternScreen,
  ) {}

  get slot(): number {
    return this.pattern.instrument;
  }

  get instrument(): Instrument | null {
    return this.song.instruments[this.slot] ?? null;
  }

  get kit(): KitDefinition {
    this.sync();
    return this.kits[this.kitCursor]!;
  }

  /** The current instrument, if it is a kit instrument using the highlighted kit. */
  get editing(): KitInstrument | null {
    const inst = this.instrument;
    const kit = this.kit;
    return inst?.kind === 'kit' && inst.kit.id === kit.id && inst.kit.version === kit.version ? inst : null;
  }

  /** Points the list at the current instrument's kit whenever the instrument changes. */
  private sync(): void {
    if (this.syncedSlot === this.slot) return;
    this.syncedSlot = this.slot;
    const inst = this.instrument;
    if (inst?.kind !== 'kit') return;
    const at = this.kits.findIndex((k) => k.id === inst.kit.id);
    if (at >= 0) this.kitCursor = at;
  }

  handleKey(key: Key, act: (action: KitsAction) => void): boolean {
    this.sync();
    if (key.ctrl || key.alt) return false;
    switch (key.name) {
      case 'tab':
        this.area = this.area === 'kits' ? 'drums' : 'kits';
        act({ type: 'seal' });
        return true;
      case 'up':
      case 'down': {
        if (key.shift) return false;
        const dir = key.name === 'down' ? 1 : -1;
        if (this.area === 'kits') this.moveKit(dir);
        else this.drum = Math.max(0, Math.min(DRUM_COUNT - 1, this.drum + dir));
        act({ type: 'seal' });
        return true;
      }
      case 'left':
      case 'right': {
        if (this.area === 'kits') return true;
        const dir = key.name === 'right' ? 1 : -1;
        if (key.shift) {
          const at = KIT_COLUMNS.indexOf(this.column);
          this.column = KIT_COLUMNS[Math.max(0, Math.min(KIT_COLUMNS.length - 1, at + dir))]!;
          act({ type: 'seal' });
        } else {
          this.adjust(dir, act);
        }
        return true;
      }
      case 'pageup':
      case 'pagedown':
        this.moveKit(key.name === 'pagedown' ? 1 : -1);
        return true;
      case 'enter':
        this.useKit(act);
        return true;
    }
    if (key.text === undefined) return false;
    const step = instrumentKey(key.text);
    if (step) {
      this.nextKitInstrument(step, act);
      return true;
    }
    const offset = pianoOffset(key.text);
    if (offset === null || offset >= DRUM_COUNT) return false; // only the bottom row: Z to M
    this.drum = offset;
    const editing = this.editing;
    const note = FIRST_DRUM_NOTE + offset;
    if (editing) act({ type: 'preview', slot: this.slot, note });
    else act({ type: 'preview', slot: this.slot, note, instrument: createKitInstrument(this.kit, '') });
    return true;
  }

  private moveKit(dir: number): void {
    this.kitCursor = Math.max(0, Math.min(this.kits.length - 1, this.kitCursor + dir));
  }

  /**
   * Enter: the highlighted kit for the current instrument if it is empty or
   * a kit, otherwise in the next free slot, so a synth is never replaced.
   * Then the drums get the keys.
   */
  private useKit(act: (action: KitsAction) => void): void {
    const kit = this.kit;
    const inst = this.instrument;
    if (this.editing) {
      this.area = 'drums';
      return;
    }
    let slot = this.slot;
    if (inst && inst.kind !== 'kit') {
      const free = firstFreeSlot(this.song, this.slot + 1);
      if (free === null) {
        act({ type: 'message', text: 'All 256 instrument slots are in use', error: true });
        return;
      }
      slot = free;
    }
    // A name the user chose survives; a kit's default name follows the kit.
    const defaultName = inst?.kind !== 'kit' || isKitInstrumentName(inst.name, this.kits);
    const name = defaultName ? kitInstrumentName(kit) : inst.name;
    act({ type: 'command', command: setInstrument(this.song, slot, createKitInstrument(kit, name)) });
    if (slot !== this.slot) {
      act({ type: 'message', text: `${kit.name} kit added as instrument ${hex2(slot)}; ${hex2(this.slot)} ${inst!.name} is kept` });
      this.pattern.instrument = slot;
      this.syncedSlot = slot;
    } else {
      act({ type: 'message', text: `Instrument ${hex2(slot)} now plays the ${kit.name} kit` });
    }
    this.area = 'drums';
  }

  private nextKitInstrument(dir: 1 | -1, act: (action: KitsAction) => void): void {
    const n = this.song.instruments.length;
    for (let i = 1; i < n; i++) {
      const slot = (((this.slot + dir * i) % n) + n) % n;
      if (this.song.instruments[slot]?.kind === 'kit') {
        this.pattern.instrument = slot;
        act({ type: 'seal' });
        return;
      }
    }
    act({ type: 'message', text: this.instrument?.kind === 'kit' ? 'This is the only kit instrument' : 'No kit instruments yet: press Enter to make one' });
  }

  private adjust(dir: 1 | -1, act: (action: KitsAction) => void): void {
    const inst = this.editing;
    const drum = this.kit.drums[this.drum];
    if (!inst) {
      act({ type: 'message', text: `Press Enter to use ${this.kit.name} for instrument ${hex2(this.slot)} first`, error: true });
      return;
    }
    if (!drum) return;
    const now = drumSettings(drum, inst.tweaks[this.drum]);
    const next: DrumTweak = { ...now };
    const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
    if (this.column === 'pitch') next.pitch = clamp(now.pitch + dir, -MAX_DRUM_PITCH, MAX_DRUM_PITCH);
    if (this.column === 'volume') next.volume = clamp(now.volume + dir * 2, 0, 0x40);
    if (this.column === 'pan') next.pan = clamp(now.pan + dir * 4, -64, 63);
    if (this.column === 'choke') next.choke = (((now.choke ?? 0) + dir + MAX_CHOKE_GROUP + 1) % (MAX_CHOKE_GROUP + 1)) || null;
    const same = (a: DrumTweak, b: DrumTweak) => a.pitch === b.pitch && a.volume === b.volume && a.pan === b.pan && a.choke === b.choke;
    if (same(next, now)) return;
    const tweaks = [...inst.tweaks];
    tweaks[this.drum] = same(next, drumSettings(drum, null)) ? null : next; // back to the kit's own: no tweak
    act({ type: 'command', command: setInstrument(this.song, this.slot, { ...inst, tweaks }, `${this.slot}:kit:${this.drum}:${this.column}`) });
  }

  // --- Drawing ---------------------------------------------------------------

  hints(): [string, string][] {
    const pads = `${pianoKeyLabel(0)}–${pianoKeyLabel(11)}`;
    if (this.area === 'kits') return [['Tab', 'drums'], ['↑↓', 'kit'], ['Enter', 'use kit'], [pads, 'audition'], ['?', 'help']];
    return [['Tab', 'kits'], ['↑↓', 'drum'], ['←→', 'adjust'], [pads, 'audition'], ['Enter', 'use kit']];
  }

  statusChip(): Segment {
    const role = DRUM_ROLES[this.drum]!;
    return [` ${pianoKeyLabel(this.drum)} ${role} `, T.bg, T.drums[ROLE_CATEGORY[this.drum]!], true];
  }

  draw(buf: CellBuffer, top: number): void {
    const inst = this.instrument;
    const kit = this.kit;
    const info = new Painter(buf, top, T.text, T.bg);
    info.put(' INSTRUMENT ', T.label).put(` ${hex2(this.slot)} `, T.bg, inst ? instrumentColour(this.slot) : T.dim, true);
    if (inst?.kind === 'kit') {
      const uses = this.kits.find((k) => k.id === inst.kit.id && k.version === inst.kit.version);
      info.put(` ${inst.name}`, T.bright, T.bg, true).put('  ·  kit  ·  uses ', T.label).put(uses?.name ?? `${inst.kit.id} v${inst.kit.version}`, T.bright, T.bg, true);
      if (!this.editing) info.put(`  ·  Enter switches to ${kit.name}`, T.label);
    } else if (inst) {
      info.put(` ${inst.name}`, T.bright, T.bg, true).put(`  ·  ${inst.kind}  ·  Enter adds ${kit.name} as a new instrument`, T.label);
    } else {
      info.put(' empty  ·  Enter puts a kit here', T.label);
    }
    info.right([[' BUILT-IN ', T.label, T.chip, true]]);

    const kitsBox = boxColours(this.area === 'kits');
    const drumsBox = boxColours(this.area === 'drums');
    drawBox(buf, 0, top + 2, LIST_WIDTH, 'BUILT-IN KITS', kitsBox.title, this.listRows(), kitsBox.border);
    drawBox(buf, LIST_WIDTH + 1, top + 2, Math.max(40, buf.width - LIST_WIDTH - 1), `KIT · ${kit.name}`, drumsBox.title, this.drumRows(), drumsBox.border);
  }

  private listRows(): BoxRow[] {
    const rows: BoxRow[] = this.kits.map((kit, i) => {
      const on = i === this.kitCursor;
      const bg = on ? (this.area === 'kits' ? T.sel : T.chip) : T.bg;
      const count = kit.drums.filter(Boolean).length;
      return {
        bg,
        segs: [
          [on ? '▸' : ' ', T.accent, bg, true],
          [kit.name.padEnd(16), on ? T.bright : T.text, bg, on],
          [`${String(count).padStart(3)} snd`, T.label, bg],
        ],
      };
    });
    rows.push({ segs: [] });
    rows.push({ segs: [['+ Custom kits', T.dim, T.bg, true]] });
    rows.push({ segs: [['  in a later version', T.dim, T.bg]] });
    rows.push({ segs: [] });
    rows.push({ segs: [['KIT INFO', T.label, T.bg, true]] });
    for (const text of ['synthesized at startup', 'no sample files to ship', 'notes C-1 to B-1']) rows.push({ segs: [[text, T.text, T.bg]] });
    return rows;
  }

  private drumRows(): BoxRow[] {
    const kit = this.kit;
    const editing = this.editing;
    const rendered = anyRenderedKit(kit, SHAPE_RATE);
    const rows: BoxRow[] = [{ segs: [['KEY NOTE SOUND        SHAPE       PIT VOL PAN  CH ', T.label, T.bg, true]] }];

    kit.drums.forEach((drum, i) => {
      const on = i === this.drum;
      const bg = on ? T.chip : T.bg;
      const segs: Segment[] = [[` ${pianoKeyLabel(i)} `, T.bright, T.meterOff, true], [' ', T.text, bg], [noteName(FIRST_DRUM_NOTE + i).padEnd(5), T.bright, bg, true]];
      if (!drum) {
        segs.push([DRUM_ROLES[i]!.padEnd(13), T.dim, bg], ['not in this kit', T.dim, bg]);
        rows.push({ bg, segs });
        return;
      }
      const s = drumSettings(drum, editing?.tweaks[i]);
      const colour = T.drums[ROLE_CATEGORY[i]!];
      segs.push([DRUM_ROLES[i]!.padEnd(13), on ? T.bright : T.text, bg], [shapeText(rendered?.kit.drums[i] ?? null, rendered?.rate ?? SHAPE_RATE).padEnd(11), colour, bg], ['  ', T.text, bg]);
      const cell = (column: KitColumn, text: string, width: number, fg: string, bold = false) => {
        const focused = on && this.area === 'drums' && this.column === column;
        if (text.length < width) segs.push([' '.repeat(width - text.length), T.text, bg]);
        segs.push(focused ? [text, T.bg, T.bright, true] : [text, fg, bg, bold]);
      };
      cell('pitch', `${s.pitch < 0 ? '-' : '+'}${String(Math.abs(s.pitch)).padStart(2, '0')}`, 3, T.text);
      cell('volume', hex2(s.volume), 4, T.vol);
      cell('pan', hex2((s.pan + 256) % 256), 4, T.text);
      cell('choke', s.choke === null ? '-' : String(s.choke), 4, s.choke === null ? T.dim : T.accent2, s.choke !== null);
      rows.push({ bg, segs });
    });

    rows.push({ segs: [] });
    rows.push({ segs: [['PADS', T.label, T.bg, true], ['   ', T.text, T.bg], ['ch 1', T.accent2, T.bg, true], [' = choke group: a closed hat cuts the open hat', T.label, T.bg]] });
    for (let r = 0; r < 3; r++) {
      const topLine: Segment[] = [];
      const mid: Segment[] = [];
      const bottom: Segment[] = [];
      for (let c = 0; c < 4; c++) {
        const i = r * 4 + c;
        const lit = i === this.drum;
        const colour = T.drums[ROLE_CATEGORY[i]!];
        const present = kit.drums[i] !== null;
        const border = lit && present ? colour : T.border;
        if (c) for (const line of [topLine, mid, bottom]) line.push([' ', T.text, T.bg]);
        topLine.push([`╭${'─'.repeat(11)}╮`, border, T.bg]);
        mid.push(['│', border, T.bg]);
        const label = present ? PAD_LABELS[i]!.padEnd(8) : '—'.padEnd(8);
        if (lit && present) mid.push([` ${pianoKeyLabel(i)} ${label}`, T.bg, colour, true]);
        else mid.push([` ${pianoKeyLabel(i)} `, present ? T.bright : T.dim, T.bg, true], [label, present ? colour : T.dim, T.bg]);
        mid.push(['│', border, T.bg]);
        bottom.push([`╰${'─'.repeat(11)}╯`, border, T.bg]);
      }
      rows.push({ segs: topLine }, { segs: mid }, { segs: bottom });
    }
    return rows;
  }
}

const BLOCKS = '▁▂▃▄▅▆▇█';

/**
 * A drum's loudness over time as up to 11 block characters, one per 70 ms of
 * sound, so a hat is short and a cymbal long.
 */
export function shapeText(data: Float32Array | null, rate: number): string {
  if (!data || data.length === 0) return '';
  let peak = 0;
  let end = 0;
  for (let i = 0; i < data.length; i++) {
    const a = Math.abs(data[i]!);
    peak = Math.max(peak, a);
    if (a > 0.03) end = i + 1;
  }
  if (peak === 0) return '';
  const columns = Math.max(1, Math.min(11, Math.round(end / rate / 0.07)));
  const width = end / columns;
  let text = '';
  for (let c = 0; c < columns; c++) {
    let max = 0;
    for (let i = Math.floor(c * width); i < Math.floor((c + 1) * width); i++) max = Math.max(max, Math.abs(data[i]!));
    text += BLOCKS[Math.max(0, Math.min(7, Math.ceil((max / peak) * 8) - 1))];
  }
  return text;
}
