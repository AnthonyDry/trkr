// The tracker app: the frame every screen shares (tab bar, status bar), the
// keys that work everywhere, files (save, open, export, autosave), and the
// link to playback. It draws into a CellBuffer and never touches the
// terminal, so it can be tested directly.

import { basename, dirname, join, posix, win32 } from 'node:path';
import { exportSong } from '../audio/export';
import type { EngineStatus } from '../audio/protocol';
import { decodeWav, WavFormatError } from '../audio/wav';
import { DEFAULT_CONFIG, type AudioConfig, type Config } from '../config';
import { History, setInstrument, type Command } from '../core/commands';
import type { SongEdit } from '../core/edits';
import { createInstrument, WAVE_PRESETS } from '../core/instruments';
import { autosaveFilePath, parseSong, serializeSong, SONG_EXTENSION, songFilePath, SongFormatError, stripSongExtension } from '../core/serialize';
import type { Instrument, Song } from '../core/song';
import type { SongPosition } from '../engine/sequencer';
import type { Key } from './input';
import { Painter, type Segment } from './painter';
import { CellBuffer, type ColourMode } from './screen';
import { ConfigScreen, type ConfigHost } from './screens/config';
import { FileScreen, type FileHost } from './screens/file';
import { createStarterSong } from '../core/demo';
import { InstrumentsScreen, type InstrumentsAction } from './screens/instruments';
import { KitsScreen, type KitsAction } from './screens/kits';
import { PeakHold, type OutputView } from './output-view';
import { hex2, MIN_PANEL_WIDTH, PatternScreen, type PatternAction, type PatternView } from './screens/pattern';
import { SongScreen, type SongAction } from './screens/song';
import { applyTheme, colourModeFor, theme as T } from './theme';
import { setKeyLayout } from './keymap';
import { drawHelp } from './help';
import { PluginError } from '../plugins/manifest';
import type { ToolParams } from '../plugins/api';
import type { PluginRegistry } from '../plugins/registry';
import { missingPluginsMessage } from '../plugins/install';
import type { PluginVoices } from '../engine/voices';
import { requiredPlugins } from '../core/song';
import { runPatternTool } from '../plugins/run';
import { ToolsOverlay } from './tools-overlay';
import { drawTooSmall } from './too-small';

export const SCREENS = ['Pattern', 'Instr', 'Kits', 'Song', 'Config', 'File'] as const;
/** The File screen sits behind the badge at the left of the tab bar, before Pattern. */
const FILE_SCREEN = SCREENS.indexOf('File');
/** The order Ctrl+N and Ctrl+P go through the screens: as drawn, left to right. */
const SCREEN_RING = [FILE_SCREEN, ...SCREENS.flatMap((_, i) => (i === FILE_SCREEN ? [] : [i]))];
export const MIN_WIDTH = MIN_PANEL_WIDTH + 1;
/**
 * The Instruments screen needs this many rows to show every box with room
 * to spare (a full envelope graph on most types, and analog's OSCILLATORS
 * box with its graph's axis); the other screens are laid out for it too.
 */
export const MIN_HEIGHT = 34;
const MESSAGE_MS = 3000;
/** A4, for the test tone. */
const TEST_TONE_NOTE = 69;

/** The parts of the Player the app uses. */
export interface PlaybackControl {
  play(from: SongPosition, loop: boolean, patternLoop: boolean): void;
  stop(): void;
  edit(edit: SongEdit): void;
  preview(slot: number, note: number, instrument?: Instrument): void;
  /** Replaces the worker's song, for a newly opened file. */
  load?(song: Song): void;
  /** The output in use, e.g. "webaudio (MacBook Pro Speakers)". */
  readonly output?: string;
}

export interface AppOptions {
  song: Song;
  path: string | null;
  player: PlaybackControl | null;
  /** Why there is no player, shown when trying to play. */
  audioError?: string;
  writeFile: (path: string, data: string | Uint8Array) => Promise<void>;
  /** For opening songs and loading WAV files into sample instruments. */
  readFile?: (path: string) => Promise<Buffer>;
  /** For removing an autosave once the song is saved properly. */
  removeFile?: (path: string) => Promise<void>;
  /** The home folder, for paths that start with ~. */
  home?: string;
  now?: () => number;
  config?: Config;
  configPath?: string;
  saveConfig?: (config: Config) => Promise<void>;
  /** Output device names, for the Config screen. */
  listDevices?: () => Promise<string[]>;
  /** Closes the audio output and opens a new one with these settings. */
  reopenAudio?: (audio: AudioConfig) => Promise<PlaybackControl>;
  /** Whether the terminal shows 24-bit colour. */
  trueColour?: boolean;
  /** Called between pieces of a WAV export; tests make it instant. */
  pause?: () => Promise<void>;
  /** What the installed plugins added (pattern tools, instruments). Missing means none. */
  plugins?: PluginRegistry;
  /** Voices for plugin instruments on this thread, for exports. Missing means they export silent. */
  pluginVoices?: PluginVoices;
}

