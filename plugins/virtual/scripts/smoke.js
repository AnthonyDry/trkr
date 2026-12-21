// Run after building trkr, the helper and Clack's PolySynth (see README).
import { Buffer } from 'node:buffer';
import { checkLive } from './live.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';

const { positionals: [clap, destination], values: { vst3, au } } = parseArgs({
  allowPositionals: true, options: { au: { type: 'boolean' }, vst3: { type: 'string' } },
});

const here = import.meta.dirname;
const id = 'org.rust-audio.clack.polysynth';
const instrument = { kind: 'plugin', name: 'PolySynth', plugin: '@termtrkr/plugin-virtual', instrument: 'clap', params: { id } };
const tracks = Array.from({ length: 6 }, () => ({ name: '', volume: 48, pan: 0, mute: false, solo: false }));
const rows = [69, 81, -1].map((key) => tracks.map((_, track) => ({
  note: track === 0 ? key : null, inst: track === 0 && key >= 0 ? 1 : null, vol: null, fx: null,
})));
const song = {
  version: 2, name: 'CLAP test', bpm: 120, rowsPerBeat: 1, ticksPerRow: 6,
  tracks, order: [0], loop: null, patterns: [{ name: '', length: rows.length, rows }],
  instruments: [null, instrument], samples: [],
};

assert(clap, 'Pass the path to Clack PolySynth');
const dir = mkdtempSync(join(tmpdir(), 'trkr-clap-'));
const env = {
  ...process.env, XDG_DATA_HOME: dir, XDG_CONFIG_HOME: dir, LOCALAPPDATA: dir, APPDATA: dir,
  TRKR_CLAP_PATH: resolve(clap), TRKR_CLAP_ID: id,
  TRKR_PLUGHOST: join(here, '..', 'helper', 'target', 'debug', process.platform === 'win32' ? 'trkr-plughost.exe' : 'trkr-plughost'),
};
const apple = 'au:aumu:6d73796e:6170706c';
delete env.TRKR_AU_ID;
if (au) {
  assert.equal(process.platform, 'darwin');
  env.TRKR_AU_ID = apple;
}
delete env.TRKR_VST3_PATH;
if (vst3) env.TRKR_VST3_PATH = resolve(vst3);

function cli(...args) {
  const result = spawnSync(process.execPath, [resolve(here, '../../../dist/cli.js'), ...args],
    { env, timeout: 30000, encoding: 'utf8', windowsHide: true });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  return result.stderr;
}

