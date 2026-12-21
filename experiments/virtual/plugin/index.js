import { Buffer } from 'node:buffer';
import { execFile } from 'node:child_process';
import { isAbsolute } from 'node:path';
import process from 'node:process';
import { cached, library, scan } from './catalog.js';
import { requestEditor } from './live-editor.js';

async function edit({ params, state }, signal, slot) {
  if (process.platform !== 'darwin') throw new Error('Native editors currently require macOS');
  const source = library(params.id);
  if (!source) throw new Error('Synth missing. Rescan in Virtual.');
  if (source.format === 'AU' && Number.isInteger(slot)) {
    const result = await requestEditor(slot, params.id, signal, state);
    if (result) return result;
  }
  const helper = process.env.TRKR_PLUGHOST;
  if (!isAbsolute(helper ?? '')) throw new Error('Set TRKR_PLUGHOST to the absolute helper path.');
  const data = Buffer.from(state ?? '', 'base64');
  const legacy = Object.entries(params).filter(([key, v]) => /^p\d{1,10}$/.test(key) && Number.isInteger(v)).slice(0, 8);
  const env = { ...process.env, TRKR_PLUGIN_PATH: source.path, TRKR_PLUGIN_FORMAT: source.format,
    TRKR_PLUGIN_ID: params.id, TRKR_STATE_SIZE: String(data.length), TRKR_LEGACY: JSON.stringify(Object.fromEntries(legacy)) };
  return new Promise((resolve, reject) => {
    const child = execFile(helper, ['--edit'], { env, signal, killSignal: 'SIGKILL', encoding: 'buffer', maxBuffer: 32 * 1024 * 1024 + 8 },
      (error, stdout, stderr) => {
        if (error) {
          const reason = stderr.toString().trim().split('\n').at(-1).replace(/[\p{Cc}\p{Cf}]/gu, '');
          return reject(new Error(reason || 'Native editor failed. Previous sound kept.'));
        }
        if (stdout.length <= 8 || stdout.toString('ascii', 0, 4) !== 'TRKS' || stdout.readUInt32LE(4) !== stdout.length - 8) {
          return reject(new Error('Invalid plugin state. Previous sound kept.'));
        }
        resolve(stdout.subarray(8).toString('base64'));
      });
    child.stdin.on('error', (error) => { if (error.code !== 'EPIPE') reject(error); });
    child.stdin.end(data);
  });
}

export function activate(host) {
  host.registerInstrument({
    id: 'virtual',
    aliases: ['clap'],
    name: 'Virtual',
    description: '',
    catalog: { entries: cached(), scan, edit },
  });
}
