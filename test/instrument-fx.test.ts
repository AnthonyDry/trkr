import { describe, expect, it } from 'vitest';
import { createStarterSong } from '../src/core/demo';
import { createInstrument, createKitInstrument, instrumentProblem, WAVE_PRESETS } from '../src/core/instruments';
import { parseSong, serializeSong } from '../src/core/serialize';
import type { Instrument } from '../src/core/song';
import { createVoice } from '../src/engine/voices';
import { crushBits, cutoffHz, decimateHold, driveGain, resonanceQ } from '../src/engine/voices/fx';
import { harness, screenText, type } from './app-harness';
import { peak, rms } from './helpers';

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
      'drive', 'crush', 'decimate', 'chorus', 'delay', 'delayRows', 'feedback', 'reverb',
    ]);
    const text = screenText(app).join('\n');
    expect(text).toContain('╭─ FILTER ─');
    expect(text).toMatch(/TYPE {6}off {15}CUTOFF {5}30/);
    expect(text).toMatch(/RESONANCE {2}10 [━─]+ {2}FILT ENV {3}00/);
    expect(text).toContain('╭─ EFFECTS ─');
    expect(text).toMatch(/DRIVE {6}00 ─+ {2}BITCRUSH {3}00/);
    expect(text).toMatch(/DECIMATE {3}00 ─+ {2}CHORUS {5}00/);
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
    expect('filter' in inst(app)).toBe(false);
    type(app, LEFT);
    expect(inst(app).filter).toBe('bandpass');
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
    expect(text).toContain('╭─ EDIT · 01 drums');
  });
});
