import { describe, expect, it } from 'vitest';
import { noteFrequency, noteName, parseNote } from '../src/core/notes';

describe('notes', () => {
  it('uses MIDI numbers with C-4 as 60', () => {
    expect(parseNote('C-4')).toBe(60);
    expect(parseNote('F#1')).toBe(30);
    expect(parseNote('c-1')).toBe(24);
    expect(parseNote('C--1')).toBe(0);
  });

  it('round-trips every note through its name', () => {
    for (let n = 0; n <= 127; n++) expect(parseNote(noteName(n))).toBe(n);
  });

  it('rejects bad names and out-of-range notes', () => {
    expect(() => parseNote('H-4')).toThrow();
    expect(() => parseNote('C4')).toThrow();
    expect(() => parseNote('E#4')).toThrow();
    expect(() => parseNote('G#9')).toThrow();
  });

  it('tunes A-4 to 440 Hz with equal temperament', () => {
    expect(noteFrequency(69)).toBe(440);
    expect(noteFrequency(81)).toBeCloseTo(880, 10);
    expect(noteFrequency(60)).toBeCloseTo(261.6256, 3);
  });
});
