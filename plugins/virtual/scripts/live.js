// Exercise the real audio worker with a clock sink. No audio device or fallback.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { clearTimeout, setTimeout } from 'node:timers';
import { pathToFileURL } from 'node:url';
import { MessageChannel, Worker } from 'node:worker_threads';

export async function checkLive(song, env, fault, edit) {
  const here = import.meta.dirname;
  const { port1, port2 } = new MessageChannel();
  const wake = new Int32Array(new SharedArrayBuffer(4));
  const pluginAudio = [{ plugin: '@termtrkr/plugin-virtual', url: pathToFileURL(join(here, '../src/audio.js')).href }];
  if (fault) {
    const binary = process.platform === 'win32' ? 'fault.exe' : 'fault';
    env = { ...env, TRKR_FAULT: fault, TRKR_PLUGHOST: join(here, '../helper/target/debug/examples', binary) };
  }
  const worker = new Worker(resolve(here, '../../../dist/audio-worker.js'), {
    workerData: { sampleRate: 44100, sink: { kind: 'clock', bufferFrames: 2048 }, commands: port2, wake: wake.buffer, pluginAudio },
    transferList: [port2], env,
  });
  function send(message) {
    port1.postMessage(message);
    Atomics.add(wake, 0, 1);
    Atomics.notify(wake, 0);
  }

  const warnings = [];
  const levels = [];
  let editing;
  let underruns = 0;
  let timer;
  const exit = once(worker, 'exit');
  try {
    await new Promise((done, reject) => {
      timer = setTimeout(() => reject(new Error('worker stalled')), 7000);
      worker.on('error', reject);
      worker.on('message', (message) => {
        if (message.type === 'ready') {
          send({ type: 'load', song });
          send({ type: 'play', loop: false });
        }
        if (message.type === 'warning') warnings.push(message.message);
        if (message.type === 'error') reject(new Error(message.message));
        if (message.type !== 'status') return;
        underruns = message.underruns;
        if (message.playing) {
          levels.push(message.levels);
          if (edit && !editing && levels.length >= 3 && message.levels[0] > 0) {
            editing = edit(levels).catch(reject);
          }
        }
        else if (levels.length) done();
      });
    });
    if (edit) {
      assert(editing, 'no note to edit');
      await editing;
    }
  } finally {
    clearTimeout(timer);
    send({ type: 'close' });
    port1.close();
    const stop = setTimeout(() => worker.terminate(), 2000);
    const [code] = await exit;
    clearTimeout(stop);
    assert.equal(code, 0, 'worker did not shut down cleanly');
  }
  if (fault) {
    assert.equal(warnings.length, 1, warnings.join('\n'));
    assert.match(warnings[0], fault === 'hang' ? /timed out/ : /exited \(42\)/);
    const gap = levels.findIndex(([a, b]) => a === 0 && b > 0);
    assert(gap > 0 && levels.slice(0, gap).some(([a, b]) => a > 0 && b > 0));
    assert(levels.slice(gap).some(([a, b]) => a > 0 && b > 0), 'expected recovery on the next note');
  } else {
    assert.deepEqual(warnings, []);
    assert(levels.some(([a, b]) => a > 0 && b > 0));
    assert(levels.slice(-3).every(([a, b]) => a === 0 && b === 0));
  }
  process.stdout.write(`Silent live test (${fault ?? song.instruments[1].name}) passed, ${underruns} engine underruns.\n`);
}
