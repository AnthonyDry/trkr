import { describe, expect, it } from 'vitest';
import { createDemoSong } from '../src/core/demo';
import { decodePcm16, encodePcm16, floatToInt16, parseSong, serializeSong, SongFormatError } from '../src/core/serialize';
import { createEmptySong } from '../src/core/song';

function withChange(change: (raw: Record<string, unknown>) => void): string {
  const raw = JSON.parse(serializeSong(createEmptySong())) as Record<string, unknown>;
  change(raw);
  return JSON.stringify(raw);
}

describe('serializeSong and parseSong', () => {
  it('round-trips the demo song', () => {
    const song = createDemoSong();
    expect(parseSong(serializeSong(song))).toEqual(song);
  });

  it('embeds samples as base64 16-bit PCM', () => {
    const song = createEmptySong();
    song.samples = [{ name: 'click', rate: 22050, data: new Float32Array([0, 0.5, -0.5, 1, -1]) }];
    const text = serializeSong(song);
    expect(JSON.parse(text).samples[0].data).toBeTypeOf('string');
    const data = parseSong(text).samples[0]!.data;
    expect(data).toBeInstanceOf(Float32Array);
    [0, 0.5, -0.5, 1, -1].forEach((v, i) => expect(data[i]).toBeCloseTo(v, 4));
  });

  it('pads a short instrument list to 256 slots', () => {
    const song = parseSong(withChange((raw) => (raw.instruments = [null, null])));
    expect(song.instruments).toHaveLength(256);
  });

  it.each([
    ['bad JSON', '{', /valid JSON/],
    ['a newer version', withChange((r) => (r.version = 2)), /version/],
    ['bpm out of range', withChange((r) => (r.bpm = 400)), /bpm/],
    ['a fractional bpm', withChange((r) => (r.bpm = 120.5)), /bpm/],
    ['3 tracks', withChange((r) => (r.tracks = (r.tracks as unknown[]).slice(1))), /tracks/],
    ['an order entry with no pattern', withChange((r) => (r.order = [0, 1])), /order\[1\]/],
    ['a loop past the order list', withChange((r) => (r.loop = [0, 1])), /loop\[1\]/],
    ['a backwards loop', withChange((r) => { r.order = [0, 0]; r.loop = [1, 0]; }), /loop\[1\]/],
    ['a row count that does not match the length', withChange((r) => ((r.patterns as { length: number }[])[0]!.length = 32)), /64|32/],
    ['a null cell', withChange((r) => ((r.patterns as { rows: unknown[][] }[])[0]!.rows[3]![2] = null)), /rows\[3\]\[2\]/],
    ['a note above 127', withChange((r) => ((r.patterns as { rows: { note: number }[][] }[])[0]!.rows[0]![0]!.note = 128)), /note/],
    ['a volume above 40', withChange((r) => ((r.patterns as { rows: { vol: number }[][] }[])[0]!.rows[0]![0]!.vol = 0x41)), /vol/],
  ])('rejects %s', (_, text, message) => {
    expect(() => parseSong(text)).toThrow(SongFormatError);
    expect(() => parseSong(text)).toThrow(message);
  });

  it('accepts note-off cells', () => {
    const text = withChange((r) => ((r.patterns as { rows: { note: number }[][] }[])[0]!.rows[0]![0]!.note = -1));
    expect(parseSong(text).patterns[0]!.rows[0]![0]!.note).toBe(-1);
  });
});

describe('PCM helpers', () => {
  it('clamps and scales floats to 16-bit', () => {
    expect(floatToInt16(1)).toBe(32767);
    expect(floatToInt16(-1)).toBe(-32768);
    expect(floatToInt16(2)).toBe(32767);
    expect(floatToInt16(-2)).toBe(-32768);
    expect(floatToInt16(0)).toBe(0);
    expect(floatToInt16(NaN)).toBe(0);
  });

  it('round-trips within half a 16-bit step', () => {
    const data = new Float32Array(100).map((_, i) => Math.sin(i / 5) * 0.9);
    const back = decodePcm16(encodePcm16(data));
    data.forEach((v, i) => expect(Math.abs(back[i]! - v)).toBeLessThanOrEqual(0.5 / 32768 + 1e-7));
  });
});
