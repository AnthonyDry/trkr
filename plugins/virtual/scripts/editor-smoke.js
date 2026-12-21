// Build with CFLAGS=-DTRKR_EDITOR_SMOKE so each real Cocoa window closes itself.
// Only exercise known test instruments. No audio device is connected.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import process from 'node:process';

assert.equal(process.platform, 'darwin');
const helper = join(import.meta.dirname, '../helper/target/debug/trkr-plughost');
const sampler = 'au:aumu:73616d70:6170706c';
const synth = 'vst3:5445535453594E5450524F4300000001';
const empty = Buffer.alloc(0);

function run(id, arg, state, input, legacy) {
  const format = id.startsWith('au:') ? 'AU' : 'VST3';
  const env = { ...process.env, TRKR_PLUGIN_FORMAT: format, TRKR_PLUGIN_ID: id,
    TRKR_PLUGIN_PATH: resolve(process.argv[2]), TRKR_STATE_SIZE: String(state.length), TRKR_LEGACY: JSON.stringify(legacy) };
  const result = spawnSync(helper, [arg], { env, input: Buffer.concat([state, input]), timeout: 5000, killSignal: 'SIGKILL' });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr.toString());
  return result.stdout;
}

function edit(id, state, legacy) {
  const packet = run(id, '--edit', state, empty, legacy);
  assert.equal(packet.toString('ascii', 0, 4), 'TRKS');
  assert.equal(packet.readUInt32LE(4), packet.length - 8);
  assert(packet.length > 8);
  return packet.subarray(8);
}

function render(id, state) {
  const note = Buffer.from([0, 2, 1, 69, 0, 0, 0, 0]);
  const result = run(id, '44100', state, note);
  assert.equal(result.length, 8 + 512 * 8);
  assert.equal(result.toString('ascii', 0, 4), 'TRK1');
  return result.subarray(8);
}

for (const [id, legacy] of [[sampler, { p900: 50 }], [synth, { p1: 100 }]]) {
  const state = edit(id, empty, legacy);
  const audio = render(id, state);
  assert(!audio.equals(render(id, empty)), 'legacy control must reach the saved native state');
  assert(audio.equals(render(id, edit(id, state))), 'reopening the editor changed the sound');
  process.stdout.write(`${id} editor and state round trip passed.\n`);
}
