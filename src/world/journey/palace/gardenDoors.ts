// THE GARDEN's FOUR DOORS (the user, 2026-12-24: "each section has a door where an enemy group pops out to battle"): one house to a season, standing inside the outer
// wall, its leaves shut until its group's turn. Spring's is the berserker's (`berserkerGate` in the plan), between two cherries: he leaps down from its roof. Summer's is a guardian's face, a cave behind
// its mouth and a stone door at the cave's end; autumn's a passage with a double door at its end, winter's a round stone that rolls aside. Every place comes from `gardenPlan.ts` and is read when the garden is built, never while the modules load.
//
// Part of `buildTempleCourt`, called from there; the two files import each other, so nothing of templeCourt.ts may be read here while the module loads.
//
// NOBODY GETS THROUGH FROM THIS SIDE, and what stops him he sees: a door or, behind it, the outer wall itself.
import { box3 } from '../../../core/math';
import { GARDEN_PLAN, type Rect } from './gardenPlan';
import { SCENE_PARTS } from './gardenScenes';
import { r3, type Site } from './templeCourt';

export type GardenGroup = 1 | 2 | 3 | 4;
/** the tag of a door's two shut leaves, the only solids that have it: whoever opens the door takes them out. (Spring's keeps the one the renderer knows, `COURT.berserker.tag`) */
export const doorTag = (group: GardenGroup): string => (group === 1 ? 'berserker-gate' : `garden-door-${group}`);
export const DOOR_PARTS = {
  /** the house's own walls and its roof */
  tag: 'garden-door-house',
  /** a leaf's thickness, and the guardian's stone door's */
  leaf: 0.3, stone: 0.4,
  /** the trunks beside spring's gate, the guardian's brow and shoulders */
  trunk: 'spring-door-tree', guardian: 'water-guardian',
  /** from the opening's head to the eaves */
  lintel: 0.8,
  /** the roof: `rise` from course to course, from the eaves over the door back to the outer wall. Nothing on it sheds: he may climb and stand up there */
  roof: { rise: 0.35, courses: 3 },
} as const;

/** A door's house seen from above; `inside`: the room behind its shut leaves; `face` and `leaf`: where its front stands and the leaves' front, on the axis of `into`; `mid`: its middle along the face. */
export interface DoorPlace { group: GardenGroup; house: Rect; inside: Rect; face: number; leaf: number; mid: number; into: '+z' | '+x' | '-x' }
export function doorPlaces(): DoorPlace[] {
  const { half, wide, places } = GARDEN_PLAN.doors, K = DOOR_PARTS, B = GARDEN_PLAN.bounds, G = GARDEN_PLAN.berserkerGate;
  const spring: DoorPlace = { group: 1, into: '-x', face: G.x, leaf: G.x, mid: G.z, house: { x0: G.x, z0: G.z - wide / 2, x1: B.x1, z1: G.z + wide / 2 }, inside: { x0: r3(G.x + K.leaf), z0: G.z - half, x1: B.x1, z1: G.z + half } };
  return [spring, ...places.map(({ group, at: [x, z], into, side, leaf }): DoorPlace => {
    const w = half + side, room = group === 4 ? GARDEN_PLAN.doors.stone.mouth : half, thick = group === 2 ? K.stone : group === 4 ? GARDEN_PLAN.doors.stone.thick : K.leaf;
    return into === '+z'
      ? { group, into, face: z, leaf: r3(B.z0 + leaf), mid: x, house: { x0: x - w, z0: B.z0, x1: x + w, z1: z }, inside: { x0: x - half, z0: B.z0, x1: x + half, z1: r3(B.z0 + leaf - thick) } }
      : { group, into, face: x, leaf: r3(B.x0 + leaf), mid: z, house: { x0: B.x0, z0: z - w, x1: x, z1: z + w }, inside: { x0: B.x0, z0: z - room, x1: r3(B.x0 + leaf - thick), z1: z + room } };
  })];
}

