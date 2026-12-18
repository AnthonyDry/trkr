// The Config screen: four boxes of settings (Audio, Display, Keyboard, Files
// & Export), saved to the config file as they change. Layout and colours
// follow the Config mockup.

import { AUTOSAVE_MINUTES, BACKENDS, COLOUR_MODES, EXPORT_RATES, LAYOUTS, THEMES, type Config } from '../../config';
import { LAYOUT_NAMES, pianoKeyLabel, setKeyLayout } from '../keymap';
import { boxColours, drawBox, type BoxRow } from '../box';
import type { Key } from '../input';
import { Painter, type Segment } from '../painter';
import type { CellBuffer } from '../screen';
import { applyTheme, instrumentColour, theme as T } from '../theme';

/** What the Config screen needs from the app. */
export interface ConfigHost {
  readonly config: Config;
  readonly configPath: string;
  readonly configSaved: boolean | null;
  /** The audio output in use, or null without audio. */
  readonly audioOutput: string | null;
  readonly kitty: boolean;
  readonly trueColour: boolean;
  readonly devices: string[] | null;
  readonly rowsPerBeat: number;
  follow: boolean;
  editStep: number;
  /** Changes the config and saves it. */
  changeConfig(change: (config: Config) => void): void;
  applyAudio(): Promise<void>;
  testTone(): void;
  loadDevices(): void;
  ask(label: string, text: string, submit: (text: string) => void): void;
  showMessage(text: string, error?: boolean): void;
}

export const SAMPLE_RATES = [44100, 48000, 88200, 96000];
const BUFFER_MIN = 128;
const BUFFER_MAX = 16384;
const EXPORT_FORMATS = EXPORT_RATES.flatMap((rate) => [16, 24].map((bits) => ({ rate, bits: bits as 16 | 24 })));
const THEME_NAMES = ['Night', 'Dusk', 'Paper', '256'];
const BACKEND_NAMES: Record<string, string> = { webaudio: 'node-web-audio-api', sox: 'sox', aplay: 'aplay', none: 'no sound card' };

interface Setting {
  id: string;
  label: string;
  value(): Segment[];
  /** ←→; omitted for settings that only show something. */
  change?(dir: 1 | -1): void;
  enter?(): void;
  /** Said when ←→ can't change a setting. */
  fixed?: string;
}

export class ConfigScreen {
  focus = 'output';
  private readonly boxes: { title: string; settings: Setting[] }[];

