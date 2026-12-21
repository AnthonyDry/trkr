// The audio worker: runs the engine away from the UI thread and keeps the
// output topped up, so screen redraws and key handling can't cause dropouts.
//
// It does not use Node timers to wake up: under load, setInterval was seen
// waking up to 90 ms late, longer than the whole output buffer, while a
// blocking Atomics.wait stayed within 18 ms. So the worker loops, waiting on
// a shared "wake" counter that the UI thread bumps after each command, and
// reads commands with receiveMessageOnPort instead of event-loop listeners.
// Every SLICE_MS it lets the event loop run briefly, which the pipe output
// needs to flush data to its player.

import { parentPort, receiveMessageOnPort, workerData } from 'node:worker_threads';
import { EngineHost } from './host';
import { loadPluginAudio, type PluginAudioHost } from './plugin-audio';
import { spawnFirst } from './out-pipe';
import { STATUS_INTERVAL_MS, type FromEngine, type ToEngine, type WorkerData } from './protocol';
import { ClockSink, PipeSink, RingSink, type Sink } from './sinks';

const SLICE_MS = 20;

if (!parentPort) throw new Error('worker.ts must run in a worker thread');
const port = parentPort;
const { sampleRate, sink: sinkConfig, commands, wake: wakeBuffer, pluginAudio = [] } = workerData as WorkerData;
const wake = new Int32Array(wakeBuffer);
const post = (message: FromEngine) => port.postMessage(message);

async function createSink(): Promise<{ sink: Sink; output: string; bufferFrames: number }> {
  switch (sinkConfig.kind) {
    case 'ring': {
      const sink = new RingSink(sinkConfig.buffer);
      return { sink, output: 'webaudio', bufferFrames: sink.writable() };
    }
    case 'clock':
      return { sink: new ClockSink(sampleRate, sinkConfig.bufferFrames), output: 'none', bufferFrames: sinkConfig.bufferFrames };
    case 'pipe': {
      const { child, command } = await spawnFirst(sinkConfig.commands);
      let closing = false;
      child.once('exit', (code) => {
        if (!closing) post({ type: 'error', message: `${command.name} stopped unexpectedly (exit code ${code})` });
      });
      child.stdin!.on('error', () => {}); // reported through 'exit'
      const sink = new PipeSink(child.stdin!, sampleRate, sinkConfig.bufferFrames, () => {
        closing = true;
        child.kill();
      });
      return { sink, output: command.name, bufferFrames: sinkConfig.bufferFrames };
    }
  }
}

function run(host: EngineHost, waitMs: number, plugins: PluginAudioHost): void {
  let preparing: Promise<void> | undefined;
  const deferred: ToEngine[] = [];
  let nextStatus = performance.now();
  const slice = () => {
    const sliceEnd = performance.now() + SLICE_MS;
    do {
      const seen = Atomics.load(wake, 0);
      // Keep the sink fed with silence during setup. A close or replacement
      // song must still get through if a native instrument is slow to start.
      if (!preparing && deferred.length) {
        for (const message of deferred) host.handle(message);
        deferred.length = 0;
      }
      for (let m = receiveMessageOnPort(commands); m; m = receiveMessageOnPort(commands)) {
        const message = m.message as ToEngine;
        if (message.type === 'load') {
          deferred.length = 0;
          const setup = plugins.prepareLive(message.song, sampleRate);
          preparing = setup;
          void setup?.then(() => {
            if (preparing === setup) preparing = undefined;
          });
        } else if (preparing && message.type !== 'close' && message.type !== 'kit') {
          // Kit data is cached across songs and sent only once, so never defer it.
          deferred.push(message);
          continue;
        }
        host.handle(message);
        if (message.type === 'close') {
          plugins.closeLive();
          commands.close();
          port.close();
          return;
        }
      }
      // A slow instrument may never catch up with the sink. Check for stop
      // and close commands between batches even if the sink stays writable.
      const more = host.pump(4);
      const now = performance.now();
      if (now >= nextStatus) {
        post({ type: 'status', ...host.status() });
        nextStatus = now + STATUS_INTERVAL_MS;
      }
      if (!more) Atomics.wait(wake, 0, seen, waitMs);
    } while (performance.now() < sliceEnd);
    setImmediate(slice);
  };
  slice();
}

try {
  // Before the sink opens, so the output doesn't sit waiting for the imports.
  const plugins = await loadPluginAudio(pluginAudio, (message) => post({ type: 'warning', message }));
  const { sink, output, bufferFrames } = await createSink();
  const host = new EngineHost(sink, sampleRate, plugins);
  // Wake at least four times per buffer, so the output never drops below 3/4 full.
  const waitMs = Math.max(1, Math.min(20, Math.floor((bufferFrames / sampleRate) * 250)));
  post({ type: 'ready', output });
  run(host, waitMs, plugins);
} catch (err) {
  post({ type: 'error', message: (err as Error).message });
  port.close();
}
