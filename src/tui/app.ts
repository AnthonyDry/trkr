// The tracker app: the frame every screen shares (tab bar, status bar), the
// keys that work everywhere, and the link to playback. It draws into a
// CellBuffer and never touches the terminal, so it can be tested directly.

import { basename } from 'node:path';
import { History, type Command } from '../core/commands';
import type { SongEdit } from '../core/edits';
import { serializeSong } from '../core/serialize';
import type { Instrument, Song } from '../core/song';
import type { SongPosition } from '../engine/sequencer';
import type { EngineStatus } from '../audio/protocol';
import type { Key } from './input';
import { Painter, type Segment } from './painter';
import { CellBuffer } from './screen';
import { hex2, PANEL_WIDTH, PatternScreen, type PatternAction, type PatternView } from './screens/pattern';
import { InstrumentsScreen, type InstrumentsAction } from './screens/instruments';
import { KitsScreen, type KitsAction } from './screens/kits';
import { NIGHT as T } from './theme';
import { decodeWav, WavFormatError } from '../audio/wav';

export const SCREENS = ['Pattern', 'Instr', 'Kits', 'Song', 'Config'] as const;
const COMING: Record<string, string> = {
  Song: 'The Song screen arrives in phase 6.',
  Config: 'The Config screen arrives in phase 6.',
};
export const MIN_WIDTH = PANEL_WIDTH + 1;
export const MIN_HEIGHT = 14;
const SCOPE_HISTORY = 64;
const MESSAGE_MS = 3000;

/** The parts of the Player the app uses. */
export interface PlaybackControl {
  play(from: SongPosition, loop: boolean, patternLoop: boolean): void;
  stop(): void;
  edit(edit: SongEdit): void;
  preview(slot: number, note: number, instrument?: Instrument): void;
}

export interface AppOptions {
  song: Song;
  path: string | null;
  player: PlaybackControl | null;
  /** Why there is no player, shown when trying to play. */
  audioError?: string;
  writeFile: (path: string, text: string) => Promise<void>;
  /** For loading WAV files into sample instruments. */
  readFile?: (path: string) => Promise<Buffer>;
  /** The home folder, for paths that start with ~. */
  home?: string;
  now?: () => number;
}

export class App {
  screen = 0;
  follow = true;
  dirty = false;
  quit = false;
  status: EngineStatus | null = null;
  scope: number[] = [];
  readonly song: Song;
  readonly pattern: PatternScreen;
  readonly instruments: InstrumentsScreen;
  readonly kits: KitsScreen;
  readonly history = new History();
  private transport: 'stopped' | 'song' | 'pattern' = 'stopped';
  private confirmQuit = false;
  private message: { text: string; error: boolean; until: number } | null = null;
  private readonly now: () => number;

  constructor(private readonly options: AppOptions) {
    this.song = options.song;
    this.pattern = new PatternScreen(this.song);
    this.instruments = new InstrumentsScreen(this.song, this.pattern);
    this.kits = new KitsScreen(this.song, this.pattern);
    this.now = options.now ?? (() => Date.now());
  }

  get playing(): boolean {
    return this.transport !== 'stopped';
  }

  get fileName(): string {
    return this.options.path ? basename(this.options.path) : 'untitled';
  }