  constructor(private readonly host: ConfigHost) {
    const h = host;
    const audio = (change: (c: Config) => void) => {
      h.changeConfig(change);
      h.showMessage('Enter switches to the new audio settings');
    };
    const on: Segment = ['[x]', T.accent, T.bg, true];
    const off: Segment = ['[ ]', T.dim, T.bg, true];
    const toggle = (value: boolean, text: string): Segment[] => [value ? on : off, [` ${text}`, T.text, T.bg]];
    const picker = (text: string): Segment[] => [['‹ ', T.accent, T.bg, true], [text, T.bright, T.bg], [' ›', T.accent, T.bg, true]];
    const dot = (ok: boolean | null): Segment => ['●', ok === null ? T.dim : ok ? T.green : T.red, T.bg];

    this.boxes = [
      {
        title: 'AUDIO',
        settings: [
          {
            id: 'output',
            label: 'Output',
            value: () => picker(h.config.audio.device ?? 'system default'),
            change: (dir) => {
              const choices = [null, ...(h.devices ?? [])];
              const at = choices.indexOf(h.config.audio.device);
              audio((c) => (c.audio.device = choices[(at + dir + choices.length) % choices.length] ?? null));
            },
            enter: () => void h.applyAudio(),
          },
          {
            id: 'rate',
            label: 'Sample rate',
            value: () => [[`${h.config.audio.sampleRate.toLocaleString('en').replace(/,/g, ' ')} Hz`, T.text, T.bg]],
            change: (dir) => audio((c) => (c.audio.sampleRate = step(SAMPLE_RATES, c.audio.sampleRate, dir))),
            enter: () => void h.applyAudio(),
          },
          {
            id: 'buffer',
            label: 'Buffer',
            value: () => {
              const { bufferFrames, sampleRate } = h.config.audio;
              return [[`${bufferFrames} frames`, T.text, T.bg], [` · ${((bufferFrames / sampleRate) * 1000).toFixed(1)} ms`, T.label, T.bg]];
            },
            change: (dir) => audio((c) => (c.audio.bufferFrames = Math.max(BUFFER_MIN, Math.min(BUFFER_MAX, dir > 0 ? c.audio.bufferFrames * 2 : c.audio.bufferFrames / 2)))),
            enter: () => void h.applyAudio(),
          },
          {
            id: 'backend',
            label: 'Backend',
            value: () => {
              const chosen = h.config.audio.backend;
              const running = h.audioOutput?.split(' ')[0];
              const name = chosen === 'auto' ? (running ? (BACKEND_NAMES[running] ?? running) : 'auto') : (BACKEND_NAMES[chosen] ?? chosen);
              return [[`${name} `, T.text, T.bg], dot(h.audioOutput !== null)];
            },
            change: (dir) => audio((c) => (c.audio.backend = step(BACKENDS, c.audio.backend, dir))),
            enter: () => void h.applyAudio(),
          },
          {
            id: 'tone',
            label: 'Test tone',
            value: () => [[' Enter ', T.bright, T.chip, true], [' plays A-4', T.label, T.bg]],
            enter: () => h.testTone(),
            fixed: 'Press Enter to hear the test tone',
          },
        ],
      },
      {
        title: 'DISPLAY',
        settings: [
          {
            id: 'theme',
            label: 'Theme',
            value: () =>
              THEMES.flatMap((name, i): Segment[] => [
                ...(i ? [[' ', T.text, T.bg] as Segment] : []),
                name === h.config.display.theme ? [` ${THEME_NAMES[i]} `, T.bg, T.accent, true] : [` ${THEME_NAMES[i]} `, T.label, T.chip],
              ]),
            change: (dir) =>
              h.changeConfig((c) => {
                c.display.theme = step(THEMES, c.display.theme, dir);
                applyTheme(c.display.theme);
              }),
          },
          {
            id: 'palette',
            label: 'Palette',
            value: () => [T.accent, T.accent2, ...[1, 2, 3, 4].map(instrumentColour), T.green, T.red, T.amber].flatMap((c): Segment[] => [['██', c, T.bg], [' ', T.text, T.bg]]),
            fixed: 'The palette comes with the theme',
          },
          {
            id: 'colours',
            label: 'Colours',
            value: () => {
              const setting = h.config.display.colours;
              if (setting !== 'auto') return [...picker(setting === 'truecolor' ? 'truecolor' : '256 colours'), [' not auto', T.label, T.bg]];
              return [[h.trueColour ? 'truecolor (24-bit) ' : '256 colours ', T.text, T.bg], h.trueColour ? dot(true) : ['●', T.amber, T.bg]];
            },
            change: (dir) => h.changeConfig((c) => (c.display.colours = step(COLOUR_MODES, c.display.colours, dir))),
          },
          {
            id: 'follow',
            label: 'Follow',
            value: () => toggle(h.follow, 'follow playhead'),
            change: () => this.toggleFollow(),
            enter: () => this.toggleFollow(),
          },
          {
            id: 'highlight',
            label: 'Highlight',
            value: () => [[`every ${h.rowsPerBeat} / ${h.rowsPerBeat * 4} rows`, T.text, T.bg]],
            fixed: 'Highlighting follows the rows per beat: press B on the Song screen',
          },
        ],
      },
      {
        title: 'KEYBOARD',
        settings: [
          {
            id: 'layout',
            label: 'Layout',
            value: () => picker(LAYOUT_NAMES[h.config.keyboard.layout]),
            change: (dir) =>
              h.changeConfig((c) => {
                c.keyboard.layout = step(LAYOUTS, c.keyboard.layout, dir);
                setKeyLayout(c.keyboard.layout);
              }),
          },
          {
            id: 'notes',
            label: 'Note keys',
            value: () => [[`FT2 · ${pianoKeyLabel(0)}–${pianoKeyLabel(11)} and ${pianoKeyLabel(12)}–${pianoKeyLabel(28)}`, T.text, T.bg]],
            fixed: 'Note keys follow the layout',
          },
          {
            id: 'preview',
            label: 'Preview',
            value: () => toggle(h.config.keyboard.preview, 'play notes while typing'),
            change: () => h.changeConfig((c) => (c.keyboard.preview = !c.keyboard.preview)),
            enter: () => h.changeConfig((c) => (c.keyboard.preview = !c.keyboard.preview)),
          },
          {
            id: 'release',
            label: 'Key release',
            value: () => (h.kitty ? [['kitty protocol ', T.text, T.bg], dot(true)] : [['not supported ', T.text, T.bg], dot(null)]),
            fixed: 'Key release support comes from the terminal',
          },
          {
            id: 'step',
            label: 'Edit step',
            value: () => [[String(h.editStep), T.text, T.bg]],
            change: (dir) => {
              h.editStep = Math.max(0, Math.min(16, h.editStep + dir));
              h.changeConfig((c) => (c.keyboard.editStep = h.editStep));
            },
          },
        ],
      },
      {
        title: 'FILES & EXPORT',
        settings: [
          {
            id: 'songs',
            label: 'Songs',
            value: () => [[h.config.files.songs, T.text, T.bg]],
            enter: () =>
              h.ask('Songs folder', h.config.files.songs, (text) => {
                if (text.trim()) h.changeConfig((c) => (c.files.songs = text.trim()));
              }),
            fixed: 'Press Enter to change the folder',
          },
          {
            id: 'export',
            label: 'Export',
            value: () => {
              const { exportRate, exportBits } = h.config.files;
              return [[`WAV · ${exportRate / 1000} kHz · ${exportBits}-bit`, T.text, T.bg]];
            },
            change: (dir) =>
              h.changeConfig((c) => {
                const at = EXPORT_FORMATS.findIndex((f) => f.rate === c.files.exportRate && f.bits === c.files.exportBits);
                const next = EXPORT_FORMATS[(at + dir + EXPORT_FORMATS.length) % EXPORT_FORMATS.length]!;
                c.files.exportRate = next.rate;
                c.files.exportBits = next.bits;
              }),
          },
          {
            id: 'stems',
            label: 'Stems',
            value: () => toggle(h.config.files.stems, 'one file per track'),
            change: () => h.changeConfig((c) => (c.files.stems = !c.files.stems)),
            enter: () => h.changeConfig((c) => (c.files.stems = !c.files.stems)),
          },
          {
            id: 'autosave',
            label: 'Autosave',
            value: () => [[h.config.files.autosaveMinutes ? `every ${h.config.files.autosaveMinutes} min` : 'off', T.text, T.bg]],
            change: (dir) => h.changeConfig((c) => (c.files.autosaveMinutes = step(AUTOSAVE_MINUTES, c.files.autosaveMinutes, dir))),
          },
          { id: 'kits', label: 'Custom kits', value: () => [['coming later', T.dim, T.bg]], fixed: 'Custom kits come in a later version' },
        ],
      },
    ];
  }