/** A question in the status bar, answered by typing and Enter. */
interface Prompt {
  label: string;
  text: string;
  submit: (text: string) => void;
}

export class App implements ConfigHost, FileHost {
  screen = 0;
  follow: boolean;
  dirty = false;
  quit = false;
  /** Whether the terminal speaks the kitty keyboard protocol; runApp sets it. */
  kitty = false;
  /**
   * Below this many rows the app only says the terminal is too small.
   * Always MIN_HEIGHT, except where tests compare a screen with a mockup
   * drawn at fewer rows.
   */
  minHeight = MIN_HEIGHT;
  status: EngineStatus | null = null;
  /** Peak-hold markers for the OUTPUT meters. */
  readonly peakHold = new PeakHold();
  path: string | null;
  readonly song: Song;
  readonly config: Config;
  readonly pattern: PatternScreen;
  readonly instruments: InstrumentsScreen;
  readonly kits: KitsScreen;
  readonly songScreen: SongScreen;
  readonly configScreen: ConfigScreen;
  readonly fileScreen: FileScreen;
  readonly history = new History();
  /** True once the config file is saved, false if saving failed, null before any change. */
  configSaved: boolean | null = null;
  devices: string[] | null = null;
  /** Export progress from 0 to 1, or null when not exporting. */
  exporting: { file: string; progress: number } | null = null;
  private player: PlaybackControl | null;
  private audioError: string | undefined;
  private transport: 'stopped' | 'song' | 'pattern' = 'stopped';
  private confirmQuit = false;
  private message: { text: string; error: boolean; until: number } | null = null;
  private prompt: Prompt | null = null;
  /** The ? help overlay is showing. */
  helpOpen = false;
  /** The pattern tools overlay (Ctrl+T on Pattern), while it is open. */
  tools: ToolsOverlay | null = null;
  /** Each tool's last settings, so it opens as it was left. */
  private readonly toolValues = new Map<string, ToolParams>();
  private readonly now: () => number;
  /** Counts content changes, so autosave writes only when something changed. */
  private changes = 0;
  private autosaved = { changes: 0, at: 0 };

  constructor(private readonly options: AppOptions) {
    this.song = options.song;
    this.path = options.path;
    this.player = options.player;
    this.audioError = options.audioError;
    this.config = options.config ?? structuredClone(DEFAULT_CONFIG);
    this.follow = this.config.display.follow;
    applyTheme(this.config.display.theme);
    setKeyLayout(this.config.keyboard.layout);
    this.pattern = new PatternScreen(this.song);
    this.pattern.step = this.config.keyboard.editStep;
    this.instruments = new InstrumentsScreen(this.song, this.pattern, options.plugins?.instruments);
    this.kits = new KitsScreen(this.song, this.pattern);
    this.songScreen = new SongScreen(this.song, this.pattern);
    this.configScreen = new ConfigScreen(this);
    this.fileScreen = new FileScreen(this);
    this.now = options.now ?? (() => Date.now());
    this.autosaved.at = this.now();
  }

  get playing(): boolean {
    return this.transport !== 'stopped';
  }

  get fileName(): string {
    return this.path ? basename(this.path) : 'untitled';
  }

  get screenName(): (typeof SCREENS)[number] {
    return SCREENS[this.screen]!;
  }

  get prompting(): boolean {
    return this.prompt !== null;
  }

  private editor?: AbortController;