function house(S: Site, D: DoorPlace): void {
  const { b } = S, { guardian: M, ridge, stone: Q } = GARDEN_PLAN.doors, winter = D.group === 4, half = winter ? Q.mouth : GARDEN_PLAN.doors.half, high = winter ? Q.axle + Q.mouth : GARDEN_PLAN.doors.high;
  const K = DOOR_PARTS, H = D.house, B = GARDEN_PLAN.bounds, floor = GARDEN_PLAN.floor, head = r3(floor + high), eaves = r3(head + (winter ? Q.lintel : K.lintel)), alongX = D.into === '+z';
  b.clearAround(H.x0, H.z0, H.x1, H.z1, 1, 1.5);
  b.removeDecor((d) => d.kind !== 'mist' && d.pos.x > H.x0 && d.pos.x < H.x1 && d.pos.z > H.z0 && d.pos.z < H.z1);
  /** a piece from u0 to u1 along the face, and from w0 to w1 into the garden, counted from the outer wall */
  const piece = (u0: number, u1: number, w0: number, w1: number): Rect =>
    alongX ? { x0: r3(u0), z0: r3(B.z0 + w0), x1: r3(u1), z1: r3(B.z0 + w1) } : D.into === '+x' ? { x0: r3(B.x0 + w0), z0: r3(u0), x1: r3(B.x0 + w1), z1: r3(u1) } : { x0: r3(B.x1 - w1), z0: r3(u0), x1: r3(B.x1 - w0), z1: r3(u1) };
  const [u0, u1] = alongX ? [H.x0, H.x1] : [H.z0, H.z1], from = D.into === '+z' ? B.z0 : D.into === '+x' ? B.x0 : B.x1, w1 = r3(Math.abs(D.face - from)), front = r3(Math.abs(D.leaf - from));
  const cave = D.group === 2, passage = D.group === 3;
  for (const [p, q] of [[u0, D.mid - half], [D.mid + half, u1]]) { const r = piece(p, q, 0, w1); b.block(r.x0, r.z0, r.x1, r.z1, head, 'stone', K.tag); }
  b.slab(H.x0, head, H.z0, H.x1, eaves, H.z1, cave ? 'stone' : 'wood', K.tag);
  const E = SCENE_PARTS.edge, sill = r3(floor + E.up);
  /** an edge he catches, before the front, from p to q along it */
  const edge = (p: number, q: number, w: number, material: 'wood' | 'stone') => { const r = piece(p, q, w, w + E.deep); b.solid(box3(r.x0, r3(sill - E.thick), r.z0, r.x1, sill, r.z1), material, E.tag); };
  if (cave) {
    // THE BROW over the mouth, and A SHOULDER on either side with a stone that juts out of it: from the ground onto the stone, from it onto the shoulder and the rock over the cave, from there onto the brow
    const Q = M.shoulder, brow = piece(u0, u1, w1 - M.brow.front, w1), w = w1 - Q.short;
    b.slab(brow.x0, eaves, brow.z0, brow.x1, r3(floor + M.brow.high), brow.z1, 'stone', K.guardian);
    for (const [p, q] of [[u0 - Q.wide, u0], [u1, u1 + Q.wide]]) {
      const r = piece(p, q, 0, w), m = (p + q) / 2;
      b.clearAround(r.x0, r.z0, r.x1, r.z1, 1, 1.5);
      b.block(r.x0, r.z0, r.x1, r.z1, r3(floor + Q.high), 'stone', K.guardian);
      edge(m - E.wide / 2, m + E.wide / 2, w, 'stone');
    }
  } else {
    // A BEAM's END sticks out of the front on either side of the opening: from the ground onto it, from it over the eaves
    for (const [p, q] of [[u0, D.mid - half], [D.mid + half, u1]]) {
      if (winter) continue; // (`winterStone`: beside the stone and its way)
      const m = passage ? (p < D.mid ? q - E.wide / 2 : p + E.wide / 2) : (p + q) / 2;
      edge(m - E.wide / 2, m + E.wide / 2, w1, 'wood');
    }
    // THE ROOF. Over the passage a ridge along it, over the others every course a third of their depth farther back, up against the outer wall: no groove holds him, and he stands level on every one
    for (let i = 0; i < K.roof.courses; i++) {
      const r = passage ? piece(D.mid - ridge[i] / 2, D.mid + ridge[i] / 2, 0, w1) : piece(u0, u1, 0, w1 - (i * w1) / K.roof.courses), y = r3(eaves + i * K.roof.rise);
      b.slab(r.x0, y, r.z0, r.x1, r3(y + K.roof.rise), r.z1, 'roof', K.tag);
    }
  }
  if (winter) return winterStone(S, D);
  for (const [p, q] of [[D.mid - half, D.mid], [D.mid, D.mid + half]]) { const r = piece(p, q, front - (cave ? K.stone : K.leaf), front); b.block(r.x0, r.z0, r.x1, r.z1, head, cave ? 'stone' : 'wood', doorTag(D.group)); }
}

