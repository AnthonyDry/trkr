// The Instruments screen: the slot list on the left; on the right the
// instrument's type, name, sliders and envelope graph. Layout and colours
// follow the Instruments mockup.

import { loadSample, setInstrument, type Command } from '../../core/commands';
import { createInstrument, firstFreeSlot, patternsUsing, SYNTH_KINDS, INSTRUMENT_KINDS, WAVE_MAX, WAVE_STEPS } from '../../core/instruments';
import type { Instrument, Sample, Song } from '../../core/song';
import type { Key } from '../input';
import { Painter, type Segment } from '../painter';
import type { CellBuffer } from '../screen';
import { instrumentColour, NIGHT as T } from '../theme';
import {
  controlsFor,
  ENV_STAGES,
  envelopeShape,
  envValue,
  graphRow,
  hex2,
  withEnvValue,
  type Control,
  type EnvStage,
} from './instrument-params';
import type { PatternScreen } from './pattern';

export type InstrumentsAction =
  | { type: 'command'; command: Command }
  | { type: 'preview'; slot: number; note: number }
  | { type: 'loadSample'; slot: number; path: string }
  | { type: 'message'; text: string; error?: boolean }
  | { type: 'seal' };

const LIST_WIDTH = 30;
const LIST_ROWS = 16;
const GRAPH_ROWS = 6;
const SLIDER_STEPS = 12;
const MAX_NAME = 16;
const PAGE = 16;

/** A row inside a box: its segments, and the background the rest of the row gets. */
interface BoxRow {
  segs: Segment[];
  bg?: string;
}

export class InstrumentsScreen {
  /** The focused field: 'type', 'name', a control id, or 'env.<stage>' / 'mod.<stage>'. */
  focus = 'type';
  /** The step being edited when the wave table is focused. */
  tableStep = 0;
  /** The WAV path being typed, while asking for one. */
  prompt: string | null = null;

  constructor(
    private readonly song: Song,
    /** Shares the current instrument and octave with the pattern screen. */
    private readonly pattern: PatternScreen,
  ) {}

  get slot(): number {
    return this.pattern.instrument;
  }

  get instrument(): Instrument | null {
    return this.song.instruments[this.slot] ?? null;
  }

  /** True while typed characters, Space and Escape belong to a text field. */
  get capturesText(): boolean {
    return this.prompt !== null || this.focus === 'name';
  }

  /** The fields ↑ and ↓ move through, top to bottom. */
  fields(): string[] {
    const inst = this.instrument;
    if (!inst) return ['type'];
    if (inst.kind === 'kit') return ['type', 'name'];
    const controls = controlsFor(inst).flat().filter((c): c is Control => c !== null).map((c) => c.id);
    const env = ENV_STAGES.map((s) => `env.${s}`);
    const mod = inst.kind === 'fm' ? ENV_STAGES.map((s) => `mod.${s}`) : [];
    return ['type', 'name', ...controls, ...env, ...mod];
  }

  handleKey(key: Key, act: (action: InstrumentsAction) => void): boolean {
    if (this.prompt !== null) return this.handlePrompt(key, act);
    const inst = this.instrument;
    const plain = !key.ctrl && !key.alt;

    if (this.focus === 'name' && inst && plain) {
      if (key.name === 'backspace' || key.name === 'delete') {
        this.rename(inst, inst.name.slice(0, -1), act);
        return true;
      }
      if (key.text !== undefined && inst.name.length < MAX_NAME) {
        this.rename(inst, inst.name + key.text, act);
        return true;
      }
    }

    if (plain && (key.name === '[' || key.name === ']')) return this.selectSlot(this.slot + (key.name === ']' ? 1 : -1), act);
    if (plain && (key.name === 'pageup' || key.name === 'pagedown')) return this.selectSlot(this.slot + (key.name === 'pagedown' ? PAGE : -PAGE), act);
    if (plain && (key.name === 'up' || key.name === 'down') && !key.shift) {
      const fields = this.fields();
      const at = Math.max(0, fields.indexOf(this.focus));
      const next = fields[Math.max(0, Math.min(fields.length - 1, at + (key.name === 'down' ? 1 : -1)))]!;
      if (next !== this.focus) act({ type: 'seal' });
      this.focus = next;
      return true;
    }
    if (plain && (key.name === 'left' || key.name === 'right')) {
      this.adjust(key.name === 'right' ? 1 : -1, key.shift, act);
      return true;
    }
    if (key.name === 'enter' && plain) {
      if (this.focus === 'sample' && inst?.kind === 'sample') {
        this.prompt = '';
        return true;
      }
      if (this.focus !== 'name') this.preview(0, act);
      return true;
    }
    if (key.ctrl && key.name === 'd') {
      this.duplicate(act);
      return true;
    }
    if (key.name === 'delete' && plain && inst) {
      act({ type: 'command', command: setInstrument(this.song, this.slot, null) });
      this.focus = 'type';
      return true;
    }
    if (!plain || key.text === undefined) return false;

    if (this.focus === 'table' && inst?.kind === 'wave' && /^[0-9a-f]$/i.test(key.text)) {
      const table = [...inst.table];
      table[this.tableStep] = parseInt(key.text, 16);
      act({ type: 'command', command: setInstrument(this.song, this.slot, { ...inst, table }, `${this.slot}:table`) });
      this.tableStep = (this.tableStep + 1) % WAVE_STEPS;
      return true;
    }
    const octaveShift = { z: -1, x: 0, c: 1 }[key.name];
    if (octaveShift !== undefined) {
      this.preview(octaveShift, act);
      return true;
    }
    if (key.name === 'n') {
      this.create(act);
      return true;
    }
    return false;
  }

