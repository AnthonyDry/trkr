import type { PluginInstrumentData } from '../src/plugins/api';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EngineHost } from '../src/audio/host';
import { loadPluginAudio, PluginAudioHost } from '../src/audio/plugin-audio';
import type { Sink } from '../src/audio/sinks';
import { createInstrument, createPluginInstrument, instrumentProblem } from '../src/core/instruments';
import { parseSong, serializeSong } from '../src/core/serialize';
import { createEmptySong, isSynth, NOTE_OFF, requiredPlugins, type PluginInstrument, type Song } from '../src/core/song';
import { renderSong } from '../src/engine/engine';
import type { PluginVoices, Voice } from '../src/engine/voices';
import { main, type Deps } from '../src/main';
import type { PluginAudio } from '../src/plugins/api';
import { missingPluginsMessage, shortPluginName } from '../src/plugins/install';
import { loadPlugins, pluginAudioEntries } from '../src/plugins/loader';
import { PluginRegistry } from '../src/plugins/registry';
import { flush, harness, KEYS, screenText, statusBar, type } from './app-harness';
import { channel, parseWavHeader, peak } from './helpers';

const FIXTURE = join(import.meta.dirname, 'fixtures', 'plugins', 'sine');
const PLUGIN = 'trkr-plugin-sine';
const RATE = 44100;

const sine = (params: Record<string, number | string> = {}, extra: Partial<PluginInstrument> = {}): PluginInstrument => ({
  ...createPluginInstrument(PLUGIN, 'sine', 'sine', { level: 48, release: 8, side: 'both', ...params }),
  ...extra,
});

/** A one-pattern song: instrument 01 plays C-4 on `track` at row 0 and stops at row 8. */
function songWith(inst: PluginInstrument, track = 0, length = 16): Song {
  const song = createEmptySong();
  song.instruments[1] = inst;
  const pattern = song.patterns[0]!;
  pattern.length = length;
  pattern.rows = pattern.rows.slice(0, length);
  pattern.rows[0]![track] = { note: 60, inst: 1, vol: null, fx: null };
  pattern.rows[8]![track] = { note: NOTE_OFF, inst: null, vol: null, fx: null };
  return song;
}

async function fixtureAudio(warnings: string[] = []): Promise<PluginAudioHost> {
  return loadPluginAudio([{ plugin: PLUGIN, url: pathToFileURL(join(FIXTURE, 'audio.js')).href }], (m) => warnings.push(m));
}

