// Note numbers are MIDI numbers, written tracker style: C-4 is 60, F#1 is 30.

const NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];

export function noteName(note: number): string {
  const octave = Math.floor(note / 12) - 1;
  return `${NAMES[note % 12]}${octave}`;
}

export function parseNote(name: string): number {
  const match = /^([A-G])([-#])(-?\d)$/.exec(name.toUpperCase());
  if (!match) throw new Error(`Not a note name: ${name}`);
  const [, letter, accidental, octave] = match;
  const index = NAMES.indexOf(`${letter}${accidental}`);
  if (index < 0) throw new Error(`Not a note name: ${name}`);
  const note = (Number(octave) + 1) * 12 + index;
  if (note < 0 || note > 127) throw new Error(`Note out of range: ${name}`);
  return note;
}

export function noteFrequency(note: number): number {
  return 440 * 2 ** ((note - 69) / 12);
}
