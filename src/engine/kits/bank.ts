// Rendered drums, kept in memory. A kit is rendered the first time it is
// needed, at the output's sample rate, and then reused.

import type { KitRef } from '../../core/song';
import { findKit } from './registry';

export interface RenderedKit {
  drums: (Float32Array | null)[];
}

const cache = new Map<string, RenderedKit>();

/** The rendered drums of a kit, or null if this version of trkr doesn't have it. */
export function renderedKit(ref: KitRef, rate: number): RenderedKit | null {
  const key = `${ref.id}@${ref.version}/${rate}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const kit = findKit(ref.id, ref.version);
  if (!kit) return null;
  const rendered = { drums: kit.drums.map((d) => (d ? d.render(rate) : null)) };
  cache.set(key, rendered);
  return rendered;
}

/**
 * A rendering of the kit at whatever rate one already exists, else a new one
 * at `rate`: for looking at the drums, where the rate doesn't matter.
 */
export function anyRenderedKit(ref: KitRef, rate: number): { kit: RenderedKit; rate: number } | null {
  const prefix = `${ref.id}@${ref.version}/`;
  for (const [key, kit] of cache) if (key.startsWith(prefix)) return { kit, rate: Number(key.slice(prefix.length)) };
  const kit = renderedKit(ref, rate);
  return kit && { kit, rate };
}

/** Keeps drums rendered elsewhere (the UI thread renders kits for the audio worker). */
export function storeRenderedKit(ref: KitRef, rate: number, drums: (Float32Array | null)[]): void {
  cache.set(`${ref.id}@${ref.version}/${rate}`, { drums });
}

/** Forgets every rendered kit; for tests that time a fresh render. */
export function clearKitCache(): void {
  cache.clear();
}
