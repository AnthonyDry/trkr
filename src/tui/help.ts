// The help overlay: the global keys, the current screen's keys, and on the
// pattern screen the effect commands. ? opens it; any key closes it.

import { shortPluginName } from '../plugins/install';
import { drawBox, type BoxRow } from './box';
import { noteOffLabel, pianoKeyLabel } from './keymap';
import type { Segment } from './painter';
import type { CellBuffer } from './screen';
import { theme as T } from './theme';

export type HelpScreen = 'Pattern' | 'Instr' | 'Kits' | 'Song' | 'Config' | 'File';

type Section = { title: string; keys: [string, string][] };

const GLOBAL: Section = {
  title: 'EVERYWHERE',
  keys: [
    ['F1–F5', 'go to a screen'],
    ['F6', 'File: open, save, quit'],
    ['Ctrl+N / P', 'next / previous screen'],
    ['Tab', 'next area or track'],
    ['Space', 'play / stop'],
    ['Esc', 'stop'],
    ['Ctrl+S', 'save'],
    ['Ctrl+O', 'open'],
    ['Ctrl+E', 'export WAV'],
    ['Ctrl+Z / Y', 'undo / redo'],
    ['Ctrl+F', 'follow playhead'],
    ['Ctrl+Q', 'quit'],
    ['?', 'this help'],
  ],
};

/** What the effect commands do, for the help and the README. */
export const EFFECT_HELP: [string, string][] = [
  ['0xy', 'arpeggio: +x, +y semitones'],
  ['1xx', 'slide up xx/16 semitone'],
  ['2xx', 'slide down xx/16 semitone'],
  ['3xx', 'slide to the row’s note'],
  ['4xy', 'vibrato: speed x, depth y'],
  ['Axy', 'volume slide: x up, y down'],
  ['Rxy', 'retrigger every y, volume x'],
];

function screenSection(screen: HelpScreen): Section {
  const piano = `${pianoKeyLabel(0)}–${pianoKeyLabel(11)} ${pianoKeyLabel(12)}–${pianoKeyLabel(28)}`;
  switch (screen) {
    case 'Pattern':
      return {
        title: 'PATTERN',
        keys: [
          [piano, 'notes'],
          ['Tab Shift+Tab', 'next / prev track'],
          ['Alt+←→', 'prev / next pattern'],
          [noteOffLabel(), 'note off'],
          ['+ − or * /', 'octave'],
          ['[ ] or < >', 'instrument'],
          ['Ctrl+↑↓', 'edit step'],
          ['Shift+arrows', 'select'],
          ['Ctrl+C X V', 'copy cut paste'],
          ['Alt+↑↓', 'transpose'],
          ['Ctrl+T', 'tools, from plugins'],
          ['Del Bksp', 'clear the column'],
          ['  on a note', 'clear the cell'],
          ['Enter', 'play from here'],
          ['F9 / F10', 'mute / solo'],
          ['↑ from row 00', 'track vol, pan, duck'],
          ['  there ←→', 'change; Enter types'],
          ['  duck 1–6', 'duck under that track'],
          ['  duck [ ]', 'release, in rows'],
        ],
      };
    case 'Instr':
      return {
        title: 'INSTRUMENTS',
        keys: [
          ['Tab Shift+Tab', 'list, instrument, sound,'],
          ['', 'filter, effects, envelope'],
          ['', 'and analog oscillators'],
          ['↑↓', 'slot, or setting'],
          ['←→ Shift', 'adjust, fine'],
          ['PgUp PgDn', '16 slots'],
          [`${pianoKeyLabel(0)} ${pianoKeyLabel(2)} ${pianoKeyLabel(4)}`, 'audition low, mid, high'],
          ['Enter', 'edit, audition'],
          ['  on Virtual', 'Enter pick, Tab format, / find'],
          ['  Virtual SOUND', 'Enter editor, close to apply'],
          ['  on PRESET', '←→ ready-made sounds'],
          ['  on fx chips', '←→ pick, Enter on/off'],
          ['N', 'new instrument'],
          ['Ctrl+D', 'duplicate'],
          ['Del', 'delete'],
        ],
      };
    case 'Kits':
      return {
        title: 'KITS',
        keys: [
          ['Tab', 'kits / drums'],
          ['↑↓', 'kit, or drum'],
          ['←→ Shift', 'adjust, column'],
          ['[ ] or < >', 'kit instrument'],
          [`${pianoKeyLabel(0)}–${pianoKeyLabel(11)}`, 'audition'],
          ['Enter', 'use kit'],
          ['', 'a synth is kept'],
        ],
      };
    case 'Song':
      return {
        title: 'SONG',
        keys: [
          ['Tab', 'order / song / pattern'],
          ['↑↓ PgUp PgDn', 'order, or setting'],
          ['←→ Shift', 'change a setting'],
          ['A or Ins', 'add: repeat pattern'],
          ['D', 'add a copy to change'],
          ['Del', 'remove the entry'],
          ['+ −', 'pattern of an entry'],
          ['L', 'loop here'],
          ['Enter', 'play here, or type'],
          ['T B S N R', 'type tempo, rows a'],
          ['', 'beat, song / pattern'],
          ['', 'name, pattern rows'],
        ],
      };
    case 'Config':
      return {
        title: 'CONFIG',
        keys: [
          ['Tab', 'next box'],
          ['↑↓', 'setting'],
          ['←→', 'change'],
          ['Enter', 'apply or edit'],
          ['Esc', 'back'],
        ],
      };
    case 'File':
      return {
        title: 'FILE',
        keys: [
          ['↑↓', 'entry'],
          ['Enter', 'do it'],
          ['N O S A', 'new, open, save, save as'],
          ['E X Q', 'export, save and exit, quit'],
          ['Esc', 'back'],
        ],
      };
  }
}

