// PluginVoice.render is synchronous. A separate worker drains the child's
// pipes while the caller waits for exactly one reply.
import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import process from 'node:process';
import { setTimeout } from 'node:timers';
import { parentPort, workerData } from 'node:worker_threads';

import { library } from './catalog.js';

const { rate, status, samples, id, state } = workerData;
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
  const child = spawn(process.env.TRKR_PLUGHOST, [String(rate)], {
    env: { ...process.env, TRKR_STATE_SIZE: String(data.length), TRKR_PLUGIN_ID: id, TRKR_PLUGIN_PATH: path, TRKR_PLUGIN_FORMAT: format },
  });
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

  parentPort.on('message', (request) => {
    if (!request) {
      parentPort.close();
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
