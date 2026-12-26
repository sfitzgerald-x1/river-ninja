// THE TUNNEL FROM THE DRILL YARD TO THE GARDEN (`YARD_TUNNEL_ON`): one straight, lantern-lit way, 18 m deep, from gate 2 onto the garden's terrace. It takes the
// place of the Arrow Walk with its gallery (`arrowWalk.ts`) and of the audience hall (`hallFirst.ts`): both are solid stone now, and gates 3, 5 and 13 are gone.
// Stretched coordinates, at the heights the palace is built at.
//
// TWO STEPS, for the temple's garden is built between them. `layGardenSouth` first: the garden's south wall, which its gates are cut into, and what else
// `buildTempleCourt` looks for where the hall stood. `buildYardTunnel` after it: the tunnel and the stone round it.
// THE ROOM BEHIND SUMMER's GATE (`doorPlaces`) reaches into the old lane, x 50 to 58: the stone goes round and over it, never into it.
//
// The graph imports this file, and with it the shipped game: nothing of the level builder's (copings.ts, templeCourt.ts) may be imported here.
import type { Level, Solid } from '../../../core/contract';
import { box3, type Box3 } from '../../../core/math';
import { ARROW_WALK } from './courtData';
import { GARDEN } from './garden';
import { doorPlaces } from './gardenDoorsData';
import { GARDEN_PLAN } from './gardenPlan';
import { HALL_FIRST, onPlan } from './hallIsFirst';
import { LADDER, PalaceBuilder } from './kit';

export const YARD_TUNNEL_ON = { on: true };

export const YARD_TUNNEL = { x0: 29.5, x1: 34.5, z0: 818.5, z1: 836.5, floor: 68.0, head: 73.5, gateZ0: 822, gateZ1: 823.5, stairZ0: 828, stairZ1: 831.5, terraceY: 69.5 };

/** its side walls' outer faces, 1 m thick: the yard's rampart, the lane's old south wall and the stone in the lane end there */
export const TUNNEL_OUTER = { x0: YARD_TUNNEL.x0 - 1, x1: YARD_TUNNEL.x1 + 1 };

/** Does the tunnel stand on this level? Asked of what is built, not of the switch, so that lists and level agree. */
export const tunnelStands = (level: Level): boolean => level.solids.some((s) => s.tag === 'tunnel-floor');

const T = YARD_TUNNEL, O = TUNNEL_OUTER, FOOT = 66, CAP = 0.3, E = 1e-3;
/** the garden's south wall, z 831.5 to 833: the tunnel's full height ends with it, and gate 3's old house began there */
const WALL = ARROW_WALK.gardenWall, HOUSE = ARROW_WALK.g3;
/** the hall between its west and its east wall, and the wall across its north end */
const HALL = { x0: GARDEN.hall.x0, x1: GARDEN.hall.x1, z0: GARDEN.hall.z0, z1: GARDEN_PLAN.hallCorner.z, top: 82 };
const near = (a: number, b: number) => Math.abs(a - b) < E;
const middleIn = ({ box: { min, max } }: Solid, x0: number, z0: number, x1: number, z1: number) => {
  const x = (min.x + max.x) / 2, z = (min.z + max.z) / 2;
  return x > x0 && x < x1 && z > z0 && z < z1;
};

