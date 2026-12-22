// THE JOURNEY's STRETCH (the user: "+ 100 m" — a bigger bamboo forest, the village clear of the fortress wall, a ninth
// fortress court; the lead 86633077, on the terrain coder's sizing): the journey is built EXACTLY as before — every pass and
// every late edit in the OLD coordinates — and then ONE final transform inserts whole rows of ground at three cuts and moves
// everything north of each cut by its dz:
//   old z ≤ 632            unchanged (byte for byte)
//   632 < old z ≤ 676      + 44   (the forest strip, new z 632 … 676)
//   676 < old z ≤ 722      + 70   (the green, new z 720 … 746)
//   old z > 722            + 100  (the drill yard, new z 792 … 822)
// Inside each moved block every height, solid box and tag, decor item, zone, spawn, path, checkpoint, fort box, river and
// fall is the old one shifted by its dz — ids unchanged. Each strip is its cut row's own cross-section carried north (floor,
// river reach, rims): flush with both sides. A box that spans a cut (a fort's whole box, a zone over the level) stretches
// with it; a SOLID never spans one — a seed with a solid across a cut moves that cut by whole cells (recorded), never throws.
// After the move (the lead's 887d70dd, Sol on #481): the valley edges' crest varies INSIDE the first two strips only (never
// under the unraised ground); the FAR FIELDS are main's, cut and moved as the near ground is — identical south of the first cut, main's own moved
// by its block's dz north of it — with new far ground inside the strips alone; the level's bounds grow by 100.
//
// The build records (`RELIEF_OF`, `JOURNEY_PARTS`) stay in OLD coordinates (their far fields excepted: the level's own): `jz(oldZ, level)` maps a z from them (or from a
// test's pinned number) to the stretched level.
import type { Level, TerrainData } from '../core/contract';
import { smoothstep } from '../core/math';
import { Heightfield } from '../core/terrain';
import { RELIEF_OF } from './ascent/build';
import { applyPalaceGround } from './palaceGround';
import { farSideRow, VALLEY_EDGES, VALLEY_EDGES_ON, VALLEY_HEAD_EDITED, valleyEdgeFraction } from './relief';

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
  cuts: (StretchCut & { movedFrom?: number; across?: string[]; zonesAcross?: string[]; groupsAcross?: number[]; naturalMoved?: string[]; growthsAcross?: number[] })[];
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

type V3 = { x: number; y: number; z: number };
const isV3 = (o: unknown): o is V3 => !!o && typeof o === 'object' && typeof (o as V3).x === 'number' && typeof (o as V3).y === 'number' && typeof (o as V3).z === 'number';
const isBox = (o: unknown): o is { min: V3; max: V3 } => !!o && typeof o === 'object' && isV3((o as { min: V3 }).min) && isV3((o as { max: V3 }).max);