describe('plugin instruments in songs', () => {
  it('are valid in a song file and keep everything through a save', () => {
    const inst = sine({ level: 10 }, { state: 'abc=', reverb: 0x20 });
    expect(instrumentProblem(inst, 0)).toBeNull();
    const song = songWith(inst);
    expect(parseSong(serializeSong(song)).instruments[1]).toEqual(inst);
  });

  it.each(['clap', 'virtual'])('opens early %s songs with the renamed Virtual package', (instrument) => {
    const inst = createPluginInstrument('@termtrkr/plugin-vst', instrument, 'Bass', { id: 'synth', p1: 35 });
    inst.state = 'abc=';
    const song = parseSong(serializeSong(songWith(inst)));
    expect(requiredPlugins(song)).toEqual(['@termtrkr/plugin-virtual']);
    expect(parseSong(serializeSong(song)).instruments[1]).toEqual({ ...inst, plugin: '@termtrkr/plugin-virtual' });
  });

  it('say what is wrong with a bad one', () => {
    const inst = sine();
    expect(instrumentProblem({ ...inst, plugin: '' }, 0)).toMatch(/plugin must be/);
    expect(instrumentProblem({ ...inst, instrument: 3 }, 0)).toMatch(/instrument must/);
    expect(instrumentProblem({ ...inst, params: { a: [] } }, 0)).toMatch(/params.a must be a number or text/);
    expect(instrumentProblem({ ...inst, state: 5 }, 0)).toMatch(/state must be text/);
    expect(instrumentProblem({ ...inst, reverb: 0x41 }, 0)).toMatch(/reverb must be/);
    expect(instrumentProblem({ ...inst, kind: 'vst' }, 0)).toMatch(/kind must be one of .*plugin/);
  });

  it('are not synths, and the song lists the plugins it needs', () => {
    const song = songWith(sine());
    song.instruments[2] = { ...sine(), plugin: '@termtrkr/plugin-virtual' };
    song.instruments[3] = sine();
    expect(isSynth(song.instruments[1])).toBe(false);
    expect(requiredPlugins(song)).toEqual(['@termtrkr/plugin-virtual', PLUGIN]);
  });

  it('keep the level and sends when the type changes, both ways', () => {
    const pulse = { ...createInstrument('pulse', 'lead'), volume: 0x20, reverb: 0x10, cutoff: 0x30 };
    const plugin = createPluginInstrument(PLUGIN, 'sine', 'lead', {}, pulse);
    expect(plugin).toMatchObject({ volume: 0x20, reverb: 0x10 });
    expect(plugin).not.toHaveProperty('cutoff');
    expect(createInstrument('fm', 'lead', plugin)).toMatchObject({ volume: 0x20, reverb: 0x10 });
  });

  it('says which plugins are missing and how to get them', () => {
    expect(missingPluginsMessage(['@termtrkr/plugin-virtual', PLUGIN], [PLUGIN])).toBe(
      "This song uses @termtrkr/plugin-virtual, which isn't installed; its instruments stay silent. Install with: trkr plugin add virtual",
    );
    expect(missingPluginsMessage([PLUGIN], [PLUGIN])).toBeNull();
    expect(shortPluginName('@termtrkr/plugin-tools')).toBe('tools');
    expect(shortPluginName('trkr-plugin-x')).toBe('trkr-plugin-x');
  });
});

describe('registering instruments', () => {
  const type = { id: 'sine', name: 'sine', description: '' };

  it('needs an audio module and a short name', () => {
    expect(() => new PluginRegistry().hostFor('p').registerInstrument(type)).toThrow(/names no "trkr.audio" module/);
    const host = new PluginRegistry().hostFor('p', true);
    expect(() => host.registerInstrument({ ...type, name: 'muchtoolong' })).toThrow(/longer than 8/);
    host.registerInstrument(type);
    expect(() => host.registerInstrument(type)).toThrow(/twice/);
  });
});

describe('loading instrument plugins', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'trkr-plugins-'));
    await mkdir(join(dir, 'node_modules'), { recursive: true });
    await cp(FIXTURE, join(dir, 'node_modules', PLUGIN), { recursive: true });
    await writeFile(join(dir, 'package.json'), JSON.stringify({ dependencies: { [PLUGIN]: '^1.0.0' } }));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('collects the instrument types and audio modules', async () => {
    const registry = await loadPlugins(dir);
    expect(registry.errors).toEqual([]);
    expect(registry.instruments.map((i) => `${i.plugin}/${i.type.id}`)).toEqual([`${PLUGIN}/sine`]);
    expect(registry.audio).toEqual([{ plugin: PLUGIN, url: pathToFileURL(join(dir, 'node_modules', PLUGIN, 'audio.js')).href }]);
    expect(await pluginAudioEntries(dir)).toEqual(registry.audio);
  });

  it('keeps the sound when the UI part fails to load', async () => {
    await writeFile(join(dir, 'node_modules', PLUGIN, 'index.js'), 'throw new Error("ui broke");');
    const registry = await loadPlugins(dir);
    expect(registry.instruments).toEqual([]);
    expect(registry.audio).toHaveLength(1);
    expect(registry.errors[0]).toMatch(/ui broke/);
  });

  it('renders a song with `trkr render`, and says when the plugin is missing', async () => {
    const songFile = join(dir, 'song.trkr');
    await writeFile(songFile, serializeSong(songWith(sine())));
    const out: string[] = [];
    const err: string[] = [];
    const io = { out: (t: string) => out.push(t), err: (t: string) => err.push(t) };
    const deps = (entries: () => Promise<{ plugin: string; url: string }[]>) => ({ pluginAudio: entries }) as unknown as Deps;

    expect(await main(['render', songFile, join(dir, 'with.wav')], io, deps(() => pluginAudioEntries(dir)))).toBe(0);
    expect(err).toEqual([]);
    const loud = await readFile(join(dir, 'with.wav'));
    expect(parseWavHeader(loud).frames).toBeGreaterThan(0);
    expect(loud.subarray(44).some((b) => b !== 0)).toBe(true);

    expect(await main(['render', songFile, join(dir, 'without.wav')], io, deps(async () => []))).toBe(0);
    expect(err[0]).toMatch(/uses trkr-plugin-sine, which isn't installed/);
    const silent = await readFile(join(dir, 'without.wav'));
    expect(silent.subarray(44).every((b) => b === 0)).toBe(true);
  });
});