/** BEFORE THE GARDEN IS BUILT. Returns the pieces of its south wall, which still need their copings (`cope`). */
export function layGardenSouth(level: Level): Solid[] {
  const b = new PalaceBuilder(level), { z0, z1 } = WALL, [hallWest] = GARDEN.hall.west, [e0, e1] = GARDEN.hall.east, door = GARDEN.w4Door, M = HALL_FIRST.mark;
  // the hall's north gallery with its flight goes (the garden's west lies there)
  const [g0, g1] = GARDEN.w5.north;
  for (const s of level.solids.filter((q) => (q.tag === 'walk-deck' || q.tag === 'walk-stair') && middleIn(q, HALL.x0, g0, HALL.x1, g1))) b.remove(s);
  // the wall walk's door into the hall is walled up
  b.solid(box3(e0, LADDER.deck, door.z0, e1, door.head, door.z1), 'stone', 'court-wall');
  // THE SOUTH WALL: west of the hall to where the rock is as high, along hall and garden to the tunnel, and from the tunnel to the x 62 wall
  let rim = hallWest;
  while (rim > WALL.x0 && b.low(rim - 1, z0, rim, z1) < LADDER.barrierPagoda - 0.5) rim -= 1;
  const runs: [number, number, number][] = [[rim, hallWest, LADDER.barrierPagoda], [hallWest, e1, LADDER.barrierLane], [e1, O.x0, LADDER.barrierLane], [O.x1, WALL.x1, LADDER.barrierSpine]];
  const walls = runs.filter(([x0, x1]) => x1 > x0).map(([x0, x1, top]) => b.block(x0, z0, x1, z1, top, 'stone', 'court-wall'));
  // THE MARK by which `buildTempleCourt` knows that the way no longer leads through the garden's west: a stand-in, `buildYardTunnel` takes it out again
  b.solid(box3(M.x[0], FOOT, M.z[0], M.x[1], LADDER.deck, M.z[1]), 'stone', M.tag);
  return walls;
}

