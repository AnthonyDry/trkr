import { describe, expect, it } from 'vitest';
import { BLOCK_FRAMES, EngineHost } from '../src/audio/host';
import type { Sink } from '../src/audio/sinks';
import { createInstrument, instrumentProblem, type SynthInstrument } from '../src/core/instruments';
import { parseSong, serializeSong } from '../src/core/serialize';
import { createEmptySong, type Instrument, type Song } from '../src/core/song';
import { Engine } from '../src/engine/engine';
import { chorusDepthSeconds, chorusHz, chorusMix, delayFrames, feedbackGain, hasTails, MAX_DELAY_SECONDS, MAX_FEEDBACK_GAIN, reverbSend } from '../src/engine/sends';
import { harness, screenText, type } from './app-harness';
import { channel, firstDifference, peak, rms } from './helpers';

const RATE = 44100;
const RIGHT = '\x1b[C';
const SHIFT_RIGHT = '\x1b[1;2C';

/** A short square blip: it is silent again after about 20 ms. */
const blip = (extra: Partial<SynthInstrument> = {}) =>
  ({ ...createInstrument('pulse', 'blip'), env: { attack: 0, decay: 0.02, sustain: 0, release: 0 }, ...extra }) as SynthInstrument;

/** A song at 120 BPM (a row is 5512.5 frames) playing `inst` once on row 0 of track 1. */
function song(inst: Instrument, mute = false): Song {
  const s = createEmptySong();
  s.bpm = 120;
  s.instruments[1] = inst;
  s.patterns[0]!.rows[0]![0] = { note: 60, inst: 1, vol: null, fx: null };
  s.tracks[0]!.mute = mute;
  return s;
}

function render(s: Song, seconds: number): Float32Array {
  const engine = new Engine(s, { sampleRate: RATE, limit: false });
  const out = new Float32Array(Math.round(seconds * RATE) * 2);
  engine.render(out, out.length / 2);
  return out;
}

const left = (out: Float32Array) => channel(out, 0);
const right = (out: Float32Array) => channel(out, 1);
const ROW = 5512.5;

describe('tail effect settings', () => {
  it('maps the on-screen values', () => {
    expect([chorusMix(0x40), reverbSend(0x20)]).toEqual([1, 0.5]);
    expect([chorusHz(8), chorusHz(0x40)]).toEqual([0.8, 6.4]);
    expect(chorusDepthSeconds(0x10)).toBeCloseTo(0.004);
    expect(chorusDepthSeconds(0x28)).toBeLessThan(0.012); // never sweeps past the sound it copies
    expect(feedbackGain(0x40)).toBe(MAX_FEEDBACK_GAIN);
    expect(MAX_FEEDBACK_GAIN).toBeLessThan(1);
    expect(delayFrames(3, 120, 4, RATE)).toBe(Math.round(3 * ROW));
    expect(delayFrames(16, 32, 1, RATE)).toBe(MAX_DELAY_SECONDS * RATE - 1);
  });

  it('only gives a bus to instruments that use one', () => {
    expect(hasTails(blip())).toBe(false);
    expect(hasTails(blip({ delay: 0, chorus: 0, reverb: 0, feedback: 0x40 }))).toBe(false);
    expect(hasTails(blip({ delay: 1 }))).toBe(true);
    expect(hasTails(blip({ reverb: 1 }))).toBe(true);
    expect(hasTails(null)).toBe(false);
  });

  it('are checked when a song is read, and saved', () => {
    expect(instrumentProblem(blip({ delay: 0x40, delayRows: 0x10, feedback: 0x40, chorus: 0x40, reverb: 0x40 }), 0)).toBeNull();
    expect(instrumentProblem(blip({ delayRows: 0 }), 0)).toMatch(/delayRows/);
    expect(instrumentProblem(blip({ delayRows: 17 }), 0)).toMatch(/delayRows/);
    expect(instrumentProblem(blip({ feedback: 0x41 }), 0)).toMatch(/feedback/);
    expect(instrumentProblem(blip({ reverb: 1.5 }), 0)).toMatch(/reverb/);
    const s = song(blip({ delay: 0x20, delayRows: 2, feedback: 0x10, chorus: 8, reverb: 0x18 }));
    expect(parseSong(serializeSong(s)).instruments[1]).toMatchObject({ delay: 0x20, delayRows: 2, feedback: 0x10, chorus: 8, reverb: 0x18 });
  });
});

