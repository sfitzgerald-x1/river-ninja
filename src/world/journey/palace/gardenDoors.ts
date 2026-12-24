// THE GARDEN's FOUR GATES (the user, 2026-12-24: "each section has a door where an enemy group pops out to battle"), one to a season, its leaves shut until its group's turn. ALL FOUR LIE FLUSH IN THE GARDEN's
// OUTER WALL (the user: "make sure all spawn gates are flush with walls"): the wall runs on beside and above the opening, and the passage goes straight back behind it into a closed room. Spring's is the
// berserker's (`berserkerGate` in the plan), between two cherries: he leaps down from a niche over it. Summer's is a cave with a stone door at its end, winter's a round stone that rolls aside. Round autumn's the south
// wall itself steps forward over a broad stretch, in its full height (`stretch`), for right behind that wall runs the lane's gallery; its passage has a double door at its end.
// Every place comes from `gardenPlan.ts` and is read when the garden is built, never while the modules load.
//
// Two parts of `buildTempleCourt`, called from there: `gateOpenings` cuts the walls, `gardenDoors` builds what lies behind and before them. The two files import each other, so nothing of templeCourt.ts may be read here
// while the module loads.
//
// NOBODY GETS OUT THROUGH A GATE, and what stops him he sees: a door or, behind it, the room's own walls.
import type { Solid } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { ARROW_WALK } from './arrowWalk';
import { COPINGS_OF } from './copings';
import { GARDEN_PLAN, type Rect } from './gardenPlan';
import { SCENE_PARTS } from './gardenScenes';
import { COURT, r3, reshape, stepped, type Site } from './templeCourt';

export type GardenGroup = 1 | 2 | 3 | 4;
/** the tag of a door's two shut leaves, the only solids that have it: whoever opens the door takes them out. (Spring's keeps the one the renderer knows, `COURT.berserker.tag`) */
export const doorTag = (group: GardenGroup): string => (group === 1 ? 'berserker-gate' : `garden-door-${group}`);
export const DOOR_PARTS = {
  /** a room's own walls and ceiling (autumn's has none: it lies in the wall's mass) */
  tag: 'garden-door-house',
  /** what closes the berserker's niche behind the wall */
  niche: 'garden-door-niche',
  /** THE SHUTTER before the berserker's niche, the only solid that has it: shut in the level as it is built, open from before spring until he has leapt out (the captain, 24 Dec: no place he can reach and is then sent back from).
   *  Whoever brings him in takes it out, and puts it back when the player is clear of it and of the niche */
  shutter: 'garden-door-shutter',
  /** a leaf's thickness, and summer's stone door's */
  leaf: 0.3, stone: 0.4,
  /** the trunks beside spring's gate */
  trunk: 'spring-door-tree', // (their tops shed him: nobody could follow him up there)
} as const;

/** A gate seen from above. `face`: the wall's face it lies in; `leaf`: the shut leaves' front; both on the axis of `into`. `mid`: its middle along the face. `room`: all the ground from the
 *  face back to its end; `inside`: what of it lies behind the shut leaves; `house`: its outline with its walls. `forward`: from where to
 *  where along x the wall steps forward to that face; without it the face is the garden's own edge */
export interface DoorPlace { group: GardenGroup; forward?: { x0: number; x1: number }; house: Rect; room: Rect; inside: Rect; face: number; leaf: number; mid: number; into: '+z' | '+x' | '-x' }

/** from u0 to u1 along a gate's face, and from w0 to w1 m BEHIND it (less than nothing: before it, in the garden) */
const behind = ({ into, face }: Pick<DoorPlace, 'into' | 'face'>, u0: number, u1: number, w0: number, w1: number): Rect =>
  into === '+z' ? { x0: r3(u0), z0: r3(face - w1), x1: r3(u1), z1: r3(face - w0) }
    : into === '+x' ? { x0: r3(face - w1), z0: r3(u0), x1: r3(face - w0), z1: r3(u1) }
      : { x0: r3(face + w0), z0: r3(u0), x1: r3(face + w1), z1: r3(u1) };

