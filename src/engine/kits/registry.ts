// The built-in kits, by id and version. Every kit has the same 12 roles in
// the same order, on notes C-1 to B-1, so a pattern keeps working when it
// switches kits. Old versions stay here, so improving a kit never changes
// an existing song.

import { chip } from './chip';
import { kit808 } from './kit808';
import { kit909 } from './kit909';
import type { KitDefinition } from './drums';
import { lofi } from './lofi';

export * from './drums';

/** Every kit version, in the order the Kits screen lists them. */
const KITS: KitDefinition[] = [kit808, kit909, lofi, chip];

/** The newest version of each kit, in display order. */
export function builtInKits(): KitDefinition[] {
  const newest = new Map<string, KitDefinition>();
  for (const kit of KITS) if ((newest.get(kit.id)?.version ?? 0) < kit.version) newest.set(kit.id, kit);
  return [...newest.values()];
}

export function findKit(id: string, version: number): KitDefinition | null {
  return KITS.find((k) => k.id === id && k.version === version) ?? null;
}


