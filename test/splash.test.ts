import { afterEach, describe, expect, it } from 'vitest';
import { newFrame } from '../src/tui/app';
import { key } from '../src/tui/input';
import { drawLogo, LOGO, LOGO_ART_TOP, logoCell, LOGO_HEIGHT, LOGO_WIDTH, mixHex, pixelColour } from '../src/tui/logo';
import { CellBuffer } from '../src/tui/screen';
import { drawSplash, progressText, Splash, SPLASH_STEPS, TAGLINE, type SplashState } from '../src/tui/splash';
import { applyTheme, NIGHT, PAPER } from '../src/tui/theme';

afterEach(() => applyTheme('night'));

const state = (change: Partial<SplashState> = {}): SplashState => ({ version: '1.2.3', step: 'song', ...change });

function splash(width: number, height: number, s = state()) {
  const buf = newFrame(width, height);
  drawSplash(buf, s);
  return buf;
}

/** Row `y` of the logo as drawn: the plain text plus its shadow halves. */
const drawnLogoRow = (y: number) => Array.from({ length: LOGO_WIDTH }, (_, x) => logoCell(x, y)?.ch ?? ' ').join('');

/** Where `text` starts on screen, or null. */
function find(buf: CellBuffer, text: string): { x: number; y: number } | null {
  const lines = buf.lines();
  for (let y = 0; y < lines.length; y++) {
    const x = [...lines[y]!].join('').indexOf(text);
    if (x >= 0) return { x, y };
  }
  return null;
}

/** The text's left edge for it to sit in the middle of `width`. */
const centred = (width: number, text: string) => Math.floor((width - [...text].length) / 2);

describe('LOGO', () => {
  it('fits the smallest terminal trkr runs in, 70×14, with the splash text under it', () => {
    expect(LOGO_WIDTH + 2).toBeLessThanOrEqual(70);
    expect(LOGO_HEIGHT + 5).toBeLessThanOrEqual(14);
    for (const line of LOGO) expect([...line].length).toBe(LOGO_WIDTH);
  });

  it('uses only plain text and block characters', () => {
    for (const line of LOGO) expect(line).toMatch(/^[ -~█▀▄]*$/u);
  });

  it('says term over the T, so it reads termtrkr like the npm package', () => {
    expect(LOGO[0]!.trim()).toBe('t e r m');
    // Over the T's bar, which is the first 10 columns.
    expect(LOGO[0]!.trimEnd().length).toBeLessThanOrEqual(10);
    // In the top colour of the letters' gradient, and the art starts under it.
    const x = LOGO[0]!.indexOf('t');
    expect(logoCell(x, 0)).toEqual({ ch: 't', fg: NIGHT.accent2, bg: NIGHT.bg });
    expect(logoCell(x + 1, 0)).toBeNull();
    expect(LOGO[LOGO_ART_TOP]![0]).toBe('█');
  });

  it('has a row of pattern cells under the name', () => {
    expect(LOGO.at(-1)).toContain('C-4 01 40 ...');
  });

  it('fades the letters from accent2 at the top to accent at the bottom, with darker scanlines', () => {
    expect([...Array(LOGO_WIDTH).keys()].some((x) => pixelColour(x, 0) === NIGHT.accent2)).toBe(true);
    const bottomRow = 9;
    const bottom = [...Array(LOGO_WIDTH).keys()].find((x) => pixelColour(x, bottomRow) !== null && pixelColour(x, bottomRow) !== NIGHT.chip)!;
    expect(pixelColour(bottom, bottomRow)).toBe(NIGHT.accent);
    const x = [...Array(LOGO_WIDTH).keys()].find((c) => pixelColour(c, 2) !== null && pixelColour(c, 3) !== null && pixelColour(c, 3) !== NIGHT.chip)!;
    expect(pixelColour(x, 3)).toBe(mixHex(mixHex(NIGHT.accent2, NIGHT.accent, 3 / 9), NIGHT.bg, 0.35));
  });

  it('shows two pixels per cell, the top one as text colour and the bottom as background', () => {
    const buf = newFrame(LOGO_WIDTH, LOGO_HEIGHT);
    drawLogo(buf, 0, 0);
    let mixed = 0;
    for (let y = 0; y < 6; y++) {
      for (let x = 0; x < LOGO_WIDTH; x++) {
        const cell = buf.get(x, LOGO_ART_TOP + y);
        const top = pixelColour(x, y * 2);
        const bottom = pixelColour(x, y * 2 + 1);
        if (top && bottom && top !== bottom) {
          expect(cell).toMatchObject({ ch: '▀', fg: top, bg: bottom });
          mixed++;
        }
      }
    }
    expect(mixed).toBeGreaterThan(20);
  });

  it('casts a shadow in the chip colour, one pixel down and right of the letters', () => {
    const shadows = [...Array(LOGO_WIDTH).keys()].filter((x) => pixelColour(x, 10) === NIGHT.chip);
    expect(shadows.length).toBeGreaterThan(10);
    for (const x of shadows) expect(pixelColour(x - 1, 9)).not.toBeNull();
  });

  it('stands upright, with nothing beside the letters', () => {
    // The T's stem is in the same columns at the top of the stem and at the bottom.
    const stem = (y: number) => [...Array(12).keys()].filter((x) => pixelColour(x, y) !== null && pixelColour(x, y) !== NIGHT.chip);
    expect(stem(2)).toEqual(stem(9));
    expect(LOGO_WIDTH).toBeLessThanOrEqual(46);
  });

  it('follows the theme', () => {
    applyTheme('paper');
    try {
      expect([...Array(LOGO_WIDTH).keys()].some((x) => pixelColour(x, 0) === PAPER.accent2)).toBe(true);
    } finally {
      applyTheme('night');
    }
  });

  it('colours the pattern row like the Pattern screen', () => {
    const row = LOGO.length - 1;
    const line = LOGO[row]!;
    const at = (text: string) => line.indexOf(text);
    expect(logoCell(at('C-4'), row)?.fg).toBe(NIGHT.bright);
    expect(logoCell(at('01'), row)?.fg).toBe(NIGHT.instruments[0]);
    expect(logoCell(at('40'), row)?.fg).toBe(NIGHT.vol);
    expect(logoCell(at('304'), row)?.fg).toBe(NIGHT.fx);
    expect(logoCell(at('304') + 1, row)?.fg).toBe(NIGHT.fxArg);
    expect(logoCell(at('...'), row)?.fg).toBe(NIGHT.dim);
  });
});

