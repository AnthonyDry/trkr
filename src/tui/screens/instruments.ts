// The Instruments screen: the slot list on the left; on the right a box
// per section: INSTRUMENT (type, name and preset), SOUND (the kind's sliders),
// OSCILLATORS (analog only), FILTER, EFFECTS and ENVELOPE (or the wave
// table); a kit has KIT instead of the sound boxes. Tab moves from the
// list through the boxes and back. EFFECTS has a chip per effect, lit
// while it is heard, and shows the controls of one of them at a time.
// Colours follow the Instruments mockup.

import { loadSample, setInstrument, type Command } from '../../core/commands';
import { createInstrument, createKitInstrument, createPluginInstrument, firstFreeSlot, fxOn, isKitInstrumentName, kitInstrumentName, MAX_NAME, fxSwitchedOff, patternsUsing, toggleFx, INSTRUMENT_KINDS, WAVE_MAX, WAVE_STEPS } from '../../core/instruments';
import { applyPreset, isPresetName, presetIndex, PRESETS } from '../../core/presets';
import { builtInKits, DRUM_COUNT, FIRST_DRUM_NOTE, PAD_LABELS, type KitDefinition } from '../../engine/kits/registry';
import { FX_NAMES, isSynth, type Envelope, type FxName, type Instrument, type PluginInstrument, type Sample, type Song, type SynthInstrument } from '../../core/song';
import { shortPluginName } from '../../plugins/install';
import type { InstrumentCatalog } from '../../plugins/api';
import type { RegisteredInstrument } from '../../plugins/registry';
import { defaultParams } from '../../plugins/run';
import { boxColours, drawBox, type BoxRow } from '../box';
import { InstrumentPicker } from '../instrument-picker';
import { instrumentKey, pianoKeyLabel, pianoOffset } from '../keymap';
import type { Key } from '../input';
import type { Segment } from '../painter';
import type { CellBuffer } from '../screen';
import { instrumentColour, theme as T } from '../theme';
import {
  allControlsFor,
  ALL_FX_CONTROLS,
  controlsFor,
  PLUGIN_FX,
  pluginControlsFor,
  filterControlsFor,
  oscRowsFor,
  fxControlsFor,
  FX_CONTROL_ROWS,
  FX_TABS,
  ENV_STAGES,
  envelopeShape,
  envValue,
  graphRow,
  hex2,
  withEnvValue,
  type Control,
  type EnvStage,
  type OscRow,
} from './instrument-params';
import type { PatternScreen } from './pattern';

export type InstrumentsAction =
  | { type: 'editor'; slot: number; edit: NonNullable<InstrumentCatalog['edit']> }
  | { type: 'command'; command: Command }
  | { type: 'preview'; slot: number; note: number }
  | { type: 'loadSample'; slot: number; path: string }
  | { type: 'message'; text: string; error?: boolean }
  | { type: 'seal' };

const LIST_WIDTH = 30;
/** The fewest slots the list shows, however short the terminal. */
const MIN_LIST_ROWS = 4;
const GRAPH_ROWS = 6;
/** How tall the graph grows on a tall terminal; past this the ENVELOPE box gets blank rows. */
const MAX_GRAPH_ROWS = 12;
const SLIDER_STEPS = 12;
const PAGE = 16;
/** What the bottom bar says Tab moves to. */
const SECTION_HINTS: Record<EditSection, string> = { inst: 'instrument', kit: 'kit', sound: 'sound', osc: 'oscillators', filter: 'filter', fx: 'effects', env: 'envelope' };
const BOX_TITLES: Record<EditSection, string> = { inst: 'INSTRUMENT', kit: 'KIT', sound: 'SOUND', osc: 'OSCILLATORS', filter: 'FILTER', fx: 'EFFECTS', env: 'ENVELOPE' };

export type InstrumentsArea = 'list' | 'edit';

/**
 * The parts of the edit box Tab steps through, top to bottom. ↑↓ still run
 * through every field, so nothing is a dead end; Tab is the quick way to
 * the filter, the effects or the envelope.
 */
export const EDIT_SECTIONS = ['inst', 'kit', 'sound', 'osc', 'filter', 'fx', 'env'] as const;
export type EditSection = (typeof EDIT_SECTIONS)[number];

/** An entry on the TYPE row: a built-in kind or a plugin's instrument type. */
type TypeChoice = { label: string; kind: (typeof INSTRUMENT_KINDS)[number]; plugin?: undefined } | { label: string; kind?: undefined; plugin: RegisteredInstrument };

const ids = (rows: [Control | null, Control | null][]): string[] => rows.flat().filter((c): c is Control => c !== null).map((c) => c.id);

/** Columns the TYPE label takes, before the first kind. */
const TYPE_LABEL = 5;

/**
 * Which kinds the TYPE row shows in `room` columns. Each kind is a chip
 * two wider than its name. They sit a space apart when they all fit, side
 * by side when only that fits, and otherwise the row shows as many as fit
 * around the selected one, keeping a column each side for the ‹ › marks
 * that say there are more. So the row works at any width.
 */
export function typeWindow(kinds: readonly string[], selected: number, room: number): { first: number; last: number; gap: boolean } {
  const chip = (i: number) => kinds[i]!.length + 2;
  const all = kinds.reduce((n, _, i) => n + chip(i), 0);
  if (all + kinds.length - 1 <= room) return { first: 0, last: kinds.length - 1, gap: true };
  if (all <= room) return { first: 0, last: kinds.length - 1, gap: false };
  const at = Math.max(0, Math.min(kinds.length - 1, selected));
  let first = at;
  let last = at;
  const used = () => {
    let n = 0;
    for (let i = first; i <= last; i++) n += chip(i);
    return n + (first > 0 ? 1 : 0) + (last < kinds.length - 1 ? 1 : 0);
  };
  // Grow to the right first, then the left, while the next kind still fits.
  for (let grew = true; grew; ) {
    grew = false;
    if (last < kinds.length - 1) {
      last++;
      if (used() <= room) grew = true;
      else last--;
    }
    if (first > 0) {
      first--;
      if (used() <= room) grew = true;
      else first++;
    }
  }
  return { first, last, gap: false };
}