/** THE STRETCH: applied in place (the level object keeps its identity — the build records stay keyed to it). */
export function stretchJourney(level: Level, parts?: { ctx: { terrain: TerrainData }; legs: unknown[] }): Level {
  if (!JOURNEY_STRETCH.on) return level;
  const t0 = level.terrain;
  const cs = t0.cellSize;
  // (1) THE CUTS, per seed: a cut row must have no BUILT solid across it; else the nearest clear row within ± 10 m (whole
  // cells). A NATURAL piece across a cut (a scattered rock, a trunk: seeds 4, 6 and 10) does not move the cut — that would
  // split a squad (seed 6: group 262) and make the seed's numbers differ from every other's — it moves whole with the block
  // its centre lies in (its ground under it is the cut row's own, carried north): recorded as `naturalMoved`
  // (the late edits' own rule for a natural piece: `clearEditedCells`)
  const natural = (s: Level['solids'][number]) => s.tag === 'trunk' || (s.material === 'rock' && (s.tag === undefined || s.tag === 'rock'));
  const across = (z: number) => level.solids.filter((s) => !natural(s) && s.box.min.z < z - 1e-6 && s.box.max.z > z + 1e-6);
  const cuts: StretchRecord['cuts'] = [];
  let prev = -Infinity;
  for (const c of JOURNEY_STRETCH.cuts) {
    let z = c.z;
    const tries = [0, -2, 2, -4, 4, -6, 6, -8, 8, -10, 10];
    const ok = tries.map((d) => c.z + d).find((zz) => zz > prev && across(zz).length === 0);
    const rec: StretchRecord['cuts'][number] = { z, dz: c.dz };
    if (ok === undefined) rec.across = across(z).map((s) => `#${s.id} ${s.tag ?? ''}`);
    else if (ok !== z) {
      rec.movedFrom = z;
      z = rec.z = ok;
    }
    const zs = level.zones.filter((q) => q.box.min.z < z - 1e-6 && q.box.max.z > z + 1e-6).map((q) => `#${q.id} ${q.kind}${q.tag ? ' ' + q.tag : ''}`);
    if (zs.length) rec.zonesAcross = zs;
    const span = new Map<number, [number, number]>();
    for (const e of level.spawns.enemies) {
      const g = e.groupId ?? -e.id;
      const m = span.get(g) ?? [Infinity, -Infinity];
      for (const zz of [e.pos.z, ...(e.ambush?.at ? [e.ambush.at.z] : [])]) [m[0], m[1]] = [Math.min(m[0], zz), Math.max(m[1], zz)];
      span.set(g, m);
    }
    const gs = [...span].filter(([, [a, b]]) => a < z && b > z).map(([g]) => g);
    if (gs.length) rec.groupsAcross = gs;
    const nat = level.solids.filter((q) => natural(q) && q.box.min.z < z - 1e-6 && q.box.max.z > z + 1e-6).map((q) => `#${q.id} ${q.tag}`);
    if (nat.length) rec.naturalMoved = nat;
    // (dense growth lying across the cut: its outline is split there like a road, and a clearing on it is clear on both sides)
    const gw = (level.growths ?? []).filter((g) => {
      const zz = [...g.bounds.map((q) => q.z), ...(g.clearings ?? []).flatMap((c) => [c.pos.z - c.radius, c.pos.z + c.radius])];
      return Math.min(...zz) < z - 1e-6 && Math.max(...zz) > z + 1e-6;
    });
    if (gw.length) rec.growthsAcross = gw.map((g) => g.id);
    cuts.push(rec);
    prev = z;
  }
  const total = cuts.reduce((s, c) => s + c.dz, 0);
  const dz = (z: number) => dzOf(cuts, z);
  // THE GUARD: the blocks each group's, fort's and checkpoint's own points and boxes lie in (old z)
  const blockOf = (z: number) => cuts.filter((c) => z > c.z + 1e-9).length;
  const split: StretchRecord['split'] = [];
  const blocksOf = (o: unknown): Set<number> => {
    const out = new Set<number>();
    const seen0 = new Set<object>();
    const go = (v: unknown, key = ''): void => {
      if (!v || typeof v !== 'object' || seen0.has(v) || /dir|normal|facing|forward|heading/i.test(key)) return;
      seen0.add(v);
      if (Array.isArray(v)) return v.forEach((e) => go(e, key));
      if (isBox(v)) {
        out.add(blockOf(v.min.z + 1e-6));
        out.add(blockOf(v.max.z - 1e-6));
        return;
      }
      const p = v as { x?: unknown; z?: unknown };
      if (typeof p.x === 'number' && typeof p.z === 'number') {
        out.add(blockOf(p.z));
        return;
      }
      for (const [k, e] of Object.entries(v)) go(e, k);
    };
    go(o);
    return out;
  };
  {
    const groups = new Map<number, unknown[]>();
    for (const e of level.spawns.enemies) {
      const g = groups.get(e.groupId) ?? [];
      // (an enemy's OWN points move with its post, so they cannot part from it; its ambush's trigger moves with the road it
      // stands on, so a group is pulled apart when its members' posts and their trigger lie in different blocks)
      g.push({ pos: e.pos, at: e.ambush?.at });
      groups.set(e.groupId, g);
    }
    for (const [id, g] of groups) {
      const b = blocksOf(g);
      if (b.size > 1) split.push({ kind: 'group', id, blocks: [...b].sort() });
    }
    // (a fort's own boxes and points, its whole box excepted — it may stretch over a strip it encloses)
    for (const f of level.forts) {
      const b = blocksOf(Object.fromEntries(Object.entries(f).filter(([k]) => k !== 'bounds')));
      if (b.size > 1) split.push({ kind: 'fort', id: f.id, blocks: [...b].sort() });
    }
    for (const c of level.checkpoints) {
      const b = blocksOf({ pos: c.pos, zones: c.activateZones });
      if (b.size > 1) split.push({ kind: 'checkpoint', id: c.id, blocks: [...b].sort() });
    }
  }

  // (2) THE GROUND: whole rows inserted — each cut row carried north over its strip
  const oldRowZ = (r: number) => t0.originZ + r * cs;
  const rowMap: number[] = []; // old row → new row
  const src: number[] = []; // new row → the old row it is a copy of
  for (let r = 0; r < t0.rows; r++) {
    rowMap[r] = src.length;
    src.push(r);
    const z = oldRowZ(r);
    for (const c of cuts) if (Math.abs(z - c.z) < 1e-6) for (let k = 0; k < Math.round(c.dz / cs); k++) src.push(r);
  }
  const C = t0.cols;
  const copyRows = (a: ArrayLike<number>) => {
    const out = new Array<number>(src.length * C);
    for (let r = 0; r < src.length; r++) for (let c = 0; c < C; c++) out[r * C + c] = a[src[r] * C + c];
    return out;
  };
  const t: TerrainData = { ...t0, rows: src.length, heights: copyRows(t0.heights) };
  if (t0.paint) t.paint = copyRows(t0.paint);
  const remapIdx = (i: number) => rowMap[Math.floor(i / C)] * C + (i % C);
  if (t0.arenaEdges) t.arenaEdges = t0.arenaEdges.map(remapIdx);
  // (the valley head's edited vertices, keyed by the heights array: re-keyed, their strip copies with them)
  const vh = VALLEY_HEAD_EDITED.get(t0.heights);
  if (vh) {
    const s = new Set<number>();
    for (let r = 0; r < src.length; r++) for (let c = 0; c < C; c++) if (vh.has(src[r] * C + c)) s.add(r * C + c);
    VALLEY_HEAD_EDITED.set(t.heights, s);
  }
  level.terrain = t;

  // (3) POLYLINES that cross a cut: a vertex inserted on each side of it (the line runs straight north through the strip)
  const splitLine = <P>(pts: P[], zOf: (p: P) => number, lerp: (a: P, b: P, f: number) => P, setZ: (p: P, z: number) => P): P[] => {
    const out: P[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      out.push(setZ(a, zOf(a) + dz(zOf(a))));
      if (i + 1 >= pts.length) break;
      const b = pts[i + 1];
      const za = zOf(a);
      const zb = zOf(b);
      const xs = cuts
        .filter((c) => (za <= c.z + 1e-9 && zb > c.z + 1e-9) || (zb <= c.z + 1e-9 && za > c.z + 1e-9))
        .map((c) => ({ c, f: (c.z - za) / (zb - za) }))
        .sort((p, q) => p.f - q.f);
      for (const { c, f } of xs) {
        const p = lerp(a, b, f);
        const south = setZ(p, c.z + dzOf(cuts, c.z));
        const north = setZ(p, c.z + dzOf(cuts, c.z) + c.dz);
        const [first, second] = zb > za ? [south, north] : [north, south];
        if (f > 1e-9) out.push(first);
        if (f < 1 - 1e-9) out.push(second);
      }
    }
    return out;
  };
  // (the new vertices are the stretched level's own: no later walk moves them again)
  const fresh = new Set<object>();
  for (const p of level.paths ?? [])
    p.points = splitLine(
      p.points,
      (q) => q.z,
      (a, b, f) => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f }),
      (q, z) => ({ ...q, z }),
    );
  for (const p of level.paths ?? []) for (const pt of p.points) fresh.add(pt);
  // DENSE GROWTH (`Level.growths`): ground, so each point goes with the ground it stands on. Its trails are paths, split above. Its
  // outline is split the same way (an edge over a cut would slant through the inserted ground, across the trail); a clearing over a
  // cut is laid down on both sides of it, each part where its ground went
  for (const g of level.growths ?? []) {
    const ring = splitLine(
      [...g.bounds, g.bounds[0]],
      (q) => q.z,
      (a, b, f) => ({ x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f }),
      (q, z) => ({ ...q, z }),
    );
    ring.pop(); // (closed: its first point again)
    g.bounds = ring;
    for (const q of ring) fresh.add(q);
    if (g.clearings)
      g.clearings = g.clearings.flatMap((c) => {
        const ds = new Set([dz(c.pos.z), dz(c.pos.z - c.radius + 1e-6), dz(c.pos.z + c.radius - 1e-6)]);
        for (const cut of cuts) if (Math.abs(cut.z - c.pos.z) < c.radius) ds.add(dz(cut.z)), ds.add(dz(cut.z + 1e-6));
        return [...ds].sort((a, b) => a - b).map((d) => ({ ...c, pos: { ...c.pos, z: c.pos.z + d } }));
      });
    for (const c of g.clearings ?? []) fresh.add(c.pos);
  }
  for (const rv of level.rivers) {
    type RP = { x: number; z: number; w: number; s: number };
    const pts: RP[] = rv.points.map((q, i) => ({ x: q.x, z: q.y, w: rv.widths[i], s: rv.surfaceY[i] }));
    const out = splitLine(
      pts,
      (q) => q.z,
      (a, b, f) => ({ x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, w: a.w + (b.w - a.w) * f, s: a.s + (b.s - a.s) * f }),
      (q, z) => ({ ...q, z }),
    );
    rv.points = out.map((q) => ({ x: q.x, y: q.z }));
    rv.widths = out.map((q) => q.w);
    rv.surfaceY = out.map((q) => q.s);
  }

  // (4) EVERYTHING ELSE, by its own z: points move; boxes move, or stretch across a cut (never a solid: see the cuts)
  const seen = new Set<object>(fresh);
  // (a direction is not a place: `dir`, `normal`, `facing`, `sunDir` … never move)
  const isDir = (k: string) => /dir|normal|facing|forward|heading/i.test(k);
  const walk = (o: unknown, key = ''): void => {
    if (!o || typeof o !== 'object' || seen.has(o)) return;
    if (isDir(key)) return;
    seen.add(o);
    if (Array.isArray(o)) {
      for (const e of o) walk(e, key);
      return;
    }
    // (a ground point {x, z} — an ambush's marker, a lane's end — moves by its own z)
    const xz = o as { x?: unknown; y?: unknown; z?: unknown };
    if (typeof xz.x === 'number' && typeof xz.z === 'number' && xz.y === undefined) {
      (o as { z: number }).z += dz((o as { z: number }).z);
      return;
    }
    if (isBox(o)) {
      if (!seen.has(o.min) && !seen.has(o.max)) {
        const dMin = dz(o.min.z + 1e-6); // (a box that starts ON a cut is north of it)
        const dMax = dz(o.max.z - 1e-6);
        seen.add(o.min);
        seen.add(o.max);
        o.min.z += dMin;
        o.max.z += dMax;
      }
      for (const [k, v] of Object.entries(o)) if (k !== 'min' && k !== 'max') walk(v, k);
      return;
    }
    if (isV3(o)) {
      o.z += dz(o.z);
      for (const [k, v] of Object.entries(o)) if (k !== 'x' && k !== 'y' && k !== 'z') walk(v, k);
      return;
    }
    for (const [k, v] of Object.entries(o)) walk(v, k);
  };
  // (a natural piece across a cut: moved whole, by its centre's block)
  const naturals: StretchRecord['natural'] = [];
  const movedWhole: Level['solids'] = [];
  for (const q of level.solids)
    if (natural(q) && cuts.some((c) => q.box.min.z < c.z - 1e-6 && q.box.max.z > c.z + 1e-6)) {
      const zc = (q.box.min.z + q.box.max.z) / 2;
      const d = dz(zc);
      q.box.min.z += d;
      q.box.max.z += d;
      seen.add(q.box);
      seen.add(q.box.min);
      seen.add(q.box.max);
      movedWhole.push(q);
      naturals.push({ id: q.id, tag: q.tag ?? '', block: cuts.filter((c) => zc > c.z + 1e-9).length, removed: false });
    }
  // (AN ENEMY MOVES AS ONE BODY: its post, every watch, patrol and rest point and its leash — every point and box of its own —
  // by ITS POST's block dz; a watch point is part of the archer, not of the ground under it. Its ambush's TRIGGER is not its
  // own: it is a place on the ROAD, one object shared by the group, and moves with the ground it stands on — the lead's
  // corrected ruling; carried by the first hide's post, F5's went 44 m off its road and never sprang)
  const isEnemy = (o: unknown): o is { pos: V3 } =>
    !!o && typeof o === 'object' && isV3((o as { pos?: unknown }).pos) && ['groupId', 'class', 'ambush', 'watch', 'patrol'].some((k) => k in (o as object));
  const moveBody = (o: unknown, d: number, key = ''): void => {
    if (!o || typeof o !== 'object' || seen.has(o) || isDir(key)) return;
    seen.add(o);
    if (Array.isArray(o)) return o.forEach((e) => moveBody(e, d, key));
    if (isBox(o)) {
      if (!seen.has(o.min)) (seen.add(o.min), (o.min.z += d));
      if (!seen.has(o.max)) (seen.add(o.max), (o.max.z += d));
      for (const [k, v] of Object.entries(o)) if (k !== 'min' && k !== 'max') moveBody(v, d, k);
      return;
    }
    const p = o as { x?: unknown; z?: unknown };
    if (typeof p.x === 'number' && typeof p.z === 'number') (o as { z: number }).z += d;
    for (const [k, v] of Object.entries(o)) if (k !== 'x' && k !== 'y' && k !== 'z') moveBody(v, d, k);
  };
  const moveEnemies = (o: unknown, key = ''): void => {
    if (!o || typeof o !== 'object' || isDir(key)) return;
    if (Array.isArray(o)) return o.forEach((e) => moveEnemies(e, key));
    if (seen.has(o)) return;
    if (isEnemy(o)) {
      const at = (o as { ambush?: { at?: V3 } }).ambush?.at;
      if (at && !seen.has(at)) {
        seen.add(at);
        at.z += dz(at.z);
      }
      return moveBody(o, dz(o.pos.z));
    }
    for (const [k, v] of Object.entries(o)) if (v && typeof v === 'object') moveEnemies(v, k);
  };
  moveEnemies(level.spawns.enemies);
  const SKIP = new Set(['terrain', 'farTerrain', 'backdrop', 'rivers', 'paths', 'bounds']);
  for (const [k, v] of Object.entries(level)) if (!SKIP.has(k)) walk(v, k);
  level.bounds.max.z += total;
  // (NO EXISTING RECORD IS DELETED OR ALTERED — the lead's ruling on Sol's #481 finding 1: a natural piece across a cut belongs
  // to exactly one block, its centre's, and moves rigidly with it; pieces of one block keep their spacing and pieces of two
  // only draw apart, so no wedge or overlap can appear. Where a southern piece overhangs a cut, the inserted strip — the
  // stretch's own fill, its cut row carried north — is what lies under its overhang.)
  void movedWhole;
  // (the journey's structure records — `JOURNEY_PARTS`, many of whose records ARE the level's — moved with it, each object
  // once; their context's terrain is the stretched ground. Their layout, like `RELIEF_OF`, stays in OLD coordinates: `jz`)
  if (parts) {
    for (const leg of parts.legs) walk(leg, 'legs');
    parts.ctx.terrain = t;
  }

  // (5) THE VALLEY's EDGES' CREST inside the strips its end (moved) reaches: each strip is its cut row carried north — a level
  // crest — so the pass's own varied raise takes the place of the one that row carries, from each end over 8 m (never under the
  // unraised ground). Added over the carried raise instead, the crest stayed level wherever the pattern dips below it (28 m of
  // it on the west, z 632). Outside the strips the band is main's own, moved: the far fields' seam stands on it
  const strips = cuts.map((c) => ({ z0: c.z + dz(c.z), z1: c.z + dz(c.z) + c.dz, cut: c.z }));
  const crestEnd = VALLEY_EDGES.z1 + total;
  if (VALLEY_EDGES_ON.on && level.farTerrain?.length) {
    const E = VALLEY_EDGES;
    const H = t.heights;
    const lift = (sgn: 1 | -1, z: number, x: number) => (E.lo + (E.hi - E.lo) * valleyEdgeFraction(sgn, z)) * Math.pow(Math.max(0, (x - 138) / 12), 1.5);
    const fadeOld = (z: number) => (z < E.z0 || z > E.z1 ? 0 : smoothstep(E.z0, E.z0 + E.fade, z) * (1 - smoothstep(E.z1 - E.fade, E.z1, z)));
    for (const S of strips) {
      if (S.z0 >= crestEnd) continue;
      for (let r = 0; r < t.rows; r++) {
        const z = t.originZ + r * cs;
        if (z <= S.z0 + 1e-9 || z >= S.z1 - 1e-9) continue;
        const w = smoothstep(S.z0, S.z0 + 8, z) * (1 - smoothstep(S.z1 - 8, S.z1, z));
        for (const sgn of [-1, 1] as const)
          for (let x = E.x0; x <= E.x1 + 1e-6; x += cs) {
            const c = Math.round((sgn * x - t.originX) / cs);
            // (the carried raise → the pass's 5 … 15 m at this z)
            if (c >= 0 && c < C) H[r * C + c] += w * (lift(sgn, z, x) - lift(sgn, S.cut, x) * fadeOld(S.cut));
          }
      }
    }
  }

  // (6) THE FAR FIELDS: MAIN's, CUT AND MOVED like the near ground
  if (level.farTerrain?.length) {
    level.farTerrain = stretchFar(level.farTerrain, t, strips, total, crestEnd);
    // (the build record carries the far fields too: kept in step with the level's — the only record field re-made)
    const info = RELIEF_OF.get(level);
    if (info) info.farTerrain = level.farTerrain;
  }

  // (the build record's declared faces are queried in the stretched coordinates from now on: `reliefFeatures`)
  const rInfo = RELIEF_OF.get(level);
  if (rInfo) rInfo.zOld = (z) => unjz(z, cuts);
  const record: StretchRecord = { cuts, total, split, natural: naturals };
  STRETCH_OF.set(level, record);
  // THE PALACE FORTRESS's GROUND (the user's "as drawn"): the post-stretch terrain edit, before the legs' post-stretch jobs
  applyPalaceGround(level, record);
  return level;
}

