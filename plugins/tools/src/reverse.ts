// Plays the block backwards: each track's rows in reverse order.

import type { PatternTool } from '@termtrkr/plugin-api';
import { byColumn } from './cells';

export const reverse: PatternTool = {
  id: 'reverse',
  name: 'Reverse',
  description: "Reverses the order of the rows in each track of the block.",
  run: ({ cells }) => byColumn(cells, (column) => [...column].reverse()),
};
