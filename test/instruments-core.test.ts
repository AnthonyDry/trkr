import { describe, expect, it } from 'vitest';
import { History, loadSample, setInstrument } from '../src/core/commands';
import { createInstrument, firstFreeSlot, instrumentProblem, patternsUsing, SYNTH_KINDS, WAVE_PRESETS } from '../src/core/instruments';
import { parseSong, serializeSong, SongFormatError } from '../src/core/serialize';
import { createEmptySong } from '../src/core/song';
import { createVoice } from '../src/engine/voices';

describe('createInstrument', () => {
  it('makes a valid, playable instrument of every synth kind', () => {
    for (const kind of SYNTH_KINDS) {
      const inst = createInstrument(kind, kind);
      expect(inst.kind).toBe(kind);
      expect(instrumentProblem(inst, 0), kind).toBeNull();
      if (kind !== 'sample') expect(createVoice(inst, 44100), kind).not.toBeNull();
    }
  });

  it('keeps the name, envelope and shared settings when the kind changes', () => {
    const pulse = { ...createInstrument('pulse', 'lead'), volume: 0x20, transpose: -12, env: { attack: 0.1, decay: 0.2, sustain: 0.3, release: 0.4 } };
    const fm = createInstrument('fm', pulse.name, pulse);
    expect(fm).toMatchObject({ kind: 'fm', name: 'lead', volume: 0x20, transpose: -12, env: pulse.env });
    expect(fm.kind === 'fm' && fm.env).not.toBe(pulse.env); // a copy
  });

  it('has wave presets of 32 steps from 0 to 15', () => {
    for (const p of WAVE_PRESETS) {
      expect(p.table).toHaveLength(32);
      expect(Math.min(...p.table)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...p.table)).toBeLessThanOrEqual(15);
    }
  });
});

describe('slots and usage', () => {
  it('finds the first free slot from a starting point, wrapping around', () => {
    const song = createEmptySong();
    song.instruments[0] = createInstrument('pulse', 'a');
    song.instruments[1] = createInstrument('pulse', 'b');
    expect(firstFreeSlot(song)).toBe(2);
    expect(firstFreeSlot(song, 255)).toBe(255);
    song.instruments[255] = createInstrument('pulse', 'c');
    expect(firstFreeSlot(song, 255)).toBe(2);
    song.instruments.fill(createInstrument('pulse', 'x'));
    expect(firstFreeSlot(song)).toBeNull();
  });

  it('counts the patterns that play an instrument', () => {
    const song = createEmptySong();
    song.patterns.push(structuredClone(song.patterns[0]!), structuredClone(song.patterns[0]!));
    song.patterns[0]!.rows[3]![1]!.inst = 5;
    song.patterns[0]!.rows[9]![2]!.inst = 5;
    song.patterns[2]!.rows[0]![0]!.inst = 5;
    expect(patternsUsing(song, 5)).toBe(2);
    expect(patternsUsing(song, 6)).toBe(0);
  });
});

describe('instruments in song files', () => {
  it('round-trips every kind, with samples', () => {
    const song = createEmptySong();
    SYNTH_KINDS.forEach((kind, i) => (song.instruments[i + 1] = { ...createInstrument(kind, kind), vibrato: 3, detune: -7 }));
    song.samples.push({ name: 'click', rate: 22050, data: Float32Array.from([0, 0.5, -0.5]) });
    song.instruments[5] = { ...createInstrument('sample', 'click'), sample: 0, loop: [0, 3] };
    const back = parseSong(serializeSong(song));
    expect(back.instruments.slice(0, 6)).toEqual(song.instruments.slice(0, 6));
    expect(back.samples[0]!.rate).toBe(22050);
  });

  it('rejects broken instruments with a message saying where', () => {
    const bad = (inst: unknown) => {
      const song = createEmptySong();
      const raw = JSON.parse(serializeSong(song));
      raw.instruments[3] = inst;
      return () => parseSong(JSON.stringify(raw));
    };
    expect(bad({ kind: 'banjo', name: 'x' })).toThrow(SongFormatError);
    expect(bad({ kind: 'banjo', name: 'x' })).toThrow(/instruments\[3\]: kind must be one of/);
    expect(bad({ ...createInstrument('wave', 'w'), table: [1, 2] })).toThrow(/table must be 32/);
    expect(bad({ ...createInstrument('pulse', 'p'), volume: 99 })).toThrow(/volume must be/);
    expect(bad({ ...createInstrument('pulse', 'p'), env: { attack: -1, decay: 0, sustain: 0, release: 0 } })).toThrow(/env attack/);
    expect(bad({ ...createInstrument('sample', 's'), sample: 4 })).toThrow(/sample must be/);
    expect(bad({ ...createInstrument('noise', 'n'), short: 'yes' })).toThrow(/short must be/);
    expect(bad({ ...createInstrument('fm', 'f'), modEnv: null })).toThrow(/modEnv/);
    expect(bad({ ...createInstrument('sample', 's'), sample: -1, loop: [5, 2] })).toThrow(/loop must be/);
  });
});

describe('instrument commands', () => {
  it('sets an instrument and undoes it', () => {
    const song = createEmptySong();
    const history = new History();
    history.execute(song, setInstrument(song, 4, createInstrument('noise', 'hat')));
    expect(song.instruments[4]?.kind).toBe('noise');
    history.undo(song);
    expect(song.instruments[4]).toBeNull();
  });

  it('merges a run of adjustments with the same key into one undo step', () => {
    const song = createEmptySong();
    song.instruments[1] = createInstrument('pulse', 'p');
    const history = new History();
    const step = (v: number, key = '1:volume') => history.execute(song, setInstrument(song, 1, { ...song.instruments[1]!, volume: v } as never, key));
    step(0x30);
    step(0x20);
    step(0x10);
    history.undo(song);
    expect(song.instruments[1]).not.toHaveProperty('volume');
    history.redo(song);
    expect(song.instruments[1]).toMatchObject({ volume: 0x10 });

    // A different key, or a seal, starts a new step.
    step(0x08, '1:transpose');
    history.seal();
    step(0x04, '1:transpose');
    history.undo(song);
    expect(song.instruments[1]).toMatchObject({ volume: 0x08 });
  });

  it('loads a sample: adds it and points the instrument at it; undo points back but keeps the sample', () => {
    const song = createEmptySong();
    song.instruments[2] = createInstrument('sample', 'sample');
    const history = new History();
    const sample = { name: 'kick', rate: 44100, data: new Float32Array(10) };
    const edits = history.execute(song, loadSample(song, 2, sample, song.instruments[2]!));
    expect(edits.map((e) => e.kind)).toEqual(['addSample', 'setInstrument']);
    expect(song.samples).toHaveLength(1);
    expect(song.instruments[2]).toMatchObject({ sample: 0 });
    history.undo(song);
    expect(song.instruments[2]).toMatchObject({ sample: -1 });
    expect(song.samples).toHaveLength(1);
    history.redo(song);
    expect(song.samples).toHaveLength(1); // not added twice
    expect(song.instruments[2]).toMatchObject({ sample: 0 });
  });
});
