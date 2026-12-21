// The guide `trkr docs tools` shows must describe the tools as they are.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { parseManifest } from '../../../src/plugins/manifest';
import { TOOLS } from '../src/index';

const root = join(import.meta.dirname, '..');
const manifest = parseManifest(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')));

it('ships its guide in the package', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { files: string[] };
  expect(manifest.docs.map((d) => d.name)).toEqual(['tools']);
  expect(pkg.files).toContain(manifest.docs[0]!.file.split('/')[0]);
});

it('names every tool, setting and choice', () => {
  const text = readFileSync(join(root, manifest.docs[0]!.file), 'utf8');
  expect(text).toContain('trkr plugin add tools');
  for (const tool of TOOLS) {
    expect(text, tool.name).toContain(`## ${tool.name}`);
    for (const param of tool.params ?? []) {
      expect(text, `${tool.name}: ${param.name}`).toContain(`**${param.name}**`);
      if (param.kind === 'choice') for (const option of param.options) expect(text, option).toContain(option);
    }
  }
});