  private get settings(): Setting[] {
    return this.boxes.flatMap((b) => b.settings);
  }

  private toggleFollow(): void {
    this.host.follow = !this.host.follow;
    this.host.changeConfig((c) => (c.display.follow = this.host.follow));
  }

  handleKey(key: Key): boolean {
    if (key.ctrl || key.alt) return false;
    const all = this.settings;
    const at = Math.max(0, all.findIndex((s) => s.id === this.focus));
    const setting = all[at]!;
    switch (key.name) {
      case 'tab': {
        // Box to box: the first setting of the next (or previous) box.
        const box = this.boxes.findIndex((b) => b.settings.includes(setting));
        const next = this.boxes[(box + (key.shift ? this.boxes.length - 1 : 1)) % this.boxes.length]!;
        this.focus = next.settings[0]!.id;
        return true;
      }
      case 'up':
      case 'down':
        this.focus = all[Math.max(0, Math.min(all.length - 1, at + (key.name === 'down' ? 1 : -1)))]!.id;
        return true;
      case 'left':
      case 'right':
        if (setting.change) setting.change(key.name === 'right' ? 1 : -1);
        else if (setting.fixed) this.host.showMessage(setting.fixed);
        return true;
      case 'enter':
        if (setting.enter) setting.enter();
        else if (setting.fixed) this.host.showMessage(setting.fixed);
        return true;
    }
    return false;
  }

  hints(): [string, string][] {
    return [['Tab', 'box'], ['↑↓', 'setting'], ['←→', 'change'], ['Enter', 'apply'], ['Esc', 'back']];
  }

  statusChip(): Segment | null {
    if (this.host.configSaved === null) return null;
    return this.host.configSaved ? [' saved ', T.label, T.chip] : [' not saved ', T.bg, T.red, true];
  }

  draw(buf: CellBuffer, top: number): void {
    this.host.loadDevices();
    const h = this.host;
    const info = new Painter(buf, top, T.text, T.bg);
    info.put(' CONFIG ', T.label).put(h.configPath.replace(/^\/(Users|home)\/[^/]+/, '~'), T.text);
    info.right([h.audioOutput ? [' ● AUDIO OK ', T.bg, T.green, true] : [' ● NO AUDIO ', T.bg, T.red, true]]);

    const left = 45;
    const right = Math.max(40, buf.width - left - 1);
    this.boxes.forEach((box, i) => {
      const x = i % 2 === 0 ? 0 : left + 1;
      const y = top + 2 + Math.floor(i / 2) * (box.settings.length + 3);
      const colours = boxColours(box.settings.some((s) => s.id === this.focus));
      drawBox(buf, x, y, i % 2 === 0 ? left : right, box.title, colours.title, this.rows(box.settings), colours.border);
    });
  }

  private rows(settings: Setting[]): BoxRow[] {
    return settings.map((s) => {
      const on = s.id === this.focus;
      return { segs: [[on ? '▸' : ' ', T.accent, T.bg, true], [s.label.padEnd(13), on ? T.bright : T.label, T.bg, on], ...s.value()] };
    });
  }
}

/** The next value in `options` from `now`, stopping at the ends. */
function step<V>(options: readonly V[], now: V, dir: 1 | -1): V {
  const at = options.indexOf(now);
  return options[Math.max(0, Math.min(options.length - 1, (at < 0 ? 0 : at) + dir))]!;
}
