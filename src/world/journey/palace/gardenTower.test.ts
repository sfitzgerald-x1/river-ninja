// SUMMER's TOWER (`gardenTower.ts`) in the real garden, at the heights the palace is built at (`asBuilt`). While the build doesn't call it yet, this file sets it up itself, in the
// older ruin's place. Every row has its control: the same measurement on a level where the thing is wrong.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type InputState, type Level, type Solid } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, yawOf, type Vec3 } from '../../../core/math';
import { PhysicsWorld, type Body } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { createPlayer } from '../../../mechanics/player';
import { MOVE } from '../../../mechanics/shared/tuning';
import { buildJourney } from '../../ascent/journey';
import { BODY } from '../../metrics';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { capExitProblems, slideTopProblems } from '../../slideTop';
import { GARDEN_PLAN as P, type P2 } from './gardenPlan';
import { SCENE_PARTS } from './gardenScenes';
import { gardenTower, topEast, TOWER_PARTS as K, towerClimbs, towerFlights, type TowerClimb } from './gardenTower';
import { HALL_FIRST_ON } from './hallIsFirst';
import { PalaceBuilder } from './kit';
import { asBuilt } from './lift.testkit';
import { TEMPLE_COURT_ON, type Site } from './templeCourt';

const TIME = 3_600_000, EPS = 1e-6;
const T = P.tower, C: number = T.core, R: number = T.ring, [CX, CZ] = T.at, FOOT: number = P.floor, [S1, S2, S3] = T.stages, MID = (C + R) / 2;
const AIR = K.beam.air, WAY = 3;
const PLAYER = { r: BODY.player.radius, h: BODY.player.height }, KNIGHT = { r: 0.5, h: 2.05 };

const f2 = (v: number) => v.toFixed(2);
const at3 = (p: Vec3) => `(${f2(p.x)}, ${f2(p.y)}, ${f2(p.z)})`;
const show = (s: Solid) => `#${s.id} ${s.tag} ${at3(s.box.min)} … ${at3(s.box.max)}`;

