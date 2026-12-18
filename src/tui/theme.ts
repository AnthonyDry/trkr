// Themes: Night (the default, from the mockups), Dusk, and Paper (light).
// Every colour carries a meaning; see "Look and colour" in the design doc.
// Screens draw with `theme`, one live palette that applyTheme() changes in
// place. The 256-colour theme is Night drawn with the nearest of the 256
// standard terminal colours: see renderDiff.

import type { DisplayConfig } from '../config';
import type { ColourMode } from './screen';

export interface Palette {
  bg: string; // background
  panel: string; // graph areas
  row: string;
  beat: string; // every beat
  bar: string; // every bar
  edit: string; // the cursor row
  play: string; // the playhead row
  sel: string;
  selBeat: string;
  border: string;
  dim: string; // empty slots
  selDim: string;
  text: string;
  bright: string; // notes
  playNote: string;
  label: string;
  accent: string; // active tab, bar numbers
  accent2: string; // playhead
  vol: string;
  fx: string;
  fxArg: string;
  off: string; // note-off
  green: string;
  amber: string;
  red: string;
  chip: string;
  muted: string;
  meterOff: string;
  /** One colour per instrument slot, cycling. */
  instruments: readonly string[];
  /** Drum colours by kind, as on the Kits mockup. */
  drums: Readonly<Record<'kick' | 'snare' | 'hat' | 'perc' | 'cymbal', string>>;
}

export const NIGHT: Palette = {
  bg: '#0f1117',
  panel: '#141824',
  row: '#12151d',
  beat: '#1d2231', // the first row of each beat: brighter than the mockups' #171b26, to be easy to find
  bar: '#272e44',
  edit: '#1c2740',
  play: '#2e2a52',
  sel: '#25406f',
  selBeat: '#2b4a80',
  border: '#2b3142',
  dim: '#353c4c',
  selDim: '#5a74a3',
  text: '#c8cfdd',
  bright: '#eef1f7',
  playNote: '#ffffff',
  label: '#7a849a',
  accent: '#7aa2f7',
  accent2: '#bb9af7',
  vol: '#73c0b6',
  fx: '#e0af68',
  fxArg: '#c9a777',
  off: '#f7768e',
  green: '#9ece6a',
  amber: '#e0af68',
  red: '#f7768e',
  chip: '#1f2430',
  muted: '#434a5a',
  meterOff: '#262b38',
  // Slots 01–04 and 07–09 match the mockups.
  instruments: ['#ff9e64', '#ffc777', '#7dcfff', '#4fd6be', '#7aa2f7', '#b4f9f8', '#c099ff', '#9ece6a', '#ff757f'],
  drums: { kick: '#ff9e64', snare: '#ff757f', hat: '#4fd6be', perc: '#ffc777', cymbal: '#7dcfff' },
};

/** Warmer and softer than Night, on a plum background. */
export const DUSK: Palette = {
  bg: '#1a1626',
  panel: '#211b30',
  row: '#1d1829',
  beat: '#2a2239',
  bar: '#362c4d',
  edit: '#2c2a4a',
  play: '#3d2c55',
  sel: '#3b3263',
  selBeat: '#463b73',
  border: '#3a3150',
  dim: '#4a4060',
  selDim: '#7a6ca0',
  text: '#d8cfe6',
  bright: '#f5eefc',
  playNote: '#ffffff',
  label: '#9184a8',
  accent: '#c4a7e7',
  accent2: '#eb6f92',
  vol: '#9ccfd8',
  fx: '#f6c177',
  fxArg: '#d9b07a',
  off: '#eb6f92',
  green: '#a6d189',
  amber: '#f6c177',
  red: '#eb6f92',
  chip: '#2a2238',
  muted: '#5a4f6e',
  meterOff: '#30283f',
  instruments: ['#f6c177', '#ebbcba', '#9ccfd8', '#a6d189', '#c4a7e7', '#f4b8e4', '#eb6f92', '#e5c890', '#8bd5ca'],
  drums: { kick: '#f6c177', snare: '#eb6f92', hat: '#9ccfd8', perc: '#ebbcba', cymbal: '#c4a7e7' },
};

/** A light theme: dark ink on warm paper, with darker instrument colours that read on it. */
export const PAPER: Palette = {
  bg: '#f6f4ee',
  panel: '#eeebe2',
  row: '#f5f3ed',
  beat: '#e7e2d4',
  bar: '#ddd5c2',
  edit: '#d9e2f4',
  play: '#e4dcf5',
  sel: '#c9d8f2',
  selBeat: '#bccdec',
  border: '#c9c2b1',
  dim: '#c4bdad',
  selDim: '#8a9bbd',
  text: '#3b3a36',
  bright: '#111111',
  playNote: '#000000',
  label: '#6e685c',
  accent: '#2f5fc4',
  accent2: '#7a4fc0',
  vol: '#1d7d72',
  fx: '#a8670f',
  fxArg: '#8f6a3a',
  off: '#c2304a',
  green: '#3f7d1e',
  amber: '#a8670f',
  red: '#c2304a',
  chip: '#e6e1d5',
  muted: '#a9a293',
  meterOff: '#ddd7c9',
  instruments: ['#c2560c', '#8a6400', '#0b7bb0', '#0b7364', '#2f5fc4', '#14808a', '#7a4fc0', '#3f7311', '#c2304a'],
  drums: { kick: '#c2560c', snare: '#c2304a', hat: '#0b7364', perc: '#8a6400', cymbal: '#0b7bb0' },
};

export const PALETTES = { night: NIGHT, dusk: DUSK, paper: PAPER, '256': NIGHT } as const;
export type ThemeName = keyof typeof PALETTES;

/** The palette every screen draws with. */
export const theme: Palette = { ...NIGHT };

export function applyTheme(name: ThemeName): void {
  Object.assign(theme, PALETTES[name]);
}

/** How colours are sent to the terminal, from the display settings and whether it shows 24-bit colour. */
export function colourModeFor(display: Pick<DisplayConfig, 'theme' | 'colours'>, trueColour: boolean): ColourMode {
  if (display.theme === '256') return '256';
  if (display.colours === 'auto') return trueColour ? 'truecolor' : '256';
  return display.colours;
}

export function instrumentColour(slot: number): string {
  const colours = theme.instruments;
  return colours[(slot + colours.length - 1) % colours.length]!;
}
