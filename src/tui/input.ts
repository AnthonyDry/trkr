// Turns terminal input into key events: plain characters, control keys,
// legacy escape sequences (xterm style), and the kitty keyboard protocol.

export interface Key {
  /** 'up', 'enter', 'f5', 'escape', 'space', or the character itself in lower case, e.g. 'z', '[', '§'. */
  name: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  /** The character typed, when the key types one. */
  text?: string;
}

/** Replies to the startup queries, not key presses. */
export type TerminalReply = { reply: 'kitty'; flags: number } | { reply: 'attributes' };

export type InputEvent = Key | TerminalReply;

const CSI_TILDE: Record<number, string> = {
  1: 'home', 2: 'insert', 3: 'delete', 4: 'end', 5: 'pageup', 6: 'pagedown', 7: 'home', 8: 'end',
  11: 'f1', 12: 'f2', 13: 'f3', 14: 'f4', 15: 'f5', 17: 'f6', 18: 'f7', 19: 'f8', 20: 'f9', 21: 'f10', 23: 'f11', 24: 'f12',
};
const CSI_LETTER: Record<string, string> = { A: 'up', B: 'down', C: 'right', D: 'left', H: 'home', F: 'end', P: 'f1', Q: 'f2', R: 'f3', S: 'f4' };
const KITTY_CODES: Record<number, string> = { 9: 'tab', 13: 'enter', 27: 'escape', 32: 'space', 127: 'backspace' };

export function key(name: string, mods: Partial<Omit<Key, 'name'>> = {}): Key {
  return { name, ctrl: false, alt: false, shift: false, ...mods };
}

export class InputParser {
  private buffer = '';

  /** True when the input ends in a lone ESC, which may be the Escape key or the start of a sequence. */
  get pending(): boolean {
    return this.buffer.length > 0;
  }

  feed(data: string): InputEvent[] {
    this.buffer += data;
    const events: InputEvent[] = [];
    while (this.buffer.length > 0) {
      const parsed = this.parseOne(this.buffer);
      if (!parsed) break; // incomplete sequence: wait for more input
      this.buffer = this.buffer.slice(parsed.length);
      if (parsed.event) events.push(parsed.event);
    }
    return events;
  }

  /** Called after a short pause: a lone ESC that nothing followed is the Escape key. */
  flush(): InputEvent[] {
    const events: InputEvent[] = [];
    // Each ESC that nothing completed is an Escape press; whatever follows it is read again.
    while (this.buffer.startsWith('\x1b')) {
      const rest = this.buffer.slice(1);
      this.buffer = '';
      events.push(key('escape'));
      events.push(...this.feed(rest));
    }
    this.buffer = '';
    return events;
  }

  private parseOne(s: string): { length: number; event?: InputEvent } | null {
    const c = s[0]!;
    if (c !== '\x1b') return { length: c.length, event: plainKey(s.codePointAt(0)!) };
    if (s.length === 1) return null;
    if (s[1] === '[') return parseCsi(s);
    if (s[1] === 'O') {
      if (s.length < 3) return null;
      const name = CSI_LETTER[s[2]!];
      return { length: 3, event: name ? key(name) : undefined };
    }
    if (s[1] === '\x1b') {
      // ESC + an escape sequence: Alt held, as terminals that send Alt as an ESC prefix do.
      if (s.length === 2) return null;
      if (s[2] === '[' || s[2] === 'O') {
        const inner = this.parseOne(s.slice(1));
        if (!inner) return null;
        const event = inner.event && isKey(inner.event) ? { ...inner.event, alt: true } : inner.event;
        return { length: 1 + inner.length, event };
      }
      return { length: 1, event: key('escape') };
    }
    // ESC + key: Alt held.
    const inner = plainKey(s.codePointAt(1)!);
    const length = 1 + String.fromCodePoint(s.codePointAt(1)!).length;
    return { length, event: { ...inner, alt: true } };
  }
}

function plainKey(code: number): Key {
  const ch = String.fromCodePoint(code);
  if (ch === '\r' || ch === '\n') return key('enter');
  if (ch === '\t') return key('tab');
  if (code === 0x7f || code === 0x08) return key('backspace');
  if (code === 0) return key('space', { ctrl: true });
  if (code < 0x20) return key(String.fromCharCode(code + 0x60), { ctrl: true });
  if (ch === ' ') return key('space', { text: ' ' });
  const lower = ch.toLowerCase();
  return key(lower, { text: ch, shift: ch !== lower });
}

function parseCsi(s: string): { length: number; event?: InputEvent } | null {
  let i = 2;
  while (i < s.length && (s.charCodeAt(i) < 0x40 || s.charCodeAt(i) > 0x7e)) i++;
  if (i >= s.length) return null;
  const final = s[i]!;
  const body = s.slice(2, i);
  const length = i + 1;

  if (body.startsWith('?')) {
    if (final === 'u') return { length, event: { reply: 'kitty', flags: Number(body.slice(1)) || 0 } };
    if (final === 'c') return { length, event: { reply: 'attributes' } };
    return { length };
  }

  const params = body.split(';');
  const mods = modifiers(params[1]);
  if (final === '~') {
    const name = CSI_TILDE[Number(params[0])];
    return { length, event: name ? key(name, mods) : undefined };
  }
  if (final === 'Z') return { length, event: key('tab', { shift: true }) };
  if (final === 'u') {
    const code = Number((params[0] ?? '').split(':')[0]);
    const name = KITTY_CODES[code] ?? String.fromCodePoint(code).toLowerCase();
    const typed = !mods.ctrl && !mods.alt && code >= 32 && code !== 127 ? String.fromCodePoint(code) : undefined;
    return { length, event: key(name, { ...mods, text: typed }) };
  }
  const name = CSI_LETTER[final];
  return { length, event: name ? key(name, mods) : undefined };
}

function modifiers(param: string | undefined): Pick<Key, 'ctrl' | 'alt' | 'shift'> {
  const bits = Math.max(0, Number((param ?? '1').split(':')[0]) - 1);
  return { shift: (bits & 1) !== 0, alt: (bits & 2) !== 0, ctrl: (bits & 4) !== 0 };
}

export function isKey(event: InputEvent): event is Key {
  return 'name' in event;
}
