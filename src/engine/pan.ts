/** Equal-power pan for -64..63, where 0 is the centre. */
export function panGains(pan: number): [number, number] {
  const p = Math.max(-64, Math.min(63, pan));
  const x = ((p + 64) / 128) * (Math.PI / 2);
  return [Math.cos(x), Math.sin(x)];
}
