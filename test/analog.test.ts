// The analog instrument (three oscillators, noise, glide, oscillator 3 as an
// LFO), the ladder filter and the filter's own envelope: core, engine and
// the Instruments screen.

import { describe, expect, it } from 'vitest';
import { createStarterSong } from '../src/core/demo';
import { createInstrument, instrumentProblem } from '../src/core/instruments';
import { parseSong, serializeSong } from '../src/core/serialize';
import { createEmptyPattern, type AnalogInstrument, type Instrument } from '../src/core/song';
import { Engine } from '../src/engine/engine';
import { AnalogVoice, lfoHz, naiveWave } from '../src/engine/voices/analog';
import { createVoice } from '../src/engine/voices';
import { LadderFilter, ladderFeedback } from '../src/engine/voices/fx';
import { glideSeconds } from '../src/engine/voices/synth';
import { newFrame } from '../src/tui/app';
import { NIGHT } from '../src/tui/theme';
import { harness, screenText, type } from './app-harness';
import { peak, rms, songWithSquare } from './helpers';

const RATE = 44100;
const HOLD = { attack: 0, decay: 0, sustain: 1, release: 0 };
const RIGHT = '\x1b[C';
const LEFT = '\x1b[D';
const TAB = '\t';

/** An analog instrument with no filter and a held envelope; `osc` replaces the oscillators' settings one by one. */
function plain(extra: Partial<AnalogInstrument> = {}, osc: Partial<AnalogInstrument['osc'][number]>[] = []): AnalogInstrument {
  const base = createInstrument('analog', 'a');
  delete base.filter;
  const merged = base.osc.map((o, i) => ({ ...o, level: 0, ...osc[i] })) as AnalogInstrument['osc'];
  return { ...base, env: HOLD, osc: merged, ...extra };
}

function render(inst: Instrument, note: number, seconds = 1, from?: number): Float32Array {
  const voice = createVoice(inst, RATE)!;
  const out = new Float32Array(Math.round(seconds * RATE));
  voice.noteOn(note, from);
  voice.render(out, 0, out.length);
  return out;
}

function risingCrossings(s: Float32Array, from = 0, to = s.length): number {
  let n = 0;
  for (let i = from + 1; i < to; i++) if (s[i - 1]! < 0 && s[i]! >= 0) n++;
  return n;
}

/** Size of the sample-to-sample changes against the signal's size: higher is brighter. */
function edge(data: Float32Array, from = 0, to = data.length): number {
  const part = data.subarray(from, to);
  const diff = part.map((v, i) => (i === 0 ? 0 : v - part[i - 1]!));
  return rms(diff) / rms(part);
}

