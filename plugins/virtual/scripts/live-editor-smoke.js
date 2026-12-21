// Run with the same auto-closing macOS test build as editor-smoke.js.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { checkLive } from './live.js';
import { requestEditor } from '../src/live-editor.js';

const data = mkdtempSync(join(tmpdir(), 'trkr-live-editor-'));
const id = 'au:aumu:73616d70:6170706c';
Object.assign(process.env, {
  XDG_DATA_HOME: data, XDG_CONFIG_HOME: data, TRKR_AU_ID: id,
  TRKR_PLUGHOST: join(import.meta.dirname, '../helper/target/debug/trkr-plughost'),
});
delete process.env.TRKR_VST3_PATH;
delete process.env.TRKR_CLAP_PATH;
try {
  const { scan } = await import('../src/catalog.js');
  const { entries } = await scan();
  assert.equal(entries[0].id, id);
  const instrument = { kind: 'plugin', plugin: '@termtrkr/plugin-virtual', name: 'AUSampler', instrument: 'virtual', params: { id } };
  const tracks = Array.from({ length: 6 }, () => ({ name: '', volume: 48, pan: 0, mute: false, solo: false }));
  const rows = [69, null, null, -1].map((note) => tracks.map((_, i) => ({
    note: i < 2 ? note : null, inst: i < 2 && note === 69 ? i + 1 : null, vol: null, fx: null,
  })));
  const song = {
    version: 2, name: 'Live AU', bpm: 120, rowsPerBeat: 1, ticksPerRow: 6,
    tracks, order: [0], loop: null, patterns: [{ name: '', length: rows.length, rows }],
    instruments: [null, instrument, { ...instrument, name: 'Reference' }], samples: [],
  };
  await checkLive(song, process.env, undefined, async (levels) => {
    const start = levels.length;
    const state = await requestEditor(1, id, new globalThis.AbortController().signal);
    assert(state, 'no shared editor');
    const before = levels[start - 1];
    const changed = levels.slice(start).some(([a, b]) => a > 0 && a < before[0] / 10 && b > before[1] / 2);
    assert(changed, 'expected only slot 1 to change while the editor was open');
  });
} finally {
  rmSync(data, { recursive: true, force: true });
}
