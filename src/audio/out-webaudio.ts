// The main output: node-web-audio-api with an AudioWorklet that reads the
// engine worker's ring buffer. The library is loaded lazily, so a failure to
// load its native module can fall back to a pipe output.

import { readFile } from 'node:fs/promises';
import { RING_PROCESSOR } from './protocol';

// The library's own types lean on DOM globals; these are the parts we use.
interface AudioContextLike {
  readonly sampleRate: number;
  readonly destination: unknown;
  readonly audioWorklet: { addModule(path: string): Promise<void> };
  readonly playbackStats?: { readonly underrunEvents: number };
  close(): Promise<void>;
}

interface AudioNodeLike {
  connect(destination: unknown): unknown;
  disconnect(): void;
}

export interface OutputDevice {
  deviceId: string;
  label: string;
}

interface WebAudioLib {
  AudioContext: new (options: { sampleRate: number; latencyHint: string; sinkId: string | { type: 'none' } }) => AudioContextLike;
  AudioWorkletNode: new (
    context: AudioContextLike,
    name: string,
    options: { numberOfInputs: number; outputChannelCount: number[]; processorOptions: { buffer: SharedArrayBuffer } },
  ) => AudioNodeLike;
  mediaDevices: { enumerateDevices(): Promise<(OutputDevice & { kind: string })[]> };
}

export async function loadWebAudio(): Promise<WebAudioLib> {
  return (await import('node-web-audio-api')) as unknown as WebAudioLib;
}

/**
 * What to hand `audioWorklet.addModule()` for the worklet file. The library
 * imports a file path as given, and on Windows Node refuses an absolute
 * path such as D:\\trkr\\ring-processor.js as a module specifier. So on
 * Windows the code goes as a blob: URL instead, which the library imports
 * as data. That only works because the worklet bundle has no imports.
 * Call `release()` once the module is added.
 */
export async function workletModule(path: string, platform: NodeJS.Platform = process.platform): Promise<{ url: string; release: () => void }> {
  if (platform !== 'win32') return { url: path, release: () => {} };
  const code = await readFile(path, 'utf8');
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  return { url, release: () => URL.revokeObjectURL(url) };
}

export async function listOutputDevices(lib: WebAudioLib): Promise<OutputDevice[]> {
  const devices = await lib.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === 'audiooutput').map(({ deviceId, label }) => ({ deviceId, label }));
}

/** Matches a configured device by id, then by name (case ignored, partial). */
export function findDevice(devices: OutputDevice[], wanted: string): OutputDevice | undefined {
  const lower = wanted.toLowerCase();
  return (
    devices.find((d) => d.deviceId === wanted) ??
    devices.find((d) => d.label.toLowerCase() === lower) ??
    devices.find((d) => d.label.toLowerCase().includes(lower))
  );
}

export interface WebAudioOutput {
  readonly sampleRate: number;
  readonly deviceName: string;
  /**
   * Times the sound card itself ran dry, as reported by the audio backend.
   * Null with no sound card: the library's silent output reports underruns
   * at random even with nothing connected, so its count means nothing.
   */
  deviceUnderruns(): number | null;
  close(): Promise<void>;
}

export async function openWebAudio(options: {
  lib: WebAudioLib;
  sampleRate: number;
  device: string | null; // null = the system default; 'none' = no sound card
  buffer: SharedArrayBuffer;
  workletPath: string;
}): Promise<WebAudioOutput> {
  const { lib, device } = options;
  let sinkId: string | { type: 'none' } = '';
  let deviceName = 'default device';
  if (device === 'none') {
    sinkId = { type: 'none' };
    deviceName = 'no device';
  } else if (device) {
    const devices = await listOutputDevices(lib);
    const found = findDevice(devices, device);
    if (!found) {
      throw new Error(`No output device matches "${device}". Devices: ${devices.map((d) => d.label).join(', ')}`);
    }
    sinkId = found.deviceId;
    deviceName = found.label;
  }

  const context = new lib.AudioContext({ sampleRate: options.sampleRate, latencyHint: 'interactive', sinkId });
  try {
    const module = await workletModule(options.workletPath);
    try {
      await context.audioWorklet.addModule(module.url);
    } finally {
      module.release();
    }
    const node = new lib.AudioWorkletNode(context, RING_PROCESSOR, {
      numberOfInputs: 0,
      outputChannelCount: [2],
      processorOptions: { buffer: options.buffer },
    });
    node.connect(context.destination);
    return {
      sampleRate: context.sampleRate,
      deviceName,
      deviceUnderruns: () => (device === 'none' ? null : (context.playbackStats?.underrunEvents ?? 0)),
      close: async () => {
        node.disconnect();
        await context.close();
      },
    };
  } catch (err) {
    await context.close();
    throw err;
  }
}
