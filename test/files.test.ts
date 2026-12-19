import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeWav } from '../src/audio/wav';
import { createDemoSong } from '../src/core/demo';
import { parseSong, serializeSong } from '../src/core/serialize';
import { songLengthFrames } from '../src/engine/sequencer';
import { flush, harness, KEYS, screenText, statusBar, type } from './app-harness';

describe('saving', () => {
  it('saves to the song’s file with Ctrl+S', async () => {
    const { app, files } = harness();
    type(app, 'z' + KEYS.save);
    await flush();
    expect(parseSong(files.text('/songs/tune.trkr')).patterns[0]!.rows[0]![0]!.note).toBe(60);
    expect(app.dirty).toBe(false);
  });

  it('asks where to save a new song, suggesting the songs folder and the song’s name', async () => {
    const { app, files } = harness({ path: null });
    app.song.name = 'night drive';
    type(app, KEYS.save);
    expect(statusBar(app)).toContain(`Save as  ${join('~/Music/trkr', 'night drive.trkr')}`);
    type(app, KEYS.enter);
    await flush();
    expect(files.files.has(join('/home/me/Music/trkr', 'night drive.trkr'))).toBe(true);
    expect(app.path).toBe(join('/home/me/Music/trkr', 'night drive.trkr'));
    expect(screenText(app)[2]).toContain('night drive.trkr');
  });

  it('adds .trkr when it is left out, and handles quoted paths', async () => {
    const { app, files } = harness({ path: null });
    type(app, KEYS.save + KEYS.clearLine + "'/tmp/my song'" + KEYS.enter);
    await flush();
    expect(files.files.has('/tmp/my song.trkr')).toBe(true);
  });

  it('keeps .json when it is typed', async () => {
    const { app, files } = harness({ path: null });
    type(app, KEYS.save + KEYS.clearLine + '/tmp/old.json' + KEYS.enter);
    await flush();
    expect([...files.files.keys()]).toEqual(['/tmp/old.json']);
  });

  it('keeps .json on a song saved under that name, for its file and its autosave', async () => {
    const { app, files, advance } = harness({ path: '/songs/old.json' });
    type(app, 'z');
    advance(2 * 60_000);
    app.tick();
    await flush();
    expect(files.files.has('/songs/old.autosave.json')).toBe(true);
    type(app, KEYS.save);
    await flush();
    expect([...files.files.keys()]).toEqual(['/songs/old.json']);
  });

  it('keeps the unsaved mark and says why when saving fails', async () => {
    const { app } = harness({ writeFile: async () => Promise.reject(Object.assign(new Error('x'), { code: 'EACCES' })) });
    type(app, 'z' + KEYS.save);
    await flush();
    expect(app.dirty).toBe(true);
    expect(statusBar(app)).toContain('Could not save: permission denied');
  });
});

describe('opening', () => {
  it('opens another song with Ctrl+O, sends it to the audio worker and starts a fresh undo history', async () => {
    const { app, files, player } = harness();
    const demo = createDemoSong();
    files.files.set('/songs/demo.json', Buffer.from(serializeSong(demo)));
    type(app, 'z'); // an edit, to see the history cleared
    type(app, KEYS.open);
    expect(statusBar(app)).toContain('Open (unsaved changes are lost)  /songs/');
    type(app, 'demo.json' + KEYS.enter);
    await flush();
    expect(app.path).toBe('/songs/demo.json');
    expect(app.song.patterns).toEqual(demo.patterns);
    expect(app.dirty).toBe(false);
    expect(player.loads).toHaveLength(1);
    expect(player.loads[0]!.order).toEqual(demo.order);
    expect(statusBar(app)).toContain('Opened demo.json');
    type(app, KEYS.undo);
    expect(statusBar(app)).toContain('Nothing to undo');
  });

  it('says why a file would not open, and keeps the current song', async () => {
    const { app, files } = harness();
    files.files.set('/songs/bad.json', Buffer.from('{"version": 1'));
    const before = structuredClone(app.song.patterns);
    type(app, KEYS.open + 'bad.json' + KEYS.enter);
    await flush();
    expect(statusBar(app)).toMatch(/Could not open bad.json: .*JSON/);
    expect(app.song.patterns).toEqual(before);
    type(app, KEYS.open + 'missing.json' + KEYS.enter);
    await flush();
    expect(statusBar(app)).toContain('Could not open missing.json: no such file');
  });

  it('mentions an autosave left from a session that ended without saving', async () => {
    const { app, files } = harness();
    files.files.set('/songs/demo.json', Buffer.from(serializeSong(createDemoSong())));
    files.files.set('/songs/demo.autosave.json', Buffer.from(serializeSong(createDemoSong())));
    type(app, KEYS.open + 'demo.json' + KEYS.enter);
    await flush();
    expect(statusBar(app)).toContain('an autosave with later changes is in demo.autosave.json');
  });
});

