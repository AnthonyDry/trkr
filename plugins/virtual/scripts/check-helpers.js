// Before publishing: every platform's helper is in bin/. A package
// without one would install fine and then fail on that platform.
import { existsSync } from 'node:fs';
import process from 'node:process';
import { HELPER_TARGETS, helperFile } from '../src/helper.js';

const missing = HELPER_TARGETS.filter((target) => {
  const [platform, arch] = target.split('-');
  return !existsSync(helperFile(platform, arch));
});
if (missing.length) {
  process.stderr.write(`Missing helpers: ${missing.join(', ')}\n`);
  process.exit(1);
}
process.stdout.write(`Helpers for ${HELPER_TARGETS.join(', ')}\n`);
