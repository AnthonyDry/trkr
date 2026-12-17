// Note entry follows FastTracker 2: two rows of the keyboard are a piano.
// Terminals send characters, not key positions, so this is the US QWERTY
// layout; other layouts come with the Config screen.

const LOWER_ROW = 'zsxdcvgbhnjm'; // C to B in the current octave
const UPPER_ROW = 'q2w3er5t6y7u'; // C to B one octave up
const NOTE_OFF_KEYS = new Set(['1', '§']);

/** Semitones above the current octave's C, or null if the key is not a piano key. */
export function pianoOffset(char: string): number | null {
  const c = char.toLowerCase();
  const low = LOWER_ROW.indexOf(c);
  if (low >= 0) return low;
  const high = UPPER_ROW.indexOf(c);
  return high >= 0 ? 12 + high : null;
}

export function isNoteOffKey(char: string): boolean {
  return NOTE_OFF_KEYS.has(char);
}

export function hexDigit(char: string): number | null {
  return /^[0-9a-f]$/i.test(char) ? parseInt(char, 16) : null;
}
