// CI: finds the helper of the virtual plugin installed in a plugins folder
// (the argument) the way the plugin does, and checks that it runs here.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

const folder = process.argv[2];
if (!folder) throw new Error('usage: check-install.js <plugins folder>');
const helper = join(folder, 'node_modules', '@termtrkr', 'plugin-virtual', 'src', 'helper.js');
const { helperPath } = await import(pathToFileURL(helper).href);
const path = helperPath({ env: {} });
// With no arguments the helper says what it is missing and exits: enough
// to show it starts, with every library it links against.
const run = spawnSync(path, [], { encoding: 'utf8', timeout: 10000 });
if (!/missing sample rate/.test(run.stderr ?? '')) {
  process.stderr.write(`${path} did not run: ${run.error?.message ?? run.stderr}\n`);
  process.exit(1);
}
process.stdout.write(`${path} runs\n`);
