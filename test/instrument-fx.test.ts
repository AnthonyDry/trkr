import { describe, expect, it } from 'vitest';
import { createStarterSong } from '../src/core/demo';
import { audibleSettings, createInstrument, createKitInstrument, FX_START, fxOn, instrumentProblem, toggleFx, WAVE_PRESETS, type SynthInstrument } from '../src/core/instruments';
import { parseSong, serializeSong } from '../src/core/serialize';
import type { Instrument } from '../src/core/song';
import { newFrame } from '../src/tui/app';
import { theme } from '../src/tui/theme';
import { hasTails } from '../src/engine/sends';
import { createVoice } from '../src/engine/voices';
import { crushBits, cutoffHz, decimateHold, driveGain, resonanceQ, toneHz } from '../src/engine/voices/fx';
import { harness, KEYS, screenText, type } from './app-harness';
import { firstDifference, peak, rms } from './helpers';

const RATE = 44100;
const RIGHT = '\x1b[C';
const LEFT = '\x1b[D';
const DOWN = '\x1b[B';

function render(inst: Instrument, note: number, seconds: number): Float32Array {
  const voice = createVoice(inst, RATE)!;
  const out = new Float32Array(Math.round(seconds * RATE));
  voice.noteOn(note);
  voice.render(out, 0, out.length);
  return out;
}

/** How much of a signal is high frequencies: the size of its sample-to-sample changes against its own size. */
function edge(data: Float32Array, from = 0, to = data.length): number {
  const part = data.subarray(from, to);
  const diff = part.map((v, i) => (i === 0 ? 0 : v - part[i - 1]!));
  return rms(diff) / rms(part);
}

const lead = (extra: Partial<Instrument> = {}) =>
  ({ ...createInstrument('pulse', 'lead'), env: { attack: 0, decay: 0, sustain: 1, release: 0.1 }, ...extra }) as Instrument;
const sine = (extra: Partial<Instrument> = {}) =>
  ({ ...createInstrument('wave', 'sine'), table: [...WAVE_PRESETS[0]!.table], env: { attack: 0, decay: 0, sustain: 1, release: 0.1 }, ...extra }) as Instrument;

describe('effect settings in the engine’s units', () => {
  it('maps the on-screen values to frequencies, gains and steps', () => {
    expect(cutoffHz(0)).toBeCloseTo(20);
    expect(cutoffHz(0x40)).toBeCloseTo(20000);
    expect(cutoffHz(0x20)).toBeCloseTo(632.5, 0);
    expect(resonanceQ(0)).toBeCloseTo(Math.SQRT1_2);
    expect(resonanceQ(0x40)).toBeCloseTo(22.6, 0);
    expect([driveGain(0), driveGain(0x40)]).toEqual([1, 32]);
    expect([crushBits(1), crushBits(15)]).toEqual([15, 1]);
    expect([decimateHold(3), decimateHold(15)]).toEqual([2, 32]);
  });
});

