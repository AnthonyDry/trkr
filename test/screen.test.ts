import { describe, expect, it } from 'vitest';
import { Painter } from '../src/tui/painter';
import { CellBuffer, renderDiff } from '../src/tui/screen';

const style = { fg: '#ffffff', bg: '#000000', bold: false };

/** Applies ANSI output to a plain character grid, as a terminal would, ignoring colours. */
function play(out: string, width: number, height: number, grid = Array.from({ length: height }, () => new Array(width).fill(' '))) {
  let x = 0;
  let y = 0;
  // eslint-disable-next-line no-control-regex -- matching terminal escape codes
  const re = /\x1b\[(\d+);(\d+)H|\x1b\[[0-9;]*m|([\s\S])/gu;
  for (const m of out.matchAll(re)) {
    if (m[1]) {
      y = Number(m[1]) - 1;
      x = Number(m[2]) - 1;
    } else if (m[3] !== undefined) {
      grid[y]![x++] = m[3];
    }
  }
  return grid;
}

describe('CellBuffer and renderDiff', () => {
  it('draws everything on the first frame', () => {
    const buf = new CellBuffer(4, 2, style);
    buf.set(1, 0, 'a', '#ff0000', '#000000', true);
    buf.set(3, 1, 'b', '#00ff00', '#0000ff', false);
    const out = renderDiff(null, buf);
    expect(out).toContain('\x1b[0;1;38;2;255;0;0;48;2;0;0;0m');
    expect(out).toContain('48;2;0;0;255m');
    expect(play(out, 4, 2).map((r) => r.join(''))).toEqual([' a  ', '   b']);
    expect(out.endsWith('\x1b[0m')).toBe(true);
  });

  it('sends only changed cells, and nothing when nothing changed', () => {
    const a = new CellBuffer(10, 3, style);
    const b = new CellBuffer(10, 3, style);
    expect(renderDiff(a, b)).toBe('');
    b.set(5, 2, 'x', '#ffffff', '#000000', false);
    const out = renderDiff(a, b);
    expect(out).toBe('\x1b[3;6H\x1b[0;38;2;255;255;255;48;2;0;0;0mx\x1b[0m');
  });

  it('notices a change of colour or weight alone', () => {
    const a = new CellBuffer(2, 1, style);
    const b = new CellBuffer(2, 1, style);
    b.set(0, 0, ' ', '#ffffff', '#111111', false);
    expect(renderDiff(a, b)).toContain('48;2;17;17;17m');
    const c = new CellBuffer(2, 1, style);
    c.set(1, 0, ' ', '#ffffff', '#000000', true);
    expect(renderDiff(a, c)).toContain('\x1b[1;2H');
  });

  it('runs neighbouring changes together without moving the cursor again', () => {
    const a = new CellBuffer(5, 1, style);
    const b = new CellBuffer(5, 1, style);
    'abc'.split('').forEach((ch, i) => b.set(i + 1, 0, ch, '#ffffff', '#000000', false));
    const out = renderDiff(a, b);
    expect(out.match(/H/g)).toHaveLength(1);
    expect(out.match(/m/g)).toHaveLength(2); // one style, one reset
  });

  it('redraws everything after a resize', () => {
    const a = new CellBuffer(3, 1, style);
    const b = new CellBuffer(4, 1, style);
    expect(play(renderDiff(a, b), 4, 1)[0]).toHaveLength(4);
    expect(renderDiff(a, b).match(/ /g)).toHaveLength(4);
  });

  it('ignores writes outside the buffer', () => {
    const buf = new CellBuffer(2, 2, style);
    buf.set(-1, 0, 'x', '#fff', '#000', false);
    buf.set(2, 0, 'x', '#fff', '#000', false);
    buf.set(0, 2, 'x', '#fff', '#000', false);
    expect(buf.lines()).toEqual(['  ', '  ']);
  });
});

describe('Painter', () => {
  it('puts text, fills to a column and right-aligns', () => {
    const buf = new CellBuffer(12, 1, style);
    new Painter(buf, 0, '#aaaaaa', '#000000').put('ab').fillTo(4).put('c').right([['xy', '#fff', '#000'], ['z', '#fff', '#000']]);
    expect(buf.lines()[0]).toBe('ab  c    xyz');
    expect(buf.get(9, 0).fg).toBe('#fff');
    expect(buf.get(0, 0).fg).toBe('#aaaaaa');
  });

  it('drops right-aligned segments from the end until they fit', () => {
    const buf = new CellBuffer(8, 1, style);
    new Painter(buf, 0, '#aaaaaa', '#000000').put('hello').right([['ab', '#fff', '#000'], ['cdef', '#fff', '#000']]);
    expect(buf.lines()[0]).toBe('hello ab');
  });

  it('counts wide symbols as one cell each', () => {
    const buf = new CellBuffer(4, 1, style);
    new Painter(buf, 0, '#aaaaaa', '#000000').put('◆▶■');
    expect(buf.lines()[0]).toBe('◆▶■ ');
  });
});
