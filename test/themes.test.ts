import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, parseConfig } from '../src/config';
import { createStarterSong } from '../src/core/demo';
import { App, newFrame } from '../src/tui/app';
import { CellBuffer, renderDiff, xterm256 } from '../src/tui/screen';
import { applyTheme, colourModeFor, DUSK, instrumentColour, NIGHT, PALETTES, PAPER, theme } from '../src/tui/theme';
import { harness, KEYS, screenText, type } from './app-harness';

afterEach(() => applyTheme('night'));

/** WCAG contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, bl] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

function configApp() {
  const h = harness();
  h.app.screen = 4;
  type(h.app, KEYS.up.repeat(30));
  for (let i = 0; i < 30 && h.app.configScreen.focus !== 'theme'; i++) type(h.app, KEYS.down);
  return h;
}

describe('palettes', () => {
  it.each([
    ['night', NIGHT],
    ['dusk', DUSK],
    ['paper', PAPER],
  ])('%s keeps text, notes and instruments readable on its backgrounds', (_, p) => {
    for (const bg of [p.bg, p.row, p.beat, p.bar, p.edit]) {
      expect(contrast(p.text, bg)).toBeGreaterThan(7);
      expect(contrast(p.bright, bg)).toBeGreaterThan(9);
      expect(contrast(p.label, bg)).toBeGreaterThan(3);
      for (const c of [...p.instruments, ...Object.values(p.drums), p.vol, p.fx, p.off, p.accent]) expect(contrast(c, bg)).toBeGreaterThan(3);
    }
    expect(contrast(p.bright, p.sel)).toBeGreaterThan(4.5);
    expect(contrast(p.bg, p.accent)).toBeGreaterThan(3); // the active tab: dark text on the accent
  });

  it.each([
    ['night', NIGHT],
    ['dusk', DUSK],
    ['paper', PAPER],
  ])('%s makes the first row of each beat, each bar and the cursor row easy to tell apart', (_, p) => {
    const step = (a: string, b: string) => contrast(a, b);
    expect(step(p.beat, p.row)).toBeGreaterThan(1.12);
    expect(step(p.bar, p.beat)).toBeGreaterThan(1.12);
    expect(step(p.edit, p.row)).toBeGreaterThan(1.12);
    expect(p.edit).not.toBe(p.beat);
  });

  it('are all different, and 256 is Night', () => {
    expect(new Set([NIGHT.bg, DUSK.bg, PAPER.bg]).size).toBe(3);
    expect(PALETTES['256']).toBe(NIGHT);
  });

  it('change in place, so screens that imported the theme draw with the new one', () => {
    applyTheme('paper');
    expect(theme.bg).toBe(PAPER.bg);
    expect(instrumentColour(1)).toBe(PAPER.instruments[0]);
    expect(newFrame(2, 1).bg[0]).toBe(PAPER.bg);
    applyTheme('night');
    expect(theme).toEqual(NIGHT);
  });
});

describe('256 colours', () => {
  it('finds the nearest colour in the cube or the grey ramp, never the 16 the terminal may change', () => {
    expect(xterm256('#000000')).toBe(16);
    expect(xterm256('#ffffff')).toBe(231);
    expect(xterm256('#ff0000')).toBe(196);
    expect(xterm256('#5f87af')).toBe(67);
    expect(xterm256('#808080')).toBe(244);
    expect(xterm256('#0f1117')).toBe(233);
    for (const c of Object.values(NIGHT).flat()) if (typeof c === 'string') expect(xterm256(c)).toBeGreaterThanOrEqual(16);
  });

  it('draws with 38;5 and 48;5 codes instead of 24-bit ones', () => {
    const b = new CellBuffer(1, 1, { fg: '#ffffff', bg: '#000000', bold: true });
    expect(renderDiff(null, b, '256')).toBe('\x1b[1;1H\x1b[0;1;38;5;231;48;5;16mX'.replace('X', ' ') + '\x1b[0m');
    expect(renderDiff(null, b)).toContain('38;2;255;255;255;48;2;0;0;0m');
  });
});

describe('theme and colour settings', () => {
  it('start from the config', () => {
    const config = structuredClone(DEFAULT_CONFIG);
    config.display.theme = 'dusk';
    new App({ song: createStarterSong(), path: null, player: null, writeFile: async () => {}, config });
    expect(theme.bg).toBe(DUSK.bg);
  });

  it('the Theme row steps through Night, Dusk, Paper, 256 and redraws in the new colours, and saves it', () => {
    const { app, savedConfigs } = configApp();
    const names: string[] = [];
    for (let i = 0; i < 4; i++) {
      type(app, KEYS.right);
      names.push(app.config.display.theme);
    }
    expect(names).toEqual(['dusk', 'paper', '256', '256']); // stops at the end, like every setting
    type(app, KEYS.left);
    const buf = newFrame(92, 34);
    app.draw(buf);
    expect(buf.bg[92 * 20]).toBe(PAPER.bg);
    expect(savedConfigs.at(-1)!.display.theme).toBe('paper');
    expect(screenText(app).join('\n')).toContain(' Paper ');
  });

  it('send 256 colours with the 256 theme, with colours set to 256, or when the terminal has no truecolor', () => {
    const { app } = harness();
    expect(app.colourMode).toBe('truecolor');
    app.config.display.theme = '256';
    expect(app.colourMode).toBe('256');
    app.config.display.theme = 'night';
    app.config.display.colours = '256';
    expect(app.colourMode).toBe('256');
    app.config.display.colours = 'auto';
    expect(harness({ trueColour: false }).app.colourMode).toBe('256');
    expect(harness({ trueColour: false, config: { ...structuredClone(DEFAULT_CONFIG), display: { theme: 'night', follow: true, colours: 'truecolor' } } }).app.colourMode).toBe('truecolor');
  });

  it('the Colours row cycles auto, truecolor and 256', () => {
    const { app } = configApp();
    type(app, KEYS.down.repeat(2));
    expect(app.configScreen.focus).toBe('colours');
    type(app, KEYS.right);
    expect(app.config.display.colours).toBe('truecolor');
    expect(screenText(app).join('\n')).toContain('‹ truecolor › not auto');
    type(app, KEYS.right);
    expect(app.config.display.colours).toBe('256');
    expect(screenText(app).join('\n')).toContain('‹ 256 colours › not auto');
  });

  it('are checked when the config is read', () => {
    const base = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
    expect(parseConfig(JSON.stringify({ ...base, display: { ...base.display, colours: '256', theme: 'paper' } })).display).toMatchObject({ colours: '256', theme: 'paper' });
    expect(() => parseConfig(JSON.stringify({ ...base, display: { ...base.display, colours: '16' } }))).toThrow(/display.colours/);
  });
});

describe('colourModeFor', () => {
  it('sends 256 colours for the 256 theme, else follows the setting or the terminal', () => {
    expect(colourModeFor({ theme: '256', colours: 'truecolor' }, true)).toBe('256');
    expect(colourModeFor({ theme: 'night', colours: 'auto' }, true)).toBe('truecolor');
    expect(colourModeFor({ theme: 'night', colours: 'auto' }, false)).toBe('256');
    expect(colourModeFor({ theme: 'paper', colours: '256' }, true)).toBe('256');
    expect(colourModeFor({ theme: 'dusk', colours: 'truecolor' }, false)).toBe('truecolor');
  });
});