export function doorPlaces(): DoorPlace[] {
  const { half, shell, places, stone: Q } = GARDEN_PLAN.doors, K = DOOR_PARTS, G = GARDEN_PLAN.berserkerGate;
  /** (`leaf`: how far before the face the leaves' front stands, `deep`: how far the room reaches behind it, `back`: the wall behind that) */
  const gate = (group: GardenGroup, into: DoorPlace['into'], face: number, mid: number, leaf: number, deep: number, back: number = shell): DoorPlace => {
    const at = { into, face }, wide = group === 4 ? Q.mouth : half, thick = group === 2 ? K.stone : group === 4 ? Q.thick : K.leaf, a = mid - wide, c = mid + wide;
    return { group, into, face, mid, leaf: r3(into === '-x' ? face - leaf : face + leaf), room: behind(at, a, c, 0, deep), inside: behind(at, a, c, Math.max(0, thick - leaf), deep), house: behind(at, a - shell, c + shell, 0, deep + back) };
  };
  return [gate(1, '-x', G.x, G.z, 0, G.back - G.x), ...places.map(({ group, at: [x, z], into, leaf, room, back, forward }): DoorPlace => {
    const D = into === '+z' ? gate(group, into, z, x, leaf, room, back) : gate(group, into, x, z, leaf, room, back);
    return forward ? { ...D, forward } : D;
  })];
}

/** half the clear width of a gate's opening, and its height over the floor */
function mouthOf(D: DoorPlace): { half: number; high: number } {
  const { half, high, stone: Q } = GARDEN_PLAN.doors;
  return D.group === 4 ? { half: Q.mouth, high: r3(Q.axle + Q.mouth) } : { half, high };
}
/** half the width of a circle round winter's axle, `y` m over the floor */
const across = (r: number, y: number): number => Math.sqrt(Math.max(0, r * r - (y - GARDEN_PLAN.doors.stone.axle) ** 2));
/** a piece that stands on the ground, or in it: its foot never higher than under the garden's floor, whatever the hill behind the walls does */
function standing({ b }: Site, r: Rect, top: number, material: Solid['material'], tag: string): Solid {
  return b.solid(box3(r.x0, r3(Math.min(GARDEN_PLAN.floor, b.low(r.x0, r.z0, r.x1, r.z1)) - 0.6), r.z0, r.x1, top, r.z1), material, tag);
}

// ---------------------------------------------------------------------------------------------- in the walls
/** The outer wall a gate looks out of: how thick it is, and which end of the piece it is cut from stays the old solid: the one that meets the next wall, for that one was built on to it. */
function wallOf(into: DoorPlace['into']): { thick: number; keeps: 'low' | 'high' } {
  const { south, east, west } = COURT;
  return into === '+z' ? { thick: r3(south.z1 - south.z0), keeps: 'high' } : into === '-x' ? { thick: r3(east.x1 - east.x0), keeps: 'high' } : { thick: r3(west.x1 - west.x0), keeps: 'low' };
}
/** the same gate seen from the outer wall it is cut into: its face there is the garden's own edge, whether the wall steps forward before it or not */
function atWall(D: DoorPlace): DoorPlace {
  const { x0, x1, z0 } = GARDEN_PLAN.bounds;
  return { ...D, face: D.into === '+z' ? z0 : D.into === '+x' ? x0 : x1 };
}
/** Takes the opening's whole width out of the wall, from its foot to its top; returns that top. The south wall and the west wall are older pieces that have their coping already: it is cut with them. The new end gets its own
 *  (`S.coped`). */
