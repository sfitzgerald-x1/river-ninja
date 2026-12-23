// Stamps a leg's structures onto a Level: first the clears (trunks + tree decor, undergrowth decor, grass / thicket
// zones under footprints and fight grounds), then everything appended with ids from the given bases and `leg` set.
import type { Level } from '../../core/contract';
import { boxesOverlap, type Box3 } from '../../core/math';
import { TORII } from '../ascent/kit';
import type { LegIds, LegStructures } from './types';

const TREE_DECOR = new Set(['pine', 'maple', 'blossom', 'bamboo']);
const UNDERGROWTH = new Set(['grass', 'reeds', 'rock']);
/** Ground items a clear never removes: the paddies' rice and anything a structure placed. */
const KEEP_TAGS = new Set(['paddy']);
const inXZ = (b: Box3, x: number, z: number) => x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z;
type Clear = LegStructures['clear'][number];
/** Does one of these clears REMOVE this decor item? (the single rule applyLeg uses — tests read it to exempt exactly what a
 *  clear removes, nothing else under its box) */
export function clearRemovesDecor(clears: readonly Clear[], d: Level['decor'][number]): boolean {
  if (d.tag && KEEP_TAGS.has(d.tag)) return false;
  if (TREE_DECOR.has(d.kind)) return clears.some((c) => c.trees && inXZ(c.box, d.pos.x, d.pos.z));
  if (UNDERGROWTH.has(d.kind)) return clears.some((c) => c.undergrowth && inXZ(c.box, d.pos.x, d.pos.z));
  return false;
}
/** Does one of these clears REMOVE this zone? (grass and thicket only, under a clear with `zones`) */
export function clearRemovesZone(clears: readonly Clear[], z: Level['zones'][number]): boolean {
  return (z.kind === 'grass' || z.kind === 'thicket') && !(z.tag && KEEP_TAGS.has(z.tag)) && clears.some((c) => c.zones && boxesOverlap(c.box, z.box));
}

export interface Applied {
  solidIds: Map<string, number>;
  groupIds: Map<string, number>;
  removed: { trunks: number; decor: number; zones: number; replaced?: number; rocks?: number };
}

