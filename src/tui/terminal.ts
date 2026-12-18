// Runs the app on a real terminal: raw mode, the alternate screen, the kitty
// keyboard protocol when the terminal has it, and redraws capped at 30 fps.
// One session draws the splash while trkr starts, then the app.

import type { App } from './app';
import { newFrame } from './app';
import { InputParser, isKey, type InputEvent, type Key } from './input';
import { renderDiff, type CellBuffer, type ColourMode } from './screen';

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

/** Something a session draws and sends keys to: the splash, then the App. */
export interface View {
  draw(buf: CellBuffer): void;
  handleKey(key: Key): void;
  /** True once the view wants to leave; the session's `quit` then resolves. */
  readonly quit: boolean;
  readonly colourMode: ColourMode;
  /** Set when the terminal speaks the kitty keyboard protocol. */
  kitty: boolean;
}

/** The terminal, taken over: raw mode, the alternate screen and redraws. */
export interface Session {
  /** Draws `view` from now on, and draws it at once. Only changed cells are sent, so there is no flicker. */
  show(view: View): void;
  /** Draws now, without waiting for the next frame, e.g. after the view changed. */
  redraw(): void;
  /** Resolves when the view on show quits. */
  readonly quit: Promise<void>;
  /** Gives the terminal back. Safe to call more than once. */
  close(): void;
}

/**
 * Takes over the terminal and draws `view` until close(). The splash and
 * the app share one session, so the alternate screen is entered once.
 */
export function openSession(term: Terminal, view: View, options: RunOptions = {}): Session {
  const every = options.setTimer ?? ((fn, ms) => {
    const id = setInterval(fn, ms);
    return () => clearInterval(id);
  });
  const parser = new InputParser();
  let kitty = false;
  let prev: CellBuffer | null = null;
  let mode = view.colourMode;
  let closed = false;
  // In an object so TypeScript sees that the callbacks below change it.
  const pendingEscape: { cancel: (() => void) | null } = { cancel: null };
  let finish: () => void = () => {};
  const quit = new Promise<void>((resolve) => (finish = resolve));

  const frame = () => {
    if (closed) return;
    options.tick?.();
    const next = newFrame(term.columns, term.rows);
    view.draw(next);
    // A new colour mode changes every cell's colour codes: draw everything.
    if (view.colourMode !== mode) {
      mode = view.colourMode;
      prev = null;
    }
    const out = renderDiff(prev, next, mode);
    if (out) term.write(out);
    prev = next;
    if (view.quit) finish();
  };

  const handle = (events: InputEvent[]) => {
    for (const event of events) {
      if (!isKey(event)) {
        if (event.reply === 'kitty' && !kitty) {
          kitty = true;
          view.kitty = true;
          term.write(PUSH_KITTY);
        }
        continue;
      }
      view.handleKey(event);
    }
    if (view.quit) finish();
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

  return {
    show(next) {
      view = next;
      view.kitty = kitty;
      frame();
    },
    redraw: frame,
    quit,
    close() {
      if (closed) return;
      closed = true;
      stopFrames();
      stopData();
      stopResize();
      pendingEscape.cancel?.();
      term.write((kitty ? POP_KITTY : '') + LEAVE);
      term.setRawMode(false);
    },
  };
}

/** Runs until the app quits; always restores the terminal. */
export async function runApp(app: App, term: Terminal, options: RunOptions = {}): Promise<void> {
  const session = openSession(term, app, options);
  try {
    await session.quit;
  } finally {
    session.close();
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