function cutWall(S: Site, D: DoorPlace): number {
  const { b, level } = S, { half } = mouthOf(D), { thick, keeps } = wallOf(D.into), O = behind(D, D.mid - half, D.mid + half, 0, thick), k = D.into === '+z' ? 'x' : 'z', e = 1e-6;
  const over = level.solids.filter(({ tag, slideTop, box: { min, max } }) => tag === 'court-wall' && !slideTop && Math.abs(max.y - min.y) > GARDEN_PLAN.doors.high
    && min.x < O.x0 + e && max.x > O.x1 - e && min.z < O.z0 + e && max.z > O.z1 - e);
  if (over.length !== 1) throw new Error(`the garden's gate ${D.group}: ${over.length} pieces of wall over its whole opening, not one`);
  const [w] = over, capId = [...(COPINGS_OF.get(level) ?? [])].find(([, of]) => of === w.id)?.[0], cap = level.solids.find((s) => s.id === capId), { min, max } = w.box, top = cap ? cap.box.max.y : max.y;
  const [a, c] = [D.mid - half, D.mid + half].map(r3), part = (from: number, to: number, y0: number, y1: number) => (k === 'x' ? box3(from, y0, min.z, to, y1, max.z) : box3(min.x, y0, from, max.x, y1, to));
  const [old, fresh] = keeps === 'high' ? [[c, max[k]], [min[k], a]] : [[min[k], a], [c, max[k]]];
  S.coped.add(b.solid(part(fresh[0], fresh[1], min.y, top), 'stone', 'court-wall').id);
  // (a piece of this same build is not one that stood before)
  const cut = (s: Solid) => { const q = part(old[0], old[1], s.box.min.y, s.box.max.y); if (b.added.includes(s)) s.box = q; else reshape(S, s, q); };
  cut(w);
  if (cap) cut(cap);
  return top;
}

/** THE OPENINGS: the wall is cut, and over the opening it runs on in its own material and as thick. Over spring's there is the berserker's niche; winter's is round up to its crown. */
export function gateOpenings(S: Site): void {
  const { b } = S, floor = GARDEN_PLAN.floor, N = GARDEN_PLAN.berserkerGate.walk, Q = GARDEN_PLAN.doors.stone;
  for (const D of doorPlaces()) {
    const top = cutWall(S, atWall(D));
    if (D.forward) { stretch(S, D, D.forward, top); continue; }
    const { half, high } = mouthOf(D), { thick } = wallOf(D.into), head = r3(floor + high), a = D.mid - half, c = D.mid + half;
    const piece = (u0: number, u1: number, y0: number, y1: number) => { const r = behind(D, u0, u1, 0, thick); return b.solid(box3(r.x0, r3(y0), r.z0, r.x1, r3(y1), r.z1), 'stone', 'court-wall'); };
    let from = head;
    if (D.group === 1) {
      from = r3(N.top + N.high);
      piece(a, c, head, N.top);
      piece(a, N.z0, N.top, from);
      piece(N.z1, c, N.top, from);
    }
    S.coped.add(piece(a, c, from, top).id);
    if (D.group !== 4) continue;
    // what the circle leaves of the square opening, in courses
    const rows = 26, m = high / rows;
    for (let i = 0; i < rows; i++) {
      const y = i * m, w = across(Q.mouth, y + m / 2);
      if (w >= Q.mouth - 0.02) continue;
      for (const [p, q] of [[a, D.mid - w], [D.mid + w, c]]) piece(p, q, floor + (i ? y : -0.6), floor + y + m);
    }
  }
}

/** WHERE THE WALL STEPS FORWARD (autumn's; the user must not see a house in front of a wall again): from the old south wall to the gate's face one solid mass, but for the passage and the room. Its front is a wall like the old
 *  one, as thick and as high, `top`, with the same coping. BEHIND THAT THE TOP RISES in courses to the old wall and sheds him toward the garden: were the front its lowest course, he would have a metre less to climb from the
 *  pagoda's balcony, 3 m before it. In the east it fills the nook between itself, the landing of the way in and gate 3's house too, flush with that house: a shaft 2 m wide between two high walls would be a way up. */
