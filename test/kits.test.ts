import { describe, expect, it } from 'vitest';
import { createKitInstrument } from '../src/core/instruments';
import { createEmptySong, NOTE_OFF, type KitInstrument } from '../src/core/song';
import { Engine } from '../src/engine/engine';
import { clearKitCache, renderedKit, storeRenderedKit } from '../src/engine/kits/bank';
import { FADE_FRAMES, KitPlayer, MAX_RINGING } from '../src/engine/kits/player';
import { builtInKits, DRUM_ROLES, drumIndex, drumSettings, findKit, FIRST_DRUM_NOTE, type KitDefinition } from '../src/engine/kits/registry';
import { brightness, channel, peak, ringTime, rms } from './helpers';

const RATE = 44100;
const KIT = findKit('808', 1)!;

describe('built-in kits', () => {
  it('are 808, 909, Lo-fi Dust and Chip, as version 1', () => {
    expect(builtInKits().map((k) => [k.name, k.id, k.version])).toEqual([
      ['808', '808', 1],
      ['909', '909', 1],
      ['Lo-fi Dust', 'lofi', 1],
      ['Chip', 'chip', 1],
    ]);
    expect(findKit('808', 2)).toBeNull();
    expect(findKit('nope', 1)).toBeNull();
  });

  it('each has 12 drum slots; Lo-fi Dust has no cowbell or conga', () => {
    for (const kit of builtInKits()) expect(kit.drums).toHaveLength(12);
    const lofi = findKit('lofi', 1)!;
    expect(lofi.drums.map((d, i) => (d ? null : DRUM_ROLES[i])).filter(Boolean)).toEqual(['cowbell', 'conga']);
  });

  it('render the same every time, finite, peaking at about 0.9, and no longer than 4 s', () => {
    for (const kit of builtInKits()) {
      kit.drums.forEach((drum, i) => {
        if (!drum) return;
        const a = drum.render(RATE);
        const label = `${kit.name} ${DRUM_ROLES[i]}`;
        expect(a.every(Number.isFinite), label).toBe(true);
        expect(peak(a), label).toBeGreaterThan(0.8);
        expect(peak(a), label).toBeLessThanOrEqual(0.9001);
        expect(a.length / RATE, label).toBeLessThan(4);
        const again = drum.render(RATE);
        expect(again.length === a.length && again.every((v, k) => v === a[k]), `${label} renders the same`).toBe(true);
      });
    }
  });

  it('render a whole kit in well under 300 ms', () => {
    for (const kit of builtInKits()) {
      clearKitCache();
      const start = performance.now();
      renderedKit(kit, RATE);
      expect(performance.now() - start, kit.name).toBeLessThan(300);
    }
  });

  it('keep each role’s character in every kit: low kick, bright hats, short closed hat, long cymbal', () => {
    for (const kit of builtInKits()) {
      const d = renderedKit(kit, RATE)!.drums;
      const b = (role: string) => brightness(d[DRUM_ROLES.indexOf(role as never)]!, RATE);
      const t = (role: string) => ringTime(d[DRUM_ROLES.indexOf(role as never)]!, RATE);
      const name = kit.name;
      expect(b('kick'), `${name} kick`).toBeLessThan(500);
      expect(b('snare'), `${name} snare`).toBeGreaterThan(b('kick'));
      expect(b('hat closed'), `${name} closed hat`).toBeGreaterThan(b('snare'));
      expect(b('hat open'), `${name} open hat`).toBeGreaterThan(2000);
      expect(b('tom high'), `${name} toms`).toBeGreaterThan(b('tom low'));
      expect(t('hat open'), `${name} hats`).toBeGreaterThan(t('hat closed') * 2);
      expect(t('cymbal'), `${name} cymbal`).toBeGreaterThan(t('hat closed') * 3);
      expect(t('rim'), `${name} rim`).toBeLessThan(0.1);
    }
  });

  it('caches rendered kits per rate, and takes drums rendered elsewhere', () => {
    clearKitCache();
    const a = renderedKit(KIT, RATE);
    expect(renderedKit(KIT, RATE)).toBe(a);
    expect(renderedKit(KIT, 48000)).not.toBe(a);
    expect(renderedKit({ id: 'nope', version: 1 }, RATE)).toBeNull();
    const drums = new Array(12).fill(new Float32Array([0.5, 0.5]));
    storeRenderedKit({ id: 'chip', version: 1 }, 22050, drums);
    expect(renderedKit({ id: 'chip', version: 1 }, 22050)!.drums).toBe(drums);
  });

  it('maps notes to drums by note name, so C is always the kick', () => {
    expect(drumIndex(FIRST_DRUM_NOTE)).toBe(0);
    expect(drumIndex(FIRST_DRUM_NOTE + 11)).toBe(11);
    expect(drumIndex(60)).toBe(0);
    expect(drumIndex(66)).toBe(6);
  });
});