/** A plugin's guide, read in a shell with `trkr docs <name>`. */
export interface HelpGuide {
  plugin: string;
  name: string;
}

export function helpSections(screen: HelpScreen, guides: readonly HelpGuide[] = []): Section[] {
  const sections = [GLOBAL, screenSection(screen)];
  if (screen === 'Pattern') sections.push({ title: 'EFFECTS · per tick · 00 = last', keys: EFFECT_HELP });
  if (guides.length) {
    sections.push({ title: 'PLUGIN GUIDES · in a shell', keys: guides.map((g) => [`trkr docs ${g.name}`, shortPluginName(g.plugin)]) });
  }
  return sections;
}

const KEY_WIDTH = 14;
const GAP = '   ';

const width = (segs: Segment[]) => segs.reduce((n, [text]) => n + [...text].length, 0);

/** Cuts segments down to `max` characters and pads them out to it. */
function fit(segs: Segment[], max: number): Segment[] {
  const out: Segment[] = [];
  let left = max;
  for (const [text, fg, bg, bold] of segs) {
    const chars = [...text].slice(0, left);
    if (chars.length) out.push([chars.join(''), fg, bg, bold]);
    left -= chars.length;
  }
  if (left > 0) out.push([' '.repeat(left), T.text, T.bg]);
  return out;
}

/** Draws the help in one box in the middle of the screen, in as many columns as the height needs. */
export function drawHelp(buf: CellBuffer, screen: HelpScreen, guides: readonly HelpGuide[] = []): void {
  const sections = helpSections(screen, guides).map((s): Segment[][] => [
    [[s.title, T.label, T.bg, true]],
    ...s.keys.map(([key, what]): Segment[] => [[key.padEnd(KEY_WIDTH), T.bright, T.bg, true], [what, T.text, T.bg]]),
  ]);
  const room = Math.max(1, buf.height - 3);
  const columns = splitColumns(sections, room);
  const content = Math.max(...sections.flat().map(width));
  const colWidth = Math.max(8, Math.min(content, Math.floor((buf.width - 4 - GAP.length * (columns.length - 1)) / columns.length)));
  const inner = colWidth * columns.length + GAP.length * (columns.length - 1);
  const height = Math.max(...columns.map((c) => c.length));
  const rows: BoxRow[] = Array.from({ length: height }, (_, r) => ({
    segs: columns.flatMap((column, c) => [...(c ? [[GAP, T.text, T.bg] as Segment] : []), ...fit(column[r] ?? [], colWidth)]),
  }));
  const x = Math.max(0, Math.floor((buf.width - inner - 4) / 2));
  const y = Math.max(0, Math.floor((buf.height - height - 2) / 2));
  drawBox(buf, x, y, inner + 4, 'HELP · any key closes', T.accent, rows);
}

/** Sections into columns of at most `room` rows, keeping each section whole where it fits. */
export function splitColumns(sections: Segment[][][], room: number): Segment[][][] {
  const columns: Segment[][][] = [[]];
  for (const section of sections) {
    let column = columns.at(-1)!;
    if (column.length && column.length + 1 + section.length > room) {
      column = [];
      columns.push(column);
    } else if (column.length) {
      column.push([]);
    }
    for (const line of section) {
      if (column.length >= room) {
        column = [];
        columns.push(column);
      }
      column.push(line);
    }
  }
  return columns;
}