describe('drawSplash', () => {
  it('centres the logo, version, tagline and progress on a 92×34 terminal', () => {
    const buf = splash(92, 34);
    const height = LOGO_HEIGHT + 5;
    const top = Math.floor((34 - height) / 2);
    const left = centred(92, LOGO[0]!);
    for (let y = 0; y < LOGO_HEIGHT; y++) expect(buf.lines()[top + y]!.slice(left, left + LOGO_WIDTH)).toBe(drawnLogoRow(y));
    expect(find(buf, 'trkr v1.2.3')).toEqual({ x: centred(92, 'trkr v1.2.3'), y: top + LOGO_HEIGHT + 1 });
    expect(find(buf, TAGLINE)).toEqual({ x: centred(92, TAGLINE), y: top + LOGO_HEIGHT + 2 });
    expect(find(buf, '▰▱▱▱▱  reading song…')).toEqual({ x: centred(92, '▰▱▱▱▱  reading song…'), y: top + height - 1 });
  });

  it('still fits the logo on the smallest terminal the app runs in, 70×14', () => {
    const buf = splash(70, 14);
    // The splash fills all 14 rows: "term" on row 0, the progress on row 13.
    expect(find(buf, 't e r m')!.y).toBe(0);
    expect(find(buf, drawnLogoRow(LOGO_ART_TOP))).toEqual({ x: centred(70, LOGO[LOGO_ART_TOP]!), y: LOGO_ART_TOP });
    expect(find(buf, 'trkr v1.2.3')).not.toBeNull();
    expect(find(buf, TAGLINE)).not.toBeNull();
    expect(find(buf, 'reading song…')!.y).toBe(13);
  });

  it('shows just the name and the progress line when the logo does not fit', () => {
    for (const [w, h] of [[40, 14], [92, 8]] as const) {
      const buf = splash(w, h);
      expect(find(buf, '██')).toBeNull();
      expect(find(buf, TAGLINE)).toBeNull();
      const top = Math.floor((h - 3) / 2);
      expect(find(buf, 'trkr v1.2.3')).toEqual({ x: centred(w, 'trkr v1.2.3'), y: top });
      expect(find(buf, 'reading song…')!.y).toBe(top + 2);
    }
  });

  it('keeps the progress line on a terminal one or two rows high', () => {
    expect(splash(30, 1).lines()[0]).toContain('reading song…');
    const two = splash(30, 2).lines();
    expect(two[0]).toContain('trkr');
    expect(two[1]).toContain('reading song…');
  });

  it('cuts a long progress line to the width', () => {
    const buf = splash(20, 3, state({ step: 'ready', audioError: 'Could not open an audio output.' }));
    const line = buf.lines()[2]!;
    expect(line.trimEnd()).toBe('▰▰▰▰▰  no audio: Co…');
  });

  it('draws in the theme in use', () => {
    applyTheme('paper');
    const buf = splash(92, 34);
    const logo = find(buf, drawnLogoRow(LOGO_ART_TOP))!;
    const x = [...Array(LOGO_WIDTH).keys()].find((c) => pixelColour(c, 0) === PAPER.accent2 && pixelColour(c, 1) !== null)!;
    expect(buf.get(logo.x + x, logo.y).fg).toBe(PAPER.accent2);
    expect(buf.get(0, 0).bg).toBe(PAPER.bg);
    const name = find(buf, 'trkr v')!;
    expect(buf.get(name.x, name.y).fg).toBe(PAPER.accent);
    expect(buf.get(name.x + 5, name.y).fg).toBe(PAPER.label);
  });

  it('fills the bar as the steps go by, and colours the result', () => {
    const bar = (s: SplashState) => {
      const at = find(splash(92, 34, s), '▰')!;
      return splash(92, 34, s).lines()[at.y]!.trim().split('  ')[0];
    };
    expect(SPLASH_STEPS.map((step) => bar(state({ step })))).toEqual(['▰▱▱▱▱', '▰▰▱▱▱', '▰▰▰▱▱', '▰▰▰▰▱', '▰▰▰▰▰']);

    const colourOf = (s: SplashState, text: string) => {
      const buf = splash(92, 34, s);
      const at = find(buf, text)!;
      return buf.get(at.x, at.y).fg;
    };
    expect(colourOf(state({ step: 'audio' }), 'starting')).toBe(NIGHT.label);
    expect(colourOf(state({ step: 'ready' }), 'ready')).toBe(NIGHT.green);
    expect(colourOf(state({ step: 'ready', audioError: 'nope' }), 'no audio')).toBe(NIGHT.amber);
    expect(colourOf(state(), '▰')).toBe(NIGHT.accent);
    expect(colourOf(state(), '▱')).toBe(NIGHT.meterOff);
  });
});

