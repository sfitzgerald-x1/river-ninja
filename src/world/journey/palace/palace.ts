// THE PALACE FORTRESS (fortress v2, the user's "build it as drawn"): the world coder's post-stretch job for leg 4. Everything here
// is authored in STRETCHED coordinates (old z + 100 north of the third cut) and runs after the leg's other post-stretch jobs, so
// no id on main moves: new records take fresh ids past the last of their kind; removed ones leave their ids unused. Every record
// the job adds or removes is listed in the stretch's `replaced` record by "the palace" (`stretch.test.ts` counts them).
import type { Level } from '../../../core/contract';
import type { PostStretchJob } from '../../ascent/journey';
import { PhysicsWorld } from '../../../core/physics';
import { PALACE_GROUND_ON } from '../../relief';
import { STRETCH_OF } from '../../stretchRecord';
import type { LegStructures } from '../types';

import { PALACE_BY, PalaceBuilder } from './kit';
import { pagodaRoofs } from '../../slideTop';
import { buildArrowWalk } from './arrowWalk';
import { GARDEN_PLAN } from './gardenPlan';
import { buildDrillYard, closeW1Bowl } from './drillYard';
import { buildGarden, landMoatStair, levelHallEdge } from './garden';
import { buildWestWing, partitionStair } from './westWing';
import { breakTorii, buildForecourt, splinterTorii } from './forecourt';
import { placeGates } from './gates';
import { placeGarrison } from './garrison';
import { buildInnerMaze, INNER_MAZE_ON, repostInnerMaze, routeInnerMaze } from './innerMaze';
import { placeInnerMazeBattles } from './innerMazeBattle';
import { placeShrines } from './shrines';
import { fortressCap } from '../../fortressCap';
import { capGate1, closeHallRoof, cope, copeBarbicanWalls, copeLowWall, copeWalls, returnFromPocket } from './copings';
import { returnFromHillside } from './hillsideReturn';
import { closeGorgeCorner, fillGorge } from './gorgeFill';
import { moveHall } from './hallFirst';
import { HALL_FIRST, HALL_FIRST_ON, hallIsFirst } from './hallIsFirst';
import { buildTempleCourt, courtStands, TEMPLE_COURT_ON } from './templeCourt';
import { buildYardTunnel, layGardenSouth, tunnelStands, YARD_TUNNEL, YARD_TUNNEL_ON } from './yardTunnel';

export { PALACE_BY };

export const PALACE = {
  /** K9, THE UPPER WARD (built; the gorge way): its floor at 78 between his court's east wall and the gorge's rock (x 22 … 60, z 914 … 954; stretched).
   *  Its footprint clears every rock: a relief tor there (seeds 2, 3, 5, 8, 9, 10, 11) is the seed-3 Phase chain's first link
   *  onto the gorge's run-rock tops, and a rest from K9's white assassins (3.6–4.5 m over the floor; their reach is 2.0 m). */
  k9: { x0: 22, z0: 914, x1: 60, z1: 954 },
};

type Replaced = NonNullable<ReturnType<typeof STRETCH_OF.get>>['replaced'];

function record(level: Level, rec: NonNullable<Replaced>[number]): void {
  const s = STRETCH_OF.get(level);
  if (s) (s.replaced ??= []).push(rec);
}

/** K9's footprint clear (the lead's ruling (a) on the seed-3 chain): every `rock` whose centre stands in K9 goes; ids unused. */
export function clearK9Rocks(level: Level): number[] {
  // (it is ground: the palace ground's own switch, off ONLY to compare the level with main: with these rocks left standing the climb from the
  // upper ward towards his court's walls is open again)
  if (!PALACE_GROUND_ON.on) return [];
  const K = PALACE.k9;
  const gone: number[] = [];
  for (let i = level.solids.length - 1; i >= 0; i--) {
    const s = level.solids[i];
    if (s.tag !== 'rock') continue;
    const cx = (s.box.min.x + s.box.max.x) / 2, cz = (s.box.min.z + s.box.max.z) / 2;
    if (cx < K.x0 || cx > K.x1 || cz < K.z0 || cz > K.z1) continue;
    level.solids.splice(i, 1);
    gone.push(s.id);
    record(level, { kind: 'solid', id: s.id, by: PALACE_BY, removed: true });
  }
  return gone.sort((a, b) => a - b);
}

