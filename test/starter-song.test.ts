import { describe, expect, it } from 'vitest';
import { createStarterSong, STARTER_INSTRUMENTS, STARTER_KIT } from '../src/core/demo';
import { kitInstrumentName } from '../src/core/instruments';
import { PRESETS, presetIndex } from '../src/core/presets';
import { parseSong, serializeSong } from '../src/core/serialize';
import { builtInKits } from '../src/engine/kits/registry';
import { isSynth } from '../src/core/song';

describe('the starter song a new file gets', () => {
  const song = createStarterSong();

  it('fills slots 01 to 0C and leaves the rest empty', () => {
    expect(STARTER_INSTRUMENTS).toHaveLength(12);
    song.instruments.forEach((inst, slot) => (slot >= 1 && slot <= 12 ? expect(inst).not.toBeNull() : expect(inst).toBeNull()));
  });

  it('uses each preset as it is, named after it, so PRESET shows its name', () => {
    STARTER_INSTRUMENTS.forEach((entry, i) => {
      const inst = song.instruments[i + 1]!;
      if (entry === 'kit' || !isSynth(inst)) return;
      const [kind, name] = entry;
      expect(inst.kind).toBe(kind);
      expect(inst.name).toBe(name);
      expect(PRESETS[kind][presetIndex(inst)]?.name).toBe(name);
    });
  });

  it('has the newest 808 kit in slot 04', () => {
    const newest = builtInKits().find((k) => k.id === STARTER_KIT.id)!;
    expect(STARTER_KIT).toEqual({ id: newest.id, version: newest.version, name: newest.name });
    expect(song.instruments[4]).toMatchObject({ kind: 'kit', name: kitInstrumentName(newest), kit: { id: '808', version: newest.version } });
  });

  it('is a valid song that reads back the same', () => {
    expect(parseSong(serializeSong(song))).toEqual(song);
  });

  it('is a new copy each time', () => {
    const other = createStarterSong();
    other.instruments[1]!.name = 'changed';
    expect(createStarterSong().instruments[1]!.name).toBe('square');
  });
});