function stretch(S: Site, D: DoorPlace, F: { x0: number; x1: number }, top: number): void {
  const { b } = S, W = atWall(D), { half, high } = mouthOf(D), { thick } = wallOf(D.into), G = ARROW_WALK.g3, T = 'court-wall', head = r3(GARDEN_PLAN.floor + high), a = r3(D.mid - half), c = r3(D.mid + half);
  const wall = W.face, lip = r3(D.face - thick), outer = r3(wall - thick);
  clearFor(S, { x0: F.x0, z0: wall, x1: G.x0, z1: D.face });
  // the old wall: whole over the opening's head; under it only what stays behind the room
  standing(S, { x0: a, z0: outer, x1: c, z1: D.room.z0 }, head, 'stone', T);
  S.coped.add(b.solid(box3(a, head, outer, c, top, wall), 'stone', T).id);
  // the front
  for (const [x0, x1] of [[F.x0, a], [c, F.x1]]) S.coped.add(standing(S, { x0, z0: lip, x1, z1: D.face }, top, 'stone', T).id);
  S.coped.add(b.solid(box3(a, head, lip, c, top, D.face), 'stone', T).id);
  // the courses behind it, each as wide as the wall is thick, and the mass under them
  const low = r3(top + COURT.roofStep), under = stepped(S, { x0: F.x0, z0: wall, x1: F.x1, z1: lip }, 'x', low, [[thick, 2], [thick, 1], [r3(lip - wall - 2 * thick), 0]]);
  stepped(S, { x0: F.x1, z0: wall, x1: G.x0, z1: G.z1 }, 'x', low, [[thick, 2], [thick, 1], [r3(G.z1 - wall - 2 * thick), 0]]);
  for (const [x0, x1, z1] of [[F.x0, a, lip], [c, F.x1, lip], [F.x1, G.x0, G.z1]]) standing(S, { x0, z0: wall, x1, z1 }, under, 'stone', T);
  b.solid(box3(a, head, wall, c, under, lip), 'stone', T);
}

// ---------------------------------------------------------------------------------------------- behind them
function clearFor({ b }: Site, r: Rect): void {
  b.clearAround(r.x0, r.z0, r.x1, r.z1, 1, 1.5);
  b.removeDecor((d) => d.kind !== 'mist' && d.pos.x > r.x0 && d.pos.x < r.x1 && d.pos.z > r.z0 && d.pos.z < r.z1);
}

/** THE ROOM behind a gate, closed on every side and from above; its floor is the ground. (Where the wall steps forward its mass is the room's walls and ceiling.) Its shut leaves, and an edge he catches on either side of it: over that the wall goes on smoothly, for it is an outer one. */
function room(S: Site, D: DoorPlace): void {
  const { b } = S, { shell, ledges } = GARDEN_PLAN.doors, K = DOOR_PARTS, E = SCENE_PARTS.edge, floor = GARDEN_PLAN.floor, { half, high } = mouthOf(D), { thick } = wallOf(D.into), head = r3(floor + high);
  const a = D.mid - half, c = D.mid + half, deep = D.into === '+z' ? D.room.z1 - D.room.z0 : D.room.x1 - D.room.x0;
  clearFor(S, D.house);
  if (!D.forward) {
    for (const [u0, u1, w0] of [[a - shell, a, thick], [c, c + shell, thick], [a, c, deep]]) standing(S, behind(D, u0, u1, w0, deep + shell), head, 'stone', K.tag);
    // (spring's ceiling is the niche's floor too)
    const lid = behind(D, a - shell, c + shell, thick, deep + shell);
    b.slab(lid.x0, head, lid.z0, lid.x1, D.group === 1 ? GARDEN_PLAN.berserkerGate.walk.top : r3(head + shell), lid.z1, 'stone', K.tag);
  }
  if (D.group === 1) niche(S, D, thick);
  if (D.group === 4) roundStone(S, D);
  else {
    const front = Math.abs(D.leaf - D.face), t = D.group === 2 ? K.stone : K.leaf;
    for (const [u0, u1] of [[a, D.mid], [D.mid, c]]) standing(S, behind(D, u0, u1, front, front + t), head, D.group === 2 ? 'stone' : 'wood', doorTag(D.group));
  }
  const sill = r3(floor + E.up);
  for (const u of ledges[D.group]) {
    const r = behind(D, u, u + E.wide, -E.deep, 0);
    clearFor(S, r);
    b.solid(box3(r.x0, r3(sill - E.thick), r.z0, r.x1, sill, r.z1), D.group === 1 ? 'wood' : 'stone', E.tag);
  }
}

