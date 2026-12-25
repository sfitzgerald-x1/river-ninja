// THE STRETCH's RECORD and its coordinate maps (what the stretch is and does: `stretch.ts`, which hands all of this on). A file of its own that
// imports only a type, because the shipped game needs these few lines (the prebuilt level's record, the crest pines' old z) and
// must not download the level builder behind `stretch.ts` for them. KEEP IT A LEAF (game/levelImports.test.ts checks).
import type { Level } from '../core/contract';

export type StretchCut = { z: number; dz: number };
/** The stretch's switch and its cuts (old z, the strip's length): the user's + 100 m (the lead's ruling) */
export const JOURNEY_STRETCH: { on: boolean; cuts: readonly StretchCut[] } = {
  on: true,
  cuts: [
    { z: 632, dz: 44 },
    { z: 676, dz: 26 },
    // (the lead's ruling 2: 722, not 720 — the sanmon's two posts stand across 720 (z 719.77 … 720.63) on every seed)
    { z: 722, dz: 30 },
  ],
};
/** What the stretch did to a level: its cuts as used (a seed's cut moved by whole cells is recorded with `movedFrom`). */
/** (`across`: solids the cut could not avoid — none on seeds 1–3; `zonesAcross`: zones that stretch with it (a level-wide one,
 *  a thicket); `groupsAcross`: enemy groups whose members or ambush marker lie on both sides — their parts move apart) */
export type StretchRecord = {
  cuts: (StretchCut & { movedFrom?: number; across?: string[]; zonesAcross?: string[]; groupsAcross?: number[]; naturalMoved?: string[] })[];
  /** each natural piece that lay across a cut (the lead's ruling): its id, the block that took it (0 = south of the first cut),
   *  and whether the stretch's own clear removed it — after the move it overlapped another solid or stood within 0.5 … 1.4 m
   *  of one (the wedge-gap rule); its id is left unused */
  natural: { id: number; tag: string; block: number; removed: boolean }[];
  total: number;
  /** THE GUARD (the lead's ruling 1c): what the stretch pulled apart — an enemy group whose members (and its trigger, its
   *  patrol and watch points) lie in different blocks; a fort or a checkpoint whose own points and boxes do. Recorded, never
   *  thrown; `stretch.test.ts` fails on any. A group placed in the post-stretch phase is not here: it is placed after. */
  split: { kind: 'group' | 'fort' | 'checkpoint'; id: number; blocks: number[] }[];
  /** records a POST-STRETCH job re-placed, removed (`removed`) or added (`added`: a fresh id past the last of its kind) on
   *  purpose (the journey coder's F5 and its hunters' forest; the forest's ground clearing its cells): `stretch.test.ts`
   *  compares every other record with the unstretched build moved by its cut, and counts these by their job (`by`) */
  /** THE HIGHER GROUND (`northLift.ts`): everything north of `z` (stretched) stands `dy` m higher. Set only when that step ran;
   *  the journey's validator and tests read heights kept in the plan's own numbers through it */
  lift?: { z: number; dy: number };
  replaced?: { kind: 'enemy' | 'zone' | 'decor' | 'solid' | 'checkpoint' | 'path'; id: number | string; by: string; removed?: boolean; added?: boolean }[];
};
export const STRETCH_OF = new WeakMap<Level, StretchRecord>();

/** the dz an old z moves by, under these cuts (a z ON a cut stays: it is the strip's south edge) */
export const dzOf = (cuts: readonly StretchCut[], z: number): number => {
  let d = 0;
  for (const c of cuts) if (z > c.z + 1e-9) d += c.dz;
  return d;
};
/**
 * OLD z → the stretched journey's z: for the pins in the owners' tests and the records kept in old coordinates
 * (`RELIEF_OF`, the layout, `LEG4_JOURNEY` …). With a level: that level's own cuts — identity on a level the stretch did not
 * touch (today's layout, or the journey built with the stretch off). Without one: the journey's default cuts (the same on
 * every seed checked: the 12-seed sweep), identity with the stretch switched off. A z ON a cut stays (it is the strip's south
 * edge). `jzVec` / `jzBox` / `jzRect` for points and boxes (a box's ends map as the stretch maps them).
 */
export function jz(z: number, level?: Level): number {
  const cuts = cutsFor(level);
  return cuts ? z + dzOf(cuts, z) : z;
}
const cutsFor = (level?: Level): readonly StretchCut[] | null => {
  if (level) return STRETCH_OF.get(level)?.cuts ?? null;
  return JOURNEY_STRETCH.on ? JOURNEY_STRETCH.cuts : null;
};
export function jzVec<V extends { z: number }>(v: V, level?: Level): V {
  return { ...v, z: jz(v.z, level) };
}
export function jzBox<B extends { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }>(b: B, level?: Level): B {
  const cuts = cutsFor(level);
  if (!cuts) return { ...b, min: { ...b.min }, max: { ...b.max } };
  return { ...b, min: { ...b.min, z: b.min.z + dzOf(cuts, b.min.z + 1e-6) }, max: { ...b.max, z: b.max.z + dzOf(cuts, b.max.z - 1e-6) } };
}
export function jzRect<R extends { z0: number; z1: number }>(r: R, level?: Level): R {
  const cuts = cutsFor(level);
  if (!cuts) return { ...r };
  return { ...r, z0: r.z0 + dzOf(cuts, r.z0 + 1e-6), z1: r.z1 + dzOf(cuts, r.z1 - 1e-6) };
}
/** a stretched level's z → the OLD z it was moved from (a z inside a strip → its cut) */
export function unjz(z: number, cuts: readonly StretchCut[]): number {
  let acc = 0;
  for (const c of cuts) {
    if (z <= c.z + acc + 1e-9) return z - acc;
    if (z <= c.z + acc + c.dz + 1e-9) return c.z;
    acc += c.dz;
  }
  return z - acc;
}