let L: Level, mine: Solid[], near: Solid[], ph: PhysicsWorld, climbs: TowerClimb[];
beforeAll(() => {
  const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
  [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
  try { L = asBuilt(() => buildJourney(1)); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
  if (!L.solids.some((s) => s.tag === K.core)) {
    // (the older ruin goes, with its stair, its rubble and its stones)
    const { at: [x, z], r, rubble } = P.ruin, own = (s: Solid) => !!s.tag?.startsWith('summer-ruin') || ((s.tag === SCENE_PARTS.edge.tag || s.tag === 'court-stair') && s.box.min.x > x - r - 1 && s.box.max.x < x + r + 1 && s.box.min.z > z - r - 1 && s.box.max.z < rubble.z1 + 1);
    L.solids = L.solids.filter((s) => !own(s));
    const S: Site = { level: L, b: new PalaceBuilder(L), changed: [], removed: [], stairs: [], coped: new Set() };
    gardenTower(S);
  }
  ph = new PhysicsWorld(L);
  const M = R + 1.5;
  near = L.solids.filter(({ box: { min, max } }) => max.x > CX - M && min.x < CX + M && max.z > CZ - M && min.z < CZ + M);
  mine = near.filter((s) => s.tag?.startsWith(K.core) || s.tag === SCENE_PARTS.edge.tag);
  const b = new PalaceBuilder(L);
  climbs = towerClimbs((q) => b.low(q.x0, q.z0, q.x1, q.z1));
}, TIME);

/** the level with some pieces gone, and with some more */
const changed = (gone: (s: Solid) => boolean, more: readonly Solid[] = []): Level => ({ ...L, solids: [...L.solids.filter((s) => !gone(s)), ...more] });
const isStair = (s: Solid) => s.tag === K.stair;
const isRoof = (s: Solid) => s.tag === K.roof;
const middle = (s: Solid): P2 => [(s.box.min.x + s.box.max.x) / 2 - CX, (s.box.min.z + s.box.max.z) / 2 - CZ];
/** how deep a piece goes into the round wall; under 0: how far it stays off it */
const intoCore = ({ box: { min, max } }: Solid): number => C - Math.hypot(Math.max(min.x - CX, 0, CX - max.x), Math.max(min.z - CZ, 0, CZ - max.z));
/** two pieces share ground plan */
const share = (a: Solid, b: Solid, by = 0.02) => (['x', 'z'] as const).every((k) => Math.min(a.box.max[k], b.box.max[k]) - Math.max(a.box.min[k], b.box.min[k]) > by);
const isBeam = (s: Solid) => s.tag === K.bracket;
/** the treads of the second flight: on the west side, wherever their inner end lies */
const inWest = (s: Solid) => isStair(s) && s.box.min.x < CX - R + EPS && Math.abs(middle(s)[1]) < C;
const raised = (s: Solid, by: number, id: number): Solid => ({ ...s, id, box: box3(s.box.min.x, s.box.min.y + by, s.box.min.z, s.box.max.x, s.box.max.y + by, s.box.max.z) });

// ---------------------------------------------------------------------------------------------- on foot
/** EVERY PLACE A BODY WALKS TO from a point, a cell of half a metre at a time, by the physics itself: no jump, and no drop of more than two steps */
function onFoot(level: Level, from: P2, body: { r: number; h: number }): Vec3[] {
  const w = new PhysicsWorld(level), cell = 0.5, M = R + 1.5, seen = new Set<string>(), out: Vec3[] = [];
  const key = (p: Vec3) => `${Math.round(p.x / cell)},${Math.round(p.z / cell)},${Math.round(p.y * 4)}`;
  const start = { x: from[0], y: w.groundHeight(from[0], from[1], FOOT + 1).y + 0.002, z: from[1] }, todo: Vec3[] = [start];
  seen.add(key(start));
  while (todo.length) {
    const a = todo.pop()!;
    out.push(a);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = a.x + dx * cell, z = a.z + dz * cell;
      if (Math.abs(x - CX) > M || Math.abs(z - CZ) > M) continue;
      const b: Body = { pos: { ...a }, vel: { x: 0, y: 0, z: 0 }, radius: body.r, height: body.h };
      let g = true;
      for (let i = 0; i < 12; i++) {
        const left = (x - b.pos.x) * dx + (z - b.pos.z) * dz;
        b.vel = { x: (dx * Math.min(6 * FIXED_DT, left)) / FIXED_DT, y: g ? -1 : b.vel.y - 32 * FIXED_DT, z: (dz * Math.min(6 * FIXED_DT, left)) / FIXED_DT };
        g = w.moveAndCollide(b, FIXED_DT, { wasGrounded: g, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown }).grounded;
      }
      if (!g || Math.hypot(b.pos.x - x, b.pos.z - z) > 0.03 || b.pos.y < a.y - 2 * SCENE_PARTS.riser - 0.05) continue;
      const p = { x, y: b.pos.y, z }, k = key(p);
      if (seen.has(k)) continue;
      seen.add(k);
      todo.push(p);
    }
  }
  return out;
}
/** the foot of the stair: the ring's north-east corner */
const FOOT_AT: P2 = [CX + MID, CZ + MID];

// ---------------------------------------------------------------------------------------------- the real player
function world(level: Level, at: Vec3, yaw: number) {
  const sim = new Sim({ ...level, spawns: { player: at, playerYaw: yaw, enemies: [] } }), p = createPlayer({ spawn: at, yaw }), w = { sim, p, jumps: 0, back: 0 };
  sim.add(p);
  sim.events.on('jump', () => void w.jumps++);
  sim.events.on('playerReturned', () => void w.back++);
  return w;
}
function heading(yaw: number): InputState {
  const i = emptyInput();
  i.move = { x: 0, y: 1 };
  i.down.forward = true;
  i.cameraYaw = yaw;
  i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  return i;
}
/** He runs through these points and never jumps. Null: he got there and ended at the height `y` */
function goes(level: Level, from: Vec3, pts: readonly P2[], y: number): string | null {
  const w = world(level, from, yawOf({ x: pts[0][0] - from.x, y: 0, z: pts[0][1] - from.z })), { sim, p } = w;
  for (const [x, z] of pts) {
    let left = Math.ceil(((2 * Math.hypot(x - p.pos.x, z - p.pos.z)) / MOVE.runSpeed + 1) / FIXED_DT);
    for (; left > 0 && Math.hypot(x - p.pos.x, z - p.pos.z) > 0.4; left--) sim.step(heading(yawOf({ x: x - p.pos.x, y: 0, z: z - p.pos.z })), FIXED_DT);
    if (left <= 0) return `held at ${at3(p.pos)} before (${f2(x)}, ${f2(z)})`;
  }
  if (w.jumps || w.back) return w.jumps ? 'he jumped' : 'put back';
  return Math.abs(p.pos.y - y) > 0.35 ? `ends at ${at3(p.pos)}` : null;
}
/** ONE JUMP straight up, then the stick toward the edge: he catches it and pulls himself up. Null: he stands on the roof */
function catches(level: Level, from: Vec3, yaw: number, roof: { x0: number; z0: number; x1: number; z1: number }, eaves: number): string | null {
  const w = world(level, from, yaw), { sim, p } = w;
  for (let k = 0; k < 10; k++) sim.step(emptyInput(), FIXED_DT);
  if (!p.motor.grounded || Math.abs(p.pos.y - from.y) > 0.05) return `he does not stand at ${at3(from)}, but at ${at3(p.pos)}`;
  for (let k = 0; k < 150; k++) {
    // (his head passes the eaves' underside before he leans in)
    const i = k < 8 ? emptyInput() : heading(yaw);
    i.cameraYaw = yaw;
    i.down.jump = k < 30;
    i.pressed.jump = k === 0;
    sim.step(i, FIXED_DT);
    if (p.motor.grounded && p.pos.y > eaves - 0.05 && p.pos.x > roof.x0 && p.pos.x < roof.x1 && p.pos.z > roof.z0 && p.pos.z < roof.z1) return w.jumps === 1 ? null : `${w.jumps} jumps`;
  }
  return `not up, at ${at3(p.pos)}`;
}

// ---------------------------------------------------------------------------------------------- the rows
/** what lies over one another at a point: every top with room for a crouching body over it, the ground among them, lowest first. Rails, posts and the beams under a floor are no floors */
function layers(solids: readonly Solid[], x: number, z: number): { tag: string; y: number }[] {
  const here = solids.filter((s) => {
    const { min, max } = s.box;
    if (s.tag === K.rail || s.tag === K.post || isBeam(s) || s.slideTop || x <= min.x || x >= max.x || z <= min.z || z >= max.z) return false;
    return s.shape !== 'cylinder' || Math.hypot(x - (min.x + max.x) / 2, z - (min.z + max.z) / 2) < (max.x - min.x) / 2;
  });
  const free = (y: number) => !here.some((s) => s.box.max.y > y + EPS && s.box.min.y < y + BODY.crouch);
  return [{ tag: 'ground', y: ph.terrainHeight(x, z) }, ...here.map((s) => ({ tag: s.tag!, y: s.box.max.y }))].filter((q) => free(q.y)).sort((a, b) => a.y - b.y);
}
/** points a quarter of a metre apart over the whole tower and its climbing stones */
const grid = (): P2[] => { const out: P2[] = [], M = R + 1.5; for (let u = -M + 0.13; u < M; u += 0.25) for (let v = -M + 0.13; v < M; v += 0.25) out.push([CX + u, CZ + v]); return out; };

describe("summer's tower", () => {
  it('stands where the plan has it, each flight in even steps of at most 0.25 m, at least 0.41 m deep', () => {
    for (const tag of [K.core, K.floor, K.stair, K.rail, K.post, K.roof, K.tree, K.bracket]) expect(mine.some((s) => s.tag === tag), tag).toBe(true);
    const tops = (tag: string) => Math.max(...mine.filter((s) => s.tag === tag).map((s) => s.box.max.y));
    expect(tops(K.floor)).toBeCloseTo(S3, 3);
    expect(tops(K.core)).toBeCloseTo(S3 - T.thick, 3);
    const wrong = (steps: readonly { a: number; b: number; top: number }[], foot: number) => steps.filter((t, k) => t.top - (k ? steps[k - 1].top : foot) > SCENE_PARTS.riser + 0.002 || t.b - t.a < 0.41);
    for (const F of towerFlights()) {
      expect(wrong(F.treads, F.foot), F.name).toEqual([]);
      expect(F.treads[F.treads.length - 1].top).toBe(F.top);
      for (const t of F.treads) {
        const m = (t.a + t.b) / 2, [x, z] = F.along === 'x' ? [CX + m, CZ + F.out * MID] : [CX + F.out * MID, CZ + m];
        expect(ph.groundHeight(x, z, t.top + 0.1).y, `${F.name}, built at ${f2(t.top)}`).toBeCloseTo(t.top, 3);
      }
    }
    // THE CONTROL: with every second step left out
    const [F] = towerFlights();
    expect(wrong(F.treads.filter((_, k) => k % 2), F.foot).length).toBeGreaterThan(0);
  });

  it('the core is one round solid: at 24 places round it he meets the wall equally far from its middle', () => {
    const cores = mine.filter((s) => s.tag === K.core);
    expect(cores.map((s) => [s.shape, s.material])).toEqual([['cylinder', 'stone']]);
    expect(cores[0].box.min.y).toBeLessThan(ph.terrainHeight(CX, CZ) - 0.5);
    /** he comes straight in from 1.2 m before the wall, a centimetre at a time: how far his body's nearest point is from the middle when it stops him. Null: something stands before the wall */
    const meets = (w: PhysicsWorld, k: number, y: number): number | null => {
      const u = Math.cos((k * Math.PI) / 12), v = Math.sin((k * Math.PI) / 12), { r, h } = PLAYER, free = (d: number) => w.isFree(box3(CX + u * d - r, y, CZ + v * d - r, CX + u * d + r, y + h, CZ + v * d + r));
      let d = C + 1.2;
      if (!free(d)) return null;
      while (d > 0 && free(d - 0.01)) d -= 0.01;
      return Math.hypot(Math.max(0, Math.abs(u * d) - r), Math.max(0, Math.abs(v * d) - r));
    };
    // (on the ground, and close under the top's beams, over the first two flights: one of the two is free of the stair everywhere but in the east, where the great tree stands)
    const heights = [FOOT + 0.3, S3 - T.thick - K.beam.thick - PLAYER.h - 0.05];
    const round = (w: PhysicsWorld) => Array.from({ length: 24 }, (_, k) => heights.flatMap((y) => meets(w, k, y) ?? [])).map((d) => (d.length ? Math.min(...d) : null));
    const all = round(ph);
    expect(all.flatMap((d, k) => (d === null ? [k * 15] : [])), 'degrees north of east where no height is free').toEqual([0]);
    expect(all.flatMap((d, k) => (d !== null && Math.abs(d - C) > 0.03 ? [`${k * 15} degrees: ${d.toFixed(3)}`] : []))).toEqual([]);
    // THE CONTROL: the same round out of boxes, one for every metre along z
    const rows = Array.from({ length: 2 * C }, (_, k): Solid => { const v = k - C + 0.5, half = Math.sqrt(C * C - v * v), { min, max } = cores[0].box; return { id: 900_000 + k, material: 'stone', tag: 'control', box: box3(CX - half, min.y, CZ + v - 0.5, CX + half, max.y, CZ + v + 0.5) }; });
    expect(round(new PhysicsWorld(changed((s) => s.tag === K.core, rows))).filter((d) => d !== null && Math.abs(d - C) > 0.03).length).toBeGreaterThan(0);
  });

  it('no post reaches the ground: posts, beams and planks all leave him 2.3 m', () => {
    const low = (list: readonly Solid[]) => list.filter((s) => s.tag === K.post || isBeam(s) || (s.tag === SCENE_PARTS.edge.tag && s.material === 'wood')).filter(({ box: { min, max } }) => {
      const ground = Math.max(...[min.x, (min.x + max.x) / 2, max.x].flatMap((x) => [min.z, (min.z + max.z) / 2, max.z].map((z) => ph.terrainHeight(x, z))));
      return min.y < ground + AIR - EPS;
    }).map(show);
    expect(low(mine)).toEqual([]);
    // THE CONTROL: one of the canopies' posts, down to the ground
    const post = mine.find((s) => s.tag === K.post)!, { min, max } = post.box;
    expect(low([{ ...post, id: 900_000, box: box3(min.x, FOOT - 0.6, min.z, max.x, max.y, max.z) }]).length).toBe(1);
  });

  it('every floor that is open below is carried by a beam out of the round wall, and every beam hangs on the stone', () => {
    const { min, max } = mine.find((s) => s.tag === K.core)!.box, flights = towerFlights();
    const open: [string, Solid[]][] = [
      ['stage 2', mine.filter((s) => s.tag === K.floor && Math.abs(s.box.max.y - S2) < EPS)],
      ['stage 3', mine.filter((s) => s.tag === K.floor && s.box.max.x > CX + R - EPS)],
      ['the second flight', mine.filter((s) => inWest(s))],
      ['the third flight', mine.filter((s) => isStair(s) && s.box.min.z < CZ - R + EPS && s.box.max.y > S2 + EPS)],
    ];
    expect(open.map(([, v]) => v.length > 0)).toEqual([true, true, true, true]);
    expect(open[3][1].every((s) => s.box.max.y <= flights[2].top + EPS)).toBe(true);
    const rooted = (s: Solid) => intoCore(s) > -0.005 && s.box.min.y > min.y && s.box.max.y <= max.y + EPS;
    const uncarried = (list: readonly Solid[]) => open.filter(([, floors]) => !list.some((s) => isBeam(s) && rooted(s) && floors.some((f) => share(s, f) && Math.abs(f.box.min.y - s.box.max.y) < 0.002))).map(([name]) => name);
    expect(uncarried(mine)).toEqual([]);
    // (stage 1 hangs on beams out of the first flight, the only stone beside the trunk)
    const first = mine.find((s) => s.tag === K.floor && Math.abs(s.box.max.y - S1) < EPS)!, arms = mine.filter((s) => isBeam(s) && share(s, first) && Math.abs(first.box.min.y - s.box.max.y) < 0.002);
    expect(first.box.min.y - ph.terrainHeight(CX - MID, CZ + MID), 'open below').toBeGreaterThan(AIR);
    expect(arms.length).toBe(2);
    expect(arms.every((s) => mine.some((q) => isStair(q) && q.box.min.y < FOOT && Math.abs(q.box.min.x - s.box.max.x) < 0.002 && q.box.max.y >= s.box.max.y && q.box.max.z > s.box.min.z && q.box.min.z < s.box.max.z)), 'out of the stone').toBe(true);
    // (those that don't touch the wall themselves go out from one that does, or in the north-west from the strip that is solid to the ground)
    const joined = (a: Solid, b: Solid) => (['x', 'y', 'z'] as const).every((k) => Math.min(a.box.max[k], b.box.max[k]) - Math.max(a.box.min[k], b.box.min[k]) > -0.002);
    const loose = (list: readonly Solid[]) => {
      const held = list.filter((s) => (isBeam(s) && rooted(s)) || (isStair(s) && s.box.min.y < FOOT));
      let left = list.filter((s) => isBeam(s) && !rooted(s));
      for (let more = true; more; ) { const now = left.filter((s) => held.some((q) => joined(s, q))); held.push(...now); left = left.filter((s) => !now.includes(s)); more = now.length > 0; }
      return left.map(show);
    };
    expect(loose(mine)).toEqual([]);
    // THE CONTROL: without the beam that leaves the wall for stage 2
    const under2 = (s: Solid) => isBeam(s) && rooted(s) && Math.abs(s.box.max.y - (S2 - T.thick)) < 0.002, without = mine.filter((s) => !under2(s));
    expect(uncarried(without)).toEqual(['stage 2']);
    expect(loose(without).length).toBeGreaterThan(0);
  });

  it('nowhere more than two floors over one another, the ground among them, the roofs apart', () => {
    const over = (solids: readonly Solid[]) => grid().flatMap(([x, z]) => { const q = layers(solids, x, z).filter((f) => f.tag !== K.roof); return q.length > 2 ? [`(${f2(x)}, ${f2(z)}): ${q.map((f) => `${f.tag} ${f2(f.y)}`).join(', ')}`] : []; });
    expect(over(near)).toEqual([]);
    // THE CONTROL: a second turn of the stair over the first
    expect(over([...near, ...mine.filter(inWest).map((s, i) => raised(s, S3 - S1 + 2, 900_000 + i))]).length).toBeGreaterThan(50);
  });

  it('for the planner: every spot with three layers once the roofs count lies under a roof', () => {
    const found = new Map<string, { n: number; x0: number; z0: number; x1: number; z1: number }>(), bad: string[] = [];
    for (const [x, z] of grid()) {
      const q = layers(near, x, z);
      if (q.length < 3) continue;
      const k = q.map((f) => f.tag).join(' / '), e = found.get(k) ?? { n: 0, x0: x, z0: z, x1: x, z1: z };
      found.set(k, { n: e.n + 1, x0: Math.min(e.x0, x), z0: Math.min(e.z0, z), x1: Math.max(e.x1, x), z1: Math.max(e.z1, z) });
      if (q.length > 3 || q[2].tag !== K.roof || !T.roofs.some(({ rect: r }) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1)) bad.push(`(${f2(x)}, ${f2(z)}): ${k}`);
    }
    for (const [k, e] of found) console.log(`THREE LAYERS, ${k}: ${e.n} points in x ${f2(e.x0)} … ${f2(e.x1)}, z ${f2(e.z0)} … ${f2(e.z1)}`);
    expect(bad).toEqual([]);
    // (stages 1 and 2 stand over open ground; the pavilion's north-west corner over the stair's inner strip)
    expect([...found.keys()].sort()).toEqual([['ground', K.floor, K.roof], [K.stair, K.floor, K.roof]].map((q) => q.join(' / ')).sort());
    // THE CONTROL: without the roofs no such spot is left
    expect(grid().filter(([x, z]) => layers(near.filter((s) => !isRoof(s)), x, z).length > 2)).toEqual([]);
  });

  it('ways 3 m wide with 2.3 m of air: over every tread, every stage and from stage 3 onto the top', () => {
    /** what stands in the whole width of a way */
    const inTheWay = (w: PhysicsWorld): string[] => {
      const bad: string[] = [], look = (what: string, x0: number, z0: number, x1: number, z1: number, y: number) => { for (const s of w.querySolids(box3(Math.min(x0, x1) + 0.01, y + 0.02, Math.min(z0, z1) + 0.01, Math.max(x0, x1) - 0.01, y + AIR, Math.max(z0, z1) - 0.01))) bad.push(`${what}: ${show(s)}`); };
      for (const F of towerFlights()) for (const t of F.treads) {
        if (F.along === 'x') look(F.name, CX + t.a, CZ + F.out * C, CX + t.b, CZ + F.out * R, t.top);
        else look(F.name, CX + F.out * C, CZ + t.a, CX + F.out * R, CZ + t.b, t.top);
      }
      look('stage 1', CX - R, CZ + C, CX - C, CZ + R, S1);
      look('stage 2', CX - R, CZ - R, CX - C, CZ - C, S2);
      look('stage 3 and on', CX + C, CZ - R, CX + R, CZ + topEast(), S3);
      look('onto the top', CX + C - 1, CZ - C, CX + C + 1, CZ + topEast(), S3);
      return bad;
    };
    expect(R - C).toBeGreaterThanOrEqual(WAY - EPS);
    expect(topEast() + C).toBeGreaterThanOrEqual(WAY - EPS);
    expect(inTheWay(ph)).toEqual([]);
    // (under the second and the third flight and stage 2, all the way to the outer edge: beams hang there, none of them lower)
    for (const [x0, z0, x1, z1] of [[-R, -R, -C, C], [-R, -R, C, -C]]) expect(ph.querySolids(box3(CX + x0 + 0.01, FOOT + 0.1, CZ + z0 + 0.01, CX + x1 - 0.01, FOOT + AIR, CZ + z1 - 0.01)).map(show)).toEqual([]);
    // THE CONTROL: a post on stage 2, in the corner where the ways meet
    const post: Solid = { id: 900_000, box: box3(CX - C - K.postWide, S2, CZ - C - K.postWide, CX - C, S2 + 3, CZ - C), material: 'wood', tag: 'control' };
    expect(inTheWay(new PhysicsWorld(changed(() => false, [post]))).length).toBeGreaterThan(0);
  });

  it('wherever the player walks on it, the blue knight comes too', () => {
    const inRing = (p: Vec3) => Math.max(Math.abs(p.x - CX), Math.abs(p.z - CZ)) < R - PLAYER.r + EPS;
    const his = onFoot(L, FOOT_AT, PLAYER).filter(inRing), knights = onFoot(L, FOOT_AT, KNIGHT);
    const top = (v: readonly Vec3[]) => v.some((p) => Math.hypot(p.x - CX, p.z - CZ) < 1 && Math.abs(p.y - S3) < 0.1);
    expect(top(his), 'the player on the top').toBe(true);
    expect(top(knights), 'the knight on the top').toBe(true);
    for (const [name, x, z, y] of [['stage 1', -MID, MID, S1], ['stage 2', -MID, -MID, S2], ['stage 3', MID, -MID, S3]] as const) expect(knights.some((p) => Math.hypot(p.x - CX - x, p.z - CZ - z) < 0.8 && Math.abs(p.y - y) < 0.1), name).toBe(true);
    // (he is broader: into a corner he comes to within a metre)
    expect(his.filter((p) => !knights.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < 1 + EPS && Math.abs(p.y - q.y) < 2 * SCENE_PARTS.riser + 0.05)).map(at3)).toEqual([]);
    // THE CONTROL: one tread of the second flight gone is a step of half a metre
    const gone = towerFlights()[1].treads[6].top;
    expect(top(onFoot(changed((s) => isStair(s) && Math.abs(s.box.max.y - gone) < EPS), FOOT_AT, KNIGHT))).toBe(false);
  }, TIME);

  it('no hole between the stair and the round wall that he falls into', () => {
    /** places on the stair's sides, the strip inside the core's square among them, where a body falls more than a metre under the tread beside it */
    const holes = (level: Level): string[] => {
      const w = new PhysicsWorld(level), bad: string[] = [], r = PLAYER.r, flights = towerFlights();
      for (let u = -R + r; u <= R - r + EPS; u += 0.1) for (let v = -R + r; v <= R - r + EPS; v += 0.1) {
        // (the east side has no stair)
        const i = v >= Math.abs(u) ? 0 : -u >= Math.abs(v) ? 1 : -v >= Math.abs(u) ? 2 : -1;
        if (i < 0) continue;
        const F = flights[i], s = F.along === 'x' ? u : v, t = F.treads.find((q) => s >= q.a && s <= q.b), y = t ? t.top : s * F.dir < 0 ? F.foot : F.top;
        const x = CX + u, z = CZ + v, body = (y0: number, y1: number) => box3(x - r, y0, z - r, x + r, y1, z + r);
        const under = Math.max(w.terrainHeight(x, z), ...w.querySolids(body(FOOT - 1, y + 0.6)).filter((q) => q.box.max.y <= y + 0.6).map((q) => q.box.max.y));
        if (under < y - 1.1 && w.isFree(body(under + 0.01, y + 0.5))) bad.push(`(${f2(u)}, ${f2(v)}): from ${f2(y)} to ${f2(under)}`);
      }
      return bad;
    };
    expect(holes(L)).toEqual([]);
    /** degrees north of east, from the north-east corner round to the south, where 2 cm before the round wall no tread lies */
    const slots = (list: readonly Solid[]) => Array.from({ length: 224 }, (_, k) => 46 + k).filter((deg) => {
      const x = CX + (C + 0.02) * Math.cos((deg * Math.PI) / 180), z = CZ + (C + 0.02) * Math.sin((deg * Math.PI) / 180);
      return !list.some(({ box: q }) => x > q.min.x - 0.001 && x < q.max.x + 0.001 && z > q.min.z - 0.001 && z < q.max.z + 0.001);
    });
    expect(slots(mine.filter(isStair))).toEqual([]);
    expect(mine.filter((s) => isStair(s) && intoCore(s) > K.bite + 0.005).map(show), 'and none goes deep into the wall').toEqual([]);
    // THE CONTROL: the treads end at the core's square, and the round wall leaves its corners open
    const cut = L.solids.filter(isStair).map((s): Solid => {
      const { min, max } = s.box, [u, v] = middle(s), west = Math.abs(v) < C && min.x < CX - R + EPS;
      return { ...s, box: west ? box3(min.x, min.y, min.z, Math.min(max.x, CX - C), max.y, max.z) : v > 0 ? box3(min.x, min.y, Math.max(min.z, CZ + C), max.x, max.y, max.z) : u < C ? box3(min.x, min.y, min.z, max.x, max.y, Math.min(max.z, CZ - C)) : s.box };
    }).filter((s) => s.box.max.x - s.box.min.x > EPS && s.box.max.z - s.box.min.z > EPS);
    expect(holes(changed(isStair, cut)).length).toBeGreaterThan(0);
    expect(slots(cut).length).toBeGreaterThan(0);
  }, TIME);

  it('he runs from the foot to the top and down again, and nothing holds him', () => {
    const [x, z] = FOOT_AT, foot = { x, y: ph.groundHeight(x, z, FOOT + 1).y + 0.02, z }, up: P2[] = [[CX - MID, CZ + MID], [CX - MID, CZ - MID], [CX + MID, CZ - MID], [CX + MID, CZ - C / 2 - 0.5], [CX + 1, CZ - 1]];
    expect(goes(L, foot, up, S3)).toBeNull();
    expect(goes(L, { x: CX + 1, y: S3 + 0.02, z: CZ - 1 }, [...up.slice(0, -1).reverse(), [x, z]], foot.y)).toBeNull();
    // THE CONTROL: a wall across the second flight
    const wall: Solid = { id: 900_000, box: box3(CX - R, S1, CZ - 0.2, CX - C, S3, CZ + 0.2), material: 'stone', tag: 'control' };
    expect(goes(changed(() => false, [wall]), foot, up, S3)).toContain('held');
  }, TIME);

  it('the climbing places: never a step over 2.7 m, and each stone is one to catch', () => {
    const most = SCENE_PARTS.edge.up, E = SCENE_PARTS.edge;
    const wrong = (c: TowerClimb) => [c.from, ...c.stones.map((s) => s.top), c.to].flatMap((y, i, all) => (i && y - all[i - 1] > most + 0.002 ? [`${c.name}: ${f2(y - all[i - 1])} m to ${f2(y)}`] : []));
    // (onto stage 1 he needs none: from the ground he catches the edge of the first flight beside it)
    expect(climbs.map((c) => c.to >= S1 && c.stones.length > 0)).toEqual([true, true]);
    const near1 = towerFlights()[0].treads.filter((t) => t.a > -C + SCENE_PARTS.gap && t.top - FOOT <= most);
    expect(Math.max(...near1.map((t) => t.top)) - FOOT, 'its edge').toBeGreaterThan(S1 - FOOT - most);
    expect(climbs[1].to).toBe(S3);
    expect(climbs.flatMap(wrong)).toEqual([]);
    const stones = mine.filter((s) => s.tag === E.tag);
    expect(stones.length).toBe(climbs.reduce((n, c) => n + c.stones.length, 0));
    for (const c of climbs) {
      for (const { box: q, top } of c.stones) {
        expect(stones.filter((s) => Math.abs(s.box.min.x - q.x0) + Math.abs(s.box.min.z - q.z0) + Math.abs(s.box.max.y - top) < 0.005).length, `${c.name}: the stone at ${f2(top)}`).toBe(1);
        expect(Math.min(q.x1 - q.x0, q.z1 - q.z0)).toBeGreaterThanOrEqual(E.deep - EPS);
        expect(Math.max(q.x1 - q.x0, q.z1 - q.z0)).toBeGreaterThanOrEqual(E.wide - EPS);
        // (he stands upright on it)
        const x = (q.x0 + q.x1) / 2, z = (q.z0 + q.z1) / 2, r = PLAYER.r;
        expect(ph.isFree(box3(x - r, top + 0.01, z - r, x + r, top + PLAYER.h, z + r)), `${c.name}: on the stone at ${f2(top)}`).toBe(true);
      }
      // (over the last stone the edge is free of a rail: a body's width, half a metre in)
      const { box: q } = c.stones[c.stones.length - 1], x = (q.x0 + q.x1) / 2, z = (q.z0 + q.z1) / 2, [dx, dz] = q.x1 - q.x0 > q.z1 - q.z0 ? [0, -1] : [1, 0], r = PLAYER.r, far = E.deep / 2 + r + 0.05;
      expect(ph.isFree(box3(x + dx * far - r, c.to + 0.01, z + dz * far - r, x + dx * far + r, c.to + PLAYER.h, z + dz * far + r)), `${c.name}: over the edge`).toBe(true);
    }
    // THE CONTROL: without its first stone every way with two has a step too high
    expect(climbs.filter((c) => c.stones.length > 1).map((c) => wrong({ ...c, stones: c.stones.slice(1) }).length > 0)).toEqual([true, true]);
  });

  it('from the floor under it he gets onto each roof with one jump and a catch, 5 of 5', () => {
    // (beside the roof, at its floor's height: on the last tread of the flight that comes up to a stage, and on the open top)
    const [one, two] = towerFlights(), last = (F: typeof one) => { const t = F.treads[F.treads.length - 1]; return t.b - t.a; }, W = -Math.PI / 2, S = Math.PI, from = PLAYER.r + 0.3;
    expect(Math.min(last(one), last(two)), 'he stands on the last tread').toBeGreaterThan(0.3);
    const tries = T.roofs.map(({ on, rect: q }) => Array.from({ length: 5 }, (_, k): { at: Vec3; yaw: number } => {
      const s = 0.2 + (0.6 * k) / 4, y = T.stages[on] + 0.02;
      return on === 1 ? { at: { x: q.x0 + (q.x1 - q.x0) * s, y, z: q.z1 + from }, yaw: S } : { at: { x: q.x1 + from, y, z: q.z0 + (q.z1 - q.z0) * s }, yaw: W };
    }));
    const run = (level: Level, higher = 0) => T.roofs.map(({ on, rect }, i) => tries[i].map(({ at, yaw }) => catches(level, at, yaw, rect, T.stages[on] + T.roof.eaves + higher)));
    expect(run(L)).toEqual(T.roofs.map(() => Array(5).fill(null)));
    // THE CONTROL: roofs 2.4 m higher are out of reach (up to 4.7 m a jump and a catch may still do it)
    const higher = changed(isRoof, L.solids.filter(isRoof).map((s, i) => raised(s, 2.4, 900_000 + i)));
    expect(run(higher, 2.4).flat().filter((q) => q === null)).toEqual([]);
  }, TIME);

  it('nothing hangs over a roof, so he comes up on every side of it', () => {
    const over = (w: PhysicsWorld) => T.roofs.flatMap(({ on, rect: q }) => {
      const y = T.stages[on] + T.roof.eaves + T.roof.rise;
      return w.querySolids(box3(q.x0, y + 0.01, q.z0, q.x1, y + PLAYER.h + 0.2, q.z1)).map((s) => `over roof ${on + 1}: ${show(s)}`);
    });
    expect(over(ph)).toEqual([]);
    // THE CONTROL: every roof once more, a metre and a half higher
    expect(over(new PhysicsWorld(changed(() => false, mine.filter(isRoof).map((s, i) => raised(s, 1.5, 900_000 + i))))).length).toBeGreaterThanOrEqual(T.roofs.length);
  });

  it('an archer sees the seal from stage 1, stage 2 and the pavilion; from stage 3 the top is in his way', () => {
    const [x, z] = P.seal.at, seal = { x, y: FOOT + P.seal.up + 0.1, z }, eye = (u: number, v: number, floor: number): Vec3 => ({ x: CX + u, y: floor + 1.5, z: CZ + v });
    const pavilion = T.roofs.find((r) => r.on === 2)!.rect, between = (from: Vec3) => { const s = ph.raycast(from, seal)?.solid; return s ? show(s) : null; };
    expect(between(eye(-MID, MID, S1)), 'stage 1').toBeNull();
    expect(between(eye(-MID, -MID, S2)), 'stage 2').toBeNull();
    expect(between(eye((pavilion.x0 + pavilion.x1) / 2 - CX, (pavilion.z0 + pavilion.z1) / 2 - CZ, S3)), 'the pavilion').toBeNull();
    // THE CONTROL, and the answer for the third stage: it lies behind the whole width of the top
    expect(between(eye(MID, -MID, S3)), 'stage 3').toContain(K.floor);
  });

  it('the trunk: round, from the ground to a step under the top, against the core, with a gap in the rail before it', () => {
    const { at: [x, z], r, top } = T.trunk, trees = mine.filter((s) => s.tag === K.tree);
    expect(trees.map((s) => [s.shape, s.material, s.slideTop ?? false, s.box.max.y])).toEqual([['cylinder', 'wood', false, top]]);
    expect(trees[0].box.min.y).toBeLessThan(ph.terrainHeight(x, z) - 0.5);
    expect(trees[0].box.min.x).toBeCloseTo(CX + C, 3);
    expect(S3 - top).toBeLessThanOrEqual(MOVE.stepHeight + EPS);
    // (a body's way from the top onto its middle)
    const way = box3(CX + C - 1, S3 + 0.02, z - PLAYER.r, x + PLAYER.r, S3 + PLAYER.h, z + PLAYER.r);
    expect(ph.querySolids(way).map(show)).toEqual([]);
    // THE CONTROL: a rail without a gap
    const rail: Solid = { id: 900_000, box: box3(CX + C - T.rail.thick, S3, z - r, CX + C, S3 + T.rail.high, z + r), material: 'wood', tag: 'control' };
    expect(new PhysicsWorld(changed(() => false, [rail])).querySolids(way).length).toBe(1);
  });

  it('no two pieces overlap but where one goes into the round wall, and whatever sheds him has a way off', () => {
    const over = (a: Solid, b: Solid, k: 'x' | 'y' | 'z') => Math.min(a.box.max[k], b.box.max[k]) - Math.max(a.box.min[k], b.box.min[k]) > 0.02;
    /** a tread or a beam ends in the round wall, at most a quarter of a metre deep: no overlap */
    const ends = (a: Solid, b: Solid) => (a.tag === K.core && intoCore(b) < 0.25) || (b.tag === K.core && intoCore(a) < 0.25);
    const pairs = (list: readonly Solid[]) => list.flatMap((a, i) => near.filter((b) => b.id !== a.id && !ends(a, b) && !list.slice(0, i).includes(b) && over(a, b, 'x') && over(a, b, 'y') && over(a, b, 'z')).map((b) => `${show(a)} — ${show(b)}`));
    expect(pairs(mine)).toEqual([]);
    const own: Level = { ...L, solids: near }, ids = new Set(mine.map((s) => s.id)), told = (list: string[]) => list.filter((q) => ids.has(Number(/^solid (\d+)/.exec(q)?.[1])));
    expect(told(slideTopProblems(own))).toEqual([]);
    expect(told(capExitProblems(own, ph))).toEqual([]);
    // THE CONTROLS: a tread pushed into its neighbour; a rail a metre and a half too broad
    const tread = mine.find(inWest)!, rail = mine.find((s) => s.tag === K.rail)!;
    expect(pairs([{ ...tread, box: { ...tread.box, max: { ...tread.box.max, z: tread.box.max.z + 0.3 } } }]).length).toBeGreaterThan(0);
    const { min, max } = rail.box, broad: Solid = { ...rail, box: box3(min.x - 1, min.y, min.z - 1, max.x + 1, max.y, max.z + 1) };
    expect(told(slideTopProblems({ ...own, solids: [broad] })).length).toBe(1);
  });

  it('in no gap of 0.5 to 1 m between two pieces, trees among them, is he held', () => {
    const gaps = (list: readonly Solid[]): { what: string; x: number; z: number; y0: number; y1: number }[] => list.flatMap((a) => near.flatMap((b) => {
      if (a === b) return [];
      return ([['x', 'z'], ['z', 'x']] as const).flatMap(([n, w]) => {
        const g0 = Math.min(a.box.max[n], b.box.max[n]), g1 = Math.max(a.box.min[n], b.box.min[n]), o0 = Math.max(a.box.min[w], b.box.min[w]), o1 = Math.min(a.box.max[w], b.box.max[w]), y0 = Math.max(a.box.min.y, b.box.min.y), y1 = Math.min(a.box.max.y, b.box.max.y);
        if (g1 - g0 < 0.5 - EPS || g1 - g0 >= 1 - EPS || o1 - o0 <= 0.02 || y1 - y0 <= 0.02) return [];
        // (open in its middle, and deeper than a step)
        const g = (g0 + g1) / 2, o = (o0 + o1) / 2, [x, z] = n === 'x' ? [g, o] : [o, g];
        const filled = near.some(({ box: q }) => x > q.min.x && x < q.max.x && z > q.min.z && z < q.max.z && q.max.y > y1 - MOVE.stepHeight && q.min.y < y1);
        return filled || ph.terrainHeight(x, z) > y1 - MOVE.stepHeight ? [] : [{ what: `${f2(g1 - g0)} m along ${n}: ${show(a)} — ${show(b)}`, x, z, y0, y1 }];
      });
    }));
    /** HE IS PUT INTO IT, wherever a body fits in, and tries eight ways out: held is who gets no metre away in any. (Most of them are slots beside a post outside the edge, open to the front and below) */
    const held = (level: Level, q: { x: number; z: number; y0: number; y1: number }): boolean => {
      const w = new PhysicsWorld(level), r = PLAYER.r, fits = (y: number) => w.isFree(box3(q.x - r, y, q.z - r, q.x + r, y + PLAYER.h, q.z + r)), floor = w.groundHeight(q.x, q.z, q.y1 + 0.5).y + 0.02;
      const y = [floor, q.y1 + 0.02].find(fits);
      if (y === undefined) return false;
      return !Array.from({ length: 8 }, (_, k) => (k * Math.PI) / 4).some((yaw) => {
        const { sim, p } = world(level, { x: q.x, y, z: q.z }, yaw);
        for (let k = 0; k < 90; k++) sim.step(heading(yaw), FIXED_DT);
        return Math.hypot(p.pos.x - q.x, p.pos.z - q.z) > 1;
      });
    };
    expect(gaps(mine).filter((q) => held(L, q)).map((q) => q.what)).toEqual([]);
    // THE CONTROL: a shaft of 0.9 m, closed all round, holds him
    const shaft = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dx, dz], i): Solid => ({ id: 910_000 + i, material: 'stone', tag: 'control', box: box3(CX + 12 + dx * 0.95 - 0.5, FOOT - 1, CZ + dz * 0.95 - 0.5, CX + 12 + dx * 0.95 + 0.5, FOOT + 6, CZ + dz * 0.95 + 0.5) }));
    expect(held({ ...L, solids: [...L.solids, ...shaft] }, { x: CX + 12, z: CZ, y0: FOOT, y1: FOOT + 6 }), 'a shaft').toBe(true);
    // THE CONTROL: a post 0.7 m before the west posts
    const p = mine.find((s) => s.tag === K.post && s.box.max.x < CX - R + EPS)!, by = K.postWide + 0.7;
    expect(gaps([{ ...p, id: 900_000, box: box3(p.box.min.x - by, p.box.min.y, p.box.min.z, p.box.max.x - by, p.box.max.y, p.box.max.z) }]).length).toBeGreaterThan(0);
  });
});
