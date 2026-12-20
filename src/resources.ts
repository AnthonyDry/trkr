// The files that ship with trkr besides the code: the example songs in
// examples/ and the guides in docs/. They are found from this module's own
// location, so they work from a git checkout and from an npm install alike:
// in the bundle this code is dist/cli.js, in tests it is src/resources.ts,
// and the package root is one folder up from either.

import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export interface ExampleSong {
  name: string;
  summary: string;
}

/** The example songs, in the order `trkr examples` lists them. */
export const EXAMPLE_SONGS: readonly ExampleSong[] = [
  { name: 'chip-quest', summary: 'chiptune: pulse, wave and noise, the Chip kit, every pattern command' },
  { name: '808-nights', summary: 'slow jam: FM bass and bell, a chorus pad, delay and reverb, the 808 kit' },
  { name: 'acid-909', summary: 'acid: a resonant filter line with slides, drive, bitcrush, sidechain ducking, the 909 kit' },
  { name: 'dusty-tape', summary: 'lo-fi: a sample, bitcrush and decimate, FM tines, a tape stop, Lo-fi Dust' },
  { name: 'analog-drive', summary: 'synthwave: analog bass, lead and pad, the ladder filter, glide, the 808 kit' },
];

export interface Guide {
  name: string;
  title: string;
  /** Relative to the package root, with forward slashes. */
  file: string;
}

/** The guides `trkr docs` shows: the tutorial, then one per example song. */
export const GUIDES: readonly Guide[] = [
  { name: 'first-song', title: 'Your first song: a ten-minute tutorial', file: 'docs/first-song.md' },
  ...EXAMPLE_SONGS.map((e) => ({ name: e.name, title: `Inside ${e.name}: ${e.summary}`, file: `docs/examples/${e.name}.md` })),
];

/** The folder trkr is installed in (or checked out to). */
export function packageRoot(): string {
  return fileURLToPath(new URL('..', import.meta.url));
}

export function findExample(name: string): ExampleSong | undefined {
  return EXAMPLE_SONGS.find((e) => e.name === name);
}

export function findGuide(name: string): Guide | undefined {
  return GUIDES.find((g) => g.name === name);
}

export function examplePath(root: string, name: string): string {
  return join(root, 'examples', `${name}.trkr`);
}

export function guidePath(root: string, guide: Guide): string {
  return join(root, ...guide.file.split('/'));
}
