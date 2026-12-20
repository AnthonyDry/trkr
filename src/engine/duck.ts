// Sidechain ducking: a track dips in level while another track (its key)
// sounds, and comes back up over a number of rows. The key is the other
// track's own sound, so a soft kick ducks less than a loud one and a long
// note holds the duck down.

import { DEFAULT_DUCK_RELEASE, MAX_DUCK_DEPTH } from '../core/song';

/** How fast the duck comes in. Short, but long enough not to click. */
export const DUCK_ATTACK_SECONDS = 0.001;
/**
 * The key level that gives the full depth. A synth or a drum at full volume
 * is well above it, so their hits duck all the way; quieter keys duck less.
 */
export const DUCK_KNEE = 0.25;

/** Release time in frames: `rows` rows at the song's tempo. */
export function duckReleaseFrames(rows: number | undefined, bpm: number, rowsPerBeat: number, sampleRate: number): number {
  return Math.max(1, Math.round(((rows ?? DEFAULT_DUCK_RELEASE) * sampleRate * 60) / (bpm * rowsPerBeat)));
}

/**
 * One ducked track's envelope follower. The envelope (0–1) rises quickly
 * toward the key's level and falls in a straight line, so a full duck
 * comes back in exactly the release time. The gain is 1 - depth * envelope.
 */
export class Ducker {
  private env = 0;
  private readonly attack: number;

  constructor(sampleRate: number) {
    this.attack = 1 - Math.exp(-1 / (DUCK_ATTACK_SECONDS * sampleRate));
  }

  reset(): void {
    this.env = 0;
  }

  /**
   * Fills `gain` (from 0) with the track's gain for each of `frames`, given
   * the key level per frame, and returns the lowest gain.
   */
  process(key: Float32Array, gain: Float32Array, frames: number, depth: number, releaseFrames: number): number {
    const amount = Math.min(1, Math.max(0, depth / MAX_DUCK_DEPTH));
    const fall = 1 / releaseFrames;
    let env = this.env;
    let lowest = 1;
    for (let i = 0; i < frames; i++) {
      const level = Math.min(1, key[i]! / DUCK_KNEE);
      if (level > env) env += (level - env) * this.attack;
      else env = Math.max(level, env - fall);
      const g = 1 - amount * env;
      gain[i] = g;
      if (g < lowest) lowest = g;
    }
    this.env = env;
    return lowest;
  }
}
