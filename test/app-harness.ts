// An App wired to an in-memory file system and a fake player, driven by raw
// key input as a person would type it.

import type { EngineStatus } from '../src/audio/protocol';
import { DEFAULT_CONFIG, type Config } from '../src/config';
import { createStarterSong } from '../src/core/demo';
import type { SongEdit } from '../src/core/edits';
import type { Instrument, Song } from '../src/core/song';
import type { SongPosition } from '../src/engine/sequencer';
import { App, newFrame, type AppOptions, type PlaybackControl } from '../src/tui/app';
import { InputParser, isKey } from '../src/tui/input';

export class MemoryFiles {
  readonly files = new Map<string, Buffer>();
  write = async (path: string, data: string | Uint8Array) => void this.files.set(path, Buffer.from(data));
  read = async (path: string) => {
    const file = this.files.get(path);
    if (!file) throw Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' });
    return file;
  };
  remove = async (path: string) => void this.files.delete(path);
  text(path: string): string {
    return this.files.get(path)?.toString('utf8') ?? '';
  }
}

export class FakePlayer implements PlaybackControl {
  edits: SongEdit[] = [];
  previews: { slot: number; note: number; instrument?: Instrument }[] = [];
  plays: { from: SongPosition; patternLoop: boolean }[] = [];
  loads: Song[] = [];
  stops = 0;
  constructor(readonly output = 'webaudio (Speakers)') {}
  play(from: SongPosition, _loop: boolean, patternLoop: boolean) {
    this.plays.push({ from, patternLoop });
  }
  stop() {
    this.stops++;
  }
  edit(edit: SongEdit) {
    this.edits.push(edit);
  }
  preview(slot: number, note: number, instrument?: Instrument) {
    this.previews.push({ slot, note, instrument });
  }
  load(song: Song) {
    this.loads.push(structuredClone(song));
  }
}

export function harness(options: Partial<AppOptions> & { config?: Config } = {}) {
  const files = new MemoryFiles();
  const player = new FakePlayer();
  let now = 0;
  const savedConfigs: Config[] = [];
  const app = new App({
    song: createStarterSong(),
    path: '/songs/tune.trkr',
    player,
    writeFile: files.write,
    readFile: files.read,
    removeFile: files.remove,
    home: '/home/me',
    now: () => now,
    config: structuredClone(DEFAULT_CONFIG),
    configPath: '/home/me/.config/trkr/config.json',
    saveConfig: async (c) => void savedConfigs.push(structuredClone(c)),
    pause: async () => {},
    ...options,
  });
  return { app, files, player, savedConfigs, advance: (ms: number) => (now += ms) };
}

/** A status from the audio worker: silence while stopped, unless fields say otherwise. */
export function engineStatus(fields: Partial<EngineStatus> = {}): EngineStatus {
  return { playing: false, position: null, levels: [], ducks: [], underruns: 0, wave: [], peakLeft: 0, peakRight: 0, limiterGain: 1, ...fields };
}

export function type(app: App, data: string): void {
  const parser = new InputParser();
  for (const e of [...parser.feed(data), ...parser.flush()]) if (isKey(e)) app.handleKey(e);
}

export function screenText(app: App, width = 92, height = 34): string[] {
  const buf = newFrame(width, height);
  app.draw(buf);
  return buf.lines();
}

/** The status bar line. */
export const statusBar = (app: App) => screenText(app).at(-1)!;

/** Lets pending promises (saves, loads, exports) finish. */
export const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
};

export const KEYS = {
  up: '\x1b[A',
  down: '\x1b[B',
  right: '\x1b[C',
  left: '\x1b[D',
  pageUp: '\x1b[5~',
  pageDown: '\x1b[6~',
  home: '\x1b[H',
  end: '\x1b[F',
  insert: '\x1b[2~',
  delete: '\x1b[3~',
  backspace: '\x7f',
  enter: '\r',
  escape: '\x1b',
  clearLine: '\x15',
  undo: '\x1a',
  redo: '\x19',
  save: '\x13',
  open: '\x0f',
  export: '\x05',
};