  private handlePrompt(key: Key, act: (action: InstrumentsAction) => void): boolean {
    const text = this.prompt ?? '';
    if (key.name === 'escape') this.prompt = null;
    else if (key.name === 'enter') {
      this.prompt = null;
      if (text.trim()) act({ type: 'loadSample', slot: this.slot, path: text });
    } else if (key.name === 'backspace') this.prompt = text.slice(0, -1);
    else if (key.text !== undefined && !key.ctrl && !key.alt) this.prompt = text + key.text;
    else return false;
    return true;
  }

  private selectSlot(slot: number, act: (action: InstrumentsAction) => void): boolean {
    const n = this.song.instruments.length;
    this.pattern.instrument = ((slot % n) + n) % n;
    if (!this.fields().includes(this.focus)) this.focus = 'type';
    this.tableStep = 0;
    act({ type: 'seal' });
    return true;
  }

  private write(act: (action: InstrumentsAction) => void, inst: Instrument | null, mergeKey?: string): void {
    act({ type: 'command', command: setInstrument(this.song, this.slot, inst, mergeKey) });
  }

  private rename(inst: Instrument, name: string, act: (action: InstrumentsAction) => void): void {
    this.write(act, { ...inst, name }, `${this.slot}:name`);
  }

  private adjust(dir: -1 | 1, fine: boolean, act: (action: InstrumentsAction) => void): void {
    const inst = this.instrument;
    if (this.focus === 'type') {
      // Kits are made on the Kits screen, so the picker steps through the synth kinds.
      const kinds = SYNTH_KINDS as readonly string[];
      const at = inst ? kinds.indexOf(inst.kind) : -1;
      const next = SYNTH_KINDS[at < 0 ? (dir > 0 ? 0 : kinds.length - 1) : (at + dir + kinds.length) % kinds.length]!;
      const name = inst && !(INSTRUMENT_KINDS as readonly string[]).includes(inst.name) ? inst.name : next;
      this.write(act, createInstrument(next, name, inst), `${this.slot}:type`);
      return;
    }
    if (!inst || inst.kind === 'kit') return;
    if (this.focus === 'table') {
      this.tableStep = (this.tableStep + dir + WAVE_STEPS) % WAVE_STEPS;
      return;
    }
    const env = /^(env|mod)\.(\w+)$/.exec(this.focus);
    if (env) {
      const stage = env[2] as EnvStage;
      const which = env[1] === 'mod' && inst.kind === 'fm' ? inst.modEnv : inst.env;
      const now = envValue(which, stage);
      const next = Math.max(0, Math.min(0x40, now + dir * (fine ? 1 : 4)));
      if (next === now) return;
      const changed = withEnvValue(which, stage, next);
      const updated = env[1] === 'mod' && inst.kind === 'fm' ? { ...inst, modEnv: changed } : { ...inst, env: changed };
      this.write(act, updated, `${this.slot}:${this.focus}`);
      return;
    }
    if (this.focus === 'loop' && inst.kind === 'sample' && !inst.loop) {
      const length = this.song.samples[inst.sample]?.data.length ?? 0;
      if (length < 2) {
        act({ type: 'message', text: 'Load a sample first', error: true });
        return;
      }
      this.write(act, { ...inst, loop: [0, length] });
      return;
    }
    const control = controlsFor(inst).flat().find((c) => c?.id === this.focus);
    const next = control?.adjust?.(inst, dir, fine);
    if (next) this.write(act, next, `${this.slot}:${this.focus}`);
  }

