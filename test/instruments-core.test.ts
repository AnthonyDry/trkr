import { describe, expect, it } from 'vitest';
import { History, loadSample, setInstrument } from '../src/core/commands';
import { findKit } from '../src/engine/kits/registry';
import { createInstrument, createKitInstrument, firstFreeSlot, instrumentProblem, isKitInstrumentName, kitInstrumentName, MAX_NAME, patternsUsing, SYNTH_KINDS, WAVE_PRESETS } from '../src/core/instruments';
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

  it('makes a super bass with a low-pass filter that opens on each note', () => {
    expect(createInstrument('super', 'bass')).toMatchObject({
      kind: 'super',
      shape: 0x20,
      unison: 3,
      spread: 0x10,
      sub: 0x20,
      filter: 'lowpass',
      cutoff: 0x14,
      filterEnv: 0x18,
      cutoffEnv: { attack: 0, decay: 0.25, sustain: 0.1, release: 0.15 },
    });
  });

  it('keeps a filter set on the old kind when changing to super', () => {
    const pulse = { ...createInstrument('pulse', 'p'), filter: 'highpass' as const, cutoff: 0x08 };
    const sup = createInstrument('super', 'p', pulse);
    expect(sup).toMatchObject({ filter: 'highpass', cutoff: 0x08 });
    // None of the bass filter's settings mix into the old filter.
    expect(sup.resonance).toBeUndefined();
    expect(sup.cutoffEnv).toBeUndefined();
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
    song.instruments[SYNTH_KINDS.indexOf('sample') + 1] = { ...createInstrument('sample', 'click'), sample: 0, loop: [0, 3] };
    const back = parseSong(serializeSong(song));
    expect(back.instruments.slice(0, SYNTH_KINDS.length + 1)).toEqual(song.instruments.slice(0, SYNTH_KINDS.length + 1));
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
    expect(bad({ ...createInstrument('super', 'a'), unison: 0 })).toThrow(/unison must be a whole number from 1 to 7/);
    expect(bad({ ...createInstrument('super', 'a'), unison: 8 })).toThrow(/unison must be/);
    expect(bad({ ...createInstrument('super', 'a'), shape: 0x41 })).toThrow(/shape must be/);
    expect(bad({ ...createInstrument('super', 'a'), spread: 1.5 })).toThrow(/spread must be/);
    expect(bad({ ...createInstrument('super', 'a'), sub: -1 })).toThrow(/sub must be/);
    expect(bad({ ...createInstrument('sample', 's'), sample: -1, loop: [5, 2] })).toThrow(/loop must be/);
  });

  it('makes a kit instrument that refers to the kit by id and version only', () => {
    const inst = createKitInstrument(findKit('909', 1)!, '909 kit');
    expect(inst).toEqual({ kind: 'kit', name: '909 kit', kit: { id: '909', version: 1 }, tweaks: new Array(12).fill(null) });
    expect(instrumentProblem(inst, 0)).toBeNull();
  });

  it('names a kit instrument "<kit> kit", or the kit alone when that is longer than MAX_NAME', () => {
    const kits = [{ name: '808' }, { name: 'Lo-fi Dust' }];
    expect(kitInstrumentName(kits[0]!)).toBe('808 kit');
    expect(kitInstrumentName(kits[1]!)).toBe('Lo-fi Dust');
    expect(kitInstrumentName({ name: 'A very long kit' })).toHaveLength(MAX_NAME);
    // Older versions named it "Lo-fi Dust kit"; that still counts as a default name.
    for (const name of ['808 kit', 'Lo-fi Dust', 'Lo-fi Dust kit']) expect(isKitInstrumentName(name, kits), name).toBe(true);
    for (const name of ['808', 'drums', 'Lo-fi']) expect(isKitInstrumentName(name, kits), name).toBe(false);
  });

  it('round-trips kit instruments with their tweaks', () => {
    const song = createEmptySong();
    const kit = createKitInstrument({ id: '808', version: 1 }, '808 kit');
    kit.tweaks[2] = { pitch: 2, volume: 0x38, pan: 0, choke: null };
    kit.tweaks[6] = { pitch: -24, volume: 0, pan: -64, choke: 4 };
    song.instruments[8] = kit;
    expect(parseSong(serializeSong(song)).instruments[8]).toEqual(kit);
  });

  it('rejects broken kit tweaks, saying which drum', () => {
    const bad = (tweaks: unknown) => {
      const raw = JSON.parse(serializeSong(createEmptySong()));
      raw.instruments[8] = { ...createKitInstrument({ id: '808', version: 1 }, 'k'), tweaks };
      return () => parseSong(JSON.stringify(raw));
    };
    const with2 = (t: unknown) => Object.assign(new Array(12).fill(null), { 2: t });
    expect(bad([])).toThrow(/tweaks must have 12 entries/);
    expect(bad(with2('loud'))).toThrow(/tweaks\[2\] must be an object/);
    expect(bad(with2({ pitch: 25, volume: 0, pan: 0, choke: null }))).toThrow(/tweaks\[2\] pitch/);
    expect(bad(with2({ pitch: 0, volume: 65, pan: 0, choke: null }))).toThrow(/volume/);
    expect(bad(with2({ pitch: 0, volume: 0, pan: 64, choke: null }))).toThrow(/pan/);
    expect(bad(with2({ pitch: 0, volume: 0, pan: 0, choke: 5 }))).toThrow(/choke/);
    expect(bad(with2({ pitch: 0, volume: 0, pan: 0, choke: 1 }))).not.toThrow();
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