  handleKey(key: Key): void {
    // Text fields get typed characters, Space and Escape before the global keys.
    if (this.screenName === 'Instr' && this.instruments.capturesText && !key.ctrl) {
      if (this.instruments.handleKey(key, (a) => this.performInstruments(a))) return;
    }
    if (key.ctrl && key.name === 'q') {
      if (this.dirty && !this.confirmQuit) {
        this.confirmQuit = true;
        this.showMessage('Unsaved changes. Ctrl+Q again quits without saving.', true);
        return;
      }
      this.quit = true;
      return;
    }
    this.confirmQuit = false;
    const fn = /^f([1-5])$/.exec(key.name);
    if (fn && !key.ctrl && !key.alt) {
      this.screen = Number(fn[1]) - 1;
      return;
    }
    if (key.name === 'tab' && !key.ctrl && !key.alt) {
      this.screen = (this.screen + (key.shift ? SCREENS.length - 1 : 1)) % SCREENS.length;
      return;
    }
    if (key.name === 'space' && !key.ctrl && !key.alt) {
      if (this.playing) this.stop();
      else this.play({ order: this.pattern.order, row: 0 }, false);
      return;
    }
    if (key.name === 'escape') {
      this.stop();
      return;
    }
    if (key.ctrl && key.name === 's') {
      void this.save();
      return;
    }
    if (key.ctrl && (key.name === 'z' || key.name === 'y')) {
      const redo = key.name === 'y' || key.shift;
      const edits = redo ? this.history.redo(this.song) : this.history.undo(this.song);
      if (edits) {
        edits.forEach((e) => this.options.player?.edit(e));
        this.dirty = true;
      } else {
        this.showMessage(redo ? 'Nothing to redo' : 'Nothing to undo');
      }
      return;
    }
    if (key.ctrl && key.name === 'f') {
      this.follow = !this.follow;
      return;
    }
    if (this.screenName === 'Pattern') this.pattern.handleKey(key, (action) => this.perform(action));
    if (this.screenName === 'Instr') this.instruments.handleKey(key, (action) => this.performInstruments(action));
    if (this.screenName === 'Kits') this.kits.handleKey(key, (action) => this.performInstruments(action));
  }

  get screenName(): (typeof SCREENS)[number] {
    return SCREENS[this.screen]!;
  }

  /** Playback status from the audio worker, about 30 times a second. */
  onStatus(status: EngineStatus): void {
    this.status = status;
    if (!this.playing) return;
    this.scope.push(Math.max(0, ...status.levels));
    if (this.scope.length > SCOPE_HISTORY) this.scope.shift();
    if (this.follow && status.playing && status.position) {
      this.pattern.order = status.position.order;
      this.pattern.row = Math.min(status.position.row, this.pattern.pattern.length - 1);
    }
  }

  showMessage(text: string, error = false): void {
    this.message = { text, error, until: this.now() + MESSAGE_MS };
  }

  private perform(action: PatternAction): void {
    if (action.type === 'play') this.play(action.from, action.patternLoop);
    else this.execute(action.command);
  }

  private performInstruments(action: InstrumentsAction | KitsAction): void {
    switch (action.type) {
      case 'command':
        this.execute(action.command);
        break;
      case 'preview':
        if (this.options.player) this.options.player.preview(action.slot, action.note, 'instrument' in action ? action.instrument : undefined);
        else this.showMessage(`No audio: ${this.options.audioError ?? 'no output'}`, true);
        break;
      case 'loadSample':
        void this.loadSample(action.slot, action.path);
        break;
      case 'message':
        this.showMessage(action.text, action.error);
        break;
      case 'seal':
        this.history.seal();
        break;
    }
  }