  private preview(octaveShift: number, act: (action: InstrumentsAction) => void): void {
    const inst = this.instrument;
    if (!inst) {
      act({ type: 'message', text: 'This slot is empty. Press N to make an instrument.', error: true });
      return;
    }
    if (inst.kind === 'sample' && !this.song.samples[inst.sample]) {
      act({ type: 'message', text: 'No sample yet: select SAMPLE and press Enter to load a WAV file', error: true });
      return;
    }
    const octave = Math.max(0, Math.min(9, this.pattern.octave + octaveShift));
    act({ type: 'preview', slot: this.slot, note: (octave + 1) * 12 });
  }

  /** N: a pulse instrument here if the slot is empty, otherwise in the next free slot. */
  private create(act: (action: InstrumentsAction) => void): void {
    const slot = this.instrument ? firstFreeSlot(this.song, this.slot + 1) : this.slot;
    if (slot === null) {
      act({ type: 'message', text: 'All 256 instrument slots are in use', error: true });
      return;
    }
    this.pattern.instrument = slot;
    this.focus = 'type';
    act({ type: 'command', command: setInstrument(this.song, slot, createInstrument('pulse', 'pulse')) });
  }

  private duplicate(act: (action: InstrumentsAction) => void): void {
    const inst = this.instrument;
    if (!inst) return;
    const slot = firstFreeSlot(this.song, this.slot + 1);
    if (slot === null) {
      act({ type: 'message', text: 'All 256 instrument slots are in use', error: true });
      return;
    }
    act({ type: 'command', command: setInstrument(this.song, slot, structuredClone(inst)) });
    act({ type: 'message', text: `Copied ${hex2(this.slot)} to ${hex2(slot)}` });
    this.pattern.instrument = slot;
  }

  /** Builds the command that puts a loaded sample into the current slot's sample instrument. */
  loadSampleCommand(slot: number, sample: Sample): Command | null {
    const inst = this.song.instruments[slot];
    if (inst?.kind !== 'sample') return null;
    const renamed = inst.name === 'sample' || inst.name === '' ? { ...inst, name: sample.name.slice(0, MAX_NAME) } : inst;
    const { loop: _loop, ...withoutLoop } = renamed;
    void _loop;
    return loadSample(this.song, slot, sample, withoutLoop);
  }

  // --- Drawing ---------------------------------------------------------------

  hints(): [string, string][] {
    if (this.prompt !== null) return [['Enter', 'load'], ['Esc', 'cancel']];
    return [['Tab', 'screens'], ['↑↓', 'select'], ['←→', 'adjust'], ['Shift+←→', 'fine'], ['Enter', 'audition']];
  }

  statusChip(): Segment {
    const inst = this.instrument;
    return inst
      ? [` ${hex2(this.slot)} ${inst.name} `, T.bg, instrumentColour(this.slot), true]
      : [` ${hex2(this.slot)} empty `, T.label, T.chip, true];
  }

  draw(buf: CellBuffer, top: number): void {
    const inst = this.instrument;
    const colour = instrumentColour(this.slot);
    const info = new Painter(buf, top, T.text, T.bg);
    info.put(' INSTRUMENT ', T.label).put(` ${hex2(this.slot)} `, T.bg, inst ? colour : T.dim, true);
    if (inst) {
      info.put(` ${inst.name}`, T.bright, T.bg, true).put(`  ·  ${inst.kind}`, T.label);
      const used = patternsUsing(this.song, this.slot);
      info.right([[`used in ${used} pattern${used === 1 ? '' : 's'} `, T.label, T.bg]]);
    } else {
      info.put(' empty', T.label);
    }

    const editWidth = Math.max(40, buf.width - LIST_WIDTH - 1);
    const title = inst ? `EDIT · ${hex2(this.slot)} ${inst.name}` : `EDIT · ${hex2(this.slot)}`;
    const list = this.listRows();
    this.drawBox(buf, 0, top + 2, LIST_WIDTH, 'INSTRUMENTS', T.label, list);
    const edit = this.editRows(editWidth - 4, colour);
    while (edit.length < list.length) edit.push({ segs: [] });
    this.drawBox(buf, LIST_WIDTH + 1, top + 2, editWidth, title, T.bright, edit);
  }