describe('PluginAudioHost', () => {
  it('prepares only live modules used by the song and releases them on replacement', async () => {
    const warnings: string[] = [];
    const host = new PluginAudioHost((message) => warnings.push(message));
    const closeLive = vi.fn();
    const prepareLive = vi.fn(({ warn }) => warn('restarting'));
    const unused = vi.fn();
    host.add(PLUGIN, { createVoice: () => null, prepareLive, closeLive });
    host.add('unused', { createVoice: () => null, prepareLive: unused });
    const song = songWith(sine(), 2);
    song.patterns[0]!.rows[1]![2]!.inst = 1;
    renderSong(song, RATE, host);
    expect(prepareLive).not.toHaveBeenCalled();
    await host.prepareLive(song, RATE);
    expect(prepareLive).toHaveBeenCalledWith({ sampleRate: RATE, tracks: [2], sources: [], warn: expect.any(Function) });
    expect(unused).not.toHaveBeenCalled();
    expect(warnings).toEqual([`${PLUGIN}: restarting`]);
    expect(host.has(PLUGIN)).toBe(true);
    await host.prepareLive(createEmptySong(), RATE);
    expect(closeLive).toHaveBeenCalledOnce();
    // First use after adding the plugin by edit.
    host.createVoice(sine(), { sampleRate: RATE, track: 3, slot: 1 });
    expect(prepareLive).toHaveBeenCalledTimes(2);
    host.closeLive();
    expect(closeLive).toHaveBeenCalledTimes(2);
  });

  it('ignores late setup failures from a replaced song', async () => {
    const host = new PluginAudioHost();
    let rejectSetup!: (err: Error) => void;
    host.add(PLUGIN, {
      createVoice: () => null,
      prepareLive: () => new Promise<void>((_, reject) => { rejectSetup = reject; }),
    });
    const pending = host.prepareLive(songWith(sine()), RATE);
    host.closeLive();
    await pending;
    rejectSetup(new Error('old song'));
    await Promise.resolve();
    expect(host.has(PLUGIN)).toBe(true);
  });

  it('bounds live setup and keeps other modules available', async () => {
    vi.useFakeTimers();
    try {
      const warnings: string[] = [];
      const host = new PluginAudioHost((message) => warnings.push(message));
      host.add(PLUGIN, { createVoice: () => null, prepareLive: () => new Promise<void>(() => {}) });
      host.add('healthy', { createVoice: () => null });
      const pending = host.prepareLive(songWith(sine()), RATE);
      await vi.advanceTimersByTimeAsync(5000);
      await pending;
      expect(host.plugins).toEqual(['healthy']);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(/setup timed out/);
      host.closeLive();
    } finally {
      vi.useRealTimers();
    }
  });

  it('makes stereo voices from an audio module, with transpose added', async () => {
    const host = await fixtureAudio();
    const voice = host.createVoice(sine({}, { transpose: 12 }), { sampleRate: RATE, track: 0, slot: 1 })!;
    expect(voice.renderStereo).toBeDefined();
    voice.noteOn(57); // A-3 + 12 = A-4, 440 Hz: 100.2 samples a cycle
    const l = new Float32Array(400);
    const r = new Float32Array(400);
    voice.renderStereo!(l, r, 0, 400);
    expect(peak(l)).toBeCloseTo(48 / 64, 2);
    const crossings = l.slice(1).filter((v, i) => l[i]! < 0 && v >= 0).length;
    expect(crossings).toBe(3); // 400 samples of a 100-sample cycle, starting at phase 0
  });

  it('applies the instrument volume to both plugin channels', async () => {
    const host = await fixtureAudio();
    const voice = host.createVoice(sine({}, { volume: 32 }), { sampleRate: RATE, track: 0, slot: 1 })!;
    voice.noteOn(69);
    const l = new Float32Array(200);
    const r = new Float32Array(200);
    voice.renderStereo!(l, r, 0, 200);
    expect(peak(l)).toBeCloseTo(0.375, 2);
    expect(peak(r)).toBeCloseTo(0.375, 2);
  });

  it('writes at the offset it is given', async () => {
    const host = await fixtureAudio();
    const voice = host.createVoice(sine(), { sampleRate: RATE, track: 0, slot: 1 })!;
    voice.noteOn(60);
    const l = new Float32Array(20).fill(9);
    const r = new Float32Array(20).fill(9);
    voice.renderStereo!(l, r, 10, 10);
    expect(l.slice(0, 10).every((v) => v === 9)).toBe(true);
    expect(l.slice(11).some((v) => v !== 0 && v !== 9)).toBe(true);
  });

  it('gives no voice for a plugin that is not loaded', async () => {
    const host = await fixtureAudio();
    expect(host.createVoice({ ...sine(), plugin: 'other' }, { sampleRate: RATE, track: 0, slot: 1 })).toBeNull();
  });

  it('silences a plugin that throws, and warns once', async () => {
    const warnings: string[] = [];
    const host = new PluginAudioHost((m) => warnings.push(m));
    let calls = 0;
    const broken: PluginAudio = {
      createVoice: () => ({
        active: true,
        bend: 0,
        noteOn() {},
        noteOff() {},
        render() {
          calls++;
          throw new Error('kaput');
        },
      }),
    };
    host.add(PLUGIN, broken);
    const voice = host.createVoice(sine(), { sampleRate: RATE, track: 0, slot: 1 })!;
    const l = new Float32Array(8).fill(1);
    const r = new Float32Array(8).fill(1);
    voice.renderStereo!(l, r, 0, 8);
    voice.renderStereo!(l, r, 0, 8);
    expect(calls).toBe(1);
    expect([...l, ...r].every((v) => v === 0)).toBe(true);
    expect(voice.active).toBe(false);
    expect(warnings).toEqual([`Plugin ${PLUGIN} stopped: kaput. Its instruments are silent until trkr restarts.`]);
    expect(host.createVoice(sine(), { sampleRate: RATE, track: 0, slot: 1 })).toBeNull();
  });

  it('skips an audio module without createVoice', async () => {
    const warnings: string[] = [];
    const host = await loadPluginAudio([{ plugin: 'p', url: 'x' }], (m) => warnings.push(m), async () => ({ nothing: 1 }));
    expect(host.plugins).toEqual([]);
    expect(warnings[0]).toMatch(/p has no sound: its audio module has no createVoice/);
  });
});