/** A kit whose drums are constant 0.5 for a known length, to test the player exactly. */
function testKit(lengths: number[]): { kit: KitDefinition; drums: Float32Array[] } {
  const drums = lengths.map((n) => new Float32Array(n).fill(0.5));
  const kit: KitDefinition = { ...KIT, drums: KIT.drums.map((d) => ({ ...d!, volume: 0x40, pan: 0 })) };
  kit.drums[6] = { ...kit.drums[6]!, choke: 1 };
  kit.drums[10] = { ...kit.drums[10]!, choke: 1 };
  return { kit, drums };
}

function play(player: KitPlayer, frames: number, gain = 1, pan = 0): Float32Array {
  const out = new Float32Array(frames * 2);
  player.render(out, 0, frames, gain, pan);
  return out;
}

describe('KitPlayer', () => {
  const inst = (): KitInstrument => createKitInstrument(KIT, 'k');
  const { kit, drums } = testKit(new Array(12).fill(1000));
  const rendered = { drums };

  it('lets hits ring over each other', () => {
    const p = new KitPlayer();
    p.trigger(inst(), kit, rendered, 24, 0x40);
    p.trigger(inst(), kit, rendered, 26, 0x40);
    expect(p.voices).toBe(2);
    const out = channel(play(p, 10), 0);
    expect(out[5]).toBeCloseTo(2 * 0.5 * Math.SQRT1_2, 5);
  });

  it('keeps at most 4 ringing, fading out the oldest', () => {
    const p = new KitPlayer();
    for (let i = 0; i < MAX_RINGING + 1; i++) p.trigger(inst(), kit, rendered, 24 + i, 0x40);
    play(p, FADE_FRAMES + 1);
    expect(p.voices).toBe(MAX_RINGING);
  });

  it('cuts drums in the same choke group: a closed hat silences the open hat', () => {
    const p = new KitPlayer();
    p.trigger(inst(), kit, rendered, 24 + 10, 0x40); // open hat
    p.trigger(inst(), kit, rendered, 24, 0x40); // kick: no choke group
    play(p, 100);
    p.trigger(inst(), kit, rendered, 24 + 6, 0x40); // closed hat
    play(p, FADE_FRAMES + 1);
    expect(p.voices).toBe(2); // kick and closed hat
  });

  it('stops each hit at the end of its sound', () => {
    const p = new KitPlayer();
    p.trigger(inst(), kit, rendered, 24, 0x40);
    play(p, 999);
    expect(p.active).toBe(false);
  });

  it('applies the note volume and the drum’s volume, pitch and pan', () => {
    const tweaked = inst();
    tweaked.tweaks[0] = { pitch: 12, volume: 0x20, pan: 63, choke: null };
    const p = new KitPlayer();
    p.trigger(tweaked, kit, rendered, 24, 0x20);
    const out = play(p, 600);
    expect(Math.abs(out[0]!)).toBeLessThan(0.002); // panned as far right as pan goes
    expect(out[1]).toBeCloseTo(0.5 * 0.5 * 0.5, 2);
    expect(p.active).toBe(false); // an octave up plays twice as fast: 1000 frames in 500
  });

  it('adds the track pan and gain', () => {
    const p = new KitPlayer();
    p.trigger(inst(), kit, rendered, 24, 0x40);
    const out = play(p, 10, 0.5, -64);
    expect(out[0]).toBeCloseTo(0.25, 5);
    expect(out[1]).toBeCloseTo(0, 5);
  });

  it('moves on without output for a muted track, and reports the peak', () => {
    const p = new KitPlayer();
    p.trigger(inst(), kit, rendered, 24, 0x40);
    expect(p.render(null, 0, 999, 1, 0)).toBeCloseTo(0.5, 5);
    expect(p.active).toBe(false);
  });

  it('ignores drums the kit doesn’t have', () => {
    const lofi = findKit('lofi', 1)!;
    const p = new KitPlayer();
    p.trigger(inst(), lofi, renderedKit(lofi, RATE)!, 24 + 7, 0x40);
    expect(p.active).toBe(false);
  });

  it('resolves a drum’s settings from the song’s tweak, or the kit’s own', () => {
    const drum = KIT.drums[6]!;
    expect(drumSettings(drum, null)).toEqual({ pitch: 0, volume: 0x28, pan: 8, choke: 1 });
    const tweak = { pitch: 3, volume: 1, pan: 2, choke: null };
    expect(drumSettings(drum, tweak)).toBe(tweak);
  });
});