  private listRows(): BoxRow[] {
    const song = this.song;
    const start = Math.max(0, Math.min(song.instruments.length - LIST_ROWS, this.slot - 7));
    const rows: BoxRow[] = [];
    for (let slot = start; slot < start + LIST_ROWS; slot++) {
      const inst = song.instruments[slot];
      const on = slot === this.slot;
      const bg = on ? T.chip : T.bg;
      if (inst) {
        rows.push({
          bg,
          segs: [
            [on ? '▸' : ' ', T.accent, bg, true],
            [hex2(slot), instrumentColour(slot), bg, true],
            [` ${inst.name.slice(0, 10).padEnd(10)}`, on ? T.bright : T.text, bg],
            [inst.kind, T.label, bg],
          ],
        });
      } else {
        rows.push({ bg, segs: [[on ? '▸' : ' ', T.accent, bg, true], [hex2(slot), T.dim, bg], [' ·', T.dim, bg]] });
      }
    }
    rows.push({ segs: [] });
    rows.push({
      segs: [
        ['[ ]', T.bright, T.bg, true],
        [' slot  ', T.label, T.bg],
        ['N', T.bright, T.bg, true],
        [' new  ', T.label, T.bg],
        ['Del', T.bright, T.bg, true],
        [' clear', T.label, T.bg],
      ],
    });
    return rows;
  }

  private editRows(width: number, colour: string): BoxRow[] {
    const inst = this.instrument;
    const rows: BoxRow[] = [];
    const add = (...segs: Segment[]) => rows.push({ segs });
    const label = (text: string, focused: boolean): Segment => [text, focused ? T.bright : T.label, T.bg, focused];

    const typeRow: Segment[] = [label('TYPE   ', this.focus === 'type')];
    INSTRUMENT_KINDS.forEach((kind, i) => {
      if (i) typeRow.push([' ', T.text, T.bg]);
      typeRow.push(inst?.kind === kind ? [` ${kind} `, T.bg, colour, true] : [` ${kind} `, T.label, T.chip]);
    });
    add(...typeRow);
    add();

    if (!inst) {
      add(['Empty slot.', T.bright, T.bg, true]);
      add(['Pick a type with ←→, or press N for a pulse instrument.', T.label, T.bg]);
      return rows;
    }

    const naming = this.focus === 'name';
    add(label('NAME   ', naming), [inst.name, T.bright, T.bg, true], ...(naming ? [[' ', T.bg, T.bright] as Segment] : []));
    add();
    if (inst.kind === 'kit') {
      add(['Kit instruments are edited on the Kits screen, which arrives in phase 5.', T.label, T.bg]);
      return rows;
    }

    for (const pair of controlsFor(inst)) add(...pair.flatMap((c) => this.controlSegments(c, inst, colour)));
    add();

    const env = this.focus.startsWith('mod.') && inst.kind === 'fm' ? inst.modEnv : inst.env;
    if (this.focus === 'table' && inst.kind === 'wave') {
      const value = inst.table[this.tableStep] ?? 0;
      add(['WAVE TABLE', T.label, T.bg, true], ['       STEP ', T.label, T.bg], [hex2(this.tableStep), T.bright, T.bg, true],
        ['   VALUE ', T.label, T.bg], [value.toString(16).toUpperCase(), T.bright, T.bg, true], ['   0–F sets  ←→ moves', T.label, T.bg]);
      const heights = inst.table.map((v) => ((v + 1) / (WAVE_MAX + 1)) * GRAPH_ROWS * 8);
      for (let r = 0; r < GRAPH_ROWS; r++) {
        const text = graphRow(heights, r, GRAPH_ROWS);
        rows.push({
          bg: T.panel,
          segs: [...text].map((ch, x): Segment => [ch, colour, x === this.tableStep ? T.sel : T.panel]),
        });
      }
      add(...Array.from({ length: WAVE_STEPS }, (_, x): Segment => (x === this.tableStep ? ['▲', T.accent, T.bg, true] : ['─', T.dim, T.bg])));
    } else {
      add(...this.envelopeHeader(inst));
      const { heights, marks } = envelopeShape(env, width);
      for (let r = 0; r < GRAPH_ROWS; r++) rows.push({ bg: T.panel, segs: [[graphRow(heights, r, GRAPH_ROWS), colour, T.panel]] });
      const at = new Map(Object.entries(marks).map(([k, x]) => [x, k]));
      add(...Array.from({ length: width }, (_, x): Segment => (at.has(x) ? [at.get(x)!, T.label, T.bg, true] : ['─', T.dim, T.bg])));
    }
    add();

    if (this.prompt !== null) {
      add(['FILE     ', T.bright, T.bg, true], [this.prompt.slice(-(width - 10)), T.bright, T.bg], [' ', T.bg, T.bright]);
    } else {
      add(['PREVIEW  ', T.label, T.bg], [' Z ', T.bright, T.chip, true], [' ', T.text, T.bg], [' X ', T.bright, T.chip, true],
        [' ', T.text, T.bg], [' C ', T.bright, T.chip, true], ['  play a note to hear it', T.label, T.bg]);
    }
    return rows;
  }