/**
 * THE FAR FIELDS of a stretched level from main's (the lead's 887d70dd). THE NORTH FIELD lies wholly north of the last cut: it
 * moves whole. A SIDE FIELD runs the level's length on its own rows (4 m):
 *  - a row outside the strips is main's surface at that row's old z — its own row where the block's dz is a whole number of
 *    cells (the south, + 44, + 100), read between main's two rows where it is not (+ 70 on 4 m rows);
 *  - a strip's row beside its edge carries main's surface on, so every point up to the edge reads main's;
 *  - the rows between them are the only NEW ground: the two edge rows blended, raised toward the generator's own ridge;
 *  - the seam vertex of every row is the grid's own edge.
 */
function stretchFar(old: readonly TerrainData[], t: TerrainData, strips: readonly { z0: number; z1: number; cut: number }[], total: number, crestEnd: number): TerrainData[] {
  const main = new Heightfield(t);
  const mx0 = t.originX;
  const mx1 = t.originX + (t.cols - 1) * t.cellSize;
  const [north, ...sides] = old;
  const moved = sides.map((f): TerrainData => {
    const cell = f.cellSize;
    const sgn: 1 | -1 = f.originX >= mx1 - 1e-6 ? 1 : -1;
    const seamCol = sgn > 0 ? 0 : f.cols - 1;
    const rows = f.rows + Math.round(total / cell);
    const heights = new Array<number>(rows * f.cols);
    const paint = f.paint ? new Array<number>(rows * f.cols) : undefined;
    // (main's row at an old z, exactly where it has one)
    const oldRow = (zo: number): { y: number[]; row: number | null } => {
      const q = Math.max(0, Math.min(f.rows - 1, (zo - f.originZ) / cell));
      const k = Math.round(q);
      if (Math.abs(q - k) < 1e-9) return { y: Array.from({ length: f.cols }, (_, c) => f.heights[k * f.cols + c]), row: k };
      const r = Math.floor(q);
      return { y: Array.from({ length: f.cols }, (_, c) => f.heights[r * f.cols + c] * (1 - (q - r)) + f.heights[(r + 1) * f.cols + c] * (q - r)), row: null };
    };
    const source: (number | null)[] = [];
    for (let r = 0; r < rows; r++) {
      const z = f.originZ + r * cell;
      let acc = 0;
      let y: number[] | null = null;
      let src: number | null = null;
      for (const S of strips) {
        if (z <= S.z0 + 1e-9) break;
        const dzS = S.z1 - S.z0;
        if (z < S.z1 - 1e-9) {
          const a = f.originZ + (Math.floor((S.z0 - f.originZ) / cell + 1e-9) + 1) * cell; // the strip's first row, and its last
          const b = f.originZ + (Math.ceil((S.z1 - f.originZ) / cell - 1e-9) - 1) * cell;
          if (z <= a + 1e-9) y = oldRow(z - acc).y;
          else if (z >= b - 1e-9) y = oldRow(z - acc - dzS).y;
          else {
            const south = oldRow(a - acc).y;
            const northRow = oldRow(b - acc - dzS).y;
            const u = smoothstep(a, b, z);
            const w = smoothstep(a, a + 8, z) * (1 - smoothstep(b - 8, b, z));
            const own = farSideRow(main, sgn, z, cell, crestEnd);
            y = south.map((s, c) => {
              const carried = s * (1 - u) + northRow[c] * u;
              return carried + w * Math.max(0, own[sgn > 0 ? c : f.cols - 1 - c] - carried);
            });
          }
          break;
        }
        acc += dzS;
      }
      if (!y) ({ y, row: src } = oldRow(z - acc));
      // (the seam: the grid's own edge — main's rows carry it already, and the row south of the grid its edge's line on)
      if (src === null) y[seamCol] = main.height(sgn > 0 ? mx1 : mx0, z);
      for (let c = 0; c < f.cols; c++) heights[r * f.cols + c] = y[c];
      source.push(src);
    }
    if (paint && f.paint)
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < f.cols; c++) {
          const k = source[r];
          if (k !== null) {
            paint[r * f.cols + c] = f.paint[k * f.cols + c];
            continue;
          }
          const gx = (heights[r * f.cols + Math.min(f.cols - 1, c + 1)] - heights[r * f.cols + Math.max(0, c - 1)]) / (2 * cell);
          const gz = (heights[Math.min(rows - 1, r + 1) * f.cols + c] - heights[Math.max(0, r - 1) * f.cols + c]) / (2 * cell);
          paint[r * f.cols + c] = Math.atan(Math.hypot(gx, gz)) * (180 / Math.PI) > 35 ? 2 : 0;
        }
    return { ...f, rows, heights, ...(paint ? { paint } : {}) };
  });
  return [{ ...north, originZ: north.originZ + total }, ...moved];
}