describe('instrument effects', () => {
  it('leave the sound alone when off', () => {
    const plain = render(lead(), 60, 0.1);
    expect(render(lead({ drive: 0, crush: 0, decimate: 0, cutoff: 0x08, resonance: 0x40 }), 60, 0.1)).toEqual(plain);
  });

  it('low-pass takes the edges off, high-pass takes the body out of a low note', () => {
    const plain = render(lead(), 60, 0.2);
    expect(edge(render(lead({ filter: 'lowpass', cutoff: 0x18 }), 60, 0.2))).toBeLessThan(edge(plain) / 4);
    const low = render(lead(), 36, 0.2);
    expect(rms(render(lead({ filter: 'highpass', cutoff: 0x38 }), 36, 0.2))).toBeLessThan(rms(low) / 3);
    const band = render(lead({ filter: 'bandpass', cutoff: 0x20 }), 48, 0.2);
    expect(rms(band)).toBeGreaterThan(0);
    expect(rms(band)).toBeLessThan(rms(render(lead(), 48, 0.2)));
  });

  it('makes a peak at the cutoff with resonance', () => {
    const flat = render(lead({ filter: 'lowpass', cutoff: 0x20, resonance: 0 }), 36, 0.2);
    const peaky = render(lead({ filter: 'lowpass', cutoff: 0x20, resonance: 0x40 }), 36, 0.2);
    expect(peak(peaky)).toBeGreaterThan(peak(flat) * 1.5);
  });

  it('moves the cutoff with the volume envelope: bright at the start of a plucked note, dark later', () => {
    const pluck = lead({ env: { attack: 0, decay: 0.3, sustain: 0.05, release: 0.1 }, filter: 'lowpass', cutoff: 0x10, filterEnv: 0x40 });
    const out = render(pluck, 48, 0.5);
    const ms = (t: number) => Math.round((t / 1000) * RATE);
    expect(edge(out, ms(2), ms(30))).toBeGreaterThan(edge(out, ms(400), ms(480)) * 3);
    // A negative amount closes it instead.
    const swell = render({ ...pluck, cutoff: 0x38, filterEnv: -0x40 } as Instrument, 48, 0.5);
    expect(edge(swell, ms(2), ms(30))).toBeLessThan(edge(swell, ms(400), ms(480)));
  });

  it('drive adds harmonics to a sine without going past full scale', () => {
    const clean = render(sine(), 48, 0.2);
    const driven = render(sine({ drive: 0x40 }), 48, 0.2);
    expect(edge(driven)).toBeGreaterThan(edge(clean) * 1.5);
    expect(peak(driven)).toBeLessThanOrEqual(1.0001);
  });

  it('crush mix blends the clean sound back in, all crushed by default', () => {
    const crushed = render(sine({ crush: 15 }), 48, 0.1);
    expect(render(sine({ crush: 15, crushMix: 0x40 }), 48, 0.1)).toEqual(crushed);
    const clean = render(sine(), 48, 0.1);
    expect(firstDifference(render(sine({ crush: 15, decimate: 8, crushMix: 0 }), 48, 0.1), clean)).toBe(-1);
    const half = render(sine({ crush: 15, crushMix: 0x20 }), 48, 0.1);
    expect(half[100]).toBeCloseTo((clean[100]! + crushed[100]!) / 2, 5);
  });

  it('drive tone darkens the clipped sound, and leaves it alone when open or with no drive', () => {
    expect([toneHz(0), Math.round(toneHz(0x40))]).toEqual([400, 20000]);
    const driven = render(sine({ drive: 0x40 }), 48, 0.2);
    expect(render(sine({ drive: 0x40, driveTone: 0x40 }), 48, 0.2)).toEqual(driven);
    expect(edge(render(sine({ drive: 0x40, driveTone: 0 }), 48, 0.2))).toBeLessThan(edge(driven) / 2);
    expect(render(sine({ driveTone: 0 }), 48, 0.2)).toEqual(render(sine(), 48, 0.2));
  });

  it('bitcrush at F leaves three levels, and decimate at F holds each sample for 32', () => {
    const crushed = render(sine({ crush: 15 }), 48, 0.1);
    expect(new Set(crushed).size).toBeLessThanOrEqual(3);
    const held = render(sine({ decimate: 15 }), 60, 0.1);
    let changes = 0;
    for (let i = 1; i < held.length; i++) if (held[i] !== held[i - 1]) changes++;
    expect(changes).toBeLessThanOrEqual(Math.ceil(held.length / 32));
    expect(changes).toBeGreaterThan(held.length / 40);
  });
});

describe('effects in the song', () => {
  it('are checked when a song is read', () => {
    const ok = { ...lead(), drive: 0x20, filter: 'bandpass', cutoff: 0x40, resonance: 0, filterEnv: -0x40, crush: 15, decimate: 0 };
    expect(instrumentProblem(ok, 0)).toBeNull();
    expect(instrumentProblem({ ...ok, filter: 'notch' }, 0)).toMatch(/filter must be one of lowpass, highpass, bandpass/);
    expect(instrumentProblem({ ...ok, cutoff: 0x41 }, 0)).toMatch(/cutoff/);
    expect(instrumentProblem({ ...ok, filterEnv: -0x41 }, 0)).toMatch(/filterEnv/);
    expect(instrumentProblem({ ...ok, crush: 16 }, 0)).toMatch(/crush/);
    expect(instrumentProblem({ ...ok, driveTone: 0x41 }, 0)).toMatch(/driveTone/);
    expect(instrumentProblem({ ...ok, crushMix: -1 }, 0)).toMatch(/crushMix/);
    expect(instrumentProblem({ ...ok, decimate: 1.5 }, 0)).toMatch(/decimate/);
  });

  it('are saved and read back, and stay when the instrument changes kind', () => {
    const song = createStarterSong();
    song.instruments[1] = lead({ drive: 8, filter: 'lowpass', cutoff: 0x18, resonance: 0x20, filterEnv: 0x10, crush: 4, decimate: 2 });
    expect(parseSong(serializeSong(song)).instruments[1]).toEqual(song.instruments[1]);
    expect(createInstrument('fm', 'lead', song.instruments[1])).toMatchObject({ drive: 8, filter: 'lowpass', cutoff: 0x18, resonance: 0x20, filterEnv: 0x10, crush: 4, decimate: 2 });
  });
});

