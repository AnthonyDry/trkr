// The fallback output: raw 16-bit PCM piped into sox or aplay, for when the
// native audio module will not load.

import { spawn, type ChildProcess } from 'node:child_process';
import type { PipeCommand } from './protocol';

export type PipePlayer = 'sox' | 'aplay';

export function pipeCommand(player: PipePlayer, sampleRate: number): PipeCommand {
  const rate = String(sampleRate);
  return player === 'sox'
    ? { name: 'sox', file: 'sox', args: ['-q', '-t', 'raw', '-r', rate, '-e', 'signed-integer', '-b', '16', '-c', '2', '-L', '-', '-d'] }
    : { name: 'aplay', file: 'aplay', args: ['-q', '-t', 'raw', '-f', 'S16_LE', '-r', rate, '-c', '2', '-'] };
}

/** Starts the first command that exists. Rejects if none of them can be started. */
export async function spawnFirst(commands: PipeCommand[]): Promise<{ child: ChildProcess; command: PipeCommand }> {
  for (const command of commands) {
    const child = spawn(command.file, command.args, { stdio: ['pipe', 'ignore', 'pipe'] });
    const started = await new Promise<boolean>((resolve) => {
      child.once('spawn', () => resolve(true));
      child.once('error', () => resolve(false));
    });
    if (started) return { child, command };
  }
  throw new Error(`No audio player found (tried ${commands.map((c) => c.name).join(', ')})`);
}