/** The palace's post-stretch job (registered last on leg 4: `leg4.ts`). */
/** THE MAIN WAY through the built stages (stretched; every gate open): out of the sanmon, west across the drill yard between
 *  its dressing, north by the stable front, through G-D into the lane, east along it to the old road at (36, 828). Leg 4's road
 *  record (`checks.road`, the journey's walks) and its `temple-forecourt` path between the sanmon (28, 788) and (36, 828) take it. */
export const MAIN_WAY: [number, number][] = [[28, 793], [26, 799.5], [-16, 799.5], [-31, 799.5], [-31.5, 816], [-34, 818], [-34, 825.8], [32, 825.8], [32, 839]];
/** THE MAIN WAY WITH THE HALL BEFORE THE LANE: out of G-D's passage he turns into the hall, and comes into the lane by its new door */
export const HALL_WAY: [number, number][] = [...MAIN_WAY.slice(0, -2), ...HALL_FIRST.way.map(([x, z]): [number, number] => [x, z]), ...MAIN_WAY.slice(-2)];
/** THE MAIN WAY THROUGH THE TUNNEL (`yardTunnel.ts`): past the shrine, straight over the yard to gate 2 and up into the garden */
export const TUNNEL_WAY: [number, number][] = [[28, 793], [28, 800], [32, 812], [32, YARD_TUNNEL.gateZ0], [32, YARD_TUNNEL.z1]];
/** the main way of THIS level */
export const mainWay = (level: Level): readonly [number, number][] => (tunnelStands(level) ? TUNNEL_WAY : hallIsFirst(level) ? HALL_WAY : MAIN_WAY);
/** ... and on (I-1 (iv)): west across the garden north of the pagoda, over the bridge into the hall, up S3, round K6's alleys
 *  (south, west, north), through the yard to G6, up S4 and through the west gap into his court, to his door's approach */
/** THE ISLAND LOOP (I-1 (iii-b); the lead's ruling, the journey coder's crossings): from G3's landing round the frozen lake's east
 *  side to the shore's notch, over the east `lake-bridge` onto the island's top, over the west `lake-bridge` to the west bank, south
 *  along the bank strip (the west crossing's corridor) to the hall's bridge. Path `palace-island-loop`. */
export const ISLAND_LOOP: [number, number][] = [[32, 839], [14, 874], [5, 874], [1, 874], [-7, 874], [-15, 874], [-21, 874], [-21, 856], [-29, 856]];
export const WEST_WAY: [number, number][] = [...ISLAND_LOOP.slice(1), [-36.5, 856], [-36.5, 865], [-34.5, 878.5], [-54, 878.5], [-54, 892], [-37.5, 892], [-37.5, 912], [-55, 912], [-55, 916.8], [-36, 916.8], [-33, 916.8], [-30, 917], [-30, 919.5], [-30, 923.5], [-29, 926], [-25, 926], [-25, 923.5], [-25, 919.5], [-25, 912], [-21.5, 910.5], [-20, 910.5], [-8, 911], [0, 914], [0, 926]];

/** ... WITH THE TEMPLE's GARDEN: along its stone path, over the arched bridge to the grille, up the great stair and through the broken torii */
export const COURT_WAY: [number, number][] = [...GARDEN_PLAN.path.slice(1).map(([x, z]): [number, number] => [x, z]), [0, 913.5], [0, 920]];