describe('tail effects in the engine', () => {
  it('change nothing when off', () => {
    const plain = render(song(blip()), 1);
    expect(render(song(blip({ delay: 0, chorus: 0, reverb: 0, delayRows: 5, feedback: 0x40 })), 1)).toEqual(plain);
  });

  it('echo the note the given rows later, fading by the feedback', () => {
    const at = Math.round(3 * ROW);
    const out = left(render(song(blip({ delay: 0x40, feedback: 0x20 })), 2));
    const dry = peak(out, 0, 1000);
    expect(peak(out, 2000, at - 10)).toBe(0); // the blip is over, nothing yet
    const first = peak(out, at, at + 1000);
    const second = peak(out, 2 * at, 2 * at + 1000);
    expect(first).toBeCloseTo(dry, 2); // delay 40 echoes at full level
    expect(second / first).toBeCloseTo(feedbackGain(0x20), 2);
    // No feedback: one echo only.
    const once = left(render(song(blip({ delay: 0x40, feedback: 0 })), 2));
    expect(peak(once, at, at + 1000)).toBeGreaterThan(0);
    expect(peak(once, 2 * at - 10, 2 * at + 2000)).toBe(0);
  });

  it('follows the tempo', () => {
    const s = song(blip({ delay: 0x40, delayRows: 2, feedback: 0 }));
    s.bpm = 150;
    const at = delayFrames(2, 150, 4, RATE);
    const out = left(render(s, 1));
    expect(peak(out, 2000, at - 10)).toBe(0);
    expect(peak(out, at, at + 500)).toBeGreaterThan(0.01);
  });

  it('keeps a reverb tail ringing long after the note, dying away', () => {
    const out = left(render(song(blip({ reverb: 0x40 })), 3));
    const window = (s: number) => rms(out.subarray(Math.round(s * RATE), Math.round((s + 0.2) * RATE)));
    expect(window(0.3)).toBeGreaterThan(0.001);
    expect(window(2)).toBeLessThan(window(0.3) / 4);
    expect(window(2)).toBeGreaterThan(0);
  });

  it('widens the sound with chorus, without making it much louder', () => {
    const plain = render(song(blip({ env: { attack: 0, decay: 0, sustain: 1, release: 0 } })), 0.5);
    const wide = render(song(blip({ env: { attack: 0, decay: 0, sustain: 1, release: 0 }, chorus: 0x40 })), 0.5);
    expect(left(plain)).toEqual(right(plain));
    expect(left(wide)).not.toEqual(right(wide));
    expect(peak(wide)).toBeLessThanOrEqual(2 * peak(plain) + 1e-6);
  });

  it('sweeps the chorus at its rate and depth, as before by default', () => {
    const held = (extra: Partial<SynthInstrument>) => render(song(blip({ env: { attack: 0, decay: 0, sustain: 1, release: 0 }, chorus: 0x40, ...extra })), 0.5);
    const wide = held({});
    expect(firstDifference(held({ chorusRate: 8, chorusDepth: 0x10 }), wide)).toBe(-1);
    expect(firstDifference(held({ chorusRate: 0x40 }), wide)).toBeGreaterThan(-1);
    // With no depth the copy stands still, so both sides lag alike.
    const still = held({ chorusDepth: 0 });
    expect(firstDifference(left(still), right(still))).toBe(-1);
    expect(firstDifference(left(wide), right(wide))).toBeGreaterThan(-1);
    expect(instrumentProblem(blip({ chorusRate: 0 }), 0)).toMatch(/chorusRate/);
    expect(instrumentProblem(blip({ chorusDepth: 0x29 }), 0)).toMatch(/chorusDepth/);
  });

  it('bounces the echoes from side to side with ping-pong', () => {
    const at = Math.round(3 * ROW);
    const echo = (out: Float32Array, n: number) => rms(out.subarray(n * at + 200, n * at + 1200));
    const out = render(song(blip({ delay: 0x40, feedback: 0x40, pingPong: true })), 1);
    const [l, r] = [left(out), right(out)];
    expect(echo(l, 1)).toBeGreaterThan(0.01);
    expect(echo(r, 1)).toBeLessThan(echo(l, 1) / 100);
    expect(echo(r, 2)).toBeGreaterThan(0.01);
    expect(echo(l, 2)).toBeLessThan(echo(r, 2) / 100);
    // Off, both sides echo alike.
    const plain = render(song(blip({ delay: 0x40, feedback: 0x40 })), 1);
    expect(firstDifference(left(plain), right(plain))).toBe(-1);
    expect(instrumentProblem(blip({ pingPong: 1 as unknown as boolean }), 0)).toMatch(/pingPong/);
  });

  it('darkens what goes to the reverb with its tone, and leaves it alone when open', () => {
    const wet = (extra: Partial<SynthInstrument>) => left(render(song(blip({ reverb: 0x40, ...extra })), 1)).subarray(Math.round(0.3 * RATE));
    const open = wet({});
    expect(firstDifference(wet({ reverbTone: 0x40 }), open)).toBe(-1);
    const dark = wet({ reverbTone: 0 });
    const edge = (d: Float32Array) => rms(d.map((v, i) => (i ? v - d[i - 1]! : 0))) / rms(d);
    expect(edge(dark)).toBeLessThan(edge(open) * 0.7);
    expect(instrumentProblem(blip({ reverbTone: 0x41 }), 0)).toMatch(/reverbTone/);
  });

  it('feed nothing from a muted track, so it stays silent', () => {
    expect(peak(render(song(blip({ delay: 0x40, reverb: 0x40, chorus: 0x40 }), true), 1))).toBe(0);
  });

  it('stop echoing when the instrument turns the delay off', () => {
    const s = song(blip({ delay: 0x40, feedback: 0x40 }));
    const engine = new Engine(s, { sampleRate: RATE, limit: false });
    const at = Math.round(3 * ROW);
    const out = new Float32Array(at * 2 * 2);
    engine.render(out, at + 1000);
    expect(peak(out.subarray(at * 2, (at + 1000) * 2))).toBeGreaterThan(0);
    s.instruments[1] = blip();
    engine.render(out, at * 2);
    expect(peak(out)).toBe(0);
  });

  it('are the same every time', () => {
    const s = song(blip({ delay: 0x30, chorus: 0x20, reverb: 0x30 }));
    expect(render(s, 1)).toEqual(render(s, 1));
  });
});

