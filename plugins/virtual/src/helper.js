// Finds trkr-plughost, the native program that hosts the synths. The
// published package carries one prebuilt per platform in bin/; developers
// point TRKR_PLUGHOST at their own build instead.
import { accessSync, chmodSync, constants, existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import process from 'node:process';

/** The platforms the release workflow builds a helper for. Not Intel Macs. */
export const HELPER_TARGETS = ['darwin-arm64', 'linux-x64', 'win32-x64'];

const packageDir = join(import.meta.dirname, '..');

/** Where the prebuilt helper for a platform lives in the package. */
export function helperFile(platform = process.platform, arch = process.arch, dir = packageDir) {
  return join(dir, 'bin', `${platform}-${arch}`, platform === 'win32' ? 'trkr-plughost.exe' : 'trkr-plughost');
}

/**
 * The helper to run: TRKR_PLUGHOST when set, else the prebuilt one.
 * Throws a message for the status bar when there is none.
 */
export function helperPath({ env = process.env, platform = process.platform, arch = process.arch, dir = packageDir, exists = existsSync } = {}) {
  if (env.TRKR_PLUGHOST) {
    if (!isAbsolute(env.TRKR_PLUGHOST)) throw new Error('TRKR_PLUGHOST must be an absolute path.');
    return env.TRKR_PLUGHOST;
  }
  const file = helperFile(platform, arch, dir);
  if (!exists(file)) {
    if (platform === 'darwin' && arch === 'x64') {
      throw new Error('Virtual needs an Apple Silicon Mac. On an Intel Mac, build the helper and set TRKR_PLUGHOST (see trkr docs virtual).');
    }
    throw new Error(`Virtual has no helper for ${platform}-${arch}. Build one and set TRKR_PLUGHOST (see trkr docs virtual).`);
  }
  if (platform !== 'win32') executable(file);
  return file;
}

// Some ways of copying a package lose the executable bit. Put it back
// rather than fail; the folder is the user's own plugins folder.
function executable(file) {
  try {
    accessSync(file, constants.X_OK);
  } catch {
    try {
      chmodSync(file, 0o755);
    } catch {
      // Spawning reports the real problem.
    }
  }
}
