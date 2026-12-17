// A linear ADSR envelope, advanced one sample at a time.

import type { Envelope } from '../core/song';

type Stage = 'idle' | 'attack' | 'decay' | 'sustain' | 'release';

export class EnvelopeGenerator {
  private stage: Stage = 'idle';
  private level = 0;
  private releaseStep = 0;
  private readonly attackStep: number;
  private readonly decayStep: number;
  private readonly sustain: number;
  private readonly releaseFrames: number;

  constructor(env: Envelope, sampleRate: number) {
    this.sustain = Math.max(0, Math.min(1, env.sustain));
    this.attackStep = env.attack > 0 ? 1 / (env.attack * sampleRate) : Infinity;
    this.decayStep = env.decay > 0 ? (1 - this.sustain) / (env.decay * sampleRate) : Infinity;
    this.releaseFrames = Math.max(0, env.release * sampleRate);
  }

  get active(): boolean {
    return this.stage !== 'idle';
  }

  gateOn(): void {
    this.stage = 'attack';
  }

  gateOff(): void {
    if (this.stage === 'idle') return;
    if (this.releaseFrames === 0) {
      this.level = 0;
      this.stage = 'idle';
      return;
    }
    this.releaseStep = this.level / this.releaseFrames;
    this.stage = 'release';
  }

  next(): number {
    switch (this.stage) {
      case 'attack':
        this.level += this.attackStep;
        if (this.level >= 1) {
          this.level = 1;
          this.stage = 'decay';
        }
        break;
      case 'decay':
        this.level -= this.decayStep;
        if (this.level <= this.sustain) {
          this.level = this.sustain;
          this.stage = this.sustain > 0 ? 'sustain' : 'idle';
        }
        break;
      case 'release':
        this.level -= this.releaseStep;
        if (this.level <= 0) {
          this.level = 0;
          this.stage = 'idle';
        }
        break;
      case 'sustain':
      case 'idle':
        break;
    }
    return this.level;
  }
}