/** A sink that takes BLOCK_FRAMES * 8 frames per pump, as if they were heard at once. */
class Collect implements Sink {
  total = 0;
  heard = 0;
  chunks: Float32Array[] = [];
  writable(): number {
    return BLOCK_FRAMES * 8 - (this.total - this.heard);
  }
  write(block: Float32Array, frames: number): void {
    this.chunks.push(block.slice(0, frames * 2));
    this.total += frames;
  }
  playedFrames(): number {
    return this.heard;
  }
  underruns(): number {
    return 0;
  }
  close(): void {}
  take(): Float32Array {
    this.heard = this.total;
    const all = new Float32Array(this.chunks.reduce((n, c) => n + c.length, 0));
    let o = 0;
    for (const c of this.chunks) {
      all.set(c, o);
      o += c.length;
    }
    this.chunks = [];
    return all;
  }
}

describe('previews with tail effects', () => {
  function previewing(inst: Instrument) {
    const sink = new Collect();
    const host = new EngineHost(sink, RATE);
    host.handle({ type: 'load', song: song(inst) });
    host.handle({ type: 'preview', slot: 1, note: 60 });
    const pumpSeconds = (s: number) => {
      const all: Float32Array[] = [];
      for (let n = 0; n < Math.ceil((s * RATE) / (BLOCK_FRAMES * 8)); n++) {
        host.pump();
        all.push(sink.take());
      }
      const out = new Float32Array(all.reduce((k, c) => k + c.length, 0));
      let o = 0;
      for (const c of all) {
        out.set(c, o);
        o += c.length;
      }
      return out;
    };
    return { host, pumpSeconds };
  }

  it('ring on after the previewed note, until stopped', () => {
    const { host, pumpSeconds } = previewing(blip({ reverb: 0x40 }));
    pumpSeconds(0.8); // past the note and its preview time
    expect(rms(pumpSeconds(0.2))).toBeGreaterThan(0.0001);
    host.handle({ type: 'stop' });
    expect(peak(pumpSeconds(0.1))).toBe(0);
  });

  it('leave a plain preview as it was', () => {
    const { pumpSeconds } = previewing(blip());
    expect(peak(pumpSeconds(0.1))).toBeGreaterThan(0);
    pumpSeconds(0.6);
    expect(peak(pumpSeconds(0.2))).toBe(0);
  });
});

describe('tail effects on the Instruments screen', () => {
  const editing = () => {
    const h = harness();
    h.app.screen = 1;
    h.app.instruments.area = 'edit';
    return h;
  };
  const inst = (app: ReturnType<typeof harness>['app']) => app.song.instruments[app.pattern.instrument] as Instrument & Record<string, unknown>;

  it('shows chorus, delay, its rows and feedback, and reverb on their tabs, off or at their defaults', () => {
    const { app } = editing();
    const tab = (fx: 'chorus' | 'delay' | 'reverb') => {
      app.instruments.fxTab = fx;
      return screenText(app).join('\n');
    };
    expect(tab('chorus')).toMatch(/CHORUS +00 ─+/);
    expect(tab('delay')).toMatch(/DELAY +00 ─+ +DLY ROWS +03/);
    expect(tab('delay')).toMatch(/FEEDBACK +20 [─━]+ +PING-PONG +off/);
    expect(tab('reverb')).toMatch(/REVERB +00 ─+ +TONE +40 ━+/);
  });

  it('sets them with ←→, by 4 or by 1 with Shift, and sends the change to the player', () => {
    const { app, player } = editing();
    app.instruments.focus = 'delay';
    type(app, RIGHT + RIGHT + SHIFT_RIGHT);
    expect(inst(app).delay).toBe(9);
    expect(player.edits.at(-1)).toMatchObject({ kind: 'setInstrument', slot: 1, instrument: { delay: 9 } });
    app.instruments.focus = 'delayRows';
    type(app, SHIFT_RIGHT);
    expect(inst(app).delayRows).toBe(4);
    type(app, RIGHT.repeat(10));
    expect(inst(app).delayRows).toBe(0x10);
    app.instruments.fxTab = 'reverb';
    app.instruments.focus = 'reverb';
    type(app, RIGHT);
    expect(inst(app).reverb).toBe(4);
    expect(screenText(app).join('\n')).toMatch(/REVERB +04/);
  });
});
