// Note entry follows FastTracker 2: two rows of the keyboard are a piano.
// Terminals send characters, not key positions, so each layout says which
// characters its keys at the QWERTY piano positions send. Octave and
// instrument keys go by character, with alternatives that every layout can
// type.

export const LAYOUT_NAMES = { qwerty: 'US QWERTY', swedish: 'Swedish QWERTY', azerty: 'AZERTY', dvorak: 'Dvorak' } as const;
export type KeyLayout = keyof typeof LAYOUT_NAMES;

interface Layout {
  /** The 12 keys from C to B in the current octave (QWERTY Z S X D C V G B H N J M); some positions send either of two characters. */
  lower: string[];
  /** The 17 keys from C an octave up to E above that (QWERTY Q 2 W 3 E R 5 T 6 Y 7 U I 9 O 0 P). */
  upper: string[];
  noteOff: string[];
}

const split = (keys: string) => [...keys];

const LAYOUTS: Record<KeyLayout, Layout> = {
  qwerty: { lower: split('zsxdcvgbhnjm'), upper: split('q2w3er5t6y7ui9o0p'), noteOff: ['1', '§'] },
  // The piano keys sit where they do in US QWERTY; § is left of 1.
  swedish: { lower: split('zsxdcvgbhnjm'), upper: split('q2w3er5t6y7ui9o0p'), noteOff: ['1', '§'] },
  // PC and Mac AZERTY differ on the 6 key (- or §).
  azerty: { lower: split('wsxdcvgbhnj,'), upper: ['a', 'é', 'z', '"', 'e', 'r', '(', 't', '-§', 'y', 'è', 'u', 'i', 'ç', 'o', 'à', 'p'], noteOff: ['&'] },
  dvorak: { lower: split(';oqejkixdbhm'), upper: split("'2,3.p5y6f7gc9r0l"), noteOff: ['1'] },
};

let current: KeyLayout = 'qwerty';

export function setKeyLayout(layout: KeyLayout): void {
  current = layout;
}

export function keyLayout(): KeyLayout {
  return current;
}

const find = (keys: string[], c: string) => keys.findIndex((k) => [...k].includes(c));

/** Semitones above the current octave's C, or null if the key is not a piano key. */
export function pianoOffset(char: string): number | null {
  const c = char.toLowerCase();
  const { lower, upper } = LAYOUTS[current];
  const low = find(lower, c);
  if (low >= 0) return low;
  const high = find(upper, c);
  return high >= 0 ? 12 + high : null;
}

export function isNoteOffKey(char: string): boolean {
  return LAYOUTS[current].noteOff.includes(char);
}

/** What the key for semitone `offset` is labelled on this layout: 0–11 on the bottom row (0 is 'Z' on QWERTY), 12–28 on the top row. */
export function pianoKeyLabel(offset: number): string {
  const { lower, upper } = LAYOUTS[current];
  const keys = offset < 12 ? lower[offset] : upper[offset - 12];
  return [...(keys ?? '?')][0]!.toUpperCase();
}

/** The note-off key on this layout, e.g. '1'. */
export function noteOffLabel(): string {
  return LAYOUTS[current].noteOff[0]!;
}

/** +1 for octave up, -1 for down, or null. */
export function octaveKey(char: string): 1 | -1 | null {
  if (char === '+' || char === '=' || char === '*') return 1;
  if (char === '-' || char === '/') return -1;
  return null;
}

/** +1 for the next instrument, -1 for the previous, or null. */
export function instrumentKey(char: string): 1 | -1 | null {
  if (char === ']' || char === '>') return 1;
  if (char === '[' || char === '<') return -1;
  return null;
}

export function hexDigit(char: string): number | null {
  return /^[0-9a-f]$/i.test(char) ? parseInt(char, 16) : null;
}
