// The Night theme, taken from the pattern screen mockups. Every colour
// carries a meaning; see "Look and colour" in the design doc.

export const NIGHT = {
  bg: '#0f1117', // background
  panel: '#141824', // graph areas
  row: '#12151d',
  beat: '#171b26', // every 4 rows
  bar: '#1e2333', // every 16 rows
  edit: '#1a2030', // the cursor row
  play: '#2e2a52', // the playhead row
  sel: '#25406f',
  selBeat: '#2b4a80',
  border: '#2b3142',
  dim: '#353c4c', // empty slots
  selDim: '#5a74a3',
  text: '#c8cfdd',
  bright: '#eef1f7', // notes
  playNote: '#ffffff',
  label: '#7a849a',
  accent: '#7aa2f7', // active tab, bar numbers
  accent2: '#bb9af7', // playhead
  vol: '#73c0b6',
  fx: '#e0af68',
  fxArg: '#c9a777',
  off: '#f7768e', // note-off
  green: '#9ece6a',
  amber: '#e0af68',
  red: '#f7768e',
  chip: '#1f2430',
  muted: '#434a5a',
  meterOff: '#262b38',
} as const;

export type Theme = typeof NIGHT;

// One colour per instrument slot, cycling. Slots 01–04 and 07–09 match the mockups.
const INSTRUMENT_COLOURS = ['#ff9e64', '#ffc777', '#7dcfff', '#4fd6be', '#7aa2f7', '#b4f9f8', '#c099ff', '#9ece6a', '#ff757f'];

export function instrumentColour(slot: number): string {
  return INSTRUMENT_COLOURS[(slot + INSTRUMENT_COLOURS.length - 1) % INSTRUMENT_COLOURS.length]!;
}

/** Drum colours by kind, as on the Kits mockup. */
export const DRUM_COLOURS = { kick: '#ff9e64', snare: '#ff757f', hat: '#4fd6be', perc: '#ffc777', cymbal: '#7dcfff' } as const;