describe('analog instruments in the song', () => {
  it('start with two detuned saws, a silent square an octave down, and the ladder filter on its own envelope', () => {
    const inst = createInstrument('analog', 'bass');
    expect(inst.osc).toEqual([
      { wave: 'saw', pitch: 0, fine: 0, level: 0x40 },
      { wave: 'saw', pitch: 0, fine: 7, level: 0x30 },
      { wave: 'square', pitch: -12, fine: -5, level: 0 },
    ]);
    expect(inst).toMatchObject({ noise: 0, glide: 0, lfo: false, filter: 'ladder', filterEnv: 0x18 });
    expect(inst.cutoffEnv).toBeDefined();
    expect(instrumentProblem(inst, 0)).toBeNull();
  });

  it('keep the filter of the instrument they were switched from, and give theirs on when switched away', () => {
    const lead = { ...createInstrument('pulse', 'lead'), filter: 'highpass' as const, cutoff: 0x10, volume: 0x20 };
    expect(createInstrument('analog', 'lead', lead)).toMatchObject({ filter: 'highpass', cutoff: 0x10, volume: 0x20 });
    expect(createInstrument('analog', 'lead', lead).cutoffEnv).toBeUndefined();
    // A pulse with no filter gets the analog one.
    expect(createInstrument('analog', 'lead', createInstrument('pulse', 'p'))).toMatchObject({ filter: 'ladder' });
    const back = createInstrument('pulse', 'p', createInstrument('analog', 'a'));
    expect(back).toMatchObject({ kind: 'pulse', filter: 'ladder' });
    expect(back.cutoffEnv).toEqual(createInstrument('analog', 'a').cutoffEnv);
  });

  it('are checked when a song is read', () => {
    const ok = createInstrument('analog', 'a');
    const bad = (change: Record<string, unknown>) => instrumentProblem({ ...ok, ...change }, 0);
    expect(bad({ osc: ok.osc.slice(0, 2) })).toMatch(/osc must have 3/);
    expect(bad({ osc: [ok.osc[0], { ...ok.osc[1], wave: 'sine' }, ok.osc[2]] })).toMatch(/osc\[1\] wave/);
    expect(bad({ osc: [{ ...ok.osc[0], pitch: 25 }, ok.osc[1], ok.osc[2]] })).toMatch(/osc\[0\] pitch/);
    expect(bad({ osc: [ok.osc[0], ok.osc[1], { ...ok.osc[2], fine: 0.5 }] })).toMatch(/osc\[2\] fine/);
    expect(bad({ osc: [ok.osc[0], ok.osc[1], { ...ok.osc[2], level: 0x41 }] })).toMatch(/osc\[2\] level/);
    expect(bad({ lfo: 1 })).toMatch(/lfo must be true or false/);
    expect(bad({ noise: -1 })).toMatch(/noise/);
    expect(bad({ glide: undefined })).toMatch(/glide/);
    expect(bad({ lfoRate: 0x41 })).toMatch(/lfoRate/);
    expect(bad({ cutoffEnv: { attack: 0, decay: 0, sustain: 2, release: 0 } })).toMatch(/cutoffEnv sustain/);
    expect(bad({ filter: 'ladder' })).toBeNull();
  });

  it('save and open again unchanged, and a filter envelope on any synth too', () => {
    const song = createStarterSong();
    song.instruments[0x20] = { ...createInstrument('analog', 'bass'), glide: 0x10, lfo: true, lfoPitch: 3, noise: 4 };
    song.instruments[0x21] = { ...createInstrument('pulse', 'pluck'), filter: 'ladder', filterEnv: 0x20, cutoffEnv: { attack: 0, decay: 0.1, sustain: 0, release: 0.1 } };
    const back = parseSong(serializeSong(song));
    expect(back.instruments[0x20]).toEqual(song.instruments[0x20]);
    expect(back.instruments[0x21]).toEqual(song.instruments[0x21]);
  });

  it('leave older songs as they were: no filter envelope means the volume envelope moves the cutoff', () => {
    const song = createStarterSong();
    const back = parseSong(serializeSong(song));
    for (const inst of back.instruments) if (inst && inst.kind !== 'kit') expect(inst.cutoffEnv).toBeUndefined();
  });
});