const near = (p: { x: number; z: number }, x: number, z: number) => Math.hypot(p.x - x, p.z - z) < 0.6;
/** replace the span strictly between the sanmon (28, 788) and (47, 837) with the main way (y: `y(x, z)`) */
function reroute<P extends { x: number; z: number }>(points: P[], main: readonly [number, number][], make: (x: number, z: number) => P, west = false, on: readonly [number, number][] = WEST_WAY): P[] | null {
  const i = points.findIndex((p) => near(p, 28, 788));
  // (the road: with the west wing, on to his door's approach (0, 934); the forecourt path: to the gorge stair's foot, as before)
  const j = west ? points.findIndex((p) => near(p, 0, 934)) : points.findIndex((p) => near(p, 47, 837));
  if (i < 0 || j <= i) return null;
  const way = west ? [...main, ...on] : main;
  return [...points.slice(0, i + 1), ...way.map(([x, z]) => make(x, z)), ...points.slice(j)];
}

/** The floor the way runs on at each of its points, where floors lie over each other too (S4's stair over its well, a passage under its
 *  roof): walked from the sanmon in 0.1 m steps, a player's feet wide, each step onto the highest floor at most a stair's rise up. */
function wayFloors(ph: PhysicsWorld, way: readonly [number, number][]): Map<string, number> {
  const out = new Map<string, number>(), R = 0.34, RISE = 0.6;
  const floor = (x: number, z: number, y: number) => {
    let top = ph.groundHeight(x, z, y + RISE).y;
    for (const dx of [-R, R]) for (const dz of [-R, R]) top = Math.max(top, ph.groundHeight(x + dx, z + dz, y + RISE).y);
    return top;
  };
  let [x, z] = way[0], y = floor(x, z, ph.terrainHeight(x, z) + 0.4);
  for (const [tx, tz] of way) {
    const n = Math.max(1, Math.ceil(Math.hypot(tx - x, tz - z) / 0.1)), x0 = x, z0 = z;
    for (let i = 1; i <= n; i++) y = floor((x = x0 + ((tx - x0) * i) / n), (z = z0 + ((tz - z0) * i) / n), y);
    out.set(`${tx},${tz}`, Math.round(y * 1000) / 1000);
  }
  return out;
}

export function rerouteMainWay(level: Level, legs: LegStructures[]): void {
  // (with the garden built the main way's last point, past gate 3, would lie on the terrace's steps: the garden's own way begins at their head)
  const court = courtStands(level), main = mainWay(level).filter(([x, z]) => !(court && x === 32 && z === 839)), on = court ? COURT_WAY : WEST_WAY;
  const floors = wayFloors(new PhysicsWorld(level), [[28, 788], ...main, ...on, [0, 934]]);
  const y = (x: number, z: number) => floors.get(`${x},${z}`)!;
  for (const leg of legs) {
    const road = (leg.checks as { road?: { x: number; y: number; z: number }[] }).road;
    const west = PALACE_STAGES.westWing && PALACE_STAGES.garden;
    const r = road && (reroute(road, main, (x, z) => ({ x, y: y(x, z), z }), west, on) ?? (west ? reroute(road, main, (x, z) => ({ x, y: y(x, z), z })) : null));
    if (road && r) road.splice(0, road.length, ...r);
  }
  for (const p of level.paths ?? []) {
    if (p.id !== 'temple-forecourt') continue;
    const pt = (x: number, z: number) => ({ x, y: y(x, z), z }), from = p.points.findIndex((q) => near(q, 28, 788));
    // (the forecourt path's old branch to the gorge stair is shut off by the court: it runs with the main way to his door's approach)
    const r = court && from >= 0 ? [...p.points.slice(0, from + 1), ...[...main, ...on, [0, 934] as [number, number]].map(([x, z]) => pt(x, z))] : reroute(p.points, main, pt);
    if (r) {
      p.points = r;
      record(level, { kind: 'path', id: p.id, by: PALACE_BY });
    }
  }
  // THE WEST WING's PATH (a new record: the forecourt path keeps its branch to the gorge stair, the gorge way): from G3's
  // landing in the garden along WEST_WAY to his door's approach, where the `A4-floor` path runs on
  if (!court && PALACE_STAGES.westWing && PALACE_STAGES.garden && level.paths) {
    const pt = ([x, z]: [number, number]) => ({ x, y: y(x, z), z });
    const base = level.paths.find((p) => p.id === 'temple-forecourt');
    const loop = ISLAND_LOOP.map(pt), west = [ISLAND_LOOP[ISLAND_LOOP.length - 1], ...WEST_WAY.slice(ISLAND_LOOP.length - 1), [0, 934] as [number, number]].map(pt);
    level.paths.push({ ...(base ?? { width: 3.5 }), id: 'palace-island-loop', points: loop } as (typeof level.paths)[number]);
    level.paths.push({ ...(base ?? { width: 3.5 }), id: 'palace-west', points: west } as (typeof level.paths)[number]);
    record(level, { kind: 'path', id: 'palace-island-loop', by: PALACE_BY, added: true });
    record(level, { kind: 'path', id: 'palace-west', by: PALACE_BY, added: true });
  }
}

