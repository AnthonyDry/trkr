// Plays a kit on one track. Unlike synth voices, drum hits ring out over
// each other, up to 4 at once; a hit in a choke group cuts the others in it,
// so a closed hat silences the open hat.

import { MAX_VOLUME, type KitInstrument } from '../../core/song';
import { panGains } from '../pan';
import type { RenderedKit } from './bank';
import { drumIndex, drumSettings, type KitDefinition } from './drums';

export const MAX_RINGING = 4;
/** A cut or stolen hit fades over this many frames instead of clicking. */
export const FADE_FRAMES = 64;

interface Ringing {
  data: Float32Array;
  pos: number;
  step: number;
  gain: number;
  pan: number;
  choke: number | null;
  /** Frames left in a fade-out, or -1 while playing normally. */
  fade: number;
}

export class KitPlayer {
  private ringing: Ringing[] = [];

  get active(): boolean {
    return this.ringing.length > 0;
  }

  /** How many hits are sounding, fading ones included. */
  get voices(): number {
    return this.ringing.length;
  }

  trigger(inst: KitInstrument, kit: KitDefinition, rendered: RenderedKit, note: number, volume: number): void {
    const index = drumIndex(note);
    const drum = kit.drums[index];
    const data = rendered.drums[index];
    if (!drum || !data || data.length < 2) return;
    const settings = drumSettings(drum, inst.tweaks[index]);

    for (const r of this.ringing) {
      if (settings.choke !== null && r.choke === settings.choke && r.fade < 0) r.fade = FADE_FRAMES;
    }
    const playing = this.ringing.filter((r) => r.fade < 0);
    if (playing.length >= MAX_RINGING) playing[0]!.fade = FADE_FRAMES;

    this.ringing.push({
      data,
      pos: 0,
      step: 2 ** (settings.pitch / 12),
      gain: (volume / MAX_VOLUME) * (settings.volume / MAX_VOLUME),
      pan: settings.pan,
      choke: settings.choke,
      fade: -1,
    });
  }

  stop(): void {
    this.ringing = [];
  }

  /**
   * Adds the hits into interleaved stereo `out` (or just moves them on, when
   * `out` is null for a muted track) and returns the peak level, after gain,
   * before pan.
   */
  render(out: Float32Array | null, offset: number, frames: number, trackGain: number, trackPan: number): number {
    let peak = 0;
    for (const r of this.ringing) {
      const [left, right] = panGains(r.pan + trackPan);
      const gain = r.gain * trackGain;
      const last = r.data.length - 1;
      for (let i = 0; i < frames && r.fade !== 0; i++) {
        const k = Math.floor(r.pos);
        const a = r.data[k]!;
        let v = (a + (r.data[k + 1]! - a) * (r.pos - k)) * gain;
        if (r.fade > 0) v *= r.fade-- / FADE_FRAMES; // reaching 0 ends the hit
        r.pos += r.step;
        if (r.pos >= last) r.fade = 0;
        if (out) {
          const o = (offset + i) * 2;
          out[o] = out[o]! + v * left;
          out[o + 1] = out[o + 1]! + v * right;
        }
        peak = Math.max(peak, Math.abs(v));
      }
    }
    this.ringing = this.ringing.filter((r) => r.fade !== 0);
    return peak;
  }
}
