// The sound of the test instrument plugin: a stereo sine. Deterministic:
// the same notes give the same samples, as an audio module must.

const param = (params, id, fallback) => (params[id] === undefined ? fallback : params[id]);

export default {
  createVoice(inst, ctx) {
    if (inst.instrument !== 'sine') return null;
    const level = param(inst.params, 'level', 48) / 64;
    const releaseFrames = Math.max(1, Math.round((param(inst.params, 'release', 8) / 64) * ctx.sampleRate));
    const side = param(inst.params, 'side', 'both');
    const left = side === 'right' ? 0 : 1;
    const right = side === 'left' ? 0 : 1;
    let phase = 0;
    let note = 60;
    let gain = 0;
    let releasing = false;
    return {
      bend: 0,
      get active() {
        return gain > 0;
      },
      noteOn(n) {
        note = n;
        gain = 1;
        releasing = false;
      },
      noteOff() {
        releasing = true;
      },
      render(l, r, frames) {
        const step = (440 * 2 ** ((note + this.bend - 69) / 12)) / ctx.sampleRate;
        for (let i = 0; i < frames; i++) {
          const s = Math.sin(phase * 2 * Math.PI) * level * gain;
          l[i] = s * left;
          r[i] = s * right;
          phase = (phase + step) % 1;
          if (releasing) gain = Math.max(0, gain - 1 / releaseFrames);
        }
      },
    };
  },
};
