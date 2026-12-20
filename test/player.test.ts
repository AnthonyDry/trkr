import { describe, expect, it } from 'vitest';
import { statusFrom } from '../src/audio/player';
import type { EngineStatus } from '../src/audio/protocol';

describe('Player status', () => {
  it('passes every status field from the worker through, and drops the message type', () => {
    const status: EngineStatus = {
      playing: true,
      position: { order: 2, row: 5 },
      levels: [0.5, 0, 0, 0, 0, 0.25],
      ducks: [1, 0.5, 1, 1, 1, 1],
      underruns: 3,
      wave: [0, 0.5, -0.5, 1],
      peakLeft: 0.8,
      peakRight: 0.6,
      limiterGain: 0.75,
    };
    expect(statusFrom({ type: 'status', ...status })).toEqual(status);
  });
});