/** True for a name trkr gave the instrument itself, which follows its type, kit or preset. */
function isDefaultName(name: string, kits: readonly KitDefinition[]): boolean {
  return name === '' || (INSTRUMENT_KINDS as readonly string[]).includes(name) || isKitInstrumentName(name, kits) || isPresetName(name);
}

/** Columns the PRESET field takes on the NAME row: label, ‹ name ›, and " n/n". */
const PRESET_WIDTH = 'PRESET '.length + MAX_NAME + 4 + ' 0/0'.length;


export class InstrumentsScreen {
  picker: InstrumentPicker | null = null;
  /** Where the keys go: the slot list or the edit box. */
  area: InstrumentsArea = 'list';
  /**
   * The focused field in the edit box: 'type', 'name', 'preset', 'kit', a control id,
   * 'fxtab' (the row of effect chips) or 'env.<stage>' / 'mod.<stage>' /
   * 'flt.<stage>'.
   */
  focus = 'type';
  /** The effect whose controls the EFFECTS box shows. */
  fxTab: FxName = 'drive';
  private readonly kits = builtInKits();
  /** The step being edited when the wave table is focused. */
  tableStep = 0;
  /** The WAV path being typed, while asking for one. */
  prompt: string | null = null;
  /**
   * The preset last picked per slot, so ←→ goes on from it after a
   * setting has been changed and the sound no longer matches a preset.
   */
  private readonly lastPreset = new Map<number, number>();

  constructor(
    private readonly song: Song,
    /** Shares the current instrument and octave with the pattern screen. */
    private readonly pattern: PatternScreen,
    /** Instrument types the loaded plugins added; they follow the built-in kinds on the TYPE row. */
    private readonly pluginTypes: readonly RegisteredInstrument[] = [],
  ) {}

  /** The type a plugin instrument plays, or undefined while its plugin isn't loaded. */
  private pluginType(inst: PluginInstrument): RegisteredInstrument | undefined {
    return this.pluginTypes.find((t) => t.plugin === inst.plugin && (t.type.id === inst.instrument || t.type.aliases?.includes(inst.instrument)));
  }

  /** What the TYPE row offers: the built-in kinds, then each plugin instrument type. */
  private typeChoices(): TypeChoice[] {
    return [...INSTRUMENT_KINDS.map((kind): TypeChoice => ({ label: kind, kind })), ...this.pluginTypes.map((plugin): TypeChoice => ({ label: plugin.type.name, plugin }))];
  }

  /** Where the instrument is among typeChoices(), or -1 (an empty slot, or a plugin that isn't loaded). */
  private typeIndex(inst: Instrument | null): number {
    if (!inst) return -1;
    if (inst.kind !== 'plugin') return (INSTRUMENT_KINDS as readonly string[]).indexOf(inst.kind);
    const registered = this.pluginType(inst);
    const at = registered ? this.pluginTypes.indexOf(registered) : -1;
    return at < 0 ? -1 : INSTRUMENT_KINDS.length + at;
  }

  /** A name trkr gave the instrument itself, which follows its type, kit or preset. */
  private isDefaultName(name: string): boolean {
    return isDefaultName(name, this.kits) || this.pluginTypes.some((t) => t.type.name === name);
  }

  /** The SOUND grid: the kind's sliders, or a plugin type's params with volume and transpose. */
  private controlRows(inst: Instrument): [Control | null, Control | null][] {
    if (inst.kind !== 'plugin') return controlsFor(inst);
    const type = this.pluginType(inst)?.type;
    const source = type?.catalog?.entries.find((entry) => entry.id === inst.params.id);
    const rows = pluginControlsFor(type?.catalog?.edit ? [] : source?.params ?? type?.params ?? []);
    const output = rows[0]?.[1];
    if (type?.catalog && output) rows[0]![1] = { ...output, label: 'OUTPUT' };
    if (type?.catalog?.edit) return rows.map(([, control]) => [control, null]);
    return rows;
  }

  /** The EFFECTS tabs an instrument has: all of them on a synth, the ones with tails on a plugin. */
  private fxTabs(inst: Instrument): readonly FxName[] {
    return inst.kind === 'plugin' ? PLUGIN_FX : FX_NAMES;
  }

  /** The EFFECTS tab shown: the one picked, if this instrument has it. */
  private shownFx(inst: Instrument): FxName {
    const tabs = this.fxTabs(inst);
    return tabs.includes(this.fxTab) ? this.fxTab : tabs[0]!;
  }

  get slot(): number {
    return this.pattern.instrument;
  }

  get instrument(): Instrument | null {
    return this.song.instruments[this.slot] ?? null;
  }

  /** True while typed characters, Space and Escape belong to a text field. */
  get capturesText(): boolean {
    return this.prompt !== null || (this.area === 'edit' && this.focus === 'name');
  }

  /** The fields of each section of the edit box; sections an instrument doesn't have are left out. */
  sections(): [EditSection, string[]][] {
    const inst = this.instrument;
    if (!inst) return [['inst', ['type']]];
    if (inst.kind === 'kit') return [['inst', ['type', 'name']], ['kit', ['kit']]];
    if (inst.kind === 'plugin') {
      // A plugin that isn't loaded has nothing to edit but its name: its settings stay as saved.
      if (!this.pluginType(inst)) return [['inst', ['type', 'name']]];
      return [
        ['inst', ['type', 'name']],
        ['sound', [...(this.pluginType(inst)?.type.catalog?.edit ? (inst.params.id ? ['editor', 'choose'] : ['choose']) : []), ...ids(this.controlRows(inst))]],
        ['fx', ['fxtab', ...ids(fxControlsFor(inst, this.shownFx(inst)))]],
      ];
    }
    const env = ENV_STAGES.map((s) => `env.${s}`);
    const mod = inst.kind === 'fm' ? ENV_STAGES.map((s) => `mod.${s}`) : [];
    const flt = ENV_STAGES.map((s) => `flt.${s}`);
    const osc = oscRowsFor(inst).flatMap((r) => r.controls.map((c) => c.id));
    return [
      ['inst', ['type', 'name', 'preset']],
      ['sound', ids(controlsFor(inst))],
      ...(osc.length ? [['osc', osc] as [EditSection, string[]]] : []),
      ['filter', ids(filterControlsFor(inst))],
      ['fx', ['fxtab', ...ids(fxControlsFor(inst, this.shownFx(inst)))]],
      ['env', [...env, ...mod, ...flt]],
    ];
  }