  /** Reads a WAV file into the sample instrument in `slot`. Resolves once it is loaded or has failed. */
  async loadSample(slot: number, typed: string): Promise<void> {
    const path = cleanPath(typed, this.options.home);
    const read = this.options.readFile;
    if (!read) return;
    try {
      const wav = decodeWav(await read(path));
      const name = basename(path).replace(/\.wav$/i, '');
      const command = this.instruments.loadSampleCommand(slot, { name, rate: wav.sampleRate, data: wav.data });
      if (!command) return;
      this.execute(command);
      const seconds = (wav.data.length / wav.sampleRate).toFixed(2);
      this.showMessage(`Loaded ${basename(path)}: ${seconds} s at ${wav.sampleRate} Hz`);
    } catch (err) {
      const reason = err instanceof WavFormatError ? err.message : (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'no such file' : (err as Error).message;
      this.showMessage(`Could not load ${basename(path)}: ${reason}`, true);
    }
  }

  private execute(command: Command): void {
    const edits = this.history.execute(this.song, command);
    edits.forEach((e) => this.options.player?.edit(e));
    if (command.undoable) this.dirty = true;
  }

  private play(from: SongPosition, patternLoop: boolean): void {
    const player = this.options.player;
    if (!player) {
      this.showMessage(`No audio: ${this.options.audioError ?? 'no output'}`, true);
      return;
    }
    this.scope = [];
    this.transport = patternLoop ? 'pattern' : 'song';
    player.play(from, true, patternLoop);
  }

  private stop(): void {
    this.transport = 'stopped';
    this.options.player?.stop();
  }

  private async save(): Promise<void> {
    const path = this.options.path;
    if (!path) {
      this.showMessage('Start trkr with a file name to save, e.g. trkr my-song.json', true);
      return;
    }
    try {
      await this.options.writeFile(path, serializeSong(this.song));
      this.dirty = false;
      this.showMessage(`Saved ${this.fileName}`);
    } catch (err) {
      this.showMessage(`Could not save: ${(err as Error).message}`, true);
    }
  }

  // --- Drawing ---------------------------------------------------------------

  draw(buf: CellBuffer): void {
    if (buf.width < MIN_WIDTH || buf.height < MIN_HEIGHT) {
      const p = new Painter(buf, 0, T.text, T.bg);
      p.put(` trkr needs at least ${MIN_WIDTH}×${MIN_HEIGHT}; this terminal is ${buf.width}×${buf.height}.`, T.label);
      return;
    }
    const view: PatternView = { playing: this.playing, follow: this.follow, status: this.status, scope: this.scope };
    this.drawTabBar(new Painter(buf, 0, T.text, T.bg));

    const name = SCREENS[this.screen]!;
    let hints: [string, string][] = [['Tab', 'screens'], ['Ctrl+Q', 'quit']];
    let chip: Segment | null = null;
    if (name === 'Pattern') {
      this.pattern.infoLine(new Painter(buf, 2, T.text, T.bg), this.fileName, this.dirty);
      this.pattern.drawPanel(buf, 4, buf.height - 2, view);
      hints = this.pattern.hints();
      chip = this.pattern.statusChip(view);
    } else if (name === 'Kits') {
      this.kits.draw(buf, 2);
      hints = this.kits.hints();
      chip = this.kits.statusChip();
    } else if (name === 'Instr') {
      this.instruments.draw(buf, 2);
      hints = this.instruments.hints();
      chip = this.instruments.statusChip();
    } else {
      new Painter(buf, 2, T.text, T.bg).put(` ${COMING[name] ?? ''}`, T.label);
    }
    this.drawStatusBar(new Painter(buf, buf.height - 1, T.text, T.bg), hints, chip);
  }

  private drawTabBar(p: Painter): void {
    p.put(' ◆ trkr ', T.bg, T.accent2, true).put(' ');
    SCREENS.forEach((title, i) => {
      const label = ` ${i + 1} ${title} `;
      if (i === this.screen) p.put(label, T.bg, T.accent, true);
      else p.put(label, T.label, T.chip);
      if (i < SCREENS.length - 1) p.put(' ');
    });
    const transport: Segment = this.playing ? [' ▶ PLAY ', T.bg, T.green, true] : [' ■ STOP ', T.label, T.chip, true];
    const order = this.playing && this.follow && this.status?.position ? this.status.position.order : this.pattern.order;
    p.right([
      transport,
      [' ', T.text, T.bg],
      [` ${this.song.bpm} BPM `, T.bright, T.chip, true],
      [' ', T.text, T.bg],
      [` ORD ${hex2(order)}/${hex2(this.song.order.length)} `, T.text, T.chip],
    ]);
  }

  private drawStatusBar(p: Painter, hints: [string, string][], chip: Segment | null): void {
    const message = this.message && this.now() < this.message.until ? this.message : null;
    if (message) {
      // A message takes the whole bar while it shows.
      p.put(' ').put(` ${message.text} `, message.error ? T.bg : T.bright, message.error ? T.red : T.chip, true);
      return;
    }
    for (const [key, label] of hints) p.put(` ${key} `, T.bright, T.chip, true).put(` ${label}  `, T.label);
    if (chip) p.right([chip]);
  }
}

export function newFrame(width: number, height: number): CellBuffer {
  return new CellBuffer(width, height, { fg: T.text, bg: T.bg, bold: false });
}

/** Turns a typed or dropped path into a plain one: no quotes, no backslash escapes, ~ expanded. */
export function cleanPath(typed: string, home?: string): string {
  let path = typed.trim();
  if ((path.startsWith("'") && path.endsWith("'")) || (path.startsWith('"') && path.endsWith('"'))) path = path.slice(1, -1);
  else path = path.replace(/\\(.)/g, '$1');
  if (home && (path === '~' || path.startsWith('~/'))) path = home + path.slice(1);
  return path;
}
