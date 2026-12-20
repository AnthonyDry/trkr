// The UI thread's handle on live playback: picks an output, starts the audio
// worker, and turns method calls into messages. Status comes back about 30
// times a second through onStatus.

import { fileURLToPath } from 'node:url';
import { MessageChannel, Worker, type MessagePort } from 'node:worker_threads';
import type { SongEdit } from '../core/edits';
import type { Instrument, Song } from '../core/song';
import { renderedKit } from '../engine/kits/bank';
import type { SongPosition } from '../engine/sequencer';
import type { AudioConfig, Backend } from '../config';
import { pipeCommand } from './out-pipe';
import { loadWebAudio, openWebAudio, type WebAudioOutput } from './out-webaudio';
import type { EngineStatus, FromEngine, SinkConfig, ToEngine, WorkerData } from './protocol';
import { createRingBuffer } from './ring';

export interface PlayerOptions {
  audio: AudioConfig;
  onStatus?: (status: EngineStatus) => void;
  onError?: (message: string) => void;
  /** A problem that doesn't stop playback, such as a plugin that threw. */
  onWarning?: (message: string) => void;
  /** Plugins' audio modules for the worker to load, for plugin instruments. */
  pluginAudio?: { plugin: string; url: string }[];
  /** Built files; the defaults are next to the bundle. */
  workerUrl?: URL;
  workletUrl?: URL;
}

const CLOSE_TIMEOUT_MS = 1000;

export class AudioOutputError extends Error {
  override name = 'AudioOutputError';
}

export class Player {
  private readonly sentKits = new Set<string>();
  private lastStatus: EngineStatus | null = null;

  private readonly wake: Int32Array;

  private constructor(
    private readonly worker: Worker,
    private readonly commands: MessagePort,
    wake: SharedArrayBuffer,
    private readonly webaudio: WebAudioOutput | null,
    /** The output in use, e.g. "webaudio (MacBook Pro Speakers)" or "sox". */
    readonly output: string,
    readonly sampleRate: number,
  ) {
    this.wake = new Int32Array(wake);
  }

  static async open(song: Song, options: PlayerOptions): Promise<Player> {
    const { audio } = options;
    const workerUrl = options.workerUrl ?? new URL('./audio-worker.js', import.meta.url);
    const workletUrl = options.workletUrl ?? new URL('./ring-processor.js', import.meta.url);
    const failures: string[] = [];

    for (const backend of backendsToTry(audio.backend)) {
      let webaudio: WebAudioOutput | null = null;
      let sink: SinkConfig;
      let sampleRate = audio.sampleRate;
      try {
        if (backend === 'webaudio') {
          const buffer = createRingBuffer(audio.bufferFrames);
          webaudio = await openWebAudio({
            lib: await loadWebAudio(),
            sampleRate,
            device: audio.device,
            buffer,
            workletPath: fileURLToPath(workletUrl),
          });
          sampleRate = webaudio.sampleRate;
          sink = { kind: 'ring', buffer };
        } else if (backend === 'none') {
          sink = { kind: 'clock', bufferFrames: audio.bufferFrames };
        } else {
          sink = { kind: 'pipe', commands: [pipeCommand(backend, sampleRate)], bufferFrames: audio.bufferFrames };
        }
        const { port1, port2 } = new MessageChannel();
        const wake = new SharedArrayBuffer(4);
        const workerData: WorkerData = { sampleRate, sink, commands: port2, wake, pluginAudio: options.pluginAudio ?? [] };
        const worker = new Worker(workerUrl, { workerData, transferList: [port2] });
        const output = await waitForReady(worker);
        const name = webaudio ? `${output} (${webaudio.deviceName})` : output;
        const player = new Player(worker, port1, wake, webaudio, name, sampleRate);
        player.listen(options);
        player.sendKits(song.instruments);
        player.send({ type: 'load', song });
        return player;
      } catch (err) {
        await webaudio?.close();
        failures.push(`${backend}: ${(err as Error).message}`);
      }
    }
    throw new AudioOutputError(`Could not open an audio output.\n  ${failures.join('\n  ')}`);
  }

  /** With patternLoop, repeats the pattern at `from` instead of playing on through the song. */
  play(from?: SongPosition, loop = true, patternLoop = false): void {
    this.send({ type: 'play', from, loop, patternLoop });
  }