describe('the engine with plugin instruments', () => {
  /** A voice that writes 1 on the left and 0.5 on the right, and counts its notes. */
  function fakeVoices() {
    const made: { track: number; slot: number; notes: number[] }[] = [];
    const voices: PluginVoices = {
      createVoice(_inst, ctx) {
        const record = { track: ctx.track, slot: ctx.slot, notes: [] as number[] };
        made.push(record);
        let on = false;
        const voice: Voice = {
          bend: 0,
          get active() {
            return on;
          },
          noteOn(n) {
            record.notes.push(n);
            on = true;
          },
          noteOff() {
            on = false;
          },
          render() {
            throw new Error('a stereo voice never gets render()');
          },
          renderStereo(l, r, offset, frames) {
            l.fill(on ? 1 : 0, offset, offset + frames);
            r.fill(on ? 0.5 : 0, offset, offset + frames);
          },
        };
        return voice;
      },
    };
    return { voices, made };
  }
  const level = (song: Song, voices?: PluginVoices) => {
    const out = renderSong(song, RATE, voices);
    return [peak(channel(out, 0)), peak(channel(out, 1))] as const;
  };

  it('plays stereo, with the track and slot it plays on', () => {
    const { voices, made } = fakeVoices();
    const [l, r] = level(songWith(sine(), 3), voices);
    expect(made[0]).toMatchObject({ track: 3, slot: 1, notes: [60] });
    expect(l).toBeGreaterThan(0);
    expect(r / l).toBeCloseTo(0.5, 2);
  });

  it('turns pan into balance, so the centre keeps both sides as they are', () => {
    const { voices } = fakeVoices();
    const song = songWith(sine());
    const [centreL, centreR] = level(song, voices);
    song.tracks[0]!.pan = 63;
    const [rightL, rightR] = level(song, voices);
    expect(rightL).toBe(0);
    expect(rightR).toBeCloseTo(centreR, 6);
    expect(centreL).toBeGreaterThan(centreR);
  });

  it('applies the volume column and mute', () => {
    const { voices } = fakeVoices();
    const song = songWith(sine());
    const [full] = level(song, voices);
    song.patterns[0]!.rows[0]![0]!.vol = 0x20;
    const [half] = level(song, voices);
    expect(half / full).toBeCloseTo(0.5, 2);
    song.tracks[0]!.mute = true;
    expect(level(song, voices)).toEqual([0, 0]);
  });

  it('is silent without the plugin', () => {
    expect(level(songWith(sine()))).toEqual([0, 0]);
  });

  it('keys and gets ducked like any track', () => {
    const { voices } = fakeVoices();
    const song = songWith(sine(), 0, 64);
    song.patterns[0]!.rows[8]![0] = { note: null, inst: null, vol: null, fx: null }; // hold the note
    song.patterns[0]!.rows[16]![1] = { note: 60, inst: 1, vol: null, fx: null };
    song.tracks[1]!.mute = true; // a ghost key: heard by the duck, not in the mix
    const plain = renderSong(song, RATE, voices);
    song.tracks[0]!.duckFrom = 1;
    song.tracks[0]!.duckDepth = 0x40;
    const ducked = renderSong(song, RATE, voices);
    const frame = Math.floor((plain.length / 2) * 0.75); // well after track 2 starts
    expect(Math.abs(ducked[frame * 2]!)).toBeLessThan(Math.abs(plain[frame * 2]!));
    expect(Math.abs(ducked[frame * 2 + 1]!)).toBeLessThan(Math.abs(plain[frame * 2 + 1]!));
  });

  it('rings on through its sends', () => {
    const { voices } = fakeVoices();
    const dry = renderSong(songWith(sine()), RATE, voices);
    const wet = renderSong(songWith(sine({}, { reverb: 0x40 })), RATE, voices);
    const end = dry.length / 2;
    const tail = (out: Float32Array) => peak(channel(out, 0), Math.floor(end * 0.75), end);
    expect(tail(dry)).toBe(0);
    expect(tail(wet)).toBeGreaterThan(0);
  });

  it('exports what the fixture plugin plays, the same each time', async () => {
    const host = await fixtureAudio();
    const song = songWith(sine());
    const a = renderSong(song, RATE, host);
    const b = renderSong(song, RATE, await fixtureAudio());
    expect(peak(a)).toBeGreaterThan(0);
    expect(Buffer.from(a.buffer).equals(Buffer.from(b.buffer))).toBe(true);
  });
});