describe('the analog voice', () => {
  it('plays each oscillator at its own pitch: semitones and cents from the note', () => {
    // A-4 is 440 Hz: a triangle crosses zero once a cycle.
    expect(risingCrossings(render(plain({}, [{ wave: 'triangle', level: 0x40 }]), 69))).toBeCloseTo(440, -1);
    expect(risingCrossings(render(plain({}, [{ level: 0 }, { wave: 'triangle', pitch: 12, level: 0x40 }]), 69))).toBeCloseTo(880, -1);
    expect(risingCrossings(render(plain({}, [{ level: 0 }, { level: 0 }, { wave: 'triangle', pitch: -12, level: 0x40 }]), 69))).toBeCloseTo(220, -1);
    // +50 cents is a quarter tone up: about 453 Hz.
    const fine = risingCrossings(render(plain({}, [{ wave: 'triangle', fine: 50, level: 0x40 }]), 69));
    expect(fine).toBeGreaterThan(450);
    expect(fine).toBeLessThan(456);
  });

  it('mixes the oscillators by level, and is silent with every level at 0', () => {
    expect(peak(render(plain(), 60, 0.2))).toBe(0);
    const one = rms(render(plain({}, [{ level: 0x40 }]), 60, 0.5));
    const half = rms(render(plain({}, [{ level: 0x20 }]), 60, 0.5));
    expect(half / one).toBeCloseTo(0.5, 2);
    // Two saws a fifth apart are louder than one.
    expect(rms(render(plain({}, [{ level: 0x40 }, { pitch: 7, level: 0x40 }]), 60, 0.5))).toBeGreaterThan(one * 1.3);
  });

  it('has every wave shape, centred on zero', () => {
    for (const wave of ['triangle', 'shark', 'saw', 'ramp', 'square', 'wide', 'narrow'] as const) {
      const out = render(plain({}, [{ wave, level: 0x40 }]), 57, 1);
      const mean = out.reduce((a, b) => a + b, 0) / out.length;
      expect(Math.abs(mean), wave).toBeLessThan(0.01);
      expect(rms(out), wave).toBeGreaterThan(0.05);
    }
    expect([naiveWave('triangle', 0.25), naiveWave('saw', 0.75), naiveWave('ramp', 0.75), naiveWave('wide', 0.3)]).toEqual([0, 0.5, -0.5, -1]);
  });

  it('mixes in noise that is the same on every render', () => {
    const noisy = plain({ noise: 0x40 });
    const out = render(noisy, 60, 0.2);
    expect(rms(out)).toBeGreaterThan(0.1);
    expect(edge(out)).toBeGreaterThan(1); // white noise: big changes from sample to sample
    expect(render(noisy, 60, 0.2)).toEqual(out);
  });

  it('glides from the note before when glide is set, and jumps without it', () => {
    const slide = plain({ glide: 0x20 }, [{ wave: 'triangle', level: 0x40 }]);
    expect(glideSeconds(0x20)).toBeCloseTo(0.25);
    // A-3 (220 Hz) to A-4 (440 Hz): the first 50 ms are still well below 440 Hz.
    const out = render(slide, 69, 1, 57);
    const early = risingCrossings(out, 0, RATE * 0.05) / 0.05;
    const late = risingCrossings(out, RATE * 0.5, RATE) / 0.5;
    expect(early).toBeLessThan(330);
    expect(late).toBeCloseTo(440, -1);
    // No glide setting, no slide; and no note before, no slide.
    const jump = render(plain({}, [{ wave: 'triangle', level: 0x40 }]), 69, 0.05, 57);
    expect(risingCrossings(jump) / 0.05).toBeCloseTo(440, -1);
    expect(risingCrossings(render(slide, 69, 0.05)) / 0.05).toBeCloseTo(440, -1);
  });

  describe('oscillator 3 as an LFO', () => {
    it('leaves the mix', () => {
      const three = plain({}, [{ level: 0 }, { level: 0 }, { level: 0x40 }]);
      expect(rms(render(three, 60, 0.2))).toBeGreaterThan(0.1);
      expect(peak(render({ ...three, lfo: true }, 60, 0.2))).toBe(0);
    });

    it('bends the pitch at its rate, in its shape', () => {
      expect(lfoHz(0)).toBeCloseTo(0.1);
      expect(lfoHz(0x40)).toBeCloseTo(20);
      // A square LFO at 1 Hz, a full octave each way: high for half a second, then low.
      const rate = Math.round((Math.log(1 / 0.1) / Math.log(200)) * 0x40);
      const inst = plain({ lfo: true, lfoRate: rate, lfoPitch: 0x40 }, [{ wave: 'triangle', level: 0x40 }, { level: 0 }, { wave: 'square' }]);
      const out = render(inst, 57, 1);
      const high = risingCrossings(out, RATE * 0.1, RATE * 0.4) / 0.3;
      const low = risingCrossings(out, RATE * 0.6, RATE * 0.9) / 0.3;
      expect(high).toBeCloseTo(440, -1);
      expect(low).toBeCloseTo(110, -1);
      // At depth 0 it leaves the pitch alone.
      const still = render({ ...inst, lfoPitch: 0 }, 57, 1);
      expect(risingCrossings(still, RATE * 0.6, RATE * 0.9) / 0.3).toBeCloseTo(220, -1);
    });

    it('moves the cutoff', () => {
      const rate = Math.round((Math.log(1 / 0.1) / Math.log(200)) * 0x40);
      const inst = plain({ filter: 'ladder', cutoff: 0x20, resonance: 0, lfo: true, lfoRate: rate, lfoCutoff: 0x40 }, [{ level: 0x40 }, { level: 0 }, { wave: 'square' }]);
      const out = render(inst, 48, 1);
      // A square LFO at 1 Hz opens the filter for the first half and closes it for the second.
      expect(edge(out, RATE * 0.1, RATE * 0.3)).toBeGreaterThan(edge(out, RATE * 0.6, RATE * 0.8) * 3);
      const still = render({ ...inst, lfoCutoff: 0 }, 48, 1);
      expect(edge(still, RATE * 0.1, RATE * 0.3)).toBeCloseTo(edge(still, RATE * 0.6, RATE * 0.8), 1);
    });
  });

  it('plays in a song, gliding from note to note on one track', () => {
    const song = songWithSquare();
    song.instruments[2] = plain({ glide: 0x30 }, [{ wave: 'triangle', level: 0x40 }]);
    song.bpm = 125;
    const pattern = createEmptyPattern(8);
    pattern.rows[0]![0] = { note: 57, inst: 2, vol: null, fx: null };
    pattern.rows[4]![0] = { note: 69, inst: null, vol: null, fx: null };
    song.patterns = [pattern];
    song.order = [0];
    const engine = new Engine(song, { sampleRate: RATE, limit: false });
    const out = new Float32Array(RATE * 2);
    engine.render(out, RATE);
    const left = out.filter((_, i) => i % 2 === 0);
    // Row 4 starts at 0.48 s (125 BPM, 4 rows a beat). Right after it the pitch is still on its way up.
    const start = Math.round(0.48 * RATE);
    const after = risingCrossings(left, start, start + RATE * 0.05) / 0.05;
    expect(after).toBeGreaterThan(230);
    expect(after).toBeLessThan(400);
  });

  it('is what createVoice makes for an analog instrument', () => {
    expect(createVoice(createInstrument('analog', 'a'), RATE)).toBeInstanceOf(AnalogVoice);
  });
});

