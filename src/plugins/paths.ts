// Where installed plugins live. They are data, not settings, so they go in
// the data folder rather than next to config.json.

import { homedir } from 'node:os';
import { join } from 'node:path';

/** `$XDG_DATA_HOME/trkr/plugins` (else `~/.local/share/...`), or `%LOCALAPPDATA%\trkr\plugins` on Windows. */
export function pluginsDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = homedir()): string {
  if (platform === 'win32') return join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'trkr', 'plugins');
  return join(env.XDG_DATA_HOME || join(home, '.local', 'share'), 'trkr', 'plugins');
}
