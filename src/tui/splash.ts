// The loading screen shown while trkr starts: the logo, the version, a
// tagline and one progress line. drawSplash() is a pure function of the
// buffer and the state; Splash wraps it as a view for the terminal session.

import type { Key } from './input';
import { drawLogo, LOGO_HEIGHT, LOGO_WIDTH } from './logo';
import { Painter } from './painter';
import type { CellBuffer, ColourMode } from './screen';
import { theme as T } from './theme';

export const TAGLINE = '6-track keyboard tracker';

/** The startup steps, in order. */
export const SPLASH_STEPS = ['song', 'config', 'plugins', 'audio', 'ready'] as const;
export type SplashStep = (typeof SPLASH_STEPS)[number];

export interface SplashState {
  version: string;
  step: SplashStep;
  /** The audio backend and device being opened, e.g. "auto" or "webaudio, USB". */
  audio?: string;
  /** Why audio failed to open; the app starts without sound. */
  audioError?: string;
}

/** The words on the progress line. */
export function progressText(state: SplashState): string {
  switch (state.step) {
    case 'song':
      return 'reading song…';
    case 'config':
      return 'loading config…';
    case 'plugins':
      return 'loading plugins…';
    case 'audio':
      return `starting audio${state.audio ? ` (${state.audio})` : ''}…`;
    case 'ready':
      return state.audioError ? `no audio: ${state.audioError}` : 'ready';
  }
}

/** One filled block for every step started, so the line fills up as trkr starts. */
function progressBar(step: SplashStep): [filled: string, empty: string] {
  const done = SPLASH_STEPS.indexOf(step) + 1;
  return ['▰'.repeat(done), '▱'.repeat(SPLASH_STEPS.length - done)];
}

/** Draws the splash centred in `buf`. Falls back to the name and the progress line when the logo doesn't fit. */
export function drawSplash(buf: CellBuffer, state: SplashState): void {
  const [filled, empty] = progressBar(state.step);
  const words = progressText(state);
  const wordsColour = state.step !== 'ready' ? T.label : state.audioError ? T.amber : T.green;
  const progressWidth = filled.length + empty.length + 2 + [...words].length;
  const name = `trkr v${state.version}`;

  // logo, blank, name, tagline, blank, progress
  const full = LOGO_HEIGHT + 5;
  const showLogo = buf.width >= LOGO_WIDTH + 2 && buf.height >= full;
  const height = showLogo ? full : Math.min(3, buf.height);
  let y = Math.max(0, Math.floor((buf.height - height) / 2));
  const centre = (width: number) => Math.max(0, Math.floor((buf.width - width) / 2));

  if (showLogo) {
    drawLogo(buf, centre(LOGO_WIDTH), y);
    y += LOGO_HEIGHT + 1;
  }
  if (height >= 2) {
    new Painter(buf, y, T.text, T.bg).fillTo(centre(name.length)).put('trkr', T.accent, T.bg, true).put(` v${state.version}`, T.label);
    y += 1;
  }
  if (showLogo) {
    new Painter(buf, y, T.text, T.bg).fillTo(centre(TAGLINE.length)).put(TAGLINE, T.label);
    y += 1;
  }
  if (height >= 3) y += 1;
  // Cut long messages (an audio error) to the screen, keeping the bar.
  const room = Math.max(0, buf.width - filled.length - empty.length - 2);
  const shown = [...words].length > room ? `${[...words].slice(0, Math.max(0, room - 1)).join('')}…` : words;
  new Painter(buf, y, T.text, T.bg)
    .fillTo(centre(Math.min(progressWidth, buf.width)))
    .put(filled, T.accent)
    .put(empty, T.meterOff)
    .put('  ')
    .put(shown, wordsColour);
}

/** The splash as a view: what the terminal session draws until the app takes over. */
export class Splash {
  quit = false;
  kitty = false;
  colourMode: ColourMode;
  state: SplashState;

  constructor(version: string, colourMode: ColourMode) {
    this.state = { version, step: 'song' };
    this.colourMode = colourMode;
  }

  update(change: Partial<SplashState>): void {
    this.state = { ...this.state, ...change };
  }

  draw(buf: CellBuffer): void {
    drawSplash(buf, this.state);
  }

  /** q, Ctrl+C or Ctrl+Q leave before the app opens. Other keys do nothing. */
  handleKey(key: Key): void {
    if ((key.ctrl && (key.name === 'c' || key.name === 'q')) || (key.name === 'q' && !key.ctrl && !key.alt)) this.quit = true;
  }
}
