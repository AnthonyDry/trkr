// PluginVoice.render is synchronous. A separate worker drains the child's
// pipes while the caller waits for exactly one reply.
import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import process from 'node:process';
import { setTimeout } from 'node:timers';
import { parentPort, workerData } from 'node:worker_threads';

import { library } from './catalog.js';
import { helperPath } from './helper.js';

const { rate, status, samples, id, state, live } = workerData;
const source = library(id);
if (!source) {
  const reason = process.env.TRKR_CLAP_ID ? 'song instrument does not match TRKR_CLAP_ID' : 'Virtual synth missing. Rescan in Virtual.';
  parentPort.once('message', (request) => {
    if (request) {
      samples.set(Buffer.from(reason));
      Atomics.store(status, 0, -reason.length);
      Atomics.notify(status, 0);
    }
  });
} else {
  connect(source);
}

function connect({ path, format }) {
  const data = Buffer.from(state ?? '', 'base64');
  const shared = live && format === 'AU' && process.platform === 'darwin';
  const child = spawn(helperPath(), [String(rate)], {
    stdio: shared ? ['pipe', 'pipe', 'pipe', 'pipe', 'pipe'] : 'pipe',
    env: { ...process.env, TRKR_LIVE_AU: shared ? '1' : '0', TRKR_STATE_SIZE: String(data.length), TRKR_PLUGIN_ID: id, TRKR_PLUGIN_PATH: path, TRKR_PLUGIN_FORMAT: format },
  });
  let editor;
  let diagnostics = '';
  let failure;
  let expected = 0;
  let received = 0;
  const reply = Buffer.alloc(8 + samples.length);

  function finish(result) {
    expected = 0;
    Atomics.store(status, 0, result);
    Atomics.notify(status, 0);
  }

  function fail(message) {
    failure ??= message;
    if (editor) {
      parentPort.postMessage({ error: failure });
      editor = undefined;
    }
    if (expected) {
      const bytes = Buffer.from(failure).subarray(0, samples.length);
      samples.set(bytes);
      finish(-bytes.length);
    }
  }

  child.stderr.setEncoding('utf8').on('data', (text) => {
    diagnostics = (diagnostics + text).slice(-1024);
  });
  child.on('error', (error) => fail(error.message));
  child.stdin.on('error', (error) => fail(error.message));
  child.stderr.on('error', (error) => fail(error.message));
  child.stdout.on('error', (error) => fail(error.message));
  if (data.length) child.stdin.write(data);
  child.on('close', (code, signal) => {
    fail(diagnostics.trim() || `Virtual helper exited (${signal ?? code})`);
  });
  child.stdout.on('data', (chunk) => {
    if (received + chunk.length > expected) return fail('unexpected Virtual helper output');
    reply.set(chunk, received);
    received += chunk.length;
    if (received !== expected) return;
    const header = reply.toString('latin1', 0, 4);
    if ((header !== 'TRK1' && header !== 'SLP1') || reply.readUInt32LE(4) * 8 !== expected - 8) {
      return fail('invalid Virtual helper reply');
    }
    samples.set(reply.subarray(8, expected));
    finish(header === 'SLP1' ? 2 : 1);
  });

  // State can be many MB. Never mix it with the fixed-size audio replies.
  if (shared) {
    child.stdio[3].on('error', (e) => fail(e.message));
    child.stdio[4].on('error', (e) => fail(e.message));
    child.stdio[4].on('data', (bytes) => {
      if (!editor) return fail('Unexpected AU editor reply');
      editor.chunks.push(bytes);
      editor.length += bytes.length;
      if (editor.length < 8) return;
      if (!editor.size) {
        const header = Buffer.concat(editor.chunks, 8);
        editor.size = header.readUInt32LE(4) + 8;
        if (editor.size > 32 * 1024 * 1024 + 8) return fail('AU state too large');
      }
      if (editor.length < editor.size) return;
      const packet = Buffer.concat(editor.chunks);
      if (packet.length !== editor.size || packet.length === 8) return fail('Invalid AU state');
      const tag = packet.toString('ascii', 0, 4);
      if (tag === 'TRKS') parentPort.postMessage({ state: packet.subarray(8).toString('base64') });
      else parentPort.postMessage({ error: tag === 'FAIL' ? packet.subarray(8).toString() : 'Invalid AU reply' });
      editor = undefined;
    });
  }
  parentPort.on('message', (request) => {
    if (request === 'edit') {
      if (!shared || failure) return parentPort.postMessage({ error: failure || 'Editor unavailable' });
      editor = { chunks: [], length: 0 };
      child.stdio[3].write(Buffer.of(1));
      return;
    }
    if (!request) {
      parentPort.close();
      if (shared) child.stdio[3].end();
      child.stdin.end();
      setTimeout(() => child.kill('SIGKILL'), 200).unref();
      return;
    }
    expected = 8 + Buffer.from(request).readUInt16LE() * 8;
    received = 0;
    if (failure) return fail(failure);
    child.stdin.write(request);
  });
}
