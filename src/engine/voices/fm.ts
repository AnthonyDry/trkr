// Two-operator FM: a sine modulator, with its own envelope, bends the phase
// of a sine carrier. Ratio sets the modulator's pitch against the note,
// index how far it bends.

import type { FmInstrument } from '../../core/song';
import { EnvelopeGenerator } from '../envelope';
import { SynthVoice } from './synth';

const TWO_PI = 2 * Math.PI;

export class FmVoice extends SynthVoice {
  private readonly ratio: number;
  private readonly index: number;
  private readonly modEnv: EnvelopeGenerator;
  private carrier = 0;
  private modulator = 0;

  constructor(inst: FmInstrument, sampleRate: number) {
    super(inst, sampleRate);
    this.ratio = inst.ratio;
    this.index = inst.index;
    this.modEnv = new EnvelopeGenerator(inst.modEnv, sampleRate);
  }

  protected start(): void {
    this.carrier = 0;
    this.modulator = 0;
    this.modEnv.gateOn();
  }

  override noteOff(): void {
    super.noteOff();
    this.modEnv.gateOff();
  }

  protected oscillate(dt: number): number {
    const mod = Math.sin(TWO_PI * this.modulator) * this.index * this.modEnv.next();
    const v = Math.sin(TWO_PI * this.carrier + mod);
    this.carrier = (this.carrier + dt) % 1;
    this.modulator = (this.modulator + dt * this.ratio) % 1;
    return v;
  }
}