/** THE STONE's WAY, for its drawing and its solid alike: how far it has rolled along z, `s` seconds after it began (the gates artist's curve: it starts and stops softly). Shut again it goes the same way back */
export function stoneRolled(s: number): number {
  const { opens, stone, places } = GARDEN_PLAN.doors, t = Math.min(1, Math.max(0, s / opens[4])), z = places.find((p) => p.group === 4)!.at[1];
  return (stone.to - z) * t * t * (3 - 2 * t);
}

/** WINTER's ROUND STONE (the user: "a stone that rolls out of the way"), shut before its round mouth, as a stack of courses that keeps to the disc's outline: no corner of it is felt that is not seen. All of it has
 *  the door's tag and goes with the stone. Its wing wall, so that it leans on something along its whole way; the edges he catches, clear of that way on either side. */
function winterStone({ b }: Site, D: DoorPlace): void {
  const { high, stone: Q } = GARDEN_PLAN.doors, K = DOOR_PARTS, B = GARDEN_PLAN.bounds, H = D.house, E = SCENE_PARTS.edge, floor = GARDEN_PLAN.floor, y0 = floor + Q.axle;
  /** half the width of a circle round the axle at the height y */
  const across = (r: number, y: number) => Math.sqrt(Math.max(0, r * r - (y - y0) * (y - y0)));
  const x0 = r3(D.face + Q.gap), x1 = r3(x0 + Q.thick), top = y0 + Q.r, n = 16, h = (top - floor) / n;
  for (let i = 0; i < n; i++) {
    const a = floor + i * h, w = r3(across(Q.r, a + h / 2));
    b.solid(box3(x0, r3(i ? a : floor - 0.6), r3(D.mid - w), x1, r3(a + h), r3(D.mid + w)), 'stone', doorTag(D.group));
  }
  // THE MOUTH, round up to its crown: what the circle leaves of the square front, in courses
  const rows = 26, m = (Q.axle + Q.mouth) / rows;
  for (let i = 0; i < rows; i++) {
    const y = floor + i * m, w = r3(across(Q.mouth, y + m / 2)), y1 = y + m, low = i ? y : floor - 0.6;
    if (w >= Q.mouth - 0.02) continue;
    for (const [p, q] of [[D.mid - Q.mouth, D.mid - w], [D.mid + w, D.mid + Q.mouth]]) b.solid(box3(r3(D.face - Q.front), r3(low), r3(p), D.face, r3(y1), r3(q)), 'stone', K.tag);
  }
  // THE WING, as high as the other gates' walls: a step up to this one's eaves
  b.clearAround(B.x0, Q.wing, x1, H.z0, 0.5, 1);
  b.removeDecor((d) => d.kind !== 'mist' && d.pos.x > B.x0 && d.pos.x < x1 && d.pos.z > Q.wing && d.pos.z < D.mid + Q.r);
  b.block(B.x0, Q.wing, D.face, H.z0, r3(floor + high + K.lintel), 'stone', K.tag);
  const sill = r3(floor + E.up);
  for (const [p, q] of [[Q.wing, r3(Q.wing + E.wide)], [r3(D.mid + Q.r + 0.1), H.z1]]) b.solid(box3(D.face, r3(sill - E.thick), p, r3(D.face + E.deep), sill, q), 'stone', E.tag);
}

/** THE TWO CHERRIES that bind spring's gate with their roots: only their trunks are solid */
function trunks({ b }: Site): void {
  const { at, r, high } = GARDEN_PLAN.doors.trunks;
  for (const [x, z] of at) {
    const q: Rect = { x0: r3(x - r), z0: r3(z - r), x1: r3(x + r), z1: r3(z + r) };
    b.clearAround(q.x0, q.z0, q.x1, q.z1, 0.5, 0.5);
    b.solid(box3(q.x0, r3(b.low(q.x0, q.z0, q.x1, q.z1) - 0.6), q.z0, q.x1, r3(GARDEN_PLAN.floor + high), q.z1), 'wood', DOOR_PARTS.trunk, { shape: 'cylinder' });
  }
}

export function gardenDoors(S: Site): void {
  for (const D of doorPlaces()) house(S, D);
  trunks(S);
}