describe('the FILTER and EFFECTS rows on the Instruments screen', () => {
  const editing = () => {
    const h = harness();
    h.app.screen = 1;
    h.app.instruments.area = 'edit';
    return h;
  };
  const inst = (app: ReturnType<typeof harness>['app']) => app.song.instruments[app.pattern.instrument] as Instrument & Record<string, unknown>;

  it('come after the sliders, before the envelope, in the order ↓ walks them', () => {
    const { app } = editing();
    const fields = app.instruments.fields();
    expect(fields.slice(fields.indexOf('detune') + 1, fields.indexOf('env.attack'))).toEqual([
      'filter', 'cutoff', 'resonance', 'filterEnv',
      'fxtab', 'drive', 'driveTone',
    ]);
    const text = screenText(app).join('\n');
    expect(text).toContain('╭─ FILTER ─');
    expect(text).toMatch(/TYPE {6}off {15}CUTOFF {5}30/);
    expect(text).toMatch(/RESONANCE {2}10 [━─]+ {2}FILT ENV {3}00/);
    expect(text).toContain('╭─ EFFECTS ─');
    expect(text).toMatch(/▸ DRIVE {3}CRUSH {3}CHORUS {3}DELAY {3}REVERB/);
    expect(text).toMatch(/DRIVE {6}00 ─+ {2}TONE {7}40 ━+/);
    expect(text).toContain('Soft clipping before the filter');
  });

  it('turns the filter on and steps through its types with ←→', () => {
    const { app, player } = editing();
    app.instruments.focus = 'filter';
    type(app, RIGHT);
    expect(inst(app).filter).toBe('lowpass');
    expect(screenText(app).join('\n')).toContain('TYPE      low-pass');
    expect(player.edits.at(-1)).toMatchObject({ kind: 'setInstrument', slot: 1, instrument: { filter: 'lowpass' } });
    type(app, RIGHT + RIGHT);
    expect(inst(app).filter).toBe('bandpass');
    type(app, RIGHT);
    expect(inst(app).filter).toBe('ladder');
    expect(screenText(app).join('\n')).toContain('TYPE      ladder 24dB');
    type(app, RIGHT);
    expect('filter' in inst(app)).toBe(false);
    type(app, LEFT);
    expect(inst(app).filter).toBe('ladder');
  });

  it('steps sliders by 4, or 1 with Shift, as one undo step per setting', () => {
    const { app } = editing();
    app.instruments.focus = 'cutoff';
    type(app, LEFT + LEFT + '\x1b[1;2D');
    expect(inst(app).cutoff).toBe(0x30 - 9);
    type(app, '\x1a');
    expect(inst(app).cutoff).toBeUndefined();
    app.instruments.focus = 'filterEnv';
    type(app, LEFT);
    expect(inst(app).filterEnv).toBe(-4);
    expect(screenText(app).join('\n')).toContain('FILT ENV  -04');
    app.instruments.focus = 'crush';
    type(app, RIGHT.repeat(20));
    expect(inst(app).crush).toBe(15);
  });

  it('are reached with ↓ from the sliders', () => {
    const { app } = editing();
    app.instruments.focus = 'detune';
    type(app, DOWN);
    expect(app.instruments.focus).toBe('filter');
  });

  it('are not there for a kit', () => {
    const { app } = editing();
    app.song.instruments[1] = createKitInstrument({ id: '808', version: 1 }, 'drums');
    expect(app.instruments.fields()).not.toContain('drive');
    const text = screenText(app).join('\n');
    for (const box of ['SOUND', 'FILTER', 'EFFECTS', 'ENVELOPE']) expect(text).not.toContain(`╭─ ${box}`);
    expect(text).toContain('╭─ INSTRUMENT · 01');
    expect(text).toContain('╭─ KIT');
  });
});