  handleKey(key: Key): void {
    if (this.editor && !(key.name === 'space' && !key.ctrl && !key.alt)) {
      if (key.name === 'escape') {
        this.editor.abort();
        this.editor = undefined;
        this.showMessage('Editor cancelled');
      } else this.showMessage('Close the plugin window to apply edits, or Esc here to discard them.');
      return;
    }
    this.pattern.clampCursor();
    if (this.prompt) {
      this.promptKey(key);
      return;
    }
    if (this.helpOpen) {
      this.helpOpen = false; // any key closes the help, and does nothing else
      return;
    }
    if (this.screenName === 'Instr' && this.instruments.picker) {
      this.instruments.handleKey(key, (a) => this.performInstruments(a));
      return;
    }
    if (this.tools) {
      this.toolsKey(this.tools, key);
      return;
    }
    // Text fields get typed characters, Space and Escape before the global keys.
    if (this.screenName === 'Instr' && this.instruments.capturesText && !key.ctrl) {
      if (this.instruments.handleKey(key, (a) => this.performInstruments(a))) return;
    }
    if (key.text === '?' && !key.ctrl && !key.alt) {
      this.helpOpen = true;
      return;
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
    const fn = /^f([1-6])$/.exec(key.name);
    if (fn && !key.ctrl && !key.alt) {
      this.screen = Number(fn[1]) - 1; // F6 is the File screen
      return;
    }
    // Ctrl+N and Ctrl+P switch screens; Tab moves between the areas of a screen.
    if (key.ctrl && !key.alt && (key.name === 'n' || key.name === 'p')) {
      const at = SCREEN_RING.indexOf(this.screen);
      this.screen = SCREEN_RING[(at + (key.name === 'p' ? SCREEN_RING.length - 1 : 1)) % SCREEN_RING.length]!;
      return;
    }
    if (key.name === 'space' && !key.ctrl && !key.alt) {
      if (this.playing) this.stop();
      else this.play({ order: this.pattern.order, row: 0 }, false);
      return;
    }
    if (key.name === 'escape') {
      this.stop();
      if (this.screenName === 'Config' || this.screenName === 'File') this.screen = 0; // Esc leaves settings and the menu
      return;
    }
    if (key.ctrl && key.name === 's') {
      this.save();
      return;
    }
    if (key.ctrl && key.name === 'o') {
      this.askOpen();
      return;
    }
    if (key.ctrl && key.name === 'e') {
      this.askExport();
      return;
    }
    if (key.ctrl && (key.name === 'z' || key.name === 'y')) {
      const redo = key.name === 'y' || key.shift;
      const edits = redo ? this.history.redo(this.song) : this.history.undo(this.song);
      if (edits) {
        edits.forEach((e) => this.player?.edit(e));
        this.changed();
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
    if (this.screenName === 'Song') this.songScreen.handleKey(key, (action) => this.performSong(action));
    if (this.screenName === 'Config') this.configScreen.handleKey(key);
    if (this.screenName === 'File') this.fileScreen.handleKey(key);
  }

  /** Playback status from the audio worker, about 30 times a second. */
  onStatus(status: EngineStatus): void {
    this.status = status;
    if (!this.playing) return;
    this.peakHold.update([status.peakLeft, status.peakRight], this.now());
    if (this.follow && status.playing && status.position) {
      this.pattern.order = status.position.order;
      this.pattern.row = Math.min(status.position.row, this.pattern.pattern.length - 1);
    }
  }

  /** Called every frame: autosaves when it is due. */
  tick(): void {
    const minutes = this.config.files.autosaveMinutes;
    if (minutes === 0 || !this.dirty || this.changes === this.autosaved.changes) return;
    if (this.now() - this.autosaved.at < minutes * 60_000) return;
    this.autosaved = { changes: this.changes, at: this.now() };
    const path = this.autosavePath();
    this.options.writeFile(path, serializeSong(this.song)).catch((err: Error) => this.showMessage(`Autosave failed: ${err.message}`, true));
  }

  showMessage(text: string, error = false): void {
    this.message = { text, error, until: this.now() + MESSAGE_MS };
  }

  /** Asks for text in the status bar; Enter calls `submit`, Escape cancels. */
  ask(label: string, text: string, submit: (text: string) => void): void {
    this.prompt = { label, text, submit };
  }

  private promptKey(key: Key): void {
    const prompt = this.prompt!;
    if (key.name === 'escape') this.prompt = null;
    else if (key.name === 'enter') {
      this.prompt = null;
      prompt.submit(prompt.text);
    } else if (key.name === 'backspace') prompt.text = [...prompt.text].slice(0, -1).join('');
    else if (key.ctrl && key.name === 'u') prompt.text = '';
    else if (key.text !== undefined && !key.ctrl && !key.alt) prompt.text += key.text;
    else if (key.name === 'space') prompt.text += ' ';
  }

  /** A key while the tools overlay is open. A tool that fails leaves it open, to try other settings. */
  private toolsKey(overlay: ToolsOverlay, key: Key): void {
    const outcome = overlay.handleKey(key);
    if (outcome?.type === 'close') this.tools = null;
    if (outcome?.type !== 'run') return;
    const { tool } = outcome.tool;
    try {
      const { command, changed } = runPatternTool(this.song, tool, overlay.target, outcome.params);
      this.tools = null;
      if (!command) {
        this.showMessage(`${tool.name} changed nothing`);
        return;
      }
      this.execute(command);
      this.showMessage(`${tool.name}: changed ${changed} cell${changed === 1 ? '' : 's'}`);
    } catch (err) {
      if (!(err instanceof PluginError)) throw err;
      this.showMessage(err.message, true);
    }
  }

  // --- Actions from the screens ---------------------------------------------

  private perform(action: PatternAction): void {
    if (action.type === 'play') {
      this.play(action.from, action.patternLoop);
      return;
    }
    if (action.type === 'message') {
      this.showMessage(action.text, action.error);
      return;
    }
    if (action.type === 'ask') {
      this.ask(action.label, action.text, action.submit);
      return;
    }
    if (action.type === 'seal') {
      this.history.seal();
      return;
    }
    if (action.type === 'tools') {
      const plugins = this.options.plugins;
      this.tools = new ToolsOverlay(plugins?.tools ?? [], action.target, this.toolValues, plugins?.errors ?? []);
      return;
    }
    this.execute(action.command);
    // Hear notes as they are typed, while stopped.
    if (!this.config.keyboard.preview || this.playing || !this.player) return;
    for (const edit of action.command.edits) {
      if (edit.kind === 'setCell' && edit.cell.note !== null && edit.cell.note >= 0) {
        this.player.preview(edit.cell.inst ?? this.pattern.instrument, edit.cell.note);
      }
    }
  }

  private async openEditor({ slot, edit }: Extract<InstrumentsAction, { type: 'editor' }>): Promise<void> {
    const inst = this.song.instruments[slot];
    if (inst?.kind !== 'plugin') return;
    const session = new AbortController();
    this.editor = session;
    this.showMessage('Close the plugin window to apply edits, or Esc here to discard them.');
    try {
      const state = await edit({ instrument: inst.instrument, params: { ...inst.params }, state: inst.state }, session.signal, slot);
      if (session.signal.aborted || this.song.instruments[slot] !== inst) return;
      if (typeof state !== 'string' || !state) throw new Error('No state returned by editor');
      if (state !== inst.state) this.execute(setInstrument(this.song, slot, { ...inst, state }));
      this.showMessage('Plugin editor closed');
    } catch (error) {
      if (!session.signal.aborted) this.showMessage(error instanceof Error ? error.message : 'Plugin editor failed', true);
    } finally {
      if (this.editor === session) this.editor = undefined;
    }
  }

  private performInstruments(action: InstrumentsAction | KitsAction): void {
    switch (action.type) {
      case 'command':
        this.execute(action.command);
        break;
      case 'preview':
        if (this.player) this.player.preview(action.slot, action.note, 'instrument' in action ? action.instrument : undefined);
        else this.showMessage(`No audio: ${this.audioError ?? 'no output'}`, true);
        break;
      case 'editor':
        void this.openEditor(action);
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

  private performSong(action: SongAction): void {
    switch (action.type) {
      case 'command':
        this.execute(action.command);
        this.pattern.clampCursor();
        break;
      case 'play':
        this.play(action.from, false);
        break;
      case 'message':
        this.showMessage(action.text, action.error);
        break;
      case 'ask':
        this.ask(action.label, action.text, action.submit);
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
      this.showMessage(`Could not load ${basename(path)}: ${problem(err)}`, true);
    }
  }

  private execute(command: Command): void {
    const edits = this.history.execute(this.song, command);
    edits.forEach((e) => this.player?.edit(e));
    if (command.undoable) this.changed();
  }

  private changed(): void {
    // Autosave counts its minutes from the first change it hasn't saved.
    if (this.changes === this.autosaved.changes) this.autosaved.at = this.now();
    this.dirty = true;
    this.changes++;
  }

  private play(from: SongPosition, patternLoop: boolean): void {
    if (!this.player) {
      this.showMessage(`No audio: ${this.audioError ?? 'no output'}`, true);
      return;
    }
    this.peakHold.reset();
    this.transport = patternLoop ? 'pattern' : 'song';
    this.player.play(from, true, patternLoop);
  }

  private stop(): void {
    this.transport = 'stopped';
    this.player?.stop();
  }

  // --- Files -------------------------------------------------------------------

  /** The songs folder from the config, with ~ expanded. */
  get songsFolder(): string {
    return cleanPath(this.config.files.songs, this.options.home);
  }

  private suggestedPath(extension: string): string {
    if (this.path) return stripSongExtension(this.path) + extension;
    const name = this.song.name.trim().replace(/[/\\:]/g, '-') || 'untitled';
    return join(this.config.files.songs, name + extension);
  }

  /** Saves to the song's file, asking for a name first if it has none. */
  save(): void {
    if (this.path) void this.saveTo(this.path);
    else this.saveAs();
  }

  /** Asks for a file name, starting from the current one, and saves there. */
  saveAs(then?: () => void): void {
    this.ask('Save as', this.path ?? this.suggestedPath(SONG_EXTENSION), (typed) =>
      void this.saveTo(cleanPath(typed, this.options.home)).then((ok) => ok && then?.()),
    );
  }

  /** Saves, then quits once the song is safely written; stays if saving fails. */
  saveAndQuit(): void {
    const quit = () => (this.quit = true);
    if (this.path) void this.saveTo(this.path).then((ok) => ok && quit());
    else this.saveAs(quit);
  }

  /** Quits at once, unsaved changes or not; the File screen asks first. */
  quitNow(): void {
    this.quit = true;
  }

  /** Starts over with a new, untitled song; the File screen asks first if there are unsaved changes. */
  newSong(): void {
    this.replaceSong(createStarterSong());
    this.path = null;
    this.screen = 0;
    this.showMessage('New song');
  }

  get autosaveMinutes(): number {
    return this.config.files.autosaveMinutes;
  }

  /** Resolves true once the song is saved, or false if saving failed. */
  async saveTo(path: string): Promise<boolean> {
    if (!path) return false;
    path = songFilePath(path);
    try {
      const autosave = this.autosavePath();
      await this.options.writeFile(path, serializeSong(this.song));
      this.path = path;
      this.dirty = false;
      this.autosaved = { changes: this.changes, at: this.now() };
      await this.options.removeFile?.(autosave).catch(() => {});
      this.showMessage(`Saved ${this.fileName}`);
      return true;
    } catch (err) {
      this.showMessage(`Could not save: ${problem(err)}`, true);
      return false;
    }
  }

  /** Where autosave writes: next to the song, or in the songs folder for an unnamed one. */
  autosavePath(path = this.path): string {
    return autosaveFilePath(path ?? join(this.songsFolder, 'untitled'));
  }

  askOpen(): void {
    const folder = this.path ? dirname(this.path) : this.config.files.songs;
    this.ask(this.dirty ? 'Open (unsaved changes are lost)' : 'Open', `${folder}/`, (typed) => void this.open(cleanPath(typed, this.options.home)));
  }

  /** Opens a song file in place of the current song. Resolves once it is open or has failed. */
  async open(path: string): Promise<void> {
    const read = this.options.readFile;
    if (!read || !path) return;
    let song: Song;
    try {
      song = parseSong((await read(path)).toString('utf8'));
    } catch (err) {
      this.showMessage(`Could not open ${basename(path)}: ${problem(err)}`, true);
      return;
    }
    this.replaceSong(song);
    this.path = path;
    let note = '';
    try {
      await read(this.autosavePath(path));
      note = `; an autosave with later changes is in ${basename(this.autosavePath(path))}`;
    } catch {
      // No autosave: the file holds the latest changes.
    }
    this.showMessage(`Opened ${this.fileName}${note}`);
    this.checkPlugins();
  }

  /** Says which plugins the song needs that aren't installed, if any. */
  checkPlugins(): void {
    const loaded = (this.options.plugins?.audio ?? []).map((a) => a.plugin);
    const missing = missingPluginsMessage(requiredPlugins(this.song), loaded);
    if (missing) this.showMessage(missing, true);
  }

  private replaceSong(next: Song): void {
    this.stop();
    Object.assign(this.song, next);
    this.history.clear();
    this.dirty = false;
    this.changes = 0;
    this.autosaved = { changes: 0, at: this.now() };
    this.pattern.order = 0;
    this.pattern.row = 0;
    this.pattern.clampCursor();
    this.player?.load?.(this.song);
  }

  askExport(): void {
    if (this.exporting) {
      this.showMessage('An export is already running');
      return;
    }
    this.ask('Export WAV', this.suggestedPath('.wav'), (typed) => void this.exportTo(cleanPath(typed, this.options.home)));
  }

  /** Exports the song as it is now. Resolves once the files are written or the export has failed. */
  async exportTo(path: string): Promise<void> {
    if (!path || this.exporting) return;
    if (!/\.wav$/i.test(path)) path += '.wav';
    const { exportRate, exportBits, stems } = this.config.files;
    this.exporting = { file: basename(path), progress: 0 };
    try {
      const result = await exportSong(
        structuredClone(this.song),
        path,
        { sampleRate: exportRate, bits: exportBits, stems, plugins: this.options.pluginVoices },
        {
          write: (p, data) => this.options.writeFile(p, data),
          progress: (f) => this.exporting && (this.exporting.progress = f),
          pause: this.options.pause,
        },
      );
      const seconds = result.frames / exportRate;
      const count = result.files.length - 1;
      const extra = stems && count > 0 ? ` and ${count} stem${count > 1 ? 's' : ''}` : '';
      this.showMessage(`Exported ${basename(path)}${extra}: ${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`);
    } catch (err) {
      this.showMessage(`Could not export: ${problem(err)}`, true);
    } finally {
      this.exporting = null;
    }
  }

  // --- Config (ConfigHost) -------------------------------------------------------

  get configPath(): string {
    return this.options.configPath ?? 'config.json';
  }

  get audioOutput(): string | null {
    return this.player ? (this.player.output ?? 'audio') : null;
  }

  get audioProblem(): string | undefined {
    return this.audioError;
  }

  get trueColour(): boolean {
    return this.options.trueColour ?? true;
  }

  /** How colours are sent to the terminal. */
  get colourMode(): ColourMode {
    return colourModeFor(this.config.display, this.trueColour);
  }

  get editStep(): number {
    return this.pattern.step;
  }

  set editStep(step: number) {
    this.pattern.step = step;
  }

  get rowsPerBeat(): number {
    return this.song.rowsPerBeat;
  }

  changeConfig(change: (config: Config) => void): void {
    change(this.config);
    const save = this.options.saveConfig;
    if (!save) return;
    save(this.config).then(
      () => (this.configSaved = true),
      (err: Error) => {
        this.configSaved = false;
        this.showMessage(`Could not save settings: ${err.message}`, true);
      },
    );
  }

  loadDevices(): void {
    if (this.devices || !this.options.listDevices) return;
    this.devices = [];
    this.options.listDevices().then(
      (names) => (this.devices = names),
      () => (this.devices = []),
    );
  }

  /** Reopens the audio output with the config's settings. Resolves once it is open or has failed. */
  async applyAudio(): Promise<void> {
    const reopen = this.options.reopenAudio;
    if (!reopen) {
      this.showMessage('Restart trkr to use the new audio settings');
      return;
    }
    this.stop();
    this.player = null;
    try {
      this.player = await reopen(this.config.audio);
      this.audioError = undefined;
      this.showMessage(`Audio: ${this.player.output ?? 'open'}`);
    } catch (err) {
      this.audioError = (err as Error).message.split('\n')[0];
      this.showMessage(`No audio: ${this.audioError}`, true);
    }
  }

  testTone(): void {
    if (!this.player) {
      this.showMessage(`No audio: ${this.audioError ?? 'no output'}`, true);
      return;
    }
    const sine = WAVE_PRESETS.find((w) => w.name === 'sine')!;
    const tone = { ...createInstrument('wave', 'test tone'), table: [...sine.table] };
    this.player.preview(0, TEST_TONE_NOTE, tone);
  }

  // --- Drawing -----------------------------------------------------------------

  draw(buf: CellBuffer): void {
    if (buf.width < MIN_WIDTH || buf.height < this.minHeight) {
      const message = this.message && this.now() < this.message.until ? this.message : null;
      drawTooSmall(buf, { need: { width: MIN_WIDTH, height: this.minHeight }, message });
      return;
    }
    this.pattern.clampCursor();
    const output: OutputView = { playing: this.playing, status: this.status, hold: this.peakHold.levels(this.now()) };
    const view: PatternView = { playing: this.playing, follow: this.follow, status: this.status, output };
    this.drawTabBar(new Painter(buf, 0, T.text, T.bg));

    let hints: [string, string][];
    let chip: Segment | null;
    switch (this.screenName) {
      case 'Pattern':
        this.pattern.infoLine(new Painter(buf, 2, T.text, T.bg), this.fileName, this.dirty);
        this.pattern.drawPanel(buf, 4, buf.height - 2, view);
        hints = this.pattern.hints();
        chip = this.pattern.statusChip(view);
        break;
      case 'Instr':
        this.instruments.draw(buf, 2);
        hints = this.instruments.hints();
        chip = this.instruments.statusChip();
        break;
      case 'Kits':
        this.kits.draw(buf, 2);
        hints = this.kits.hints();
        chip = this.kits.statusChip();
        break;
      case 'Song':
        this.songScreen.draw(buf, 2, buf.height - 2, output);
        hints = this.songScreen.hints();
        chip = this.songScreen.statusChip();
        break;
      case 'Config':
        this.configScreen.draw(buf, 2);
        hints = this.configScreen.hints();
        chip = this.configScreen.statusChip();
        break;
      case 'File':
        this.fileScreen.draw(buf, 2);
        hints = this.fileScreen.hints();
        chip = this.fileScreen.statusChip();
        break;
    }
    if (this.tools) hints = this.tools.hints();
    this.drawStatusBar(new Painter(buf, buf.height - 1, T.text, T.bg), hints, chip);
    this.tools?.draw(buf);
    if (this.screenName === 'Instr') this.instruments.picker?.draw(buf);
    if (this.helpOpen) drawHelp(buf, this.screenName, this.options.plugins?.guides);
  }

  private drawTabBar(p: Painter): void {
    // The badge is the File screen's tab: blue like any tab while it is open.
    p.put(' ◆ File ', T.bg, this.screen === FILE_SCREEN ? T.accent : T.accent2, true).put(' ');
    SCREENS.forEach((title, i) => {
      if (i === FILE_SCREEN) return;
      const label = ` ${i + 1} ${title} `;
      if (i === this.screen) p.put(label, T.bg, T.accent, true);
      else p.put(label, T.label, T.chip);
      if (i < FILE_SCREEN - 1) p.put(' ');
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
    if (this.prompt) {
      p.put(' ').put(` ${this.prompt.label} `, T.bg, T.accent, true).put(' ').put(this.prompt.text, T.bright).put(' ', T.bg, T.bright);
      p.put('  Enter ok · Esc cancel', T.label);
      return;
    }
    const message = this.message && this.now() < this.message.until ? this.message : null;
    if (message) {
      // A message takes the whole bar while it shows.
      p.put(' ').put(` ${message.text} `, message.error ? T.bg : T.bright, message.error ? T.red : T.chip, true);
      return;
    }
    if (this.exporting) {
      const { file, progress } = this.exporting;
      p.put(' ').put(` Exporting ${file} `, T.bright, T.chip, true).put(` ${Math.floor(progress * 100)}%`, T.label);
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
export function cleanPath(typed: string, home?: string, platform: NodeJS.Platform = process.platform): string {
  // On Windows a backslash separates folders, so it is never an escape there.
  const windows = platform === 'win32';
  let path = typed.trim();
  if ((path.startsWith("'") && path.endsWith("'")) || (path.startsWith('"') && path.endsWith('"'))) path = path.slice(1, -1);
  else if (!windows) path = path.replace(/\\(.)/g, '$1');
  if (!home) return path;
  if (path === '~') return home;
  if (path.startsWith('~/') || (windows && path.startsWith('~\\'))) return (windows ? win32 : posix).join(home, path.slice(2));
  return path;
}

/** A short reason a file operation failed. */
function problem(err: unknown): string {
  if (err instanceof WavFormatError || err instanceof SongFormatError) return err.message;
  const code = (err as NodeJS.ErrnoException).code;
  if (code === 'ENOENT') return 'no such file';
  if (code === 'EACCES') return 'permission denied';
  if (code === 'EISDIR') return 'that is a folder';
  return (err as Error).message;
}
