import { describe, expect, it } from 'vitest';
import { InputParser, key } from '../src/tui/input';
import { hexDigit, isNoteOffKey, pianoOffset } from '../src/tui/keymap';

const parse = (data: string) => new InputParser().feed(data);

describe('InputParser', () => {
  it('reads plain characters, with shift for capitals', () => {
    expect(parse('zQ')).toEqual([key('z', { text: 'z' }), key('q', { text: 'Q', shift: true })]);
    expect(parse('§')).toEqual([key('§', { text: '§' })]);
    expect(parse(' ')).toEqual([key('space', { text: ' ' })]);
  });

  it('reads control keys', () => {
    expect(parse('\r')).toEqual([key('enter')]);
    expect(parse('\t')).toEqual([key('tab')]);
    expect(parse('\x7f')).toEqual([key('backspace')]);
    expect(parse('\x13')).toEqual([key('s', { ctrl: true })]);
    expect(parse('\x11')).toEqual([key('q', { ctrl: true })]);
  });

  // Recorded from Terminal.app, iTerm2 and xterm.
  it('reads legacy arrows, function keys and modifiers', () => {
    expect(parse('\x1b[A\x1b[B\x1b[C\x1b[D')).toEqual([key('up'), key('down'), key('right'), key('left')]);
    expect(parse('\x1bOA')).toEqual([key('up')]);
    expect(parse('\x1b[1;2A')).toEqual([key('up', { shift: true })]);
    expect(parse('\x1b[1;5B')).toEqual([key('down', { ctrl: true })]);
    expect(parse('\x1b[1;3A')).toEqual([key('up', { alt: true })]);
    expect(parse('\x1bOP\x1b[15~\x1b[20~\x1b[21~')).toEqual([key('f1'), key('f5'), key('f9'), key('f10')]);
    expect(parse('\x1b[3~\x1b[5~\x1b[6~\x1b[H\x1b[F')).toEqual([key('delete'), key('pageup'), key('pagedown'), key('home'), key('end')]);
    expect(parse('\x1b[Z')).toEqual([key('tab', { shift: true })]);
  });

  it('reads Alt as an ESC prefix', () => {
    expect(parse('\x1bx')).toEqual([key('x', { text: 'x', alt: true })]);
  });

  it('waits for the rest of a split sequence', () => {
    const p = new InputParser();
    expect(p.feed('\x1b[1;')).toEqual([]);
    expect(p.pending).toBe(true);
    expect(p.feed('2B')).toEqual([key('down', { shift: true })]);
    expect(p.pending).toBe(false);
  });

  it('treats a lone ESC as the Escape key once the pause has passed', () => {
    const p = new InputParser();
    expect(p.feed('\x1b')).toEqual([]);
    expect(p.flush()).toEqual([key('escape')]);
    expect(p.flush()).toEqual([]);
    // Two ESCs may start an Alt+arrow sequence, so they too wait for the pause.
    expect(p.feed('\x1b\x1b')).toEqual([]);
    expect(p.flush()).toEqual([key('escape'), key('escape')]);
  });

  it('reads ESC before an escape sequence as Alt, as terminals that send Alt as a prefix do', () => {
    expect(parse('\x1b\x1b[A')).toEqual([key('up', { alt: true })]);
    expect(parse('\x1b\x1bOB')).toEqual([key('down', { alt: true })]);
    expect(parse('\x1b\x1b[1;2C')).toEqual([key('right', { alt: true, shift: true })]);
  });

  it('reads kitty keyboard protocol keys', () => {
    expect(parse('\x1b[27u')).toEqual([key('escape')]);
    expect(parse('\x1b[13u')).toEqual([key('enter')]);
    expect(parse('\x1b[122u')).toEqual([key('z', { text: 'z' })]);
    expect(parse('\x1b[115;5u')).toEqual([key('s', { ctrl: true })]);
    expect(parse('\x1b[99;5u')).toEqual([key('c', { ctrl: true })]);
    expect(parse('\x1b[9;2u')).toEqual([key('tab', { shift: true })]);
  });

  it('reports the startup replies separately from keys', () => {
    expect(parse('\x1b[?1u')).toEqual([{ reply: 'kitty', flags: 1 }]);
    expect(parse('\x1b[?62;22c')).toEqual([{ reply: 'attributes' }]);
  });

  it('skips sequences it does not know', () => {
    expect(parse('\x1b[99~z')).toEqual([key('z', { text: 'z' })]);
    expect(parse('\x1b[?2004h')).toEqual([]);
  });
});

describe('keymap', () => {
  it('maps two keyboard rows to two octaves of piano keys', () => {
    expect([...'zsxdcvgbhnjm'].map(pianoOffset)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect([...'q2w3er5t6y7u'].map(pianoOffset)).toEqual([12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]);
    expect(pianoOffset('Z')).toBe(0);
    expect(pianoOffset('a')).toBeNull();
    expect(pianoOffset('1')).toBeNull();
  });

  it('knows the note-off keys and hex digits', () => {
    expect(isNoteOffKey('1')).toBe(true);
    expect(isNoteOffKey('§')).toBe(true);
    expect(isNoteOffKey('2')).toBe(false);
    expect([...'09afAF'].map(hexDigit)).toEqual([0, 9, 10, 15, 10, 15]);
    expect(hexDigit('g')).toBeNull();
  });
});