  /** The fields ↑ and ↓ move through, top to bottom. */
  fields(): string[] {
    return this.sections().flatMap(([, fields]) => fields);
  }

  /** The section holding the focused field. */
  get section(): EditSection {
    return this.sections().find(([, fields]) => fields.includes(this.focus))?.[0] ?? 'inst';
  }

  /**
   * Tab and Shift+Tab: from the list into the edit box (where it was), then
   * to the first field of each section in turn, and from the last back to
   * the list. Shift+Tab goes the other way.
   */
  private tab(dir: -1 | 1): void {
    const sections = this.sections();
    if (this.area === 'list') {
      this.area = 'edit';
      if (dir < 0) this.focus = sections.at(-1)![1][0]!;
      return;
    }
    const at = sections.findIndex(([name]) => name === this.section) + dir;
    const next = sections[at];
    if (next) this.focus = next[1][0]!;
    else this.area = 'list';
  }

  handleKey(key: Key, act: (action: InstrumentsAction) => void): boolean {
    if (this.picker) {
      const picked = this.picker.handleKey(key);
      if (!picked) return true;
      this.picker = null;
      const inst = this.instrument;
      if (picked === 'close' || inst?.kind !== 'plugin' || inst.params.id === picked.id) return true;
      const type = this.pluginType(inst)?.type;
      const old = type?.catalog?.entries.find((entry) => entry.id === inst.params.id);
      const automatic = inst.name === type?.name || inst.name === old?.name.slice(0, MAX_NAME).trimEnd();
      const name = automatic ? picked.name.slice(0, MAX_NAME).trimEnd() : inst.name;
      this.write(act, createPluginInstrument(inst.plugin, type?.id ?? inst.instrument, name, { ...(type?.catalog?.edit ? {} : defaultParams(picked)), id: picked.id }, inst));
      return true;
    }
    if (this.prompt !== null) return this.handlePrompt(key, act);
    const inst = this.instrument;
    const plain = !key.ctrl && !key.alt;
    const editing = this.area === 'edit';

    if (editing && this.focus === 'name' && inst && plain) {
      if (key.name === 'backspace' || key.name === 'delete') {
        this.rename(inst, inst.name.slice(0, -1), act);
        return true;
      }
      if (key.text !== undefined && inst.name.length < MAX_NAME) {
        this.rename(inst, inst.name + key.text, act);
        return true;
      }
    }

    if (key.name === 'tab' && plain) {
      this.tab(key.shift ? -1 : 1);
      act({ type: 'seal' });
      return true;
    }
    const slotStep = plain && key.text !== undefined ? instrumentKey(key.text) : null;
    if (slotStep) return this.selectSlot(this.slot + slotStep, act);
    if (plain && (key.name === 'pageup' || key.name === 'pagedown')) return this.selectSlot(this.slot + (key.name === 'pagedown' ? PAGE : -PAGE), act);
    if (plain && (key.name === 'up' || key.name === 'down') && !key.shift) {
      const dir = key.name === 'down' ? 1 : -1;
      if (!editing) return this.selectSlot(this.slot + dir, act);
      const fields = this.fields();
      const at = Math.max(0, fields.indexOf(this.focus));
      const next = fields[Math.max(0, Math.min(fields.length - 1, at + dir))]!;
      if (next !== this.focus) act({ type: 'seal' });
      this.focus = next;
      return true;
    }
    if (plain && (key.name === 'left' || key.name === 'right')) {
      if (editing) this.adjust(key.name === 'right' ? 1 : -1, key.shift, act);
      return true;
    }
    if (key.name === 'enter' && plain) {
      if (!editing) {
        this.area = 'edit';
        return true;
      }
      if (['type', 'choose', 'editor'].includes(this.focus) && inst?.kind === 'plugin') {
        const type = this.pluginType(inst)?.type;
        if (type?.catalog) {
          act({ type: 'seal' });
          if (this.focus === 'editor' && type.catalog.edit && inst.params.id) {
            act({ type: 'editor', slot: this.slot, edit: type.catalog.edit });
            return true;
          }
          this.picker = new InstrumentPicker(type.catalog, String(inst.params.id ?? ''), `${type.name.toUpperCase()} INSTRUMENT · ${hex2(this.slot)}`);
          return true;
        }
      }
      if (this.focus === 'sample' && inst?.kind === 'sample') {
        this.prompt = '';
        return true;
      }
      if (this.focus === 'fxtab' && inst && inst.kind !== 'kit') {
        this.write(act, toggleFx(inst, this.shownFx(inst)));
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

    if (editing && this.focus === 'table' && inst?.kind === 'wave' && /^[0-9a-f]$/i.test(key.text)) {
      const table = [...inst.table];
      table[this.tableStep] = parseInt(key.text, 16);
      act({ type: 'command', command: setInstrument(this.song, this.slot, { ...inst, table }, `${this.slot}:table`) });
      this.tableStep = (this.tableStep + 1) % WAVE_STEPS;
      return true;
    }
    const offset = pianoOffset(key.text);
    // On a kit, the bottom piano row plays its drums, as on the Kits screen.
    if (inst?.kind === 'kit' && offset !== null && offset < DRUM_COUNT) {
      act({ type: 'preview', slot: this.slot, note: FIRST_DRUM_NOTE + offset });
      return true;
    }
    // The first, third and fifth keys of the bottom piano row: Z X C on QWERTY.
    const octaveShift = offset === null ? undefined : ({ 0: -1, 2: 0, 4: 1 } as Record<number, number>)[offset];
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

  /**
   * ←→ on PRESET: the next or previous preset of the kind, from the one the
   * sound matches (or was last picked). A name trkr gave follows the preset;
   * one the user typed stays.
   */
  private pickPreset(inst: SynthInstrument, dir: -1 | 1, act: (action: InstrumentsAction) => void): void {
    const presets = PRESETS[inst.kind];
    const matched = presetIndex(inst);
    const from = matched >= 0 ? matched : (this.lastPreset.get(this.slot) ?? -1);
    const at = from < 0 ? (dir > 0 ? 0 : presets.length - 1) : (from + dir + presets.length) % presets.length;
    const preset = presets[at]!;
    const next = applyPreset(inst, preset);
    if (this.isDefaultName(inst.name)) next.name = preset.name;
    this.lastPreset.set(this.slot, at);
    this.write(act, next, `${this.slot}:preset`);
    act({ type: 'message', text: `${preset.name}: ${preset.about}` });
  }

  private rename(inst: Instrument, name: string, act: (action: InstrumentsAction) => void): void {
    this.write(act, { ...inst, name }, `${this.slot}:name`);
  }

  private adjust(dir: -1 | 1, fine: boolean, act: (action: InstrumentsAction) => void): void {
    const inst = this.instrument;
    if (this.focus === 'type') {
      const choices = this.typeChoices();
      const at = this.typeIndex(inst);
      const choice = choices[at < 0 ? (dir > 0 ? 0 : choices.length - 1) : (at + dir + choices.length) % choices.length]!;
      const keepName = inst && !this.isDefaultName(inst.name) ? inst.name : null;
      if (choice.plugin) {
        const { plugin, type } = choice.plugin;
        this.write(act, createPluginInstrument(plugin, type.id, keepName ?? type.name, defaultParams(type), inst), `${this.slot}:type`);
        return;
      }
      const next = choice.kind;
      if (next === 'kit') {
        // A new kit starts as the first built-in kit; KIT below picks another.
        const kit = this.kits[0]!;
        this.write(act, createKitInstrument(kit, keepName ?? kitInstrumentName(kit)), `${this.slot}:type`);
      } else {
        this.write(act, createInstrument(next, keepName ?? next, inst), `${this.slot}:type`);
      }
      return;
    }
    if (this.focus === 'preset' && isSynth(inst)) {
      this.pickPreset(inst, dir, act);
      return;
    }
    if (this.focus === 'kit' && inst?.kind === 'kit') {
      const at = Math.max(0, this.kits.findIndex((k) => k.id === inst.kit.id));
      const kit = this.kits[(at + dir + this.kits.length) % this.kits.length]!;
      const name = this.isDefaultName(inst.name) ? kitInstrumentName(kit) : inst.name;
      this.write(act, createKitInstrument(kit, name), `${this.slot}:kit`);
      return;
    }
    if (!inst || inst.kind === 'kit') return;
    if (inst.kind === 'plugin' && !this.pluginType(inst)) return; // nothing to edit until the plugin is installed
    if (this.focus === 'fxtab') {
      const tabs = this.fxTabs(inst);
      const at = tabs.indexOf(this.shownFx(inst));
      this.fxTab = tabs[(at + dir + tabs.length) % tabs.length]!;
      act({ type: 'seal' });
      return;
    }
    if (inst.kind === 'plugin') {
      const control = [...this.controlRows(inst).flat(), ...ALL_FX_CONTROLS].find((c) => c?.id === this.focus);
      const next = control?.adjust?.(inst, dir, fine);
      if (next) this.write(act, next, `${this.slot}:${this.focus}`);
      return;
    }
    if (this.focus === 'table') {
      this.tableStep = (this.tableStep + dir + WAVE_STEPS) % WAVE_STEPS;
      return;
    }
    const env = /^(env|mod|flt)\.(\w+)$/.exec(this.focus);
    if (env) {
      const stage = env[2] as EnvStage;
      const which = this.envelopeFor(inst, env[1]!);
      const now = envValue(which, stage);
      const next = Math.max(0, Math.min(0x40, now + dir * (fine ? 1 : 4)));
      if (next === now) return;
      const changed = withEnvValue(which, stage, next);
      // The filter's envelope starts as a copy of the volume envelope the first time it is changed.
      const updated =
        env[1] === 'mod' && inst.kind === 'fm' ? { ...inst, modEnv: changed } : env[1] === 'flt' ? { ...inst, cutoffEnv: changed } : { ...inst, env: changed };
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
    const control = allControlsFor(inst).find((c) => c.id === this.focus);
    const next = control?.adjust?.(inst, dir, fine);
    if (next) this.write(act, next, `${this.slot}:${this.focus}`);
  }

  /** The envelope behind a field prefix: the volume envelope, FM's modulator envelope, or the filter's (the volume envelope until it has its own). */
  private envelopeFor(inst: SynthInstrument, prefix: string): Envelope {
    if (prefix === 'mod' && inst.kind === 'fm') return inst.modEnv;
    if (prefix === 'flt') return inst.cutoffEnv ?? inst.env;
    return inst.env;
  }

  private preview(octaveShift: number, act: (action: InstrumentsAction) => void): void {
    const inst = this.instrument;
    if (!inst) {
      act({ type: 'message', text: 'This slot is empty. Press N to make an instrument.', error: true });
      return;
    }
    if (inst.kind === 'plugin' && !this.pluginType(inst)) {
      act({ type: 'message', text: `${inst.plugin} isn't installed: trkr plugin add ${shortPluginName(inst.plugin)}`, error: true });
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
    if (this.picker) return this.picker.hints();
    if (this.lit === 'editor' || this.lit === 'choose') return [['Enter', this.lit === 'editor' ? 'open' : 'choose synth'], ['↑↓', 'setting'], ['Tab', 'effects']];
    if (this.lit === 'type' && this.instrument?.kind === 'plugin' && this.pluginType(this.instrument)?.type.catalog) {
      return [['←→', 'type'], ['Enter', 'choose synth'], ['Tab', 'sound']];
    }
    if (this.prompt !== null) return [['Enter', 'load'], ['Esc', 'cancel']];
    if (this.area === 'list') {
      return [['Tab', 'edit'], ['↑↓', 'slot'], ['N', 'new'], ['Enter', 'edit'], [this.previewKeys(), 'audition']];
    }
    const next = this.sections().map(([name]) => name);
    const after = next[next.indexOf(this.section) + 1];
    const tab: [string, string] = ['Tab', after ? SECTION_HINTS[after] : 'list'];
    if (this.focus === 'fxtab') return [tab, ['↑↓', 'setting'], ['←→', 'effect'], ['Enter', 'on/off']];
    if (this.focus === 'preset') return [tab, ['↑↓', 'setting'], ['←→', 'preset'], ['Enter', 'audition']];
    return [tab, ['↑↓', 'setting'], ['←→', 'adjust'], ['Shift+←→', 'fine'], ['Enter', 'audition']];
  }

  private previewKeys(): string {
    return this.instrument?.kind === 'kit' ? `${pianoKeyLabel(0)}–${pianoKeyLabel(11)}` : `${pianoKeyLabel(0)} ${pianoKeyLabel(2)} ${pianoKeyLabel(4)}`;
  }

  /** The focused field as drawn: nothing is lit while the list has the keys. */
  private get lit(): string {
    return this.area === 'edit' ? this.focus : '';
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
    const editWidth = Math.max(40, buf.width - LIST_WIDTH - 1);
    // The list runs to the bottom of the space the screen has, like the boxes beside it:
    // every row but its borders, the blank line and the key footer is a slot.
    const list = this.listRows(Math.max(MIN_LIST_ROWS, buf.height - top - 6));
    const listBox = boxColours(this.area === 'list');
    drawBox(buf, 0, top, LIST_WIDTH, 'INSTRUMENTS', listBox.title, list, listBox.border);
    const x = LIST_WIDTH + 1;
    const inner = editWidth - 4;
    const room = buf.height - top - 2;
    const used = patternsUsing(this.song, this.slot);
    const instTitle = inst ? `INSTRUMENT · ${hex2(this.slot)} · used in ${used} pattern${used === 1 ? '' : 's'}` : `INSTRUMENT · ${hex2(this.slot)}`;

    if (!inst || inst.kind === 'kit') {
      // An empty slot has only the INSTRUMENT box, a kit a KIT box under it:
      // there is nothing to filter or shape.
      const boxes: [string, BoxRow[], ReturnType<typeof boxColours>][] = [
        [instTitle, this.instrumentRows(colour, inner), boxColours(this.area === 'edit' && this.section === 'inst')],
      ];
      if (inst) boxes.push(['KIT', this.kitRows(inst, colour), boxColours(this.area === 'edit' && this.section === 'kit')]);
      this.stack(buf, x, top, editWidth, room, boxes);
      return;
    }

    if (inst.kind === 'plugin') {
      this.drawPlugin(buf, inst, x, top, editWidth, room, instTitle, colour);
      return;
    }

    // A synth or sample gets a box per section, stacked, so Tab moves the
    // accent border from box to box. On short terminals the graph gives up
    // rows first (down to one), then the preview line, then the graph's axis,
    // and last the graph's final row. At MIN_HEIGHT (34) every type keeps
    // its axis and at least one graph row; analog, with its OSCILLATORS
    // box, is the tightest. On tall ones the graph grows, and the ENVELOPE
    // box runs down level with the list.
    const table = this.focus === 'table' && inst.kind === 'wave';
    // The wave table is a SOUND setting, but its keys work on the graph, so that box gets the border.
    const lit = (section: EditSection) => boxColours(this.area === 'edit' && (table ? section === 'env' : section === this.section));
    const sectionRows = (section: EditSection, graphRows: number, axis: boolean, preview: boolean): BoxRow[] => {
      switch (section) {
        case 'inst':
        case 'kit':
          return this.instrumentRows(colour, inner);
        case 'sound':
          return this.soundRows(inst, inner, preview, colour);
        case 'osc':
          return this.oscRows(oscRowsFor(inst), inst);
        case 'filter':
          return this.gridRows(filterControlsFor(inst), inst, colour);
        case 'fx':
          return this.fxRows(inst, colour);
        case 'env':
          return this.graphRows(inst, colour, inner, graphRows, axis);
      }
    };
    const present = this.sections().map(([name]) => name);
    // Rows left after every box at its smallest, with a one-row graph.
    const spare = room - present.reduce((n, section) => n + sectionRows(section, 1, false, false).length + 2, 0);
    const axis = spare >= 1;
    const showPreview = this.prompt !== null || spare >= 2;
    const graphRows = spare < 0 ? 0 : 1 + Math.max(0, Math.min(MAX_GRAPH_ROWS - 1, spare - 2));
    const boxes: [string, BoxRow[], ReturnType<typeof boxColours>][] = present.map((section) => {
      const title =
        section === 'inst' ? instTitle : section === 'env' && table ? 'WAVE TABLE' : section === 'env' && this.focus.startsWith('flt.') ? 'ENVELOPE · FILTER' : BOX_TITLES[section];
      return [title, sectionRows(section, graphRows, axis, showPreview), lit(section)];
    });
    this.stack(buf, x, top, editWidth, room, boxes);
  }

  /**
   * A plugin instrument: INSTRUMENT, SOUND (the type's params, volume and
   * transpose) and EFFECTS (the ones with tails). While its plugin isn't
   * loaded, a PLUGIN box says how to install it instead.
   */
  private drawPlugin(buf: CellBuffer, inst: PluginInstrument, x: number, top: number, width: number, room: number, instTitle: string, colour: string): void {
    const inner = width - 4;
    const lit = (section: EditSection) => boxColours(this.area === 'edit' && section === this.section);
    const boxes: [string, BoxRow[], ReturnType<typeof boxColours>][] = [[instTitle, this.instrumentRows(colour, inner), lit('inst')]];
    const type = this.pluginType(inst);
    if (!type) {
      boxes.push([
        'PLUGIN',
        [
          { segs: [['missing  ', T.amber, T.bg, true], [`${inst.plugin} · ${inst.instrument}`, T.bright, T.bg, true]] },
          { segs: [] },
          { segs: [['This instrument is silent until its plugin is installed. In a shell:', T.label, T.bg]] },
          { segs: [[`  trkr plugin add ${shortPluginName(inst.plugin)}`, T.bright, T.bg, true]] },
          { segs: [['Its settings are kept as they are, and saved with the song.', T.label, T.bg]] },
        ],
        boxColours(false),
      ]);
    } else {
      const catalog = type.type.catalog;
      const source = catalog?.entries.find((entry) => entry.id === inst.params.id);
      const focused = source?.params?.find((p) => this.lit === `param.${p.id}`);
      const description = focused ? `${focused.name} · ${inst.params[focused.id] ?? focused.default}` : type.type.description;
      const about = description ? [{ segs: [[description.slice(0, inner), T.label, T.bg]] as Segment[] }] : [];
      const sound = this.soundRows(inst, inner, true, colour);
      if (catalog) {
        const label = source ? `${source.name} · ${source.format}${source.vendor ? ` · ${source.vendor}` : ''}` : inst.params.id ? `Not listed · ${inst.params.id}` : 'No synth selected';
        if (catalog.edit) {
          for (const [field, title] of [['choose', inst.params.id ? 'Change instrument' : 'Choose instrument'], ['editor', 'Open plugin editor']] as const) {
            if (field === 'editor' && !inst.params.id) continue;
            const active = this.lit === field;
            sound.unshift({ segs: [[`${active ? '▸' : ' '} ${title}  ↵`, active ? T.bg : T.text, active ? T.accent : T.bg, true]] });
          }
        }
        sound.unshift({ segs: [[label.slice(0, inner), source ? T.bright : T.amber, T.bg, true]] });
      }
      boxes.push([`SOUND · ${catalog ? type.type.name : shortPluginName(inst.plugin)}`, [...sound, ...about], lit('sound')]);
      boxes.push([BOX_TITLES.fx, this.fxRows(inst, colour), lit('fx')]);
    }
    this.stack(buf, x, top, width, room, boxes);
  }

  /** Draws `boxes` one under the other from `top`, padding the last down to fill `room` rows. */
  private stack(buf: CellBuffer, x: number, top: number, width: number, room: number, boxes: [string, BoxRow[], ReturnType<typeof boxColours>][]): void {
    const used = boxes.reduce((n, [, rows]) => n + rows.length + 2, 0);
    for (let i = used; i < room; i++) boxes.at(-1)![1].push({ segs: [] });
    let y = top;
    for (const [title, rows, box] of boxes) {
      drawBox(buf, x, y, width, title, box.title, rows, box.border);
      y += rows.length + 2;
    }
  }

  private listRows(slots: number): BoxRow[] {
    const song = this.song;
    // Keep the selected slot near the middle as it moves.
    const start = Math.max(0, Math.min(song.instruments.length - slots, this.slot - Math.floor((slots - 1) / 2)));
    const rows: BoxRow[] = [];
    for (let slot = start; slot < start + slots; slot++) {
      const inst = song.instruments[slot];
      const on = slot === this.slot;
      const bg = on ? (this.area === 'list' ? T.sel : T.chip) : T.bg;
      if (inst) {
        const type = inst.kind === 'plugin' ? this.pluginType(inst)?.type : undefined;
        rows.push({
          bg,
          segs: [
            [on ? '▸' : ' ', T.accent, bg, true],
            [hex2(slot), instrumentColour(slot), bg, true],
            [` ${inst.name.slice(0, MAX_NAME).padEnd(MAX_NAME)} `, on ? T.bright : T.text, bg],
            [type?.catalog ? type.name : inst.kind, T.label, bg],
          ],
        });
      } else {
        rows.push({ bg, segs: [[on ? '▸' : ' ', T.accent, bg, true], [hex2(slot), T.dim, bg], [' ·', T.dim, bg]] });
      }
    }
    rows.push({ segs: [] });
    rows.push({
      segs: [
        ['↑↓', T.bright, T.bg, true],
        [' slot  ', T.label, T.bg],
        ['N', T.bright, T.bg, true],
        [' new  ', T.label, T.bg],
        ['Del', T.bright, T.bg, true],
        [' clear', T.label, T.bg],
      ],
    });
    return rows;
  }

  private label(text: string, focused: boolean): Segment {
    return [text, focused ? T.bright : T.label, T.bg, focused];
  }

  /** The TYPE row; `width` is the room inside the box. */
  private typeRow(colour: string, width: number): Segment[] {
    const inst = this.instrument;
    const row: Segment[] = [this.label('TYPE ', this.lit === 'type')];
    // A plugin instrument whose plugin isn't loaded gets a chip of its own at the end, in amber.
    const missing = inst?.kind === 'plugin' && !this.pluginType(inst) ? inst.instrument : null;
    const labels = [...this.typeChoices().map((c) => c.label), ...(missing ? [missing] : [])];
    const current = missing ? labels.length - 1 : Math.max(0, this.typeIndex(inst));
    const { first, last, gap } = typeWindow(labels, current, width - TYPE_LABEL);
    if (first > 0) row.push(['‹', T.accent, T.bg, true]);
    for (let i = first; i <= last; i++) {
      const label = labels[i]!;
      if (i > first && gap) row.push([' ', T.text, T.bg]);
      if (inst && i === current) row.push([` ${label} `, T.bg, missing ? T.amber : colour, true]);
      else row.push([` ${label} `, T.label, T.chip]);
    }
    if (last < labels.length - 1) row.push(['›', T.accent, T.bg, true]);
    return row;
  }

  /** NAME, and on a synth or sample PRESET at the right of `width` (on a row of its own when they don't fit side by side). */
  private nameRows(inst: Instrument, width: number): Segment[][] {
    const naming = this.lit === 'name';
    // Older files may hold names longer than MAX_NAME; show what fits.
    const name = inst.name.slice(0, Math.max(MAX_NAME, width - PRESET_WIDTH - 8));
    const nameRow: Segment[] = [this.label('NAME  ', naming), [name, T.bright, T.bg, true], ...(naming ? [[' ', T.bg, T.bright] as Segment] : [])];
    if (!isSynth(inst)) return [nameRow];
    const preset = this.presetSegments(inst);
    const taken = 6 + name.length + (naming ? 1 : 0);
    if (taken + 2 + PRESET_WIDTH > width) return [nameRow, preset];
    return [[...nameRow, [' '.repeat(width - taken - PRESET_WIDTH), T.text, T.bg], ...preset]];
  }

  /** PRESET ‹ name › n/n, or "custom" once a setting no longer matches one. */
  private presetSegments(inst: SynthInstrument): Segment[] {
    const focused = this.lit === 'preset';
    const presets = PRESETS[inst.kind];
    const at = presetIndex(inst);
    const name = at >= 0 ? presets[at]!.name : 'custom';
    const count = at >= 0 ? ` ${at + 1}/${presets.length}` : ` –/${presets.length}`;
    return [
      this.label('PRESET ', focused),
      ['‹ ', focused ? T.accent : T.dim, T.bg, true],
      [name.padEnd(MAX_NAME), at >= 0 ? T.bright : T.label, focused ? T.edit : T.bg, at >= 0],
      [' ›', focused ? T.accent : T.dim, T.bg, true],
      [count.padEnd(4), T.label, T.bg],
    ];
  }

  /** The INSTRUMENT box: TYPE, NAME and PRESET, or what to do with an empty slot. */
  private instrumentRows(colour: string, width: number): BoxRow[] {
    const inst = this.instrument;
    const rows: BoxRow[] = [{ segs: this.typeRow(colour, width) }];
    if (inst) {
      for (const segs of this.nameRows(inst, width)) rows.push({ segs });
      return rows;
    }
    rows.push({ segs: [] });
    rows.push({ segs: [['Empty slot.', T.bright, T.bg, true]] });
    rows.push({ segs: [[this.area === 'list' ? 'Press N for a pulse instrument, or Tab and pick a type with ←→.' : 'Pick a type with ←→, or press N for a pulse instrument.', T.label, T.bg]] });
    return rows;
  }

  /** The KIT box of a kit instrument: which kit, its main pads, and where to tune it. */
  private kitRows(inst: Extract<Instrument, { kind: 'kit' }>, colour: string): BoxRow[] {
    const rows: BoxRow[] = [];
    const add = (...segs: Segment[]) => rows.push({ segs });
    const kitRow: Segment[] = [this.label('KIT  ', this.lit === 'kit')];
    this.kits.forEach((kit, i) => {
      if (i) kitRow.push([' ', T.text, T.bg]);
      const on = kit.id === inst.kit.id;
      kitRow.push(on ? [` ${kit.name} `, T.bg, colour, true] : [` ${kit.name} `, T.label, T.chip]);
    });
    add(...kitRow);
    add();
    const drums = this.kits.find((k) => k.id === inst.kit.id)?.drums ?? [];
    // The drums used most: kick, snare, closed and open hat.
    const pads = [0, 2, 6, 10].flatMap((i): Segment[] => [
      [` ${pianoKeyLabel(i)} `, T.bright, T.chip, true],
      [` ${PAD_LABELS[i]!.padEnd(8)}`, drums[i] ? T.text : T.dim, T.bg],
    ]);
    add(['PADS ', T.label, T.bg], ...pads);
    add();
    add([`${pianoKeyLabel(0)}–${pianoKeyLabel(11)} play all 12 drums, in any octave.`, T.label, T.bg]);
    add(['Tune, mix and choke each drum on the Kits screen: F3.', T.label, T.bg]);
    return rows;
  }

  /** The SOUND box: the kind's sliders, and the preview line (or the WAV path being typed). */
  private soundRows(inst: Instrument, width: number, preview: boolean, colour: string): BoxRow[] {
    const controls = this.controlRows(inst);
    // At minimum width a second column would hide OUTPUT and TRANSPOSE.
    const pairs = inst.kind === 'plugin' && width < 54
      ? controls.flatMap((pair) => pair.flatMap((c): [Control, null][] => c ? [[c, null]] : []))
      : controls;
    const rows = this.gridRows(pairs, inst, colour);
    if (this.prompt !== null) {
      rows.push({ segs: [['FILE     ', T.bright, T.bg, true], [this.prompt.slice(-(width - 10)), T.bright, T.bg], [' ', T.bg, T.bright]] });
    } else if (preview) {
      rows.push({
        segs: [['PREVIEW  ', T.label, T.bg], [' Z ', T.bright, T.chip, true], [' ', T.text, T.bg], [' X ', T.bright, T.chip, true],
          [' ', T.text, T.bg], [' C ', T.bright, T.chip, true], ['  play a note to hear it', T.label, T.bg]],
      });
    }
    return rows;
  }

  /**
   * The OSCILLATORS box: per row a wave (or the LFO switch) and three
   * numbers, each with a short label, in columns. Settings that do nothing
   * now are dimmed.
   */
  private oscRows(rows: OscRow[], inst: Instrument): BoxRow[] {
    const LABELS = [6, 7, 7];
    return rows.map(({ label, controls, idle }) => {
      const [first, ...rest] = controls;
      const segs: Segment[] = [[label.padEnd(7), T.label, T.bg, true]];
      const value = (c: Control, width: number, dim: boolean): Segment => {
        const text = c.value(inst).padStart(width);
        if (this.lit === c.id) return [text, T.bg, T.bright, true];
        return [text, dim ? T.dim : T.bright, T.bg, !dim];
      };
      // The LFO switch is never idle; the LFO's rate and depths are, while it is off.
      if (first) segs.push(value(first, 0, idle && first.id !== 'lfo'), [' '.repeat(Math.max(1, 10 - first.value(inst).length)), T.text, T.bg]);
      rest.forEach((c, k) => {
        const focused = this.lit === c.id;
        segs.push([c.label.padEnd(LABELS[k]!), focused ? T.bright : T.label, T.bg, focused], value(c, 3, idle), ['  ', T.text, T.bg]);
      });
      return { segs };
    });
  }

  /** Rows of two controls side by side. */
  private gridRows(pairs: [Control | null, Control | null][], inst: Instrument, colour: string): BoxRow[] {
    return pairs.map((pair) => ({ segs: pair.flatMap((c) => this.controlSegments(c, inst, colour)) }));
  }

  /**
   * The EFFECTS box: a chip per effect, lit while it is heard, with ▸ at
   * the one shown; that effect's controls; and a line on what it does.
   */
  private fxRows(inst: SynthInstrument | PluginInstrument, colour: string): BoxRow[] {
    const chips: Segment[] = [];
    const tab = this.shownFx(inst);
    for (const fx of this.fxTabs(inst)) {
      const shown = fx === tab;
      chips.push(shown ? ['▸', this.lit === 'fxtab' ? T.accent : T.label, T.bg, true] : [' ', T.text, T.bg]);
      const text = ` ${FX_TABS[fx].label} `;
      chips.push(fxOn(inst, fx) ? [text, T.bg, colour, true] : [text, shown ? T.bright : T.label, T.chip, shown]);
    }
    const pairs = fxControlsFor(inst, tab);
    const rows: BoxRow[] = [{ segs: chips }, ...this.gridRows(pairs, inst, colour)];
    for (let i = pairs.length; i < FX_CONTROL_ROWS; i++) rows.push({ segs: [] });
    const off = fxSwitchedOff(inst, tab);
    rows.push({ segs: [...(off ? [['OFF ', T.amber, T.bg, true] as Segment] : []), [FX_TABS[tab].about, T.label, T.bg]] });
    return rows;
  }

  /** The ENVELOPE box (or WAVE TABLE, while the table is focused): the values, a graph `graphRows` tall, and its axis. */
  private graphRows(inst: SynthInstrument, colour: string, width: number, graphRows: number, axis = true): BoxRow[] {
    const rows: BoxRow[] = [];
    const add = (...segs: Segment[]) => rows.push({ segs });
    if (this.focus === 'table' && inst.kind === 'wave') {
      const value = inst.table[this.tableStep] ?? 0;
      add(['STEP ', T.label, T.bg], [hex2(this.tableStep), T.bright, T.bg, true],
        ['   VALUE ', T.label, T.bg], [value.toString(16).toUpperCase(), T.bright, T.bg, true], ['   0–F sets  ←→ moves', T.label, T.bg]);
      const heights = inst.table.map((v) => ((v + 1) / (WAVE_MAX + 1)) * graphRows * 8);
      for (let r = 0; r < graphRows; r++) {
        const text = graphRow(heights, r, graphRows);
        rows.push({
          bg: T.panel,
          segs: [...text].map((ch, x): Segment => [ch, colour, x === this.tableStep ? T.sel : T.panel]),
        });
      }
      if (axis) add(...Array.from({ length: WAVE_STEPS }, (_, x): Segment => (x === this.tableStep ? ['▲', T.accent, T.bg, true] : ['─', T.dim, T.bg])));
      return rows;
    }
    const env = this.envelopeFor(inst, this.focus.slice(0, 3));
    for (const line of this.envelopeHeader(inst)) add(...line);
    const { heights: full, marks } = envelopeShape(env, width);
    const heights = full.map((h) => (h * graphRows) / GRAPH_ROWS);
    for (let r = 0; r < graphRows; r++) rows.push({ bg: T.panel, segs: [[graphRow(heights, r, graphRows), colour, T.panel]] });
    const at = new Map(Object.entries(marks).map(([k, x]) => [x, k]));
    if (axis) add(...Array.from({ length: width }, (_, x): Segment => (at.has(x) ? [at.get(x)!, T.label, T.bg, true] : ['─', T.dim, T.bg])));
    return rows;
  }

  private controlSegments(control: Control | null, inst: Instrument, colour: string): Segment[] {
    if (!control) return [[' '.repeat(28), T.text, T.bg]];
    const focused = this.lit === control.id;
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

  /**
   * The envelope values above the graph: VOL (the volume envelope) and FILT
   * (the filter's), and MOD on FM. FILT is dimmed while it is still the
   * volume envelope. FM puts FILT on a line of its own.
   */
  private envelopeHeader(inst: SynthInstrument): Segment[][] {
    const stages = (prefix: 'env' | 'mod' | 'flt', env: Envelope, dim = false): Segment[] =>
      ENV_STAGES.flatMap((stage, i): Segment[] => {
        const focused = this.lit === `${prefix}.${stage}`;
        const value = hex2(envValue(env, stage));
        return [
          [`${i ? ' ' : ''}${stage[0]!.toUpperCase()} `, T.label, T.bg],
          focused ? [value, T.bg, T.bright, true] : [value, dim ? T.dim : T.bright, T.bg, !dim],
        ];
      });
    const vol: Segment[] = [['VOL  ', T.label, T.bg, true], ...stages('env', inst.env)];
    const filt: Segment[] = [['FILT ', T.label, T.bg, true], ...stages('flt', inst.cutoffEnv ?? inst.env, !inst.cutoffEnv)];
    if (inst.kind === 'fm') return [[...vol, ['   MOD  ', T.label, T.bg, true], ...stages('mod', inst.modEnv)], filt];
    return [[...vol, ['   ', T.text, T.bg], ...filt]];
  }
}
