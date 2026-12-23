// Rooftop graph (pure geometry, src/core only): elevated standing surfaces, how the ground and each other reach them,
// and the rules that make roofs worth a chase. The numbers are the ninja traversal envelope of the pursuit pass
// (docs/mechanics/plan.md §4 "Pursuit through the parkour space"); the player's envelope is wider (metrics ENVELOPE).
import type { Level, Solid } from '../core/contract';
import { box3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';

/** Ninja pursuit links (plan §4): hop-up / ledge grab + mantle, leaps between tops, drops, climbs on climbable faces. */
export const NINJA_LINKS = {
  /** Edge height above the feet reachable by hop-up or ledge grab + mantle. */
  grab: 3.7,
  /** Plain (non-climbable) wall run up + grab. */
  wallRunUp: 5,
  /** Horizontal gap between two tops a leap clears… */
  leap: 5,
  /** …landing at most this much higher. */
  leapRise: 1,
  /** Drop down. */
  drop: 10,
} as const;

const SURFACE_TAGS = new Set(['roof', 'ledge', 'beam', 'fort-wall', 'tower', 'crate', 'gate', 'bridge', 'terrace', 'rock', 'house']  /* (no 'trunk': trees are scenery, their tops no surface) */);
const BODY_R = 0.35;
const BODY_H = 1.7;

export interface RoofSurface {
  id: number;
  solid: Solid;
  top: number;
  /** Standable sample points on the top (1 m grid; a 0.7 m body fits with 1.7 m headroom). */
  spots: { x: number; z: number }[];
  /** House roof (group shared with a 'house' solid). */
  houseRoof: boolean;
  /** Fort upper part (group = a fort id). */
  fortId: number | null;
}
export type LinkKind = 'step' | 'grab' | 'wallRun' | 'climb' | 'leap' | 'drop';
export interface RoofLink {
  from: number;
  to: number;
  kind: LinkKind;
}
export interface GroundAccess {
  kind: 'grab' | 'climb' | 'wallRun';
  /** Edge height above the standable ground spot it is reached from. */
  edge: number;
  at: { x: number; z: number };
}
export interface RoofGraph {
  surfaces: Map<number, RoofSurface>;
  links: RoofLink[];
  /** Surfaces reachable straight from the ground, with the best access. */
  ground: Map<number, GroundAccess>;
  /** Surfaces reachable from the ground through any chain of links. */
  reachable: Set<number>;
}

/** Euclidean x/z distance between two boxes (0 when they touch or overlap). */
const gapXZ = (a: Solid, b: Solid) =>
  Math.hypot(Math.max(0, a.box.min.x - b.box.max.x, b.box.min.x - a.box.max.x), Math.max(0, a.box.min.z - b.box.max.z, b.box.min.z - a.box.max.z));

/**
 * A declared roof chain: house groups in order, and which way each consecutive pair is linked DIRECTLY ('both': each
 * way; 'forward': from groups[i] to groups[i + 1] only — e.g. a drop-leap down from a storehouse; 'back': the reverse).
 */
export interface RoofRow {
  name: string;
  groups: number[];
  links: ('both' | 'forward' | 'back')[];
}

export function roofGraph(level: Level, phys = new PhysicsWorld(level)): RoofGraph {
  const houseGroups = new Set(level.solids.filter((s) => s.tag === 'house' && s.group !== undefined).map((s) => s.group!));
  const fortIds = new Set(level.forts.map((f) => f.id));
  const surfaces = new Map<number, RoofSurface>();
  for (const s of level.solids) {
    if (!s.tag || !SURFACE_TAGS.has(s.tag)) continue;
    const houseRoof = s.tag === 'roof' && s.group !== undefined && houseGroups.has(s.group);
    const fortId = s.group !== undefined && fortIds.has(s.group) ? s.group : null;
    // only elevated parts of buildings, forts and set pieces (not every rock and trunk in the forest)
    if (!houseRoof && fortId === null && s.tag !== 'crate' && s.tag !== 'beam') continue;
    const b = s.box;
    const top = b.max.y;
    if (Math.min(b.max.x - b.min.x, b.max.z - b.min.z) < 0.5) continue; // railings: nobody stands on 0.15 m
    // fort parts low in the courtyard (dais steps) are ground, not the upper circuit
    const fort = fortId !== null ? level.forts.find((f) => f.id === fortId)! : null;
    if (fort && s.tag !== 'crate' && top < fort.courtyard.min.y + 0.5 + 2) continue;
    const spots: { x: number; z: number }[] = [];
    for (let x = b.min.x + BODY_R; x <= b.max.x - BODY_R + 1e-6; x += 1)
      for (let z = b.min.z + BODY_R; z <= b.max.z - BODY_R + 1e-6; z += 1) {
        const body = box3(x - BODY_R, top + 0.02, z - BODY_R, x + BODY_R, top + BODY_H, z + BODY_R);
        if (!phys.querySolids(body).length) spots.push({ x, z });
      }
    if (b.max.x - b.min.x < 2 * BODY_R || b.max.z - b.min.z < 2 * BODY_R) {
      // a 1 m beam: a body stands on it centred (it overhangs the sides)
      const x = (b.min.x + b.max.x) / 2;
      const z = (b.min.z + b.max.z) / 2;
      const len = Math.max(b.max.x - b.min.x, b.max.z - b.min.z);
      const alongX = b.max.x - b.min.x >= b.max.z - b.min.z;
      for (let t = BODY_R; t <= len - BODY_R + 1e-6; t += 0.5) {
        const px = alongX ? b.min.x + t : x;
        const pz = alongX ? z : b.min.z + t;
        if (!phys.querySolids(box3(px - BODY_R, top + 0.02, pz - BODY_R, px + BODY_R, top + BODY_H, pz + BODY_R)).length) spots.push({ x: px, z: pz });
      }
    }
    if (spots.length) surfaces.set(s.id, { id: s.id, solid: s, top, spots, houseRoof, fortId });
  }
  // house roofs: overhang per side (slab edge beyond the wall face). Only a FLUSH edge (≤ 5 cm) can be grabbed from
  // below — under an overhang the climber's head meets the slab's underside (measured with the real player).
  // Any roof slab: its overhang over whatever carries it (a house body, a tower's pieces, a wall top).
  const overhang = new Map<number, Record<'-x' | '+x' | '-z' | '+z', number>>();
  for (const sf of surfaces.values()) {
    if (sf.solid.tag !== 'roof') continue;
    const r = sf.solid.box;
    const sup = sf.houseRoof
      ? level.solids.filter((o) => o.tag === 'house' && o.group === sf.solid.group)
      : phys.querySolids(box3(r.min.x, r.min.y - 0.05, r.min.z, r.max.x, r.min.y - 0.01, r.max.z)).filter((o) => o.id !== sf.id && Math.abs(o.box.max.y - r.min.y) < 0.02);
    if (!sup.length) continue;
    const u = { x0: Math.min(...sup.map((o) => o.box.min.x)), x1: Math.max(...sup.map((o) => o.box.max.x)), z0: Math.min(...sup.map((o) => o.box.min.z)), z1: Math.max(...sup.map((o) => o.box.max.z)) };
    overhang.set(sf.id, { '-x': u.x0 - r.min.x, '+x': r.max.x - u.x1, '-z': u.z0 - r.min.z, '+z': r.max.z - u.z1 });
  }
  // vine strips: a surface can be climbed where a 'vine' solid grows on its face
  const vines = level.solids.filter((o) => o.tag === 'vine' && o.climbable);
  const vinesOf = new Map<number, Solid[]>();
  for (const sf of surfaces.values()) vinesOf.set(sf.id, vines.filter((v) => gapXZ(v, sf.solid) <= 0.05 && v.box.max.y >= sf.top - 0.5));
  /** Can `sf` be climbed from the point x/z (its own face is climbable, or a vine on it is within reach)? */
  const climbableFrom = (sf: RoofSurface, x: number, z: number): boolean =>
    !!sf.solid.climbable || (vinesOf.get(sf.id) ?? []).some((v) => Math.max(v.box.min.x - x, x - v.box.max.x, 0) <= 0.8 && Math.max(v.box.min.z - z, z - v.box.max.z, 0) <= 0.8);
  /** Can `sf`'s edge facing the point x/z be grabbed from below? */
  const grabbable = (sf: RoofSurface, x: number, z: number): boolean => {
    const o = overhang.get(sf.id);
    if (!o) return true;
    const b = sf.solid.box;
    const dx = x < b.min.x ? b.min.x - x : x > b.max.x ? x - b.max.x : 0;
    const dz = z < b.min.z ? b.min.z - z : z > b.max.z ? z - b.max.z : 0;
    const side = dx >= dz ? (x < b.min.x ? '-x' : '+x') : z < b.min.z ? '-z' : '+z';
    return o[side] <= 0.05;
  };
  // links between surfaces (both directions evaluated)
  const list = [...surfaces.values()];
  const links: RoofLink[] = [];
  for (const a of list)
    for (const b of list) {
      if (a === b) continue;
      const d = gapXZ(a.solid, b.solid);
      if (d > NINJA_LINKS.leap) continue;
      const dy = b.top - a.top;
      let kind: LinkKind | null = null;
      // touching (or within a hand's reach, 0.6 m): step / grab / climb / drop; otherwise a leap
      if (d <= 0.6) {
        if (Math.abs(dy) <= 0.4) kind = 'step';
        else if (dy > 0 && dy <= NINJA_LINKS.grab && grabbable(b, (a.solid.box.min.x + a.solid.box.max.x) / 2, (a.solid.box.min.z + a.solid.box.max.z) / 2)) kind = 'grab';
        else if (dy > 0 && climbableFrom(b, (a.solid.box.min.x + a.solid.box.max.x) / 2, (a.solid.box.min.z + a.solid.box.max.z) / 2)) kind = 'climb';
        // a PLAIN face up to wallRunUp: run up it and grab the edge (not under an overhang)
        else if (dy > 0 && dy <= NINJA_LINKS.wallRunUp && !b.solid.climbable && grabbable(b, (a.solid.box.min.x + a.solid.box.max.x) / 2, (a.solid.box.min.z + a.solid.box.max.z) / 2)) kind = 'wallRun';
        else if (dy < 0 && -dy <= NINJA_LINKS.drop) kind = 'drop';
      }
      if (!kind && d > 0.05) if (dy <= NINJA_LINKS.leapRise && -dy <= NINJA_LINKS.drop) kind = 'leap';
      if (kind) links.push({ from: a.id, to: b.id, kind });
    }
  // ground access: standable ground 0.6 m outside each edge, every metre along it
  const ground = new Map<number, GroundAccess>();
  for (const s of list) {
    const b = s.solid.box;
    let best: GroundAccess | null = null;
    const probe = (x: number, z: number) => {
      const g = phys.groundHeight(x, z, s.top - 0.5);
      if (g.solid && surfaces.has(g.solid.id)) return; // that is another surface, not the ground
      const y = g.y;
      const edge = s.top - y;
      if (edge <= 0) return;
      const kind: GroundAccess['kind'] | null =
        edge <= NINJA_LINKS.grab && grabbable(s, x, z) ? 'grab' : climbableFrom(s, x, z) ? 'climb' : edge <= NINJA_LINKS.wallRunUp && !s.solid.climbable && grabbable(s, x, z) ? 'wallRun' : null;
      if (!kind || (best && edge >= best.edge)) return;
      if (phys.querySolids(box3(x - BODY_R, y + 0.41, z - BODY_R, x + BODY_R, y + BODY_H, z + BODY_R)).length) return;
      const w = phys.waterAt(x, z);
      if (w && w.surfaceY - y > 0.8) return;
      best = { kind, edge, at: { x, z } };
    };
    for (let x = b.min.x; x <= b.max.x + 1e-6; x += 1) {
      probe(x, b.min.z - 0.6);
      probe(x, b.max.z + 0.6);
    }
    for (let z = b.min.z; z <= b.max.z + 1e-6; z += 1) {
      probe(b.min.x - 0.6, z);
      probe(b.max.x + 0.6, z);
    }
    if (best) ground.set(s.id, best);
  }
  const reachable = new Set<number>(ground.keys());
  const out = new Map<number, number[]>();
  for (const l of links) out.set(l.from, [...(out.get(l.from) ?? []), l.to]);
  const q = [...reachable];
  while (q.length) {
    const id = q.pop()!;
    for (const n of out.get(id) ?? [])
      if (!reachable.has(n)) {
        reachable.add(n);
        q.push(n);
      }
  }
  return { surfaces, links, ground, reachable };
}

/**
 * Rooftop rules (world-side, geometric):
 *  - every house roof is reached from the ground (directly: an edge ≤ 3.7 m above an adjacent standable spot, or through
 *    a crate / a neighbour's roof) and has ≥ 4 × 4 m of standing area;
 *  - a house roof's open edges are clean: no other solid in the band from 0.3 m below to 1 m above the top within 0.5 m
 *    outside an edge, unless it closes that edge (covers ≥ 90 % of it) or is a wall rising ≥ 1.9 m above the roof;
 *  - no two houses leave a gap 0 < gap < 1.2 m between their walls (a body is trapped);
 *  - each fort's upper parts (wall tops, wall-walks, tower tops, gallery and gatehouse roofs, beams) form ONE connected
 *    circuit, every part of it reachable from the ground, entered from the ground in ≥ 2 places.
 */
export function roofProblems(level: Level, phys = new PhysicsWorld(level), graph = roofGraph(level, phys), rows: readonly RoofRow[] = []): string[] {
  const out: string[] = [];
  const { surfaces, links, ground, reachable } = graph;
  // declared rows: every member present (a house + its roof), each consecutive pair linked directly in the declared
  // direction(s) — Euclidean gaps, directed links (a one-way drop does not link back)
  for (const row of rows) {
    const roofOf = (g: number) => [...surfaces.values()].find((sf) => sf.houseRoof && sf.solid.group === g);
    const members = row.groups.map((g) => ({ g, roof: roofOf(g) }));
    for (const m of members) if (!m.roof) out.push(`roof row '${row.name}': house group ${m.g} is missing (no house + roof)`);
    for (let i = 0; i + 1 < members.length; i++) {
      const a = members[i].roof;
      const c = members[i + 1].roof;
      if (!a || !c) continue;
      const dir = row.links[i] ?? 'both';
      const has = (f: RoofSurface, t: RoofSurface) => links.some((l) => l.from === f.id && l.to === t.id);
      const gap = gapXZ(a.solid, c.solid).toFixed(2);
      if (dir !== 'back' && !has(a, c)) out.push(`roof row '${row.name}': no direct link from group ${members[i].g} to ${members[i + 1].g} (gap ${gap} m, rise ${(c.top - a.top).toFixed(2)} m)`);
      if (dir !== 'forward' && !has(c, a)) out.push(`roof row '${row.name}': no direct link from group ${members[i + 1].g} back to ${members[i].g} (gap ${gap} m, rise ${(a.top - c.top).toFixed(2)} m)`);
    }
  }
  const houses = level.solids.filter((s) => s.tag === 'house');
  for (const s of surfaces.values()) {
    if (!s.houseRoof) continue;
    if (!reachable.has(s.id)) out.push(`roof ${s.id}: not reachable from the ground (edge > ${NINJA_LINKS.grab} m, no crate or neighbour roof)`);
    const b = s.solid.box;
    // standing area: the house footprint under the roof is at least 4 × 4 m and its top is clear
    const house = houses.find((h) => h.group === s.solid.group);
    if (house && (house.box.max.x - house.box.min.x < 4 || house.box.max.z - house.box.min.z < 4)) out.push(`roof ${s.id}: standing area under 4 × 4 m`);
    // edge fouling
    const band = (x0: number, z0: number, x1: number, z1: number, len: number, side: string) => {
      // a wall rising ≥ 1.9 m above the roof closes that stretch of edge (it is a wall, not clutter at the edge)
      const hits = phys.querySolids(box3(x0, s.top - 0.3, z0, x1, s.top + 1, z1)).filter((o) => o.id !== s.id && o.group !== s.solid.group && o.box.max.y < s.top + 1.9);
      if (!hits.length) return;
      const along = side === 'x' ? (o: Solid) => Math.min(o.box.max.z, z1) - Math.max(o.box.min.z, z0) : (o: Solid) => Math.min(o.box.max.x, x1) - Math.max(o.box.min.x, x0);
      const cover = hits.reduce((m, o) => Math.max(m, along(o)), 0);
      if (cover < 0.9 * len) out.push(`roof ${s.id}: edge fouled by solid ${hits[0].id}${hits[0].tag ? ` (${hits[0].tag})` : ''}`);
    };
    band(b.min.x - 0.5, b.min.z, b.min.x - 1e-3, b.max.z, b.max.z - b.min.z, 'x');
    band(b.max.x + 1e-3, b.min.z, b.max.x + 0.5, b.max.z, b.max.z - b.min.z, 'x');
    band(b.min.x, b.min.z - 0.5, b.max.x, b.min.z - 1e-3, b.max.x - b.min.x, 'z');
    band(b.min.x, b.max.z + 1e-3, b.max.x, b.max.z + 0.5, b.max.x - b.min.x, 'z');
  }
  for (let i = 0; i < houses.length; i++)
    for (let j = i + 1; j < houses.length; j++) {
      const a = houses[i].box;
      const c = houses[j].box;
      const overlapZ = Math.min(a.max.z, c.max.z) - Math.max(a.min.z, c.min.z) > 0;
      const overlapX = Math.min(a.max.x, c.max.x) - Math.max(a.min.x, c.min.x) > 0;
      const gx = Math.max(a.min.x - c.max.x, c.min.x - a.max.x);
      const gz = Math.max(a.min.z - c.max.z, c.min.z - a.max.z);
      if ((overlapZ && gx > 1e-3 && gx < 1.2) || (overlapX && gz > 1e-3 && gz < 1.2)) out.push(`houses ${houses[i].id} and ${houses[j].id}: a ${Math.max(gx, gz).toFixed(2)} m gap between their walls traps a body (≥ 1.2 m or closed)`);
    }
  for (const f of level.forts) {
    const parts = [...surfaces.values()].filter((s) => s.fortId === f.id && s.solid.tag !== 'crate');
    if (!parts.length) continue;
    // DIRECTED: every part reaches the representative (parts[0]) and is reached from it — a pursuer (or the player)
    // can get from any upper surface to any other without touching the ground
    const fwd = new Map<number, number[]>();
    const rev = new Map<number, number[]>();
    for (const l of links)
      if (surfaces.get(l.from)!.fortId === f.id && surfaces.get(l.to)!.fortId === f.id && surfaces.get(l.from)!.solid.tag !== 'crate' && surfaces.get(l.to)!.solid.tag !== 'crate') {
        fwd.set(l.from, [...(fwd.get(l.from) ?? []), l.to]);
        rev.set(l.to, [...(rev.get(l.to) ?? []), l.from]);
      }
    const reach = (adj: Map<number, number[]>) => {
      const seen = new Set<number>([parts[0].id]);
      const q = [parts[0].id];
      while (q.length) for (const n of adj.get(q.pop()!) ?? []) if (!seen.has(n)) (seen.add(n), q.push(n));
      return seen;
    };
    const from = reach(fwd);
    const to = reach(rev);
    const cut = parts.filter((p) => !from.has(p.id) || !to.has(p.id));
    if (cut.length) out.push(`fort ${f.id}: upper circuit split — ${cut.length} part(s) not mutually reachable (e.g. solid ${cut[0].id} ${cut[0].solid.tag}: ${from.has(cut[0].id) ? '' : 'not reached from'}${!from.has(cut[0].id) && !to.has(cut[0].id) ? ' / ' : ''}${to.has(cut[0].id) ? '' : 'no way back to'} solid ${parts[0].id})`);
    const stuck = parts.filter((p) => !reachable.has(p.id));
    if (stuck.length) out.push(`fort ${f.id}: ${stuck.length} upper part(s) not reachable from the ground (e.g. solid ${stuck[0].id} ${stuck[0].solid.tag} at ${stuck[0].top.toFixed(1)} m)`);
    const entries = parts.filter((p) => ground.has(p.id)).length;
    if (entries < 2) out.push(`fort ${f.id}: upper circuit reached from the ground in ${entries} place(s) (needs ≥ 2)`);
  }
  return out;
}