describe('autosave', () => {
  it('writes a copy next to the song every 2 minutes while there are unsaved changes, and removes it on save', async () => {
    const { app, files, advance } = harness();
    app.tick();
    advance(3 * 60_000);
    app.tick();
    expect(files.files.size).toBe(0); // nothing changed yet
    type(app, 'z');
    advance(60_000);
    app.tick();
    expect(files.files.size).toBe(0); // not due yet
    advance(60_000);
    app.tick();
    await flush();
    expect(parseSong(files.text('/songs/tune.autosave.trkr')).patterns[0]!.rows[0]![0]!.note).toBe(60);
    expect(files.files.has('/songs/tune.trkr')).toBe(false); // the song file itself is untouched
    files.files.delete('/songs/tune.autosave.trkr');
    advance(5 * 60_000);
    app.tick();
    await flush();
    expect(files.files.size).toBe(0); // no change since the last autosave
    type(app, 'x');
    advance(2 * 60_000);
    app.tick();
    await flush();
    expect(files.files.has('/songs/tune.autosave.trkr')).toBe(true);
    type(app, KEYS.save);
    await flush();
    expect([...files.files.keys()]).toEqual(['/songs/tune.trkr']);
  });

  it('puts an unnamed song’s autosave in the songs folder, and can be turned off', async () => {
    const off = harness({ path: null });
    off.app.config.files.autosaveMinutes = 0;
    type(off.app, 'z');
    off.advance(60 * 60_000);
    off.app.tick();
    await flush();
    expect(off.files.files.size).toBe(0);

    const { app, files, advance } = harness({ path: null });
    type(app, 'z');
    advance(2 * 60_000);
    app.tick();
    await flush();
    expect(files.files.has(join('/home/me/Music/trkr', 'untitled.autosave.trkr'))).toBe(true);
  });
});

describe('exporting', () => {
  it('exports the song to a WAV next to it with Ctrl+E, one pass long', async () => {
    const { app, files } = harness();
    type(app, KEYS.export);
    expect(statusBar(app)).toContain('Export WAV  /songs/tune.wav');
    type(app, KEYS.enter);
    await flush();
    const wav = decodeWav(files.files.get('/songs/tune.wav')!);
    expect(wav.sampleRate).toBe(44100);
    expect(wav.channels).toBe(2);
    expect(wav.data.length).toBe(songLengthFrames(app.song, 44100));
    expect(statusBar(app)).toMatch(/Exported tune.wav: \d+:\d\d/);
  });

  it('uses the export format from the config, and writes stems when they are on', async () => {
    const { app, files } = harness();
    // Stems only for tracks that play: 1, 2 and 5 here.
    for (const t of [0, 1, 4]) app.song.patterns[0]!.rows[0]![t] = { note: 60, inst: 1, vol: null, fx: null };
    Object.assign(app.config.files, { exportRate: 48000, exportBits: 24, stems: true });
    type(app, KEYS.export + KEYS.clearLine + '/out/mix' + KEYS.enter);
    await flush();
    expect([...files.files.keys()].sort()).toEqual(['/out/mix-1.wav', '/out/mix-2.wav', '/out/mix-5.wav', '/out/mix.wav']);
    const header = files.files.get('/out/mix.wav')!;
    expect(header.readUInt32LE(24)).toBe(48000);
    expect(header.readUInt16LE(34)).toBe(24);
    expect(statusBar(app)).toContain('Exported mix.wav and 3 stems');
  });

  it('shows progress while exporting, and refuses a second export meanwhile', async () => {
    let release: () => void = () => {};
    const { app } = harness({ pause: () => new Promise<void>((resolve) => (release = resolve)) });
    type(app, KEYS.export + KEYS.enter);
    await flush();
    expect(statusBar(app)).toMatch(/Exporting tune.wav +\d+%/);
    type(app, KEYS.export);
    expect(app.prompting).toBe(false);
    for (let i = 0; i < 200 && app.exporting; i++) {
      release();
      await flush();
    }
    expect(app.exporting).toBeNull();
  });

  it('exports the song as it was when the export started', async () => {
    let release: () => void = () => {};
    const { app, files } = harness({ pause: () => new Promise<void>((resolve) => (release = resolve)) });
    const frames = songLengthFrames(app.song, 44100);
    type(app, KEYS.export + KEYS.enter);
    await flush();
    app.song.order.push(0); // an edit while exporting
    while (app.exporting) {
      release();
      await flush();
    }
    expect(decodeWav(files.files.get('/songs/tune.wav')!).data.length).toBe(frames);
  });
});

describe('preview while typing', () => {
  it('plays each note typed into a pattern while stopped, on the note’s instrument', () => {
    const { app, player } = harness();
    type(app, 'zx');
    expect(player.previews).toEqual([
      { slot: 1, note: 60, instrument: undefined },
      { slot: 1, note: 62, instrument: undefined },
    ]);
  });

  it('stays quiet while the song plays, for note-offs, and when turned off', () => {
    const { app, player } = harness();
    type(app, ' z');
    type(app, ' 1');
    app.config.keyboard.preview = false;
    type(app, 'c');
    expect(player.previews).toEqual([]);
  });
});
