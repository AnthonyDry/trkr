// The picker belongs to the instrument type. Native discovery stays in the
// plugin, and only a source ID and editable values become part of a song.
import type { InstrumentCatalog, InstrumentSource } from '../plugins/api';
import { checkSources } from '../plugins/registry';
import { drawBox, type BoxRow } from './box';
import type { Key } from './input';
import type { CellBuffer } from './screen';
import { theme as T } from './theme';

const PAGE = 10;

export class InstrumentPicker {
  private index = 0;
  private query = '';
  private format = '';
  private searching = false;
  private busy = false;
  private notice = '';

  constructor(private readonly catalog: InstrumentCatalog, private readonly current: string, private readonly title: string) {
    this.selectCurrent();
    if (!catalog.entries.length) void this.scan();
  }

  private selectCurrent(): void {
    this.index = Math.max(0, this.catalog.entries.findIndex((entry) => entry.id === this.current));
  }

  private async scan(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.notice = '';
    try {
      const { entries, failed } = await this.catalog.scan();
      checkSources(entries);
      this.catalog.entries = entries;
      this.query = '';
      this.format = '';
      this.searching = false;
      this.selectCurrent();
      if (failed) this.notice = `Skipped ${failed} libraries that failed to load.`;
    } catch (error) {
      this.notice = error instanceof Error ? error.message : 'Scan failed';
    } finally {
      this.busy = false;
    }
  }

  private formats(): string[] {
    return ['', ...new Set(this.catalog.entries.map((item) => item.format).filter(Boolean).sort())];
  }

  private matches(): InstrumentSource[] {
    const q = this.query.toLowerCase();
    return this.catalog.entries.filter((e) => (!this.format || e.format === this.format) &&
      `${e.name} ${e.vendor} ${e.format} ${e.id}`.toLowerCase().includes(q));
  }

  handleKey(key: Key): InstrumentSource | 'close' | undefined {
    if (key.name === 'escape') return 'close';
    if (key.ctrl || key.alt || this.busy) return;
    if (key.name === 'tab') {
      const formats = this.formats();
      const next = formats.indexOf(this.format) + (key.shift ? -1 : 1);
      this.format = formats[(next + formats.length) % formats.length]!;
      this.index = 0;
      this.searching = false;
      return;
    }
    if (key.name === 'enter') return this.matches()[this.index];
    if ((!this.searching || key.shift) && key.name === 'r') {
      void this.scan();
      return;
    }
    if (!this.searching && key.text === '/') {
      this.searching = true;
      return;
    }
    if (key.name === 'up' || key.name === 'down' || key.name === 'pageup' || key.name === 'pagedown') {
      this.searching = false;
      const step = key.name.startsWith('page') ? PAGE : 1;
      const dir = key.name.endsWith('up') ? -1 : 1;
      this.index = Math.max(0, Math.min(this.matches().length - 1, this.index + step * dir));
    } else if (key.name === 'backspace' || key.text) {
      this.query = key.name === 'backspace' ? this.query.slice(0, -1) : (this.query + key.text).slice(0, 80);
      this.searching = true;
      this.index = 0;
    }
  }

  hints(): [string, string][] {
    const keys: [string, string][] = [['↑↓', 'select'], ['Enter', 'load'], ['/', 'search'], ['R', 'rescan'], ['Esc', 'cancel']];
    if (this.formats().length > 2) keys.splice(2, 0, ['Tab', 'format']);
    return keys;
  }

  draw(buf: CellBuffer): void {
    // Keep the hint bar legible while dimming the underlying controls.
    const end = (buf.height - 1) * buf.width;
    buf.fg.fill(T.dim, buf.width, end);
    buf.bg.fill(T.bg, buf.width, end);
    buf.bold.fill(0, buf.width, end);
    const width = Math.min(80, buf.width - 4);
    const inner = width - 4;
    const name = Math.floor(inner * 0.52);
    const vendor = inner - name - 11;
    const column = (text: string, size: number) => text.slice(0, size - 1).padEnd(size);
    const matches = this.matches();
    const selected = matches[this.index];
    const start = Math.max(0, Math.min(this.index - 4, matches.length - PAGE));
    const rows: BoxRow[] = [
      { segs: [['Search  ', T.label, T.bg], [column(this.query + (this.searching ? '▏' : '') || '/ to filter', inner - 8), T.bright, T.chip]] },
      { segs: [] },
      { segs: [[`  ${column('INSTRUMENT', name)}${column('DEVELOPER', vendor)}FORMAT`, T.label, T.bg, true]] },
    ];
    const formats = this.formats();
    if (formats.length > 2) {
      const tabs: BoxRow = { segs: [] };
      let room = inner;
      for (const format of formats) {
        const count = format ? this.catalog.entries.filter((entry) => entry.format === format).length : this.catalog.entries.length;
        const label = ` ${format || 'All'} ${count} `;
        if (label.length + 1 > room) break;
        room -= label.length + 1;
        tabs.segs.push(format === this.format ? [label, T.bg, T.accent, true] : [label, T.text, T.chip], [' ', T.text, T.bg]);
      }
      rows.splice(1, 0, tabs);
    }
    const count = Math.max(3, Math.min(PAGE, this.catalog.entries.length));
    for (let i = start; i < start + count; i++) {
      const item = matches[i];
      if (!item) {
        const message = this.query ? 'No matches.' : 'No compatible instruments found.';
        rows.push({ segs: [[i === 0 && !this.busy ? message : '', T.label, T.bg]] });
        continue;
      }
      const on = i === this.index;
      const bg = on ? T.sel : T.bg;
      rows.push({ bg, segs: [
        [on ? '▸ ' : '  ', T.accent, bg],
        [column(item.name, name), on ? T.bright : T.text, bg, on],
        [column(item.vendor || '—', vendor), T.label, bg],
        [column(item.format, 9), item.format === 'VST3' ? T.accent2 : T.green, bg, true],
      ] });
    }
    const summary = selected ? `${this.index + 1}/${matches.length}  ·  ${selected.id}` : 'R to rescan';
    rows.push({ segs: [] }, { segs: [[(this.busy ? 'Scanning…' : this.notice || summary).slice(0, inner), this.notice ? T.amber : T.label, T.bg]] });
    drawBox(buf, Math.floor((buf.width - width) / 2), Math.floor((buf.height - rows.length - 2) / 2), width, this.title, T.bright, rows, T.accent);
  }
}