  private controlSegments(control: Control | null, inst: Instrument, colour: string): Segment[] {
    if (!control) return [[' '.repeat(28), T.text, T.bg]];
    const focused = this.focus === control.id;
    const head: Segment = [control.label.padEnd(10), focused ? T.bright : T.label, T.bg, focused];
    if (control.id === 'sample') {
      const sample = inst.kind === 'sample' ? this.song.samples[inst.sample] : undefined;
      const text = sample ? sample.name : 'Enter: load WAV';
      return [head, [text.slice(0, 16).padEnd(16), sample ? T.bright : T.label, focused ? T.edit : T.bg, !!sample], ['  ', T.text, T.bg]];
    }
    const value = control.value(inst);
    if (!control.fraction) {
      const fg = control.id === 'table' ? colour : T.bright;
      return [head, [value.slice(0, 16).padEnd(16), fg, focused ? T.edit : T.bg, control.id !== 'table'], ['  ', T.text, T.bg]];
    }
    const filled = Math.round(control.fraction(inst) * SLIDER_STEPS);
    return [
      head,
      focused ? [value.padStart(3), T.bg, T.bright, true] : [value.padStart(3), T.bright, T.bg, true],
      [' ', T.text, T.bg],
      ['━'.repeat(filled), colour, T.bg],
      ['─'.repeat(SLIDER_STEPS - filled), T.dim, T.bg],
      ['  ', T.text, T.bg],
    ];
  }

  private envelopeHeader(inst: Exclude<Instrument, { kind: 'kit' }>): Segment[] {
    const stages = (prefix: 'env' | 'mod', env: typeof inst.env, gap: string): Segment[] =>
      ENV_STAGES.flatMap((stage, i): Segment[] => {
        const focused = this.focus === `${prefix}.${stage}`;
        const value = hex2(envValue(env, stage));
        return [
          [`${i ? gap : ''}${stage[0]!.toUpperCase()} `, T.label, T.bg],
          focused ? [value, T.bg, T.bright, true] : [value, T.bright, T.bg, true],
        ];
      });
    if (inst.kind === 'fm') {
      return [['ENV  ', T.label, T.bg, true], ...stages('env', inst.env, ' '), ['    MOD  ', T.label, T.bg, true], ...stages('mod', inst.modEnv, ' ')];
    }
    return [['ENVELOPE', T.label, T.bg, true], [' '.repeat(17), T.text, T.bg], ...stages('env', inst.env, '   ')];
  }

  private drawBox(buf: CellBuffer, x: number, y: number, width: number, title: string, titleColour: string, rows: BoxRow[]): void {
    const line = (i: number) => {
      const p = new Painter(buf, y + i, T.text, T.bg);
      p.x = x;
      return p;
    };
    line(0).put('╭─ ', T.border).put(title, titleColour, T.bg, true).put(` ${'─'.repeat(Math.max(0, width - 5 - [...title].length))}╮`, T.border);
    rows.forEach((row, i) => {
      const p = line(i + 1).put('│ ', T.border);
      for (const [text, fg, bg, bold] of row.segs) p.put(text, fg, bg, bold);
      if (p.x < x + width - 2) p.put(' '.repeat(x + width - 2 - p.x), T.text, row.bg ?? T.bg);
      p.x = x + width - 2;
      p.put(' │', T.border);
    });
    line(rows.length + 1).put(`╰${'─'.repeat(width - 2)}╯`, T.border);
  }
}