try {
  const input = join(dir, 'song.trkr');
  const output = join(dir, 'out.wav');
  writeFileSync(input, JSON.stringify(song));
  cli('plugin', 'add', join(here, '..'), '--yes');
  assert.equal(cli('render', input, output), '');
  const wav = readFileSync(output);
  const rate = wav.readUInt32LE(24);
  assert.equal(wav.length, 44 + rate * 1.5 * 4);
  for (const [row, hz] of [440, 880, 0].entries()) {
    let crossings = 0;
    let last = 0;
    for (let i = 0; i < rate / 2; i++) {
      const offset = 44 + (row * rate / 2 + i) * 4;
      const sample = wav.readInt16LE(offset);
      assert.equal(sample, wav.readInt16LE(offset + 2));
      if (!hz) assert.equal(sample, 0);
      if (last <= 0 && sample > 0) crossings++;
      last = sample;
    }
    assert(Math.abs(crossings * 2 - hz) <= 2, `expected ${hz} Hz, got ${crossings * 2}`);
  }
  process.stdout.write('PolySynth rendered 440 Hz, 880 Hz and silence on both channels.\n');
  if (destination) {
    mkdirSync(destination, { recursive: true });
    writeFileSync(join(destination, 'polysynth.wav'), wav);
    writeFileSync(join(destination, 'polysynth.trkr'), JSON.stringify(song));
  }
  for (const [field, value, warning] of [
    ['TRKR_CLAP_PATH', join(dir, 'missing.clap'), /trkr-plughost|helper exited|EPIPE/],
    ['TRKR_PLUGHOST', join(dir, 'missing-helper'), /ENOENT/],
    ['TRKR_CLAP_ID', 'other.synth', /does not match/],
  ]) {
    const previous = env[field];
    env[field] = value;
    const stderr = cli('render', input, output);
    assert.match(stderr, warning);
    assert.equal(stderr.split('Plugin @termtrkr/plugin-virtual stopped').length, 2, stderr);
    assert(readFileSync(output).subarray(44).every((byte) => byte === 0));
    env[field] = previous;
  }
  process.stdout.write('Missing synth, missing helper and ID mismatch each warned once and rendered silence.\n');
  // Run discovery in a fresh process with the temporary data folder.
  const discovery = spawnSync(process.execPath, ['--input-type=module', '-e',
    "import { scan } from '../src/catalog.js'; await scan();"],
    { cwd: here, env, timeout: 10000, encoding: 'utf8' });
  assert.equal(discovery.status, 0, discovery.stderr);
  const entries = JSON.parse(readFileSync(join(dir, 'trkr/virtual/instruments.json'), 'utf8'));
  assert.equal(entries.find((e) => e.id === id).params[0].name, 'Volume');
  delete env.TRKR_AU_ID;
  const { TRKR_CLAP_PATH, TRKR_CLAP_ID } = env;
  delete env.TRKR_CLAP_PATH;
  delete env.TRKR_CLAP_ID;
  delete env.TRKR_VST3_PATH;
  instrument.params.p1 = 0;
  writeFileSync(input, JSON.stringify(song));
  assert.equal(cli('render', input, output), '');
  assert(readFileSync(output).subarray(44).every((byte) => byte === 0));
  instrument.params.p1 = 20;
  writeFileSync(input, JSON.stringify(song));
  assert.equal(cli('render', input, output), '');
  assert(wav.equals(readFileSync(output)), 'saved control should restore PolySynth volume');
  // PolySynth stores one little-endian f32. Native state wins over old controls.
  const patch = Buffer.alloc(4);
  instrument.state = patch.toString('base64');
  writeFileSync(input, JSON.stringify(song));
  assert.equal(cli('render', input, output), '');
  assert(readFileSync(output).subarray(44).every((byte) => byte === 0));
  patch.writeFloatLE(0.2);
  instrument.state = patch.toString('base64');
  writeFileSync(input, JSON.stringify(song));
  assert.equal(cli('render', input, output), '');
  assert(wav.equals(readFileSync(output)), 'CLAP state should restore the original sound');
  process.stdout.write('Cached discovery and saved CLAP parameter values passed.\n');
  for (const row of rows) {
    row[1] = { ...row[0], note: row[0].note === -1 ? -1 : 60 };
  }
  await checkLive(song, env);
  delete instrument.state;
  if (vst3) {
    const synths = entries.filter((entry) => entry.format === 'VST3');
    assert.equal(synths.length, 2);
    assert.equal(new Set(synths.map((e) => e.id)).size, 2);
    const mixed = globalThis.structuredClone(song);
    for (const entry of synths) {
      assert.match(entry.id, /^vst3:[a-f0-9]{32}$/i);
      const params = Object.fromEntries(entry.params.map((p) => [p.id, p.default]));
      mixed.instruments[1] = { ...instrument, instrument: 'virtual', name: 'TestSynth', params: { id: entry.id, ...params } };
      const render = () => {
        writeFileSync(input, JSON.stringify(mixed));
        assert.equal(cli('render', input, output), '');
        return readFileSync(output);
      };
      // Both tracks play the same synth. Isolate the first to check pitch and release.
      mixed.tracks[1].mute = true;
      const sine = render();
      assert.equal(sine.length, wav.length);
      for (const [row, hz] of [440, 880, 0].entries()) {
        let crossings = 0;
        let last = 0;
        for (let i = 0; i < rate / 5; i++) {
          const frame = (row + 1) * rate / 2 - i - 1;
          const sample = sine.readInt16LE(44 + frame * 4);
          if (hz === 0) assert.equal(sample, 0);
          if (sample > 0 && last <= 0) crossings++;
          last = sample;
        }
        assert(Math.abs(crossings * 5 - hz) <= 5, `${entry.name}: expected ${hz} Hz, got ${crossings * 5}`);
      }
      mixed.instruments[1].params.p1 = 100;
      assert(!sine.equals(render()), 'VST3 waveform parameter had no effect');
      mixed.tracks[1].mute = false;
      mixed.instruments[1].params.p1 = 0;
    }
    mixed.instruments[2] = instrument;
    mixed.patterns[0].rows[0][1].inst = 2;
    mixed.patterns[0].rows[1][1].inst = 2;
    await checkLive(mixed, env);
    process.stdout.write('Both VST3 classes, waveform changes, release and mixed CLAP/VST3 playback passed.\n');
  }
  if (au) {
    const entry = entries.find((e) => e.id === apple);
    assert.equal(entry.format, 'AU');
    assert.equal(entry.path, undefined);
    assert.equal(entries.filter((e) => e.format === 'AU').length, 1);
    const mixed = globalThis.structuredClone(song);
    const params = Object.fromEntries(entry.params.map((p) => [p.id, p.default]));
    mixed.instruments[1] = { ...instrument, instrument: 'virtual', name: entry.name, params: { id: apple, ...params } };
    mixed.tracks[1].mute = true;
    function peak(gain) {
      mixed.instruments[1].params.p900 = gain;
      writeFileSync(input, JSON.stringify(mixed));
      assert.equal(cli('render', input, output), '');
      const audio = readFileSync(output);
      assert.equal(audio.length, wav.length);
      assert(audio.subarray(-rate).every((byte) => byte === 0), 'AU note-off');
      let max = 0;
      for (let i = 44; i < audio.length; i += 2) max = Math.max(max, Math.abs(audio.readInt16LE(i)));
      return max;
    }
    const quiet = peak(10);
    assert(peak(89) > quiet + 100, 'stored AU gain should change the WAV');
    mixed.tracks[1].mute = false;
    mixed.instruments[2] = instrument;
    for (const row of mixed.patterns[0].rows) if (row[1].inst) row[1].inst = 2;
    await checkLive(mixed, env);
    process.stdout.write('Apple AU discovery, saved gain, release and mixed CLAP/AU playback passed.\n');
  }
  // The stand-in helper only understands the basic note-on packet.
  delete instrument.params.p1;
  Object.assign(env, { TRKR_CLAP_PATH, TRKR_CLAP_ID });
  await checkLive(song, env, 'exit');
  await checkLive(song, env, 'hang');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
