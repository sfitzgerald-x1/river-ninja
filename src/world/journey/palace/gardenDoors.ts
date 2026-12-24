// THE GARDEN's FOUR DOORS (the user, 2026-12-24: "each section has a door where an enemy group pops out to battle"): one house to a season, standing inside the outer
// wall, its leaves shut until its group's turn. SPRING's IS THE BERSERKER's GATEHOUSE (`gardenEdge.ts`); the other three are built here, all alike. Every place comes
// from `gardenPlan.ts` and is read when the garden is built, never while the modules load.
//
// Part of `buildTempleCourt`, called from there; the two files import each other, so nothing of templeCourt.ts may be read here while the module loads.
//
// NOBODY GETS THROUGH FROM THIS SIDE: a house has no way on, its back is the outer wall itself.
import { GARDEN_PLAN, type Rect } from './gardenPlan';
import { r3, type Site } from './templeCourt';

export type GardenGroup = 1 | 2 | 3 | 4;
/** the tag of a door's two shut leaves, the only solids that have it: whoever opens the door takes them out. (Spring's keeps the one the renderer knows, `COURT.berserker.tag`) */
export const doorTag = (group: GardenGroup): string => (group === 1 ? 'berserker-gate' : `garden-door-${group}`);
export const DOOR_PARTS = {
  /** the house's own walls and its roof */
  tag: 'garden-door-house',
  /** a leaf's thickness */
  leaf: 0.3,
  /** from the opening's head to the eaves */
  lintel: 0.8,
  /** the roof: `rise` from course to course, three to a side. Nothing on it sheds: he may climb and stand up there */
  roof: { rise: 0.35, courses: 3 },
} as const;

/** A door's house seen from above, and the ground right inside its leaves. `u` runs along its face. */
export interface DoorPlace { group: GardenGroup; house: Rect; inside: Rect; face: number; mid: number; into: '+z' | '+x' }
export function doorPlaces(): DoorPlace[] {
  const { half, wide, deep, places } = GARDEN_PLAN.doors, leaf = DOOR_PARTS.leaf, B = GARDEN_PLAN.bounds;
  return places.map(({ group, at: [x, z], into }): DoorPlace =>
    into === '+z'
      ? { group, into, face: z, mid: x, house: { x0: x - wide / 2, z0: B.z0, x1: x + wide / 2, z1: r3(B.z0 + deep) }, inside: { x0: x - half, z0: B.z0, x1: x + half, z1: r3(z - leaf) } }
      : { group, into, face: x, mid: z, house: { x0: B.x0, z0: z - wide / 2, x1: r3(B.x0 + deep), z1: z + wide / 2 }, inside: { x0: B.x0, z0: z - half, x1: r3(x - leaf), z1: z + half } });
}

function house(S: Site, D: DoorPlace): void {
  const { b } = S, { half, high } = GARDEN_PLAN.doors, K = DOOR_PARTS, H = D.house, head = r3(GARDEN_PLAN.floor + high), eaves = r3(head + K.lintel), alongX = D.into === '+z';
  b.clearAround(H.x0, H.z0, H.x1, H.z1, 1, 1.5);
  b.removeDecor((d) => d.kind !== 'mist' && d.pos.x > H.x0 && d.pos.x < H.x1 && d.pos.z > H.z0 && d.pos.z < H.z1);
  /** a piece from u0 to u1 along the face and from w0 to w1 into the garden */
  const piece = (u0: number, u1: number, w0: number, w1: number): Rect => (alongX ? { x0: r3(u0), z0: r3(w0), x1: r3(u1), z1: r3(w1) } : { x0: r3(w0), z0: r3(u0), x1: r3(w1), z1: r3(u1) });
  const [u0, u1, w0, w1] = alongX ? [H.x0, H.x1, H.z0, H.z1] : [H.z0, H.z1, H.x0, H.x1];
  for (const [p, q] of [[u0, D.mid - half], [D.mid + half, u1]]) { const r = piece(p, q, w0, w1); b.block(r.x0, r.z0, r.x1, r.z1, head, 'stone', K.tag); }
  b.slab(H.x0, head, H.z0, H.x1, eaves, H.z1, 'wood', K.tag);
  // THE ROOF rises from both ends toward the middle, one box to a course, level where he stands
  const step = (u1 - u0) / (2 * K.roof.courses);
  for (let i = 0; i < K.roof.courses; i++) { const r = piece(u0 + i * step, u1 - i * step, w0, w1), y = r3(eaves + i * K.roof.rise); b.slab(r.x0, y, r.z0, r.x1, r3(y + K.roof.rise), r.z1, 'roof', K.tag); }
  for (const [p, q] of [[D.mid - half, D.mid], [D.mid, D.mid + half]]) { const r = piece(p, q, D.face - K.leaf, D.face); b.block(r.x0, r.z0, r.x1, r.z1, head, 'wood', doorTag(D.group)); }
}

export function gardenDoors(S: Site): void {
  for (const D of doorPlaces()) house(S, D);
}