describe('the ladder filter', () => {
  function impulse(resonance: number): Float32Array {
    const filter = new LadderFilter(ladderFeedback(resonance), RATE);
    filter.tune(1000);
    return Float32Array.from({ length: RATE }, (_, i) => filter.process(i === 0 ? 0.5 : 0));
  }

  function gain(resonance: number, hz: number): number {
    const filter = new LadderFilter(ladderFeedback(resonance), RATE);
    filter.tune(1000);
    const out = Float32Array.from({ length: RATE / 2 }, (_, i) => filter.process(0.1 * Math.sin((2 * Math.PI * hz * i) / RATE)));
    return peak(out, RATE / 4) / 0.1;
  }

  it('is a 4-pole low-pass: -12 dB at the cutoff, and steep above it', () => {
    expect(gain(0, 100)).toBeGreaterThan(0.95);
    expect(gain(0, 1000)).toBeCloseTo(0.25, 1);
    expect(gain(0, 4000)).toBeLessThan(0.01);
  });

  it('peaks at the cutoff as the resonance rises, and rings on its own at 40', () => {
    expect(gain(0x30, 1000)).toBeGreaterThan(1.5);
    expect(peak(impulse(0x20), RATE / 2)).toBeLessThan(1e-6);
    // At full resonance an impulse starts a tone that keeps going.
    const ring = impulse(0x40);
    expect(peak(ring, RATE / 2)).toBeGreaterThan(0.05);
    expect(risingCrossings(ring, RATE / 2) * 2).toBeCloseTo(1000, -2);
  });

  it('stays finite with a loud input, full resonance and a fast-moving cutoff', () => {
    const inst = plain({ filter: 'ladder', resonance: 0x40, drive: 0x40, lfo: true, lfoRate: 0x40, lfoCutoff: 0x40 }, [{ level: 0x40 }, { level: 0x40 }, { wave: 'square' }]);
    const out = render({ ...inst, noise: 0x40 }, 36, 1);
    expect(out.every(Number.isFinite)).toBe(true);
    expect(peak(out)).toBeLessThan(2);
  });
});

