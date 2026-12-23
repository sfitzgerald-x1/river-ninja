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
/** a copy of an OLD-coordinate record read on the level: `z` / `lip` / `zTop`-like keys as points, `z0` / `min.z` as south edges, `z1` / `max.z`
 *  as north edges; everything else as it is */
/** THE HIGHER GROUND: how much the ground at a stretched z was raised (0 on a level without that step) */
export function liftAt(z: number, level: Level): number {
  const l = STRETCH_OF.get(level)?.lift;
  return l && z > l.z - 1e-6 ? l.dy : 0;
}
const HEIGHT = /^(y|y0|y1|yTop|yFoot|Y|top|low|floor)$/;
/** the OLD z that says where a plan record stands: its own, or — a record of records — the southernmost inside it */
function placeOf(o: object): number | null {
  const r = o as Record<string, unknown>;
  for (const k of ['Z0', 'z0', 'z', 'zFoot', 'zTop']) if (typeof r[k] === 'number') return r[k] as number;
  const inner = Object.values(r).flatMap((v) => (v && typeof v === 'object' && !Array.isArray(v) ? [placeOf(v)] : [])).filter((z): z is number => z !== null);
  return inner.length ? Math.min(...inner) : null;
}
export function ozDeep<T>(o: T, level: Level): T {
  if (!STRETCH_OF.get(level)) return o;
  const go = (v: unknown, key: string, parent: string): unknown => {
    if (typeof v === 'number') {
      if (key === 'z' && parent === 'min') return ozLo(v, level);
      if (key === 'z' && parent === 'max') return ozHi(v, level);
      if (key === 'z' || key === 'lip' || /^z[A-Z]/.test(key)) return oz(v, level); // (zTop, zMid … : points)
      if (key === 'z0') return ozLo(v, level);
      if (key === 'z1') return ozHi(v, level);
      return v;
    }
    if (Array.isArray(v)) return v.map((e) => go(e, key, parent));
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      const at = placeOf(v);
      const d = at === null ? 0 : liftAt(ozLo(at, level), level);
      for (const [k, e] of Object.entries(v)) out[k] = d && typeof e === 'number' && HEIGHT.test(k) ? e + d : go(e, k, key);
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
export function solidsOn<T extends { box: { min: { y: number; z: number }; max: { y: number; z: number } } }>(solids: T[], on: Level): T[] {
  if (!STRETCH_OF.get(on)) return solids;
  return solids.map((s) => {
    const [z0, z1] = [ozLo(s.box.min.z, on), ozHi(s.box.max.z, on)];
    const d = liftAt((z0 + z1) / 2, on); // (the higher ground raises a box whole, by its middle)
    return { ...s, box: { min: { ...s.box.min, y: s.box.min.y + d, z: z0 }, max: { ...s.box.max, y: s.box.max.y + d, z: z1 } } };
  });
}

/** a leg's slot gorge record read on the level: its faces' boxes moved with the level; its decks' and pit's extents (OLD
 *  coordinates in the record) through the cuts */
export function gorgeOn<G extends { entry: { z0: number; z1: number }; far: { z0: number; z1: number }; pit: { z0: number; z1: number } }>(g: G, level: Level): G {
  return { ...g, entry: ozDeep(g.entry, level), far: ozDeep(g.far, level), pit: ozDeep(g.pit, level) };
}
/** a leg's lake record read on the level: its outline's tuples through the cuts */
export function lakeOn<K extends { outline: [number, number][]; island: { x: number; z: number }; groundY: number; iceY: number }>(k: K, level: Level): K {
  // (its island is an {x, z} point the transform moves with the level; the outline's tuples it does not)
  const d = liftAt(k.island.z, level);
  return { ...k, groundY: k.groundY + d, iceY: k.iceY + d, outline: k.outline.map(([x, z]) => [x, oz(z, level)] as [number, number]) };
}

/** a leg's structures cloned for a mutation test, without its post-stretch jobs (functions: `structuredClone` cannot copy one) */
export function cloneStructures<S extends { postStretch?: unknown }>(s: S): S {
  const { postStretch: _jobs, ...rest } = s;
  void _jobs;
  return structuredClone(rest) as S;
}