/** THE BERSERKER's NICHE, what of it lies behind the wall: its sides, its back and its lid, and the shutter that closes it toward the garden. */
function niche({ b }: Site, D: DoorPlace, thick: number): void {
  const { shell } = GARDEN_PLAN.doors, N = GARDEN_PLAN.berserkerGate.walk, deep = r3(N.x1 - D.face), y1 = r3(N.top + N.high);
  const piece = (u0: number, u1: number, w0: number, from: number, to: number) => { const r = behind(D, u0, u1, w0, deep + shell); b.slab(r.x0, from, r.z0, r.x1, to, r.z1, 'stone', DOOR_PARTS.niche); };
  piece(N.z0 - shell, N.z0, thick, N.top, y1);
  piece(N.z1, N.z1 + shell, thick, N.top, y1);
  piece(N.z0, N.z1, deep, N.top, y1);
  piece(N.z0 - shell, N.z1 + shell, thick, y1, r3(y1 + shell));
  // (in the wall's own face, like the leaves under it: no sill, nothing to stand on before it)
  const q = behind(D, N.z0, N.z1, 0, DOOR_PARTS.leaf);
  b.solid(box3(q.x0, N.top, q.z0, q.x1, y1, q.z1), 'wood', DOOR_PARTS.shutter);
}

/** THE STONE's WAY, for its drawing and its solid alike: how far it has rolled along z, `s` seconds after it began (the gates artist's curve: it starts and stops softly). Shut again it goes the same way back */
export function stoneRolled(s: number): number {
  const { opens, stone, places } = GARDEN_PLAN.doors, t = Math.min(1, Math.max(0, s / opens[4])), z = places.find((p) => p.group === 4)!.at[1];
  return (stone.to - z) * t * t * (3 - 2 * t);
}

/** WINTER's ROUND STONE (the user: "a stone that rolls out of the way"), shut before its round mouth, as a stack of courses that keeps to the disc's outline: no corner of it is felt that is not seen. All of it has
 *  the door's tag and goes with the stone. It leans on the garden's own wall along its whole way. He may stand on its top, 5.45 m up: the wall in the north-west corner is built for that (`COURT.inner.winter`). */
function roundStone({ b }: Site, D: DoorPlace): void {
  const { stone: Q } = GARDEN_PLAN.doors, floor = GARDEN_PLAN.floor, x0 = r3(D.face + Q.gap), x1 = r3(x0 + Q.thick), n = 16, h = (Q.axle + Q.r) / n;
  for (let i = 0; i < n; i++) {
    const y = i * h, w = across(Q.r, y + h / 2);
    b.solid(box3(x0, r3(floor + (i ? y : -0.6)), r3(D.mid - w), x1, r3(floor + y + h), r3(D.mid + w)), 'stone', doorTag(D.group));
  }
}

// ---------------------------------------------------------------------------------------------- before them
/** THE TWO CHERRIES that bind spring's gate with their roots: only their trunks are solid */
function trunks({ b }: Site): void {
  const { at, r, high } = GARDEN_PLAN.doors.trunks;
  for (const [x, z] of at) {
    const q: Rect = { x0: r3(x - r), z0: r3(z - r), x1: r3(x + r), z1: r3(z + r) };
    b.clearAround(q.x0, q.z0, q.x1, q.z1, 0.5, 0.5);
    b.solid(box3(q.x0, r3(b.low(q.x0, q.z0, q.x1, q.z1) - 0.6), q.z0, q.x1, r3(GARDEN_PLAN.floor + high), q.z1), 'wood', DOOR_PARTS.trunk, { shape: 'cylinder', slideTop: true });
  }
}

export function gardenDoors(S: Site): void {
  for (const D of doorPlaces()) room(S, D);
  trunks(S);
}