/** THE PAGODA (the user kept main's pagoda; the lead's ruling): its records are main's, and its roofs above the archer's ring —
 *  roofs 2–5 and the finial — take the slide-off flag in place (ids kept), so no top above the ring is a standing place. */
export function flagPagoda(level: Level): number[] {
  const b = new PalaceBuilder(level);
  const roofs = pagodaRoofs(level);
  return roofs.length === 6 ? roofs.slice(1).map((s) => Object.assign(b.flag(s), { runSide: true }).id) : [];
}

/** THE PAGODA's FOOTING: the moat's bank was cut up to its west wall, whose foot then hung up to 0.9 m over the slope. Plain stone,
 *  flush under the wall and never above its foot (no step, no hold), from the slope up to it; the ground closes it 1.5 m in. The
 *  pagoda's own records stay main's. */
export function underpinPagoda(level: Level): number | null {
  const tower = level.solids.filter((s) => s.tag === 'pagoda' && s.material === 'wood').sort((a, b) => a.box.min.y - b.box.min.y)[0];
  if (!tower) return null;
  const T = tower.box;
  return new PalaceBuilder(level).block(T.min.x, T.min.z, T.min.x + 2, T.max.z, T.min.y, 'stone', 'pagoda-foot').id;
}

/** What is put on the finished walls: the indoor maze, the main way, and (I-2 and I-3) the barred gates, the garrison and the shrines. */
function placeOnWalls(level: Level, legs: LegStructures[]): void {
  buildInnerMaze(level); // (the indoor maze in the old outer court: after every wall, before what stands on them)
  routeInnerMaze(level, legs);
  rerouteMainWay(level, legs);
  if (PALACE_STAGES.gates) placeGates(level);
  if (PALACE_STAGES.garrison) {
    placeGarrison(level);
    repostInnerMaze(level);
  }
  if (INNER_MAZE_ON.on) placeInnerMazeBattles(level); // (its first two rooms' people, battles and barred doors)
  if (PALACE_STAGES.shrines) placeShrines(level);
}