/** AFTER THE GARDEN, before the gates are placed. */
export function buildYardTunnel(level: Level): Solid[] {
  const b = new PalaceBuilder(level), S = LADDER.barrierSpine;
  /** what grows, lies or is drawn there goes */
  const clear = (x0: number, z0: number, x1: number, z1: number) => {
    b.clearAround(x0, z0, x1, z1, 0.01, 0.01);
    b.removeDecor((d) => d.kind !== 'mist' && d.pos.x > x0 && d.pos.x < x1 && d.pos.z > z0 && d.pos.z < z1);
  };
  /** a wall whose last 0.3 m sheds him, as every court wall's does */
  const coped = ({ min, max }: Box3, tag: string) => {
    b.solid(box3(min.x, min.y, min.z, max.x, max.y - CAP, max.z), 'stone', tag);
    b.solid(box3(min.x, max.y - CAP, min.z, max.x, max.y, max.z), 'stone', 'court-coping', { slideTop: true });
  };
  /** plain stone from under the ground up to `top` (its flat top is no coping: it is far wider than the slide-off fence) */
  const fill = (x0: number, z0: number, x1: number, z1: number, top: number) => {
    clear(x0, z0, x1, z1);
    b.solid(box3(x0, b.low(x0, z0, x1, z1) - 0.6, z0, x1, top, z1), 'stone', 'court-wall');
  };

  // ---- the tunnel
  clear(O.x0, T.z0, O.x1, T.z1);
  coped(box3(O.x0, FOOT, T.z0, T.x0, S, WALL.z1), 'tunnel-wall');
  coped(box3(T.x1, FOOT, T.z0, O.x1, S, WALL.z1), 'tunnel-wall');
  // (its ceiling, but for the lintel over gate 2, which is the drill yard's; a coped lip, 1 m deep, at either end)
  const lip = 1, roof = (z0: number, z1: number) => box3(T.x0, T.head, z0, T.x1, S, z1);
  coped(roof(T.z0, T.z0 + lip), 'tunnel-roof');
  b.solid(roof(T.z0 + lip, T.gateZ0), 'stone', 'tunnel-roof');
  b.solid(roof(T.gateZ1, WALL.z1 - lip), 'stone', 'tunnel-roof');
  coped(roof(WALL.z1 - lip, WALL.z1), 'tunnel-roof');
  // THE MOUTH IN THE GARDEN, from its south wall to the landing, under the roof of gate 3's old house: that roof begins behind the wall now
  const under = LADDER.thickG3;
  b.solid(box3(HOUSE.x0, FOOT, WALL.z1, T.x0, under, T.z1), 'stone', 'tunnel-wall');
  b.solid(box3(T.x1, FOOT, WALL.z1, HOUSE.x1, under, T.z1), 'stone', 'tunnel-wall');
  b.solid(box3(T.x0, T.head, WALL.z1, T.x1, under, T.z1), 'stone', 'tunnel-roof');
  for (const s of level.solids.filter((q) => q.tag === 'court-roof' && near(q.box.min.x, HOUSE.x0) && near(q.box.max.x, HOUSE.x1) && q.box.min.z < WALL.z1 - E)) {
    const { min, max } = s.box;
    if (max.z <= WALL.z1 + E) b.remove(s);
    else b.reshape(s, box3(min.x, min.y, WALL.z1, max.x, max.y, max.z));
  }
  // THE FLOOR, and the garden's own steps and passage (`GARDEN_PLAN.terrace`), widened from 4 m to the tunnel's 5
  b.solid(box3(T.x0, FOOT, T.z0, T.x1, T.floor, T.stairZ0), 'stone', 'tunnel-floor');
  const { up, passage, steps } = GARDEN_PLAN.terrace;
  const flight = level.solids.filter((s) => s.tag === 'court-stair' && middleIn(s, up.x0, up.z0, up.x1, up.z1));
  const landing = level.solids.filter((s) => s.tag === 'garden-terrace' && middleIn(s, passage.x0, passage.z0, passage.x1, passage.z1));
  if (flight.length !== steps || landing.length !== 1) throw new Error(`the yard's tunnel: ${flight.length} steps and ${landing.length} floors of the garden's way in, not ${steps} and 1`);
  for (const s of flight) s.tag = 'tunnel-stair';
  for (const s of [...flight, ...landing]) b.reshape(s, box3(T.x0, s.box.min.y, s.box.min.z, T.x1, s.box.max.y, s.box.max.z));
  for (const [z, y] of [[824.5, T.floor], [828.5, 68.4], [832.5, T.terraceY]])
    for (const x of [29.9, 34.1]) b.addDecor({ kind: 'stoneLantern', tag: 'yard-tunnel', leg: 4, pos: { x, y, z }, yaw: 0, scale: 1, seed: Math.round(z * 10 + x) });

  // ---- the lane, filled between its south wall and the garden's
  for (const s of level.solids.filter((q) => onPlan(q, HALL_FIRST.mark))) b.remove(s);
  const z0 = T.gateZ1, z1 = WALL.z0, east = WALL.x1, room = doorPlaces().find((d) => d.group === 2)!.house, lid = GARDEN_PLAN.floor + GARDEN_PLAN.doors.high + GARDEN_PLAN.doors.shell;
  fill(-40.5, z0, O.x0, z1, LADDER.barrierLane);
  fill(O.x1, z0, room.x0, z1, S);
  fill(room.x0, z0, room.x1, room.z0, S);
  b.solid(box3(room.x0, lid, room.z0, room.x1, S, z1), 'stone', 'court-wall');
  fill(room.x1, z0, east, z1, S);

  // ---- the hall, filled between its walls. Its last metre toward the garden is a wall with a coping, so that nobody gets hold of its edge from there
  const H = HALL, across = H.z1 - 1, inHall = new Set(['walk-deck', 'walk-stair', 'merlon', 'hall-edge']);
  for (const s of level.solids.filter((q) => inHall.has(q.tag ?? '') && middleIn(q, H.x0, H.z0, H.x1, H.z1))) b.remove(s);
  fill(H.x0, H.z0, H.x1, across, H.top);
  coped(box3(H.x0, b.low(H.x0, across, H.x1, H.z1) - 0.6, across, H.x1, H.top, H.z1), 'court-wall');
  // (its west wall and that one's coping go up by a metre with it)
  const [w0, w1] = GARDEN.hall.west;
  for (const s of level.solids.filter((q) => near(q.box.min.x, w0) && near(q.box.max.x, w1) && near(q.box.min.z, H.z0))) {
    const { min, max } = s.box, cap = s.tag === 'court-coping';
    b.reshape(s, box3(min.x, cap ? H.top - CAP : min.y, min.z, max.x, cap ? H.top : H.top - CAP, max.z));
  }
  // (and its drawn roof would lie in the stone)
  if (level.drawn) level.drawn = level.drawn.filter((d) => d.tag !== 'palace-hall-roof');
  return b.added;
}