describe('the filter envelope', () => {
  const pluck = (extra: Partial<Instrument> = {}) =>
    ({ ...createInstrument('pulse', 'p'), env: HOLD, filter: 'ladder', cutoff: 0x10, resonance: 0, filterEnv: 0x30, ...extra }) as Instrument;

  it('moves the cutoff on its own while the volume holds', () => {
    const own = render(pluck({ cutoffEnv: { attack: 0, decay: 0.2, sustain: 0, release: 0 } }), 48, 1);
    expect(edge(own, 0, RATE * 0.05)).toBeGreaterThan(edge(own, RATE * 0.5, RATE) * 2);
    // Without one, the held volume envelope keeps the cutoff open.
    const follows = render(pluck(), 48, 1);
    expect(edge(follows, 0, RATE * 0.05)).toBeCloseTo(edge(follows, RATE * 0.5, RATE), 1);
  });

  it('restarts on each note and releases with the note off', () => {
    const voice = createVoice(pluck({ cutoffEnv: { attack: 0, decay: 0, sustain: 1, release: 0.05 } }), RATE)!;
    const out = new Float32Array(RATE);
    voice.noteOn(48);
    voice.render(out, 0, RATE / 2);
    voice.noteOff();
    // The volume envelope has no release, so the note ends at once: the filter's release doesn't keep it going.
    voice.render(out, RATE / 2, RATE / 2);
    expect(voice.active).toBe(false);
  });

  it('does nothing with no filter, or no filter envelope amount', () => {
    const env = { attack: 0, decay: 0.1, sustain: 0, release: 0 };
    const pulse = { ...createInstrument('pulse', 'p'), env: HOLD };
    expect(render({ ...pulse, cutoffEnv: env }, 60, 0.2)).toEqual(render(pulse, 60, 0.2));
    expect(render(pluck({ filterEnv: 0, cutoffEnv: env }), 60, 0.2)).toEqual(render(pluck({ filterEnv: 0 }), 60, 0.2));
  });
});

