// The guides in docs/examples/ walk through the example songs. They quote
// pattern rows in fenced blocks whose info string is `rows <pattern> <track>`,
// one row a line as the Pattern screen shows it:
//
//   ```rows verse 1
//   00 E-5 01 .. ...
//   ```
//
// This checks every quoted row against the song, so a change to an example
// that the guide doesn't follow fails here.

import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { noteName } from '../src/core/notes';
import { parseSong } from '../src/core/serialize';
import { NOTE_OFF, type Cell, type Song } from '../src/core/song';
import { EXAMPLE_SONGS, GUIDES, guidePath } from '../src/resources';

const ROOT = join(import.meta.dirname, '..');
const hex2 = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');

/** A cell as the Pattern screen draws it. */
function cellText(c: Cell): string {
  const note = c.note === null ? '---' : c.note === NOTE_OFF ? '===' : noteName(c.note);
  return [note, c.inst === null ? '..' : hex2(c.inst), c.vol === null ? '..' : hex2(c.vol), c.fx ? `${c.fx.cmd}${hex2(c.fx.arg)}` : '...'].join(' ');
}

interface Quote {
  pattern: string;
  track: number;
  rows: string[];
}

function quotes(markdown: string): Quote[] {
  const found: Quote[] = [];
  const fence = /^```rows (.+) (\d)\n([\s\S]*?)^```$/gm;
  for (const m of markdown.matchAll(fence)) found.push({ pattern: m[1]!, track: Number(m[2]), rows: m[3]!.trimEnd().split('\n') });
  return found;
}

it('every guide trkr docs lists is there', async () => {
  for (const g of GUIDES) await expect(access(guidePath(ROOT, g))).resolves.toBeUndefined();
});

describe.each(EXAMPLE_SONGS.map((e) => e.name))('docs/examples/%s.md', (name) => {
  const load = async () => {
    const song: Song = parseSong(await readFile(join(ROOT, 'examples', `${name}.trkr`), 'utf8'));
    const text = await readFile(join(ROOT, 'docs', 'examples', `${name}.md`), 'utf8');
    return { song, text };
  };

  it('says how to open and play the song', async () => {
    const { text } = await load();
    expect(text).toContain(`trkr example ${name}`);
    expect(text).toContain(`trkr play ${name}`);
  });

  it('names every instrument and pattern in the song', async () => {
    const { song, text } = await load();
    for (const inst of song.instruments) if (inst) expect(text, inst.name).toContain(inst.name);
    for (const p of song.patterns) expect(text, p.name).toContain(p.name);
  });

  it('quotes pattern rows exactly as they are in the song', async () => {
    const { song, text } = await load();
    const found = quotes(text);
    expect(found.length).toBeGreaterThanOrEqual(4);
    for (const q of found) {
      const pattern = song.patterns.find((p) => p.name === q.pattern);
      expect(pattern, `pattern "${q.pattern}"`).toBeDefined();
      for (const line of q.rows) {
        const row = parseInt(line.slice(0, 2), 16);
        const cell = pattern!.rows[row]?.[q.track - 1];
        expect(cell, `${q.pattern} track ${q.track} row ${line.slice(0, 2)}`).toBeDefined();
        expect(`${line.slice(0, 2)} ${cellText(cell!)}`, `${q.pattern} track ${q.track}`).toBe(line);
      }
    }
  });
});