describe('kits in the engine', () => {
  function songWithKit(kitId = '808') {
    const song = createEmptySong();
    song.bpm = 120;
    song.instruments[8] = createKitInstrument({ id: kitId, version: 1 }, 'drums');
    return song;
  }
  const render = (song: ReturnType<typeof songWithKit>, seconds: number) => {
    const engine = new Engine(song, { sampleRate: RATE });
    const out = new Float32Array(Math.round(seconds * RATE) * 2);
    engine.render(out, out.length / 2);
    return { out, engine };
  };

  it('plays drums from a pattern, ringing over the next row and ignoring note-offs', () => {
    const song = songWithKit();
    const rows = song.patterns[0]!.rows;
    rows[0]![0] = { note: 24, inst: 8, vol: null, fx: null };
    rows[1]![0] = { note: NOTE_OFF, inst: null, vol: null, fx: null };
    const { out } = render(song, 0.6);
    const left = channel(out, 0);
    expect(rms(left.subarray(RATE * 0.2, RATE * 0.3))).toBeGreaterThan(0.01); // the kick still booms after the note-off
  });

  it('uses the cell volume for the hit', () => {
    const loud = songWithKit();
    loud.patterns[0]!.rows[0]![0] = { note: 26, inst: 8, vol: null, fx: null };
    const quiet = songWithKit();
    quiet.patterns[0]!.rows[0]![0] = { note: 26, inst: 8, vol: 0x10, fx: null };
    const a = peak(render(loud, 0.2).out);
    const b = peak(render(quiet, 0.2).out);
    expect(b / a).toBeCloseTo(0.25, 1);
  });

  it('meters kit tracks, and silences muted ones', () => {
    const song = songWithKit();
    song.patterns[0]!.rows[0]![2] = { note: 24, inst: 8, vol: null, fx: null };
    const { engine } = render(song, 0.1);
    expect(engine.takeLevels()[2]).toBeGreaterThan(0.3);
    song.tracks[2]!.mute = true;
    expect(peak(render(song, 0.1).out)).toBe(0);
  });

  it('is silent for a kit this version doesn’t know', () => {
    const song = songWithKit('future-kit');
    song.patterns[0]!.rows[0]![0] = { note: 24, inst: 8, vol: null, fx: null };
    expect(peak(render(song, 0.1).out)).toBe(0);
  });
});
