// The master limiter: the last thing every sample passes through, live and
// in export, so nothing louder than the ceiling ever reaches the speakers.
// It is stereo-linked and brickwall: the gain drops at once to whatever a
// peak needs, which takes no look-ahead and adds no delay, then recovers
// smoothly. A sample that is not a number becomes silence.

/** -1 dBFS. */
export const LIMIT_CEILING = 10 ** (-1 / 20);
export const LIMIT_RELEASE_SECONDS = 0.15;

export class Limiter {
  /** The gain now: 1 when the limiter is not working, lower while it holds a peak down. */
  gain = 1;
  private readonly release: number;

  constructor(
    sampleRate: number,
    private readonly ceiling = LIMIT_CEILING,
    releaseSeconds = LIMIT_RELEASE_SECONDS,
  ) {
    this.release = Math.exp(-1 / (releaseSeconds * sampleRate));
  }

  /** Limits `frames` frames of interleaved stereo in `buf`, in place. */
  process(buf: Float32Array, frames: number): void {
    let gain = this.gain;
    for (let f = 0; f < frames; f++) {
      const i = f * 2;
      let l = buf[i] ?? 0;
      let r = buf[i + 1] ?? 0;
      if (!Number.isFinite(l)) l = 0;
      if (!Number.isFinite(r)) r = 0;
      const peak = Math.max(Math.abs(l), Math.abs(r));
      const needed = peak > this.ceiling ? this.ceiling / peak : 1;
      // Recover towards 1, but never above what this sample needs.
      gain = Math.min(1 - (1 - gain) * this.release, needed);
      buf[i] = l * gain;
      buf[i + 1] = r * gain;
    }
    this.gain = gain;
  }
}
