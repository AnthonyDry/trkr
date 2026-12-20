import { describe, expect, it } from 'vitest';
import { createInstrument, instrumentProblem, MAX_NAME, SYNTH_KINDS } from '../src/core/instruments';
import { applyPreset, isPresetName, presetIndex, PRESETS } from '../src/core/presets';
import type { SampleInstrument } from '../src/core/song';
import { createVoice } from '../src/engine/voices';
import { allControlsFor } from '../src/tui/screens/instrument-params';

describe('instrument presets', () => {
  it('gives every synth kind a few, with short unique names and a line on each', () => {
    for (const kind of SYNTH_KINDS) {
      const presets = PRESETS[kind];
      expect(presets.length, kind).toBeGreaterThanOrEqual(5);
      expect(new Set(presets.map((p) => p.name)).size, kind).toBe(presets.length);
      for (const p of presets) {
        expect(p.name.length, p.name).toBeLessThanOrEqual(MAX_NAME);
        expect(p.about.length, p.name).toBeGreaterThan(0);
        expect(p.about.length, p.name).toBeLessThanOrEqual(56);
      }
    }
  });

  it('makes valid, playable instruments that keep their kind', () => {
    for (const kind of SYNTH_KINDS) {
      for (const p of PRESETS[kind]) {
        const inst = applyPreset(createInstrument(kind, 'x'), p);
        expect(inst.kind).toBe(kind);
        expect(instrumentProblem(inst, 0), `${kind} ${p.name}`).toBeNull();
        if (kind !== 'sample') expect(createVoice(inst, 44100), `${kind} ${p.name}`).not.toBeNull();
      }
    }
  });

  it('puts every value on a step of its control, so the first nudge does not jump', () => {
    for (const kind of SYNTH_KINDS) {
      for (const p of PRESETS[kind]) {
        const inst = applyPreset(createInstrument(kind, 'x'), p);
        for (const control of allControlsFor(inst)) {
          if (!control.fraction || !control.adjust) continue; // sliders only: switches and lists have no steps between
          // A fine step one way and back must come back to the preset's value.
          const there = control.adjust(inst, 1, true) ?? inst;
          const back = there === inst ? control.adjust(control.adjust(inst, -1, true) ?? inst, 1, true) : control.adjust(there, -1, true);
          expect(control.value(back ?? inst), `${kind} ${p.name} ${control.id}`).toBe(control.value(inst));
          // Each setting the preset has comes back exactly. (The way back may write
          // out a default that was missing, such as TRANSPOSE +00; that is fine.)
          for (const [key, value] of Object.entries(inst)) expect((back as unknown as Record<string, unknown>)[key], `${kind} ${p.name} ${control.id}`).toEqual(value);
        }
      }
    }
  });

  it('replaces every setting, so a preset sounds the same whatever the instrument was', () => {
    const tweaked = { ...createInstrument('pulse', 'lead'), drive: 0x30, filter: 'highpass' as const, cutoff: 0x10, reverb: 0x40, fxOff: ['reverb' as const] };
    const preset = PRESETS.pulse[2]!;
    expect(applyPreset(tweaked, preset)).toEqual({ ...applyPreset(createInstrument('pulse', 'other'), preset), name: 'lead' });
  });

  it('can switch a filter off', () => {
    const withFilter = createInstrument('super', 'x'); // a new super comes with a filter envelope
    const supersaw = applyPreset(withFilter, PRESETS.super.find((p) => p.name === 'supersaw')!);
    expect(withFilter.cutoffEnv).toBeDefined();
    expect('cutoffEnv' in supersaw).toBe(false);
  });

  it('keeps a sample’s sample, root note and loop', () => {
    const inst: SampleInstrument = { ...createInstrument('sample', 'vox'), sample: 2, rootNote: 64, loop: [10, 200] };
    for (const p of PRESETS.sample) expect(applyPreset(inst, p)).toMatchObject({ name: 'vox', sample: 2, rootNote: 64, loop: [10, 200] });
  });

  it('tells which preset an instrument still matches, whatever its name', () => {
    const fm = createInstrument('fm', 'keys');
    expect(presetIndex(fm)).toBe(-1);
    const bell = applyPreset(fm, PRESETS.fm[1]!);
    expect(presetIndex(bell)).toBe(1);
    expect(presetIndex({ ...bell, name: 'my bell' })).toBe(1);
    // Through a save and load too.
    expect(presetIndex(JSON.parse(JSON.stringify(bell)))).toBe(1);
    expect(presetIndex({ ...bell, volume: 0x20 })).toBe(-1);
  });

  it('knows its names', () => {
    expect(isPresetName('supersaw')).toBe(true);
    expect(isPresetName('my bell')).toBe(false);
  });
});
