import { describe, expect, it } from 'vitest';
import { createStarterSong } from '../src/core/demo';
import { App, MIN_HEIGHT, MIN_WIDTH, newFrame } from '../src/tui/app';
import { NIGHT } from '../src/tui/theme';
import { drawTooSmall, tooSmallHeadline } from '../src/tui/too-small';

function setup() {
  return new App({ song: createStarterSong(), path: '/s.json', player: null, writeFile: async () => {} });
}

function draw(width: number, height: number, app = setup()) {
  const buf = newFrame(width, height);
  app.draw(buf);
  return buf;
}

const NEED = { width: MIN_WIDTH, height: MIN_HEIGHT };

describe('the too-small warning', () => {
  it('says which way to resize', () => {
    expect(tooSmallHeadline({ width: 60, height: 20 }, NEED)).toBe('Make the window bigger');
    expect(tooSmallHeadline({ width: 60, height: 40 }, NEED)).toBe('Make the window wider');
    expect(tooSmallHeadline({ width: 92, height: 20 }, NEED)).toBe('Make the window taller');
  });

  it('fills the screen with the logo, the headline and a box of meters, centred', () => {
    const lines = draw(80, 24).lines();
    const text = lines.join('\n');
    expect(text).toContain('t e r m');
    expect(text).toContain('Make the window taller');
    expect(text).not.toContain('Pattern');
    const top = lines.findIndex((l) => l.includes('t e r m'));
    const bottom = lines.map((l) => l.includes('Ctrl+Q')).lastIndexOf(true);
    expect(Math.abs(top - (lines.length - 1 - bottom))).toBeLessThanOrEqual(2);
    const box = lines.find((l) => l.includes('╭─ WINDOW SIZE'))!;
    expect(Math.abs(box.indexOf('╭') - (box.length - 1 - box.indexOf('╮')))).toBeLessThanOrEqual(1);
  });

  it('fills a meter per size, green when it is enough and amber with how much more when not', () => {
    const buf = draw(80, 24);
    const lines = buf.lines();
    const y = (label: string) => lines.findIndex((l) => l.includes(` ${label} `));
    expect(lines[y('width')]).toMatch(/↔ width +━+ +80 \/ 70 +✓ ok/);
    expect(lines[y('height')]).toMatch(/↕ height +━+─+ +24 \/ 34 +\+10 rows/);
    const bar = (label: string) => buf.get(lines[y(label)]!.indexOf('━'), y(label)).fg;
    expect([bar('width'), bar('height')]).toEqual([NIGHT.green, NIGHT.amber]);
    expect(buf.get(lines[y('height')]!.indexOf('24'), y('height')).fg).toBe(NIGHT.red);
  });

  it('never shows a full bar while a size is short, and says "col" for one', () => {
    const lines = draw(MIN_WIDTH - 1, MIN_HEIGHT).lines();
    const width = lines.find((l) => l.includes(' width '))!;
    expect(width).toContain('─');
    expect(width).toMatch(/\+1 col /);
  });

  it('keeps the box the same width as the window is dragged', () => {
    const widths = [20, 25, 30, 33].map((h) => draw(80, h).lines().find((l) => l.includes('╭─ WINDOW SIZE'))!.trim().length);
    expect(new Set(widths).size).toBe(1);
  });

  it('shows a message the app has for the user, such as the second Ctrl+Q', () => {
    const app = setup();
    app.dirty = true;
    app.handleKey({ name: 'q', ctrl: true, alt: false, shift: false } as never);
    expect(draw(80, 24, app).lines().join('\n')).toContain('Ctrl+Q again quits without saving');
  });

  it('names the zoom-out key of the platform', () => {
    const zoom = (platform: NodeJS.Platform) => {
      const buf = newFrame(80, 24);
      drawTooSmall(buf, { need: NEED, platform });
      return buf.lines().join('\n');
    };
    expect(zoom('darwin')).toContain('⌘ −  zoom out');
    expect(zoom('linux')).toContain('Ctrl −  zoom out');
  });

  it('drops the logo, then the box, keeping the headline and the sizes first', () => {
    const noLogo = draw(60, 14).lines().join('\n');
    expect(noLogo).not.toContain('t e r m');
    expect(noLogo).toContain('╭─ WINDOW SIZE');
    const bare = draw(30, 8).lines().join('\n');
    expect(bare).not.toContain('╭');
    expect(bare).toMatch(/Make the window bigger[\s\S]*↔ width +30 \/ 70 +\+40 cols[\s\S]*↕ height +8 \/ 34 +\+26 rows/);
    expect(draw(20, 1).lines()[0]).toContain('Make the window');
  });

  it('shows the screen again once the terminal is big enough', () => {
    expect(draw(MIN_WIDTH, MIN_HEIGHT).lines().join('\n')).not.toContain('Make the window');
    expect(draw(MIN_WIDTH, MIN_HEIGHT - 1).lines().join('\n')).toContain('Make the window taller');
    expect(draw(MIN_WIDTH - 1, MIN_HEIGHT).lines().join('\n')).toContain('Make the window wider');
  });
});