describe('the audio worker host', () => {
  class Sink128 implements Sink {
    written: Float32Array[] = [];
    private total = 0;
    writable() {
      return this.total < 128 * 40 ? 128 : 0;
    }
    write(interleaved: Float32Array, frames: number) {
      this.written.push(interleaved.slice(0, frames * 2));
      this.total += frames;
    }
    playedFrames() {
      return this.total;
    }
    underruns() {
      return 0;
    }
    close() {}
  }

  it('previews a plugin instrument', async () => {
    const sink = new Sink128();
    const song = songWith(sine({ side: 'left' }));
    const host = new EngineHost(sink, RATE, await fixtureAudio());
    host.handle({ type: 'load', song });
    host.handle({ type: 'preview', slot: 1, note: 60 });
    host.pump();
    const all = Float32Array.from(sink.written.flatMap((b) => [...b]));
    expect(peak(channel(all, 0))).toBeGreaterThan(0);
    expect(peak(channel(all, 1))).toBe(0);
  });

  it('plays a song with a plugin instrument', async () => {
    const sink = new Sink128();
    const host = new EngineHost(sink, RATE, await fixtureAudio());
    host.handle({ type: 'load', song: songWith(sine()) });
    host.handle({ type: 'play', from: { order: 0, row: 0 } });
    host.pump();
    expect(peak(Float32Array.from(sink.written.flatMap((b) => [...b])))).toBeGreaterThan(0);
  });
});