describe('the Instruments screen', () => {
  function editing(extra: Partial<AnalogInstrument> = {}) {
    const h = harness();
    h.app.song.instruments[1] = { ...createInstrument('analog', 'bass'), ...extra };
    h.app.pattern.instrument = 1;
    h.app.screen = 1;
    h.app.instruments.area = 'edit';
    return h;
  }
  const inst = (h: ReturnType<typeof editing>) => h.app.song.instruments[1] as AnalogInstrument;
  const text = (h: ReturnType<typeof editing>, height = 34) => screenText(h.app, 92, height).join('\n');

  it('lists analog as a type, and makes one with ←→ on TYPE', () => {
    const h = harness();
    h.app.screen = 1;
    h.app.pattern.instrument = 9;
    h.app.instruments.area = 'edit';
    type(h.app, LEFT + LEFT); // wraps to kit, then analog
    expect(h.app.song.instruments[9]).toMatchObject({ kind: 'analog', name: 'analog', filter: 'ladder' });
    expect(text(h)).toContain('TYPE  pulse  wave  noise  fm  sample  super  analog  kit');
  });

  it('has an OSCILLATORS box between SOUND and FILTER, which Tab steps to', () => {
    const h = editing();
    expect(h.app.instruments.sections().map(([name]) => name)).toEqual(['inst', 'sound', 'osc', 'filter', 'fx', 'env']);
    type(h.app, TAB + TAB);
    expect(h.app.instruments.focus).toBe('osc1.wave');
    expect(h.app.instruments.hints()[0]).toEqual(['Tab', 'filter']);
    const screen = text(h);
    expect(screen).toContain('OSCILLATORS');
    expect(screen).toContain('OSC 1  saw       PITCH +00  FINE    00  LEVEL   40');
    expect(screen).toContain('OSC 3  square    PITCH -12  FINE   -05  LEVEL   00');
    expect(screen).toContain('LFO    off       RATE   20  PITCH   00  CUTOFF  00');
    expect(screen).toContain('GLIDE      00');
    expect(screen).toContain('NOISE      00');
  });

  it('changes each oscillator setting with ←→, sending one merged edit per setting', () => {
    const h = editing();
    h.app.instruments.focus = 'osc2.wave';
    type(h.app, RIGHT);
    expect(inst(h).osc[1].wave).toBe('ramp');
    h.app.instruments.focus = 'osc2.pitch';
    type(h.app, RIGHT + '\x1b[1;2C'); // +12, then +1 with Shift
    expect(inst(h).osc[1].pitch).toBe(13);
    h.app.instruments.focus = 'osc3.level';
    type(h.app, RIGHT + RIGHT);
    expect(inst(h).osc[2].level).toBe(8);
    expect(inst(h).osc[0]).toEqual(createInstrument('analog', 'x').osc[0]); // the others are untouched
    expect(text(h)).toContain('OSC 2  ramp      PITCH +13');
    expect(h.player.edits.at(-1)).toMatchObject({ kind: 'setInstrument', slot: 1, instrument: { osc: inst(h).osc } });
    type(h.app, '\x1a'); // one undo per setting
    expect(inst(h).osc[2].level).toBe(0);
    expect(inst(h).osc[1].pitch).toBe(13);
  });

  it('turns oscillator 3 into the LFO, and dims what then does nothing', () => {
    const h = editing();
    h.app.instruments.focus = 'lfo';
    type(h.app, RIGHT);
    expect(inst(h).lfo).toBe(true);
    expect(text(h)).toContain('LFO    osc 3     RATE   20');
    h.app.instruments.focus = 'lfoPitch';
    type(h.app, RIGHT);
    expect(inst(h).lfoPitch).toBe(4);
    // Oscillator 3's level is idle while it is the LFO, so it is dimmed; the LFO's rate no longer is.
    const colourAt = (row: string, label: string) => {
      const buf = newFrame(92, 34);
      h.app.draw(buf);
      const lines = screenText(h.app);
      const y = lines.findIndex((line) => line.includes(row));
      const line = lines[y]!;
      let x = line.indexOf(label, line.indexOf(row)) + label.length;
      while (line[x] === ' ') x++;
      return buf.get(x, y).fg;
    };
    expect(colourAt('OSC 3', 'LEVEL')).toBe(NIGHT.dim);
    expect(colourAt('LFO ', 'RATE')).toBe(NIGHT.bright);
    h.app.instruments.focus = 'lfo';
    type(h.app, RIGHT);
    expect(colourAt('OSC 3', 'LEVEL')).toBe(NIGHT.bright);
    expect(colourAt('LFO ', 'RATE')).toBe(NIGHT.dim);
  });

  it('edits the filter envelope in the ENVELOPE box, starting from a copy of the volume envelope', () => {
    const h = harness();
    h.app.screen = 1;
    h.app.pattern.instrument = 1; // the starter song's pulse lead
    h.app.instruments.area = 'edit';
    const before = h.app.song.instruments[1] as Exclude<Instrument, { kind: 'kit' }>;
    expect(before.cutoffEnv).toBeUndefined();
    expect(h.app.instruments.fields()).toContain('flt.decay');
    h.app.instruments.focus = 'flt.decay';
    expect(text(h)).toContain('ENVELOPE · FILTER');
    type(h.app, LEFT);
    const after = h.app.song.instruments[1] as Exclude<Instrument, { kind: 'kit' }>;
    expect(after.env).toEqual(before.env);
    expect(after.cutoffEnv).toMatchObject({ attack: before.env.attack, sustain: before.env.sustain, release: before.env.release });
    expect(after.cutoffEnv!.decay).toBeLessThan(before.env.decay);
    expect(text(h)).toMatch(/VOL {2}A \w\w D \w\w S \w\w R \w\w {3}FILT A/);
  });

  it('fits every box at 92 by 34, and grows the graph on a taller terminal', () => {
    const h = editing();
    const small = screenText(h.app, 92, 34);
    expect(small.some((l) => l.includes('ENVELOPE'))).toBe(true);
    expect(small.at(-3)).toMatch(/╰─+╯ ╰─+╯/);
    const tall = screenText(h.app, 92, 44);
    const graph = (lines: string[]) => lines.filter((l) => /[▁▂▃▄▅▆▇█]/.test(l)).length;
    expect(graph(tall)).toBeGreaterThan(graph(small));
  });
});