export const palaceAfterStretch: PostStretchJob = (level, parts, stretch) => {
  // (authored in STRETCHED coordinates only: with the stretch off — a comparison build — the palace is not built)
  if (!stretch) return;
  clearK9Rocks(level);
  if (PALACE_STAGES.pagoda) flagPagoda(level);
  if (PALACE_STAGES.drillYard) {
    // (the temple's court stands on all of these: without one of them it is not built)
    const court = TEMPLE_COURT_ON.on && PALACE_STAGES.arrowWalk && PALACE_STAGES.garden && PALACE_STAGES.westWing && PALACE_STAGES.forecourt && PALACE_STAGES.torii && PALACE_STAGES.pagoda && PALACE_STAGES.copings;
    // (the tunnel leads onto the court's terrace: without the court, a comparison build, the lane and the hall stand as they were)
    const tunnel = YARD_TUNNEL_ON.on && court;
    buildDrillYard(level, PALACE_STAGES.lowLanding, tunnel);
    if (PALACE_STAGES.arrowWalk && !tunnel) buildArrowWalk(level);
    if (PALACE_STAGES.arrowWalk && PALACE_STAGES.garden) buildGarden(level);
    if (PALACE_STAGES.arrowWalk && PALACE_STAGES.garden && PALACE_STAGES.westWing) buildWestWing(level);
    if (PALACE_STAGES.westWing && PALACE_STAGES.forecourt) buildForecourt(level);
    if (PALACE_STAGES.arrowWalk && PALACE_STAGES.garden && PALACE_STAGES.pagoda) underpinPagoda(level); // (last, so no built id moves)
    if (PALACE_STAGES.arrowWalk && PALACE_STAGES.garden && PALACE_STAGES.westWing) partitionStair(level);
    // (a stage that moves walls at the very end has these placed after it; nothing built in between reads a gate, an enemy, a shrine or a path)
    // (the garden takes the rooms his way led through with the hall in its old place: it brings the hall's move along)
    const hallFirst = !tunnel && (HALL_FIRST_ON.on || court) && PALACE_STAGES.arrowWalk && PALACE_STAGES.garden && PALACE_STAGES.westWing && PALACE_STAGES.copings;
    const placeLast = hallFirst || court;
    if (!placeLast) placeOnWalls(level, parts.legs);
    if (PALACE_STAGES.westWing && PALACE_STAGES.forecourt && PALACE_STAGES.torii) breakTorii(level);
    if (PALACE_STAGES.arrowWalk && PALACE_STAGES.garden) landMoatStair(level);
    if (PALACE_STAGES.lowLanding) closeW1Bowl(level);
    if (PALACE_STAGES.arrowWalk && PALACE_STAGES.garden) levelHallEdge(level);
    // (last of all: no built id moves, and every wall stands as it will)
    if (PALACE_STAGES.copings) copeWalls(level);
    if (PALACE_STAGES.copings && PALACE_STAGES.hallRoof && PALACE_STAGES.westWing && PALACE_STAGES.forecourt) {
      closeHallRoof(level);
      returnFromPocket(level);
    }
    if (PALACE_STAGES.torii) splinterTorii(level); // (after all that was there before it: no id of theirs moves)
    if (PALACE_STAGES.copings && PALACE_STAGES.gate1Tops) capGate1(level);
    if (PALACE_STAGES.gorgeFill) fillGorge(level); // (after every other solid: no built id moves)
    if (PALACE_STAGES.outerWall) fortressCap(level, stretch);
    if (PALACE_STAGES.gorgeFill) closeGorgeCorner(level); // (after the outer wall: no id moves)
    if (PALACE_STAGES.copings && PALACE_STAGES.lowWall) copeLowWall(level); // (this one's and the next one's are the last solids: no id moves)
    if (PALACE_STAGES.copings && PALACE_STAGES.barbicanWall) copeBarbicanWalls(level);
    // (outside the west walls: the ground there gives him back; its boxes begin at the walls' outer faces)
    if (PALACE_STAGES.arrowWalk && PALACE_STAGES.garden && PALACE_STAGES.westWing && PALACE_STAGES.hillside) returnFromHillside(level);
    if (hallFirst) moveHall(level);
    if (tunnel) cope(level, layGardenSouth(level));
    if (court) buildTempleCourt(level);
    if (tunnel) buildYardTunnel(level);
    if (placeLast) placeOnWalls(level, parts.legs);
  }
};

/** The I-1 stages built (tests switch a stage off to compare). (The audience hall before the lane has a switch of its own: `HALL_FIRST_ON`.) */
export const PALACE_STAGES = { drillYard: true, arrowWalk: true, garden: true, westWing: true, forecourt: true, pagoda: true, gates: true, garrison: true, shrines: true, copings: true, torii: true, hallRoof: true, hillside: true, gate1Tops: true, gorgeFill: true, outerWall: true, lowWall: true, barbicanWall: true, lowLanding: true };
