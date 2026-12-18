// The File screen: new, open, save, export and quit as a menu, for
// terminals where Ctrl+Q, Ctrl+S or Ctrl+O are taken by something else.
// It sits behind the ◆ File badge at the left of the tab bar.

import { boxColours, drawBox, type BoxRow } from '../box';
import type { Key } from '../input';
import { Painter, type Segment } from '../painter';
import type { CellBuffer } from '../screen';
import { theme as T } from '../theme';

/** What the File screen needs from the app. */
export interface FileHost {
  readonly path: string | null;
  readonly fileName: string;
  readonly dirty: boolean;
  readonly songsFolder: string;
  readonly autosaveMinutes: number;
  autosavePath(): string;
  newSong(): void;
  save(): void;
  saveAs(): void;
  askOpen(): void;
  askExport(): void;
  saveAndQuit(): void;
  quitNow(): void;
  showMessage(text: string, error?: boolean): void;
}

interface Entry {
  id: string;
  label: string;
  /** The letter that runs the entry on this screen. */
  letter: string;
  /** The key that runs it from anywhere, if there is one. */
  shortcut: string;
  /** Asks for Enter a second time first when there are unsaved changes. */
  discards?: boolean;
  run: (host: FileHost) => void;
}

export const FILE_ENTRIES: readonly Entry[] = [
  { id: 'new', label: 'New song', letter: 'n', shortcut: '', discards: true, run: (h) => h.newSong() },
  { id: 'open', label: 'Open…', letter: 'o', shortcut: 'Ctrl+O', run: (h) => h.askOpen() },
  { id: 'save', label: 'Save', letter: 's', shortcut: 'Ctrl+S', run: (h) => h.save() },
  { id: 'saveAs', label: 'Save as…', letter: 'a', shortcut: '', run: (h) => h.saveAs() },
  { id: 'export', label: 'Export WAV…', letter: 'e', shortcut: 'Ctrl+E', run: (h) => h.askExport() },
  { id: 'saveQuit', label: 'Save and exit', letter: 'x', shortcut: '', run: (h) => h.saveAndQuit() },
  { id: 'quit', label: 'Quit', letter: 'q', shortcut: 'Ctrl+Q', discards: true, run: (h) => h.quitNow() },
];

const MENU_WIDTH = 34;

export class FileScreen {
  /** The highlighted entry. */
  cursor = 0;
  /** An entry waiting for a second Enter before it throws away unsaved changes. */
  private armed: string | null = null;

  constructor(private readonly host: FileHost) {}

  handleKey(key: Key): boolean {
    if (key.ctrl || key.alt) return false;
    const armed = this.armed;
    this.armed = null;
    if (key.name === 'up' || key.name === 'down') {
      const n = FILE_ENTRIES.length;
      this.cursor = (this.cursor + (key.name === 'down' ? 1 : n - 1)) % n;
      return true;
    }
    if (key.name === 'home' || key.name === 'end') {
      this.cursor = key.name === 'home' ? 0 : FILE_ENTRIES.length - 1;
      return true;
    }
    let entry: Entry | undefined;
    if (key.name === 'enter') entry = FILE_ENTRIES[this.cursor];
    else if (key.text !== undefined) entry = FILE_ENTRIES.find((e) => e.letter === key.text!.toLowerCase());
    if (!entry) return false;
    this.cursor = FILE_ENTRIES.indexOf(entry);
    if (entry.discards && this.host.dirty && armed !== entry.id) {
      this.armed = entry.id;
      const what = entry.id === 'quit' ? 'quits' : 'starts a new song';
      this.host.showMessage(`Unsaved changes. Press Enter again: ${what} without saving.`, true);
      return true;
    }
    entry.run(this.host);
    return true;
  }

  hints(): [string, string][] {
    return [['↑↓', 'choose'], ['Enter', 'do it'], ['letters', 'shortcut'], ['Esc', 'back'], ['?', 'help']];
  }

  statusChip(): Segment {
    return this.host.dirty ? [' unsaved changes ', T.bg, T.amber, true] : [' saved ', T.label, T.chip];
  }

  draw(buf: CellBuffer, top: number): void {
    const h = this.host;
    const info = new Painter(buf, top, T.text, T.bg);
    info.put(' FILE ', T.label).put(h.path ? tilde(h.path) : 'untitled, not saved yet', h.path ? T.text : T.label);
    if (h.dirty) info.put(' ●', T.amber);

    const menu: BoxRow[] = FILE_ENTRIES.map((entry, i) => {
      const on = i === this.cursor;
      const bg = on ? T.sel : T.bg;
      const letterAt = entry.label.toLowerCase().indexOf(entry.letter);
      const label = entry.label;
      const segs: Segment[] = [[on ? '▸ ' : '  ', T.accent, bg, true]];
      if (letterAt >= 0) {
        segs.push([label.slice(0, letterAt), on ? T.bright : T.text, bg, on]);
        segs.push([label[letterAt]!, T.accent, bg, true]);
        segs.push([label.slice(letterAt + 1), on ? T.bright : T.text, bg, on]);
      } else {
        segs.push([label, on ? T.bright : T.text, bg, on], [` (${entry.letter.toUpperCase()})`, T.accent, bg, true]);
      }
      const used = segs.reduce((n, [t]) => n + [...t].length, 0);
      segs.push([' '.repeat(Math.max(1, MENU_WIDTH - 4 - used - entry.shortcut.length)), T.text, bg], [entry.shortcut, T.label, bg]);
      return { bg, segs };
    });
    const active = boxColours(true);
    drawBox(buf, 0, top + 2, MENU_WIDTH, 'FILE', active.title, menu, active.border);

    const rows: BoxRow[] = [];
    const row = (label: string, value: string, colour: string = T.text) => rows.push({ segs: [[label.padEnd(12), T.label, T.bg], [value, colour, T.bg]] });
    row('File', h.path ? tilde(h.path) : 'not saved yet', h.path ? T.bright : T.label);
    row('Changes', h.dirty ? 'not saved' : 'all saved', h.dirty ? T.amber : T.green);
    row('Autosave', h.autosaveMinutes === 0 ? 'off' : `every ${h.autosaveMinutes} min, to ${h.autosavePath().split('/').pop()}`);
    row('Songs', tilde(h.songsFolder));
    rows.push({ segs: [] });
    rows.push({ segs: [['The blue letters run the entries here. The Ctrl', T.label, T.bg]] });
    rows.push({ segs: [['keys work on every screen, if the terminal lets', T.label, T.bg]] });
    rows.push({ segs: [['them through.', T.label, T.bg]] });
    const quiet = boxColours(false);
    drawBox(buf, MENU_WIDTH + 1, top + 2, Math.max(40, buf.width - MENU_WIDTH - 1), 'SONG FILE', quiet.title, rows, quiet.border);
  }
}

/** A path with the home folder shown as ~. */
function tilde(path: string): string {
  return path.replace(/^\/(Users|home)\/[^/]+/, '~');
}
