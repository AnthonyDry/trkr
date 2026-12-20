// @termtrkr/plugin-tools: pattern tools for trkr's Ctrl+T overlay.

import type { TrkrPlugin } from '@termtrkr/plugin-api';
import { arpeggiate } from './arpeggiate';
import { euclid } from './euclid';
import { humanize } from './humanize';
import { reverse } from './reverse';

export const TOOLS = [euclid, arpeggiate, humanize, reverse];

const plugin: TrkrPlugin = {
  activate(host) {
    for (const tool of TOOLS) host.registerPatternTool(tool);
  },
};

export default plugin;