  stop(): void {
    this.send({ type: 'stop' });
  }

  seek(to: SongPosition): void {
    this.send({ type: 'seek', to });
  }

  /** Plays one note on the instrument in `slot`, or on `instrument` if given, for previewing it. */
  preview(slot: number, note: number, instrument?: Instrument): void {
    if (instrument) this.sendKits([instrument]);
    this.send({ type: 'preview', slot, note, instrument });
  }

  /** Replaces the worker's song with `song`, for a newly opened file. */
  load(song: Song): void {
    this.stop();
    this.sendKits(song.instruments);
    this.send({ type: 'load', song });
  }

  /** Apply the same edit to the UI's own song; the worker keeps a copy. */
  edit(edit: SongEdit): void {
    if (edit.kind === 'setInstrument' && edit.instrument) this.sendKits([edit.instrument]);
    this.send({ type: 'edit', edit });
  }

  /**
   * Renders any kit the worker doesn't have yet, here on the UI thread, and
   * sends its drums ahead. Rendering takes tens of milliseconds: a pause in
   * the UI is fine, a pause in the audio worker would be a dropout.
   */
  private sendKits(instruments: (Instrument | null)[]): void {
    for (const inst of instruments) {
      if (inst?.kind !== 'kit') continue;
      const key = `${inst.kit.id}@${inst.kit.version}`;
      if (this.sentKits.has(key)) continue;
      const rendered = renderedKit(inst.kit, this.sampleRate);
      if (!rendered) continue;
      this.sentKits.add(key);
      this.send({ type: 'kit', id: inst.kit.id, version: inst.kit.version, drums: rendered.drums });
    }
  }

  get status(): EngineStatus | null {
    return this.lastStatus;
  }

  /**
   * Dropouts so far: the engine falling behind, and the sound card running
   * dry (null when there is no sound card to ask).
   */
  get underruns(): { engine: number; device: number | null } {
    return { engine: this.lastStatus?.underruns ?? 0, device: this.webaudio?.deviceUnderruns() ?? null };
  }

  async close(): Promise<void> {
    const exited = new Promise<void>((resolve) => this.worker.once('exit', () => resolve()));
    this.send({ type: 'close' });
    const timer = setTimeout(() => void this.worker.terminate(), CLOSE_TIMEOUT_MS);
    await exited;
    clearTimeout(timer);
    this.commands.close();
    await this.webaudio?.close();
  }

  private send(message: ToEngine): void {
    this.commands.postMessage(message);
    Atomics.add(this.wake, 0, 1);
    Atomics.notify(this.wake, 0);
  }

  private listen(options: PlayerOptions): void {
    this.worker.on('message', (message: FromEngine) => {
      if (message.type === 'status') {
        const status = statusFrom(message);
        this.lastStatus = status;
        options.onStatus?.(status);
      } else if (message.type === 'error') {
        options.onError?.(message.message);
      } else if (message.type === 'warning') {
        options.onWarning?.(message.message);
      }
    });
    this.worker.on('error', (err) => options.onError?.(err.message));
  }
}

/** The status in a worker's message, without the message's type. Every field must be copied here. */
export function statusFrom(message: { type: 'status' } & EngineStatus): EngineStatus {
  return {
    playing: message.playing,
    position: message.position,
    levels: message.levels,
    ducks: message.ducks,
    underruns: message.underruns,
    wave: message.wave,
    peakLeft: message.peakLeft,
    peakRight: message.peakRight,
    limiterGain: message.limiterGain,
  };
}

function backendsToTry(backend: Backend): Exclude<Backend, 'auto'>[] {
  return backend === 'auto' ? ['webaudio', 'sox', 'aplay'] : [backend];
}

function waitForReady(worker: Worker): Promise<string> {
  return new Promise((resolve, reject) => {
    const onMessage = (message: FromEngine) => {
      if (message.type === 'ready') {
        worker.off('message', onMessage);
        resolve(message.output);
      } else if (message.type === 'error') {
        worker.off('message', onMessage);
        void worker.terminate();
        reject(new Error(message.message));
      }
    };
    worker.on('message', onMessage);
    worker.once('error', reject);
  });
}

