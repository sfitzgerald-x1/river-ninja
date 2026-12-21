// Reading OLD coordinates on a stretched journey (the lead's rule: the layout and the shell are authored in OLD coordinates,
// built before the stretch; a test states its claim in OLD coordinates and reads them on the level through its own cuts).
import type { Level } from '../../core/contract';
import { dzOf, STRETCH_OF } from '../stretch';

/** an old z on this level (a plain point: `jz`) */
export function oz(z: number, level: Level): number {
  const r = STRETCH_OF.get(level);
  return r ? z + dzOf(r.cuts, z) : z;
}
/** an extent's south edge (an extent that starts ON a cut is north of it, as the stretch moves a box) */
export function ozLo(z: number, level: Level): number {
  const r = STRETCH_OF.get(level);
  return r ? z + dzOf(r.cuts, z + 1e-6) : z;
}
/** an extent's north edge */
export function ozHi(z: number, level: Level): number {
  const r = STRETCH_OF.get(level);
  return r ? z + dzOf(r.cuts, z - 1e-6) : z;
}
/** a copy of an OLD-coordinate record read on the level: `z` / `lip` as points, `z0` / `min.z` as south edges, `z1` / `max.z`
 *  as north edges; everything else as it is */
export function ozDeep<T>(o: T, level: Level): T {
  if (!STRETCH_OF.get(level)) return o;
  const go = (v: unknown, key: string, parent: string): unknown => {
    if (typeof v === 'number') {
      if (key === 'z' && parent === 'min') return ozLo(v, level);
      if (key === 'z' && parent === 'max') return ozHi(v, level);
      if (key === 'z' || key === 'lip') return oz(v, level);
      if (key === 'z0') return ozLo(v, level);
      if (key === 'z1') return ozHi(v, level);
      return v;
    }
    if (Array.isArray(v)) return v.map((e) => go(e, key, parent));
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, e] of Object.entries(v)) out[k] = go(e, k, key);
      return out;
    }
    return v;
  };
  return go(o, '', '') as T;
}

/** the inverse: a z on the stretched level → the OLD z it was carried from (a strip's z → its cut's) */
export function zOld(z: number, level: Level): number {
  const r = STRETCH_OF.get(level);
  if (!r) return z;
  let shift = 0;
  for (const c of [...r.cuts].sort((a, b) => a.z - b.z)) {
    if (z - shift > c.z + c.dz) shift += c.dz;
    else if (z - shift > c.z) return c.z;
  }
  return z - shift;
}

/** an unstretched level's solids read on the stretched level `on` (each box's south edge as a south edge, north as north) */
export function solidsOn<T extends { box: { min: { z: number }; max: { z: number } } }>(solids: T[], on: Level): T[] {
  if (!STRETCH_OF.get(on)) return solids;
  return solids.map((s) => ({ ...s, box: { min: { ...s.box.min, z: ozLo(s.box.min.z, on) }, max: { ...s.box.max, z: ozHi(s.box.max.z, on) } } }));
}
