/** Equal-power pan for -64..63, where 0 is the centre. */
export function panGains(pan: number): [number, number] {
  const p = Math.max(-64, Math.min(63, pan));
  const x = ((p + 64) / 128) * (Math.PI / 2);
  return [Math.cos(x), Math.sin(x)];
}

/**
 * Balance for a voice that is already stereo: the centre leaves both
 * channels as they are, and turning one way fades the other side out.
 */
export function balanceGains(pan: number): [left: number, right: number] {
  return [pan > 0 ? 1 - pan / 63 : 1, pan < 0 ? 1 + pan / 64 : 1];
}