export function applyLeg(level: Level, s: LegStructures, ids: LegIds): Applied {
  const removed: Applied['removed'] = { trunks: 0, decor: 0, zones: 0, replaced: 0, rocks: 0 };
  if (s.clear.length) {
    const trees = s.clear.filter((c) => c.trees);
    const rocks = s.clear.filter((c) => c.rocks);
    const outcrops = s.clear.filter((c) => c.outcrops);
    const n0 = level.solids.length;
    level.solids = level.solids.filter((q) => {
      if (q.tag !== 'trunk') return true;
      const x = (q.box.min.x + q.box.max.x) / 2;
      const z = (q.box.min.z + q.box.max.z) / 2;
      return !trees.some((c) => inXZ(c.box, x, z));
    });
    removed.trunks = n0 - level.solids.length;
    // the terrain's round scenery boulders (tag 'rock', a cylinder) — never its rock work (slabs, steps, runnable faces)
    const r0 = level.solids.length;
    if (rocks.length || outcrops.length)
      level.solids = level.solids.filter((q) => {
        const x = (q.box.min.x + q.box.max.x) / 2;
        const z = (q.box.min.z + q.box.max.z) / 2;
        if (q.tag === 'rock' && q.shape === 'cylinder') return !rocks.some((c) => inXZ(c.box, x, z));
        // (an outcrop piece is cleared whole if it reaches into the box: one at a face's foot centres inside the face)
        if (q.tag === 'outcrop') return !outcrops.some((c) => q.box.max.x > c.box.min.x && q.box.min.x < c.box.max.x && q.box.max.z > c.box.min.z && q.box.min.z < c.box.max.z);
        return true;
      });
    removed.rocks = r0 - level.solids.length;
    // the tunnel's gates (a path leaves it there): each torii whose centre lies in the box, and the two posts under it
    const gates = s.clear.filter((c) => c.gates);
    if (gates.length) {
      const gone = level.decor.filter((d) => d.kind === 'torii' && d.tag === 'tunnel' && gates.some((c) => inXZ(c.box, d.pos.x, d.pos.z)));
      const posts = new Set<number>();
      for (const d of gone) {
        const [c, n, r] = [Math.cos(d.yaw ?? 0), Math.sin(d.yaw ?? 0), TORII.postX * (d.scale ?? 1)];
        const own = level.solids.filter((q) => q.tag === 'torii-post' && [-1, 1].some((k) => Math.hypot((q.box.min.x + q.box.max.x) / 2 - d.pos.x - c * k * r, (q.box.min.z + q.box.max.z) / 2 - d.pos.z + n * k * r) < 0.05));
        if (own.length !== 2) throw new Error(`the gate at (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)}) has ${own.length} posts, not 2`);
        for (const q of own) posts.add(q.id);
      }
      level.solids = level.solids.filter((q) => !posts.has(q.id));
      const ids = new Set(gone.map((d) => d.id));
      level.decor = level.decor.filter((d) => !ids.has(d.id));
    }
    const d0 = level.decor.length;
    level.decor = level.decor.filter((d) => !clearRemovesDecor(s.clear, d));
    removed.decor = d0 - level.decor.length;
    const z0 = level.zones.length;
    level.zones = level.zones.filter((z) => !clearRemovesZone(s.clear, z));
    removed.zones = z0 - level.zones.length;
  }
  const solidIds = new Map<string, number>();
  let sid = ids.solid;
  // A structure solid with the SAME box as a ground solid REPLACES it (the terrain's preview stands in for structures —
  // e.g. leg 3's slot faces): the stand-in goes, and every route move that named it names the structure's solid instead.
  const same = (a: Box3, b: Box3) => Math.max(Math.abs(a.min.x - b.min.x), Math.abs(a.min.y - b.min.y), Math.abs(a.min.z - b.min.z), Math.abs(a.max.x - b.max.x), Math.abs(a.max.y - b.max.y), Math.abs(a.max.z - b.max.z)) < 1e-6;
  const remap = new Map<number, number>();
  for (const sp of s.solids) {
    const { key, ...rest } = sp;
    const id = sid++;
    const k = level.solids.findIndex((q) => q.id < ids.solid && same(q.box, sp.box));
    if (k >= 0) {
      remap.set(level.solids[k].id, id);
      level.solids.splice(k, 1);
    }
    level.solids.push({ ...rest, id, leg: s.leg });
    if (key) solidIds.set(key, id);
  }
  removed.replaced = remap.size;
  if (remap.size)
    for (const r of level.routes ?? []) for (const m of r.moves as { solidId?: number }[]) if (m.solidId !== undefined && remap.has(m.solidId)) m.solidId = remap.get(m.solidId);
  let zid = ids.zone;
  for (const z of s.zones) level.zones.push({ ...z, id: zid++, leg: s.leg });
  let did = ids.decor;
  for (const d of s.decor) level.decor.push({ ...d, id: did++, leg: s.leg });
  const groupIds = new Map<string, number>();
  let nid = ids.ninja;
  let gid = ids.group;
  // (an OMITTED squad keeps its group number and its members' id slots, at its place in the order: nothing after it moves)
  const reserveAt = (i: number) => { for (const o of s.omittedSquads ?? []) if (o.at === i) { gid++; nid += o.size; } };
  s.squads.forEach((sq, i) => {
    reserveAt(i);
    const g = gid++;
    groupIds.set(sq.key, g);
    // (a member may carry an EXPLICIT id — a named move that keeps its id when the squads around it change; the counter
    // runs past it — and an OMITTED squad's slots are reserved by `reserveAt`: the two never meet in one leg)
    for (const m of sq.members) { const id = (m as { id?: number }).id ?? nid; nid = Math.max(nid, id + 1); level.spawns.enemies.push({ ...m, id, groupId: g, leg: s.leg }); }
  });
  reserveAt(s.squads.length);
  s.applied = { solids: [ids.solid, sid], decor: [ids.decor, did], groups: Object.fromEntries(groupIds) };
  let cid = ids.checkpoint;
  for (const c of s.checkpoints) level.checkpoints.push({ ...c, id: cid++, leg: s.leg });
  for (const q of s.pickups ?? []) {
    if ((level.pickups ?? []).some((p) => p.id === q.id)) throw new Error(`pickup ${q.id}: the id is taken`);
    // (a copy: later steps move points in place)
    (level.pickups ??= []).push({ id: q.id, leg: s.leg, kind: 'pip', pos: { ...q.pos } });
  }
  for (const f of s.finds ?? []) {
    if ((level.finds ?? []).some((p) => p.id === f.id)) throw new Error(`find ${f.id}: the id is taken`);
    // (a copy, as above; a `Find` carries no leg)
    (level.finds ??= []).push({ id: f.id, kind: f.kind, pos: { ...f.pos } });
  }
  level.paths = [...(level.paths ?? []), ...s.paths.map((p) => ({ ...p, leg: s.leg }))];
  level.sections = [...(level.sections ?? []), ...s.sections];
  let rid = (level.routes ?? []).reduce((m, r) => Math.max(m, r.id), 0) + 1;
  level.routes = [
    ...(level.routes ?? []),
    ...s.routes.map((r) => ({ ...r, id: rid++, leg: s.leg, moves: r.moves.map(({ solidKey, ...m }) => (solidKey && solidIds.has(solidKey) && m.move !== 'gap' ? { ...m, solidId: solidIds.get(solidKey) } : m)) as typeof r.moves })),
  ];
  // (structures of another leg carried by this one, applied after it with their own explicit ninja / group base)
  for (const a of s.also ?? []) applyLeg(level, a.structures, { ...idsAbove(level), ninja: a.ninja, group: a.group });
  return { solidIds, groupIds, removed };
}

/** Id bases above everything a level already holds (ninjas from 2000, groups from 200: the journey's proposed ranges). */
export function idsAbove(level: Level, groupBase = 200, ninjaBase = 2000): LegIds {
  const max = (xs: { id: number }[]) => xs.reduce((m, x) => Math.max(m, x.id), 0) + 1;
  return { solid: max(level.solids), zone: max(level.zones), decor: max(level.decor), ninja: Math.max(ninjaBase, max(level.spawns.enemies)), group: groupBase, checkpoint: max(level.checkpoints) };
}
