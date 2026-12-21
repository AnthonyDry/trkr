import { Buffer } from 'node:buffer';
import { isAbsolute } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';
import { isMainThread, Worker } from 'node:worker_threads';

import { serveEditors } from './live-editor.js';

const tracks = new Map();
const live = !isMainThread;
// Keep an editor alive if a pattern switches instruments on its track.
const parked = Symbol('editor');
const LIVE_WAIT_MS = 8;
const STARTUP_MS = 3000;
let warn;
if (live && process.platform === 'darwin') serveEditors(tracks);

// Each helper owns a separate response buffer. A late reply from a failed
// helper can never be mistaken for a block from its replacement.
class Track {
  status = new Int32Array(new SharedArrayBuffer(4));
  samples = Buffer.from(new SharedArrayBuffer(4096 * 8));
  request = Buffer.alloc(8);
  ready = !live;
  closed = false;

  constructor(rate, id, state) {
    this.id = id;
    this.state = state;
    this.worker = new Worker(new URL('./pipe.js', import.meta.url), {
      workerData: { rate, id, state, live, status: this.status, samples: this.samples },
    });
    this.worker.on('message', (result) => {
      if (!this.editor) return;
      if (result.state) this.state = result.state;
      this.editor.reply(result);
      this.editor = undefined;
      if (tracks.get(parked) === this) {
        tracks.delete(parked);
        this.close();
      } else if (result.error) this.close();
    });
    this.worker.on('error', (error) => { this.error = error; this.close(); });
    if (!live) {
      this.worker.unref();
      this.onExit = () => this.close();
      process.once('beforeExit', this.onExit);
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    if (tracks.get(parked) === this) tracks.delete(parked);
    this.editor?.reply({ error: 'Editor disconnected. Previous sound kept.' });
    this.editor = undefined;
    if (this.onExit) process.off('beforeExit', this.onExit);
    this.worker.ref();
    this.worker.postMessage(null);
  }

  send(frames, action, note, bend, settings) {
    this.request.writeUInt16LE(frames);
    this.request[2] = action === 1 && settings ? 3 : action;
    this.request[3] = note;
    this.request.writeFloatLE(bend, 4);
    Atomics.store(this.status, 0, 0);
    this.worker.postMessage(this.request[2] === 3 ? Buffer.concat([this.request, settings]) : this.request);
  }

  result(wait) {
    if (wait === 'timed-out') throw new Error('Virtual helper timed out');
    const result = Atomics.load(this.status, 0);
    if (result < 0) throw new Error(this.samples.toString('utf8', 0, -result));
    return result;
  }

  async prepare() {
    // Exercise the entire pipe before the first note. Note-on resets the synth.
    this.send(128, 0, 0, 0);
    try {
      this.result(await Atomics.waitAsync(this.status, 0, 0, STARTUP_MS).value);
      this.ready = true;
    } catch (error) {
      this.error = error;
      this.close();
    }
  }

  render(left, right, frames, action, note, bend, settings) {
    if (this.error) throw this.error;
    if (frames < 1 || frames > 4096) throw new Error('invalid block size');
    this.send(frames, action, note, bend, settings);
    // Loading Cocoa views can briefly contend with rendering inside the AU.
    const deadline = this.id.startsWith('au:aumu:') ? 16 : LIVE_WAIT_MS;
    const result = this.result(Atomics.wait(this.status, 0, 0, live ? deadline : 10000));
    for (let i = 0; i < frames; i++) {
      left[i] = this.samples.readFloatLE(i * 4);
      right[i] = this.samples.readFloatLE((frames + i) * 4);
    }
    return result === 2;
  }
}

function settingsFor(params) {
  const pairs = Object.entries(params).filter(([key, value]) =>
    /^p[0-9]+$/.test(key) && Number(key.slice(1)) < 0xffffffff && Number.isInteger(value) && value >= 0 && value <= 100
  ).slice(0, 8);
  if (!pairs.length) return;
  const data = Buffer.alloc(1 + pairs.length * 5);
  data[0] = pairs.length;
  pairs.forEach(([key, value], i) => {
    data.writeUInt32LE(Number(key.slice(1)), 1 + i * 5);
    data[5 + i * 5] = value;
  });
  return data;
}

function start(track, rate, id, state, slot) {
  if (!isAbsolute(process.env.TRKR_PLUGHOST ?? '')) throw new Error('Set TRKR_PLUGHOST to the absolute helper path');
  const previous = tracks.get(track);
  if (previous?.editor) {
    previous.owner = track;
    tracks.set(parked, previous);
  } else previous?.close();
  const helper = new Track(rate, id, state);
  helper.slot = slot;
  tracks.set(track, helper);
  if (live) helper.setup = helper.prepare();
  return helper;
}

export async function prepareLive(context) {
  warn = context.warn;
  const sources = context.sources.filter(({ id }) => id);
  if (sources.length) sources.push({ ...sources[0], track: -1 });
  await Promise.all(sources.map(({ track, slot, id, state }) => start(track, context.sampleRate, id, state, slot).setup));
}

export function closeLive() {
  for (const helper of tracks.values()) helper.close();
  tracks.clear();
}

export function createVoice(inst, ctx) {
  if (inst.instrument !== 'virtual' && inst.instrument !== 'clap') return null;
  const id = inst.params.id;
  if (typeof id !== 'string' || !id) return null;
  const pending = tracks.get(parked);
  if (pending?.slot === ctx.slot && pending.owner === ctx.track && pending.id === id) {
    tracks.delete(parked);
    tracks.get(ctx.track)?.close();
    tracks.set(ctx.track, pending);
  }
  const current = tracks.get(ctx.track);
  // The user may have scanned since a cold song load missed this synth.
  const retry = current?.error && !current.ready && !current.retried;
  const reuse = current?.id === id && current.state === inst.state && !retry && !current.closed &&
    (!current.editor || current.slot === ctx.slot);
  const track = reuse ? current : start(ctx.track, ctx.sampleRate, id, inst.state, ctx.slot);
  track.slot = ctx.slot;
  if (retry && current.id === id) track.retried = true;
  const settings = inst.state ? undefined : settingsFor(inst.params);
  if (track.disabled) return null;
  let note;
  let action = 0;
  let held = false;
  return {
    active: true,
    bend: 0,
    noteOn(key) {
      note = Math.max(0, Math.min(127, key));
      action = 1;
      held = true;
    },
    noteOff() {
      held = false;
      action = 2;
    },
    render(left, right, frames) {
      if (track.closed && !track.error) {
        this.active = false;
        return;
      }
      // A newly edited track or a replacement may still be starting.
      if (!track.ready && !track.error) {
        if (!held) this.active = false;
        return;
      }
      try {
        const sleeping = track.render(left, right, frames, action, note, this.bend, settings);
        action = 0;
        if (!held && sleeping) this.active = false;
      } catch (error) {
        track.close();
        if (!live || !warn) throw error;
        this.active = false;
        track.disabled = true;
        const label = ctx.track < 0 ? 'Preview' : `Track ${ctx.track + 1}`;
        // One automatic retry per track per song. Never replay a stale note.
        if (track.ready && !track.retried) {
          start(ctx.track, ctx.sampleRate, id, inst.state, ctx.slot).retried = true;
          warn(`${label}: ${error.message}. Restarting for the next note.`);
        } else {
          warn(`${label}: ${error.message}. Silent until the song is reopened.`);
        }
      }
    },
  };
}
