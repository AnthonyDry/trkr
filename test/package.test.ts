// What `npm pack` puts in the package: the CLI looks for the example songs
// and guides next to dist/, so they must ship with it.

import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { EXAMPLE_SONGS, GUIDES } from '../src/resources';

it('packs the example songs and every guide alongside the CLI', () => {
  const out = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: join(import.meta.dirname, '..'),
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  const files = new Set((JSON.parse(out) as { files: { path: string }[] }[])[0]!.files.map((f) => f.path));
  for (const e of EXAMPLE_SONGS) expect(files).toContain(`examples/${e.name}.json`);
  for (const g of GUIDES) expect(files).toContain(g.file);
  expect(files).toContain('README.md');
  // Nothing from the source or tests.
  expect([...files].filter((f) => f.startsWith('src/') || f.startsWith('test/'))).toEqual([]);
}, 30000);
