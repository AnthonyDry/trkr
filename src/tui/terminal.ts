// Runs the app on a real terminal: raw mode, the alternate screen, the kitty
// keyboard protocol when the terminal has it, and redraws capped at 30 fps.

import type { App } from './app';
import { newFrame } from './app';
import { InputParser, isKey, type InputEvent } from './input';
import { renderDiff, type CellBuffer } from './screen';

export interface Terminal {
  columns: number;
  rows: number;
  write(data: string): void;
  onData(listener: (data: string) => void): () => void;
  onResize(listener: () => void): () => void;
  setRawMode(raw: boolean): void;
}

export const FRAME_MS = 33;
/** How long a lone ESC waits for the rest of a sequence before it counts as the Escape key. */
export const ESCAPE_MS = 25;

const ENTER = '\x1b[?1049h\x1b[?25l\x1b[2J';
const LEAVE = '\x1b[0m\x1b[?25h\x1b[?1049l';
// Ask for the kitty keyboard flags, then for the device attributes, which
// every terminal answers: if that answer comes first, there is no kitty support.
const QUERY_KITTY = '\x1b[?u\x1b[c';
const PUSH_KITTY = '\x1b[>1u'; // disambiguate escape codes
const POP_KITTY = '\x1b[<u';

export interface RunOptions {
  /** Called on every frame, before drawing, e.g. to pull playback status. */
  tick?: () => void;
  setTimer?: (fn: () => void, ms: number) => () => void;
}

/** Runs until the app quits; always restores the terminal. */
export async function runApp(app: App, term: Terminal, options: RunOptions = {}): Promise<void> {
  const every = options.setTimer ?? ((fn, ms) => {
    const id = setInterval(fn, ms);
    return () => clearInterval(id);
  });
  const parser = new InputParser();
  let kitty = false;
  let prev: CellBuffer | null = null;
  let mode = app.colourMode;
  // In an object so TypeScript sees that the callbacks below change it.
  const pendingEscape: { cancel: (() => void) | null } = { cancel: null };
  let finish: () => void = () => {};
  const done = new Promise<void>((resolve) => (finish = resolve));

  const frame = () => {
    options.tick?.();
    const next = newFrame(term.columns, term.rows);
    app.draw(next);
    // A new colour mode changes every cell's colour codes: draw everything.
    if (app.colourMode !== mode) {
      mode = app.colourMode;
      prev = null;
    }
    const out = renderDiff(prev, next, mode);
    if (out) term.write(out);
    prev = next;
    if (app.quit) finish();
  };

  const handle = (events: InputEvent[]) => {
    for (const event of events) {
      if (!isKey(event)) {
        if (event.reply === 'kitty' && !kitty) {
          kitty = true;
          app.kitty = true;
          term.write(PUSH_KITTY);
        }
        continue;
      }
      app.handleKey(event);
    }
    if (app.quit) finish();
  };

  term.setRawMode(true);
  term.write(ENTER + QUERY_KITTY);
  const stopData = term.onData((data) => {
    pendingEscape.cancel?.();
    pendingEscape.cancel = null;
    handle(parser.feed(data));
    if (parser.pending) {
      pendingEscape.cancel = every(() => {
        pendingEscape.cancel?.();
        pendingEscape.cancel = null;
        handle(parser.flush());
      }, ESCAPE_MS);
    }
  });
  const stopResize = term.onResize(() => {
    prev = null;
    term.write('\x1b[2J');
  });
  const stopFrames = every(frame, FRAME_MS);
  frame();

  try {
    await done;
  } finally {
    stopFrames();
    stopData();
    stopResize();
    pendingEscape.cancel?.();
    term.write((kitty ? POP_KITTY : '') + LEAVE);
    term.setRawMode(false);
  }
}

/** The process's own terminal. */
export function processTerminal(): Terminal {
  const { stdin, stdout } = process;
  return {
    get columns() {
      return stdout.columns;
    },
    get rows() {
      return stdout.rows;
    },
    write: (data) => void stdout.write(data),
    onData(listener) {
      stdin.setEncoding('utf8');
      stdin.on('data', listener);
      stdin.resume();
      return () => {
        stdin.off('data', listener);
        stdin.pause();
      };
    },
    onResize(listener) {
      stdout.on('resize', listener);
      return () => stdout.off('resize', listener);
    },
    setRawMode: (raw) => void stdin.setRawMode(raw),
  };
}