describe('switching effects on and off', () => {
  const pl = (extra: Partial<SynthInstrument> = {}) => lead(extra as Partial<Instrument>) as SynthInstrument;
  it('lights an effect only when it is up and not switched off', () => {
    expect(fxOn(pl(), 'drive')).toBe(false);
    expect(fxOn(pl({ drive: 4 }), 'drive')).toBe(true);
    expect(fxOn(pl({ drive: 4, fxOff: ['drive'] }), 'drive')).toBe(false);
    // Crush is bitcrush and decimate: either one lights it.
    expect(fxOn(pl({ decimate: 2 }), 'crush')).toBe(true);
  });

  it('switches off keeping the settings, and back on as it was', () => {
    const on = pl({ delay: 0x20, delayRows: 4, feedback: 0x30 });
    const off = toggleFx(on, 'delay');
    expect(off).toMatchObject({ delay: 0x20, delayRows: 4, feedback: 0x30, fxOff: ['delay'] });
    expect(toggleFx(off, 'delay')).toEqual(on);
  });

  it('switches on at a starting amount when the amount is zero', () => {
    expect(toggleFx(pl(), 'reverb')).toMatchObject(FX_START.reverb);
    expect(toggleFx(pl({ fxOff: ['crush', 'chorus'] }), 'crush')).toMatchObject({ ...FX_START.crush, fxOff: ['chorus'] });
  });

  it('hides switched-off amounts from the engine, without copying when none are off', () => {
    const plain = pl({ crush: 4 });
    expect(audibleSettings(plain)).toBe(plain);
    const off = audibleSettings(pl({ crush: 4, decimate: 3, drive: 2, fxOff: ['crush'] }));
    expect([off.crush, off.decimate, off.drive]).toEqual([undefined, undefined, 2]);
  });

  it('a switched-off effect sounds as if it were not there', () => {
    const plain = render(sine(), 48, 0.1);
    expect(render(sine({ drive: 0x40, crush: 9, fxOff: ['drive', 'crush'] }), 48, 0.1)).toEqual(plain);
    expect(render(sine({ drive: 0x40, fxOff: ['crush'] }), 48, 0.1)).not.toEqual(plain);
  });

  it('a switched-off tail needs no bus', () => {
    expect(hasTails(pl({ delay: 0x20 }))).toBe(true);
    expect(hasTails(pl({ delay: 0x20, fxOff: ['delay'] }))).toBe(false);
    expect(hasTails(pl({ delay: 0x20, reverb: 4, fxOff: ['delay'] }))).toBe(true);
  });

  it('is checked, saved, read back, and kept when the kind changes', () => {
    expect(instrumentProblem(pl({ fxOff: ['drive', 'reverb'] }), 0)).toBeNull();
    expect(instrumentProblem({ ...pl(), fxOff: ['flanger'] }, 0)).toMatch(/fxOff/);
    expect(instrumentProblem({ ...pl(), fxOff: ['drive', 'drive'] }, 0)).toMatch(/fxOff/);
    expect(instrumentProblem({ ...pl(), fxOff: 'drive' }, 0)).toMatch(/fxOff/);
    const song = createStarterSong();
    song.instruments[1] = pl({ chorus: 8, fxOff: ['chorus'] });
    expect(parseSong(serializeSong(song)).instruments[1]).toEqual(song.instruments[1]);
    expect(createInstrument('fm', 'lead', song.instruments[1])).toMatchObject({ chorus: 8, fxOff: ['chorus'] });
  });
});

describe('the EFFECTS tabs on the Instruments screen', () => {
  const onTabs = () => {
    const h = harness();
    h.app.screen = 1;
    h.app.instruments.area = 'edit';
    h.app.instruments.focus = 'fxtab';
    return h;
  };
  const inst = (app: ReturnType<typeof harness>['app']) => app.song.instruments[app.pattern.instrument] as Instrument & Record<string, unknown>;

  it('←→ picks the effect, whose controls ↓ then walks', () => {
    const { app } = onTabs();
    type(app, RIGHT.repeat(3));
    expect(app.instruments.fxTab).toBe('delay');
    const text = screenText(app).join('\n');
    expect(text).toMatch(/CHORUS ▸ DELAY/);
    expect(text).toMatch(/DELAY {6}00 ─+ {2}DLY ROWS {3}03/);
    expect(screenText(app).at(-1)).toMatch(/←→ +effect +Enter +on\/off/);
    type(app, DOWN.repeat(5));
    expect(app.instruments.focus).toBe('env.attack');
    type(app, KEYS.up);
    expect(app.instruments.focus).toBe('pingPong');
    type(app, KEYS.up.repeat(4));
    expect(app.instruments.focus).toBe('fxtab');
    type(app, LEFT.repeat(4));
    expect(app.instruments.fxTab).toBe('reverb'); // wraps round
    expect(inst(app).reverb).toBeUndefined(); // picking a tab changes nothing
  });

  it('Enter switches an effect on, lighting its chip, then off keeping its amount; undo takes it back', () => {
    const { app, player } = onTabs();
    const chipBg = () => {
      const f = newFrame(92, 34);
      app.draw(f);
      const y = f.lines().findIndex((line) => line.includes('▸ DRIVE'));
      return f.get(f.lines()[y]!.indexOf('▸ DRIVE') + 3, y).bg;
    };
    expect(chipBg()).toBe(theme.chip);
    type(app, KEYS.enter);
    expect(inst(app).drive).toBe(FX_START.drive.drive);
    expect(chipBg()).not.toBe(theme.chip);
    expect(player.edits.at(-1)).toMatchObject({ kind: 'setInstrument', slot: 1, instrument: { drive: FX_START.drive.drive } });
    type(app, KEYS.enter);
    expect(inst(app)).toMatchObject({ drive: FX_START.drive.drive, fxOff: ['drive'] });
    expect(chipBg()).toBe(theme.chip);
    expect(screenText(app).join('\n')).toContain('OFF Soft clipping');
    type(app, KEYS.undo);
    expect(inst(app).fxOff).toBeUndefined();
  });
});