describe('progressText', () => {
  it('names each step', () => {
    expect(progressText(state({ step: 'song' }))).toBe('reading song…');
    expect(progressText(state({ step: 'config' }))).toBe('loading config…');
    expect(progressText(state({ step: 'plugins' }))).toBe('loading plugins…');
    expect(progressText(state({ step: 'audio' }))).toBe('starting audio…');
    expect(progressText(state({ step: 'audio', audio: 'webaudio, USB' }))).toBe('starting audio (webaudio, USB)…');
    expect(progressText(state({ step: 'ready' }))).toBe('ready');
    expect(progressText(state({ step: 'ready', audioError: 'No audio output found.' }))).toBe('no audio: No audio output found.');
  });
});

describe('Splash', () => {
  it('draws its state and follows updates', () => {
    const view = new Splash('1.2.3', 'truecolor');
    const buf = newFrame(92, 34);
    view.update({ step: 'audio', audio: 'none' });
    view.draw(buf);
    expect(find(buf, 'starting audio (none)…')).not.toBeNull();
    expect(view.state.version).toBe('1.2.3');
  });

  it('quits on q, Ctrl+C and Ctrl+Q, and ignores other keys', () => {
    for (const k of [key('q', { text: 'q' }), key('c', { ctrl: true }), key('q', { ctrl: true })]) {
      const view = new Splash('1', 'truecolor');
      view.handleKey(k);
      expect(view.quit).toBe(true);
    }
    const view = new Splash('1', 'truecolor');
    for (const k of [key('z', { text: 'z' }), key('space'), key('escape'), key('c', { text: 'c' }), key('q', { alt: true })]) view.handleKey(k);
    expect(view.quit).toBe(false);
  });
});