describe('plugin instruments on the Instr screen', () => {
  async function registry(): Promise<PluginRegistry> {
    const r = new PluginRegistry();
    const mod = (await import(pathToFileURL(join(FIXTURE, 'index.js')).href)) as { default: { activate(h: unknown): void } };
    mod.default.activate(r.hostFor(PLUGIN, true));
    return r;
  }
  const text = (h: ReturnType<typeof harness>) => screenText(h.app, 120, 40).join('\n');

  function virtual(edit?: (inst: PluginInstrumentData, signal: AbortSignal) => Promise<string>) {
    const plugins = new PluginRegistry();
    const first = { id: 'one', name: 'First', vendor: 'Dry', format: 'CLAP' };
    const second = { ...first, id: 'two', name: 'Second', vendor: 'Red Fox', format: 'VST3',
      params: [{ kind: 'number' as const, id: 'p1', name: 'Tone', min: 0, max: 100, default: 37 }] };
    const scan = vi.fn(async () => ({ entries: [first, second] }));
    plugins.hostFor(PLUGIN, true).registerInstrument({
      id: 'virtual', aliases: ['clap'], name: 'Virtual', description: '', catalog: { entries: [], scan, edit },
    });
    const h = harness({ plugins });
    h.app.screen = 1;
    h.app.pattern.instrument = 32;
    type(h.app, KEYS.enter + KEYS.left + KEYS.enter);
    return { ...h, plugins, scan };
  }

  it('applies the native sound on close as one undoable edit and keeps it on disk', async () => {
    const edit = vi.fn(async (inst: PluginInstrumentData) => {
      expect(inst.params).toEqual({ id: 'two' });
      inst.params.id = 'changed copy';
      return 'c291bmQ=';
    });
    const h = virtual(edit);
    await flush();
    type(h.app, '/red' + KEYS.enter + '\t');
    expect(text(h)).toContain('Open plugin editor');
    expect(text(h)).not.toContain('TONE');
    type(h.app, KEYS.enter);
    await flush();
    expect(edit).toHaveBeenCalledOnce();
    expect(h.player.edits.at(-1)).toMatchObject({ kind: 'setInstrument', instrument: { state: 'c291bmQ=' } });
    type(h.app, KEYS.save);
    await flush();
    expect(parseSong(h.files.text('/songs/tune.trkr')).instruments[32]).toMatchObject({ state: 'c291bmQ=', params: { id: 'two' } });
    type(h.app, KEYS.undo);
    expect(h.app.song.instruments[32]).not.toHaveProperty('state');
    type(h.app, KEYS.redo);
    expect(h.app.song.instruments[32]).toMatchObject({ state: 'c291bmQ=' });
    type(h.app, KEYS.down + KEYS.enter + '/first' + KEYS.enter);
    expect(h.app.song.instruments[32]).not.toHaveProperty('state');
  });

  it('passes the selected slot and allows playback while the editor is open', async () => {
    const edit = vi.fn().mockResolvedValue('native');
    const h = virtual(edit);
    await flush();
    type(h.app, KEYS.enter + '\t' + KEYS.enter + ' ');
    expect(edit.mock.calls[0]![2]).toBe(32);
    expect(h.player.plays).toHaveLength(1);
    await flush();
  });

  it('ignores late editor results after Esc and preserves the slot on failure', async () => {
    const edit = vi.fn().mockResolvedValueOnce('ignored').mockRejectedValueOnce(new Error('No editor'));
    const h = virtual(edit);
    await flush();
    type(h.app, KEYS.enter + '\t' + KEYS.enter + KEYS.escape);
    await flush();
    expect(edit.mock.calls[0]![1].aborted).toBe(true);
    type(h.app, KEYS.enter);
    await flush();
    expect(statusBar(h.app)).toContain('No editor');
    expect(h.app.song.instruments[32]).not.toHaveProperty('state');
  });

  it('searches by developer, saves the source ID and controls and reopens without a scan', async () => {
    const h = virtual();
    await flush();
    expect(text(h)).toContain('VIRTUAL INSTRUMENT · 20');
    type(h.app, '/red fox' + KEYS.enter);
    expect(h.player.plays).toHaveLength(0);
    expect(h.app.song.instruments[32]).toMatchObject({ name: 'Second', params: { id: 'two', p1: 37 } });
    expect(h.player.edits.at(-1)).toMatchObject({ kind: 'setInstrument', slot: 32 });
    type(h.app, '\t' + KEYS.right + KEYS.save);
    await flush();
    const song = parseSong(h.files.text('/songs/tune.trkr'));
    expect(song.instruments[32]).toMatchObject({ params: { id: 'two', p1: 41 } });
    const opened = harness({ song, plugins: h.plugins });
    opened.app.screen = 1;
    opened.app.pattern.instrument = 32;
    expect(text(opened)).toContain('Second · VST3');
    expect(text(opened)).toContain('TONE');
    expect(h.scan).toHaveBeenCalledOnce();
    type(h.app, KEYS.undo + KEYS.undo);
    expect(h.app.song.instruments[32]).toMatchObject({ params: {}, name: 'Virtual' });
  });

  it('filters by format, keeps search and saves the exact source across a reload', async () => {
    const h = virtual();
    await flush();
    type(h.app, '/red\t');
    expect(text(h)).toContain('No matches');
    type(h.app, '\t');
    const visible = screenText(h.app, 70, 34).join('\n');
    expect(visible).toContain('VST3 1');
    expect(visible).toContain('Second');
    expect(visible).not.toContain('First');
    type(h.app, KEYS.enter);
    const saved = parseSong(serializeSong(h.app.song)).instruments[32];
    expect(saved).toMatchObject({ instrument: 'virtual', params: { id: 'two' } });
  });

  it('keeps the former CLAP type readable and offers Virtual only once', async () => {
    const h = virtual();
    await flush();
    const legacy = createPluginInstrument(PLUGIN, 'clap', 'Legacy', { id: 'one' });
    const opened = harness({ plugins: h.plugins, song: songWith(legacy) });
    opened.app.screen = 1;
    expect(text(opened)).toContain('First · CLAP');
    expect(h.plugins.instruments).toHaveLength(1);
    expect(() => h.plugins.hostFor(PLUGIN, true).registerInstrument({ id: 'clap', name: 'Clash', description: '' })).toThrow(/twice/);
    type(opened.app, KEYS.enter + KEYS.enter + '\x1b[Z' + KEYS.enter);
    expect(opened.app.song.instruments[1]).toMatchObject({ instrument: 'virtual', name: 'Legacy', params: { id: 'two' } });
    type(opened.app, KEYS.undo);
    expect(opened.app.song.instruments[1]).toEqual(legacy);
  });

  it('captures navigation, rescan and cancel without changing the slot', async () => {
    const h = virtual();
    await flush();
    const before = h.app.song.instruments[32];
    type(h.app, 'r');
    await flush();
    expect(h.scan).toHaveBeenCalledTimes(2);
    type(h.app, KEYS.down + '/nothing');
    expect(screenText(h.app, 70, 34).join('\n')).toContain('No matches');
    type(h.app, KEYS.escape);
    expect(h.app.instruments.picker).toBeNull();
    expect(h.app.song.instruments[32]).toBe(before);
    expect(h.player.stops).toBe(0);
  });

  it('shows a failed scan and allows retrying from the same picker', async () => {
    const h = virtual();
    await flush();
    h.scan.mockRejectedValueOnce(new Error('Helper unavailable'));
    type(h.app, 'r');
    await flush();
    expect(text(h)).toContain('Helper unavailable');
    type(h.app, 'r');
    await flush();
    type(h.app, KEYS.down + KEYS.enter);
    expect(text(h)).toContain('Second · VST3');
  });

  it('offers plugin types after the built-in kinds, and makes one with its defaults', async () => {
    const h = harness({ plugins: await registry() });
    h.app.screen = 1; // Instr
    h.app.pattern.instrument = 0x20; // an empty slot
    h.app.instruments.area = 'edit';
    h.app.instruments.focus = 'type';
    type(h.app, KEYS.left); // from an empty slot, ← goes to the last type
    const inst = h.app.song.instruments[0x20] as PluginInstrument;
    expect(inst).toMatchObject({ kind: 'plugin', plugin: PLUGIN, instrument: 'sine', name: 'sine', params: { level: 48, release: 8, side: 'both' } });
    expect(h.player.edits.at(-1)).toMatchObject({ kind: 'setInstrument', slot: 0x20 });
    const screen = text(h);
    expect(screen).toContain(' sine ');
    expect(screen).toContain('SOUND · trkr-plugin-sine');
    expect(screen).toContain('LEVEL');
    expect(screen).not.toContain('ENVELOPE');
    expect(h.app.instruments.fields()).toEqual(['type', 'name', 'param.level', 'volume', 'param.release', 'transpose', 'param.side', 'fxtab', 'chorus', 'chorusRate', 'chorusDepth']);
  });

  it('changes params with ←→, as one undo step', async () => {
    const h = harness({ plugins: await registry() });
    h.app.song.instruments[0x20] = sine();
    h.app.screen = 1;
    h.app.pattern.instrument = 0x20;
    h.app.instruments.area = 'edit';
    h.app.instruments.focus = 'param.level';
    type(h.app, KEYS.right + KEYS.right);
    expect((h.app.song.instruments[0x20] as PluginInstrument).params.level).toBe(56);
    h.app.instruments.focus = 'param.side';
    type(h.app, KEYS.right);
    expect((h.app.song.instruments[0x20] as PluginInstrument).params.side).toBe('left');
    type(h.app, KEYS.undo);
    expect((h.app.song.instruments[0x20] as PluginInstrument).params).toMatchObject({ level: 56, side: 'both' });
  });

  it('only has the effects with tails', async () => {
    const h = harness({ plugins: await registry() });
    h.app.song.instruments[0x20] = sine();
    h.app.screen = 1;
    h.app.pattern.instrument = 0x20;
    h.app.instruments.area = 'edit';
    h.app.instruments.focus = 'fxtab';
    const screen = text(h);
    expect(screen).toContain('CHORUS');
    expect(screen).not.toContain('DRIVE');
    type(h.app, KEYS.left);
    expect(h.app.instruments.fxTab).toBe('reverb');
  });

  it('shows a missing plugin, keeps its settings and says how to get it', () => {
    const h = harness();
    const saved = sine({ level: 7 });
    h.app.song.instruments[0x20] = saved;
    h.app.screen = 1;
    h.app.pattern.instrument = 0x20;
    const screen = text(h);
    expect(screen).toContain('missing');
    expect(screen).toContain(`trkr plugin add ${PLUGIN}`);
    h.app.instruments.area = 'edit';
    expect(h.app.instruments.fields()).toEqual(['type', 'name']);
    type(h.app, 'x'); // preview
    expect(statusBar(h.app)).toContain("isn't installed");
    expect(h.app.song.instruments[0x20]).toEqual(saved);
  });

  it('tells you about missing plugins when a song opens', async () => {
    const h = harness();
    h.files.files.set('/songs/needs.trkr', Buffer.from(serializeSong(songWith(sine()))));
    await h.app.open('/songs/needs.trkr');
    expect(statusBar(h.app)).toContain('uses trkr-plugin-sine');
  });
});
