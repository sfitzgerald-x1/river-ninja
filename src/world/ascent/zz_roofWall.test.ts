// @ts-nocheck
// PROBE ONLY, not for merging: DOES A TOP THAT SHEDS HIM HOLD HIM WHERE IT TOUCHES SOMETHING HIGHER? For the temple's court (the Garrison's version 19):
// a wide roof against one straight wall, the same 1 m away from it, a pagoda's eave all round its next storey, the corner of a railing; and an inner
// corner of two walls, where I expect a hold. A floor of its own in the air, far from everything else. Helpers: `keeperScreen.test.ts`.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, Rng, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { driveRoute } from '../../poc/world/routeDriver';
import { capDrops, CHAINS, chainStep, DROP_FROM, realPlayer, type RealPlayer } from '../realTries.testkit';
import type { RoutePoint } from '../riverValley';
import { capExitProblems, slideTopProblems } from '../slideTop';
import { FORT_ROUTES } from './arenas';
import { buildAscent } from './build';
import { buildJourney } from './journey';
import { KEEPER_SCREEN, KEEPER_SCREEN_ON } from './keeperScreen';

const T = 3_600_000;
const K = KEEPER_SCREEN;
const BOXES = [K.south, K.east];
const TOP = K.south.max.y;
const STUB = { x0: 0, x1: 0, z0: 0, z1: 0, top: 0 };
const FLOOR = 6;
type P3 = { x: number; y: number; z: number };
const show = (q: P3) => `(${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`;

function built(seed: number, on: boolean): Level {
  KEEPER_SCREEN_ON.on = on;
  try { return buildJourney(seed); } finally { KEEPER_SCREEN_ON.on = true; }
}
const alone = (L: Level): Level => ({ ...L, spawns: { ...L.spawns, enemies: [] }, checkpoints: [], barredGates: [] });
/** a copy of the level with these boxes in it */
const withBoxes = (L: Level, boxes: readonly Box3[], slideTop = true): Level =>
  ({ ...L, solids: [...L.solids, ...boxes.map((box, i): Solid => ({ id: -9000 - i, box, material: 'stone', tag: 'test', ...(slideTop ? { slideTop } : {}) }))] });
const enemy = (L: Level, id: number) => {
  const e = L.spawns.enemies.find((q) => q.id === id);
  if (!e) throw new Error(`no enemy ${id}`);
  return e;
};

// ---- her eyes (the measure of `zz_keeper.reference.txt`)
/** her eyes, 1.55 m up, at every place of her post: within 2.5 m of it on the same top */
function eyes(L: Level, ph: PhysicsWorld): P3[] {
  const a = enemy(L, 115).pos, out: P3[] = [];
  for (let x = -2.5; x <= 2.5; x += 0.5) for (let z = -2.5; z <= 2.5; z += 0.5) {
    if (Math.hypot(x, z) > 2.5) continue;
    const y = ph.groundHeight(a.x + x, a.z + z, a.y + 0.6).y;
    if (Math.abs(y - a.y) < 0.1) out.push({ x: a.x + x, y: y + 1.55, z: a.z + z });
  }
  return out;
}
const sees = (ph: PhysicsWorld, s: P3, p: P3) => [0.4, 1, 1.6].some((u) => ph.lineOfSight(s, { x: p.x, y: p.y + u, z: p.z }));
/** the places within `r` of the heavy, and how many of them she sees from within `far` */
function lesson(L: Level, ph: PhysicsWorld, from: readonly P3[], r: number, far: number): { places: number; seen: number } {
  const h = enemy(L, 112).pos;
  let [places, seen] = [0, 0];
  for (let x = -r; x <= r + 1e-9; x += 1) for (let z = -r; z <= r + 1e-9; z += 1) {
    if (Math.hypot(x, z) > r) continue;
    const p = { x: h.x + x, y: 0, z: h.z + z };
    p.y = ph.groundHeight(p.x, p.z, h.y + 1.5).y;
    if (Math.abs(p.y - h.y) > 2) continue;
    places++;
    if (from.some((s) => Math.hypot(p.x - s.x, p.y + 0.9 - s.y, p.z - s.z) <= far && sees(ph, s, p))) seen++;
  }
  return { places, seen };
}
/** of the walked places in a rectangle at the floor's height (every 0.5 m), how many she sees */
function floorSeen(ph: PhysicsWorld, from: readonly P3[], x0: number, x1: number, z0: number, z1: number): { places: number; seen: number } {
  let [places, seen] = [0, 0];
  for (let x = x0; x <= x1 + 1e-9; x += 0.5) for (let z = z0; z <= z1 + 1e-9; z += 0.5) {
    const y = ph.groundHeight(x, z, FLOOR + 1.5).y;
    if (Math.abs(y - FLOOR) > 0.6) continue;
    places++;
    if (from.some((s) => sees(ph, s, { x, y, z }))) seen++;
  }
  return { places, seen };
}
function sight(L: Level) {
  const ph = new PhysicsWorld(L), from = eyes(L, ph);
  let level = true;
  for (let x = 14; x <= 16; x += 0.25) for (let z = -149.15; z <= -147.65 + 1e-9; z += 0.25) if (Math.abs(ph.groundHeight(x, z, STUB.top + 0.6).y - STUB.top) > 0.01) level = false;
  return {
    near: lesson(L, ph, from, 17, 30), yard: lesson(L, ph, from, 8.5, 40), all: lesson(L, ph, from, 17, 44),
    bridge: floorSeen(ph, from, 18.5, 31, -147.5, -142.5), passage: floorSeen(ph, from, 13, 15, -147.5, -142.5),
    places: from.length, level,
  };
}

// ---- held or not
/** Watches one try: the longest hang and the worst shake. HANG: without ground, water, an edge or the vine, and either not 0.3 m from where it began or
 *  still over the stub's top (a body that falls is long past it). SHAKE: the most turns back within one second. In ticks. */
function watcher() {
  let anchor: P3 | null = null, prev: P3 | null = null, step = { x: 0, z: 0 }, still = 0, over = 0, tick = 0;
  let turns: number[] = [];
  const out = { hang: 0, shake: 0 };
  return {
    out,
    see(q: P3, loose: boolean) {
      tick++;
      if (!anchor || !loose || Math.hypot(q.x - anchor.x, q.y - anchor.y, q.z - anchor.z) >= 0.3) (anchor = { ...q }), (still = 0);
      else still++;
      over = 0;
      out.hang = Math.max(out.hang, still, over);
      if (prev) {
        const d = { x: q.x - prev.x, z: q.z - prev.z };
        // (steps under 5 mm are no movement anybody sees)
        if (Math.hypot(d.x, d.z) > 0.005) {
          if (d.x * step.x + d.z * step.z < 0) turns.push(tick);
          step = d;
        }
      }
      prev = { ...q };
      turns = turns.filter((t) => tick - t < 60);
      out.shake = Math.max(out.shake, turns.length);
    },
  };
}
const isLoose = (p: RealPlayer) => !p.body.grounded && !['swim', 'ledgeHang', 'mantle', 'climb'].includes(p.body.mode);

/** Many tries with one player: let go at `start`, a direction held (or none) for 6 s, then nothing for 0.5 s. */
function holds(L: Level, sheds: readonly Solid[] = []) {
  const sim = new Sim(alone(L)), { p } = realPlayer(sim);
  let back = 0;
  sim.events.on('playerReturned', (e) => { if (e.reason === 'unstuck') back++; });
  const sum = { touched: 0, tops: new Map<number, number>(), tries: 0, hangs: 0, shakes: 0, notFree: 0, returned: 0, faults: [] as string[], hang: { ticks: 0, what: 'none' }, shake: { turns: 0, what: 'none' } };
  const go = (start: P3, yaw: number | null, sprint: boolean) => {
    const what = `from ${show(start)} ${yaw === null ? 'no direction' : `${((yaw * 180) / Math.PI).toFixed(0)}° ${sprint ? 'sprinting' : 'on foot'}`}`;
    // (NOT `respawn(start)`: close over a top that sheds him the game sets him down beside it, and he never touches it (the Garrison's find). From firm ground,
    //  so that the net for a stuck player knows a way back, and then into the air)
    p.respawn({ x: X - 20, y: Y, z: Z }, sim.context(emptyInput(), FIXED_DT));
    for (let k = 0; k < 40; k++) sim.step(emptyInput(), FIXED_DT);
    Object.assign(p.pos, start);
    Object.assign(p.vel, { x: 0, y: 0, z: 0 });
    (p.body as unknown as { kickBaseY: number }).kickBaseY = start.y;
    const w = watcher(), was = back, on = new Set<number>();
    let down = 0, gone = false, last = { ...start };
    for (let k = 0; k < 360 && !gone && back === was; k++) {
      const i = { ...emptyInput(), cameraYaw: yaw ?? 0 };
      if (yaw !== null) (i.move = { x: 0, y: 1 }), (i.down = { ...i.down, forward: true, sprint }), (i.held = { ...i.held, sprint: sprint ? 1 : 0 });
      sim.step(i, FIXED_DT);
      w.see(p.pos, isLoose(p));
      for (const q of sheds) if (Math.abs(p.pos.y - q.box.max.y) < 0.08 && p.pos.x > q.box.min.x - 0.36 && p.pos.x < q.box.max.x + 0.36 && p.pos.z > q.box.min.z - 0.36 && p.pos.z < q.box.max.z + 0.36) on.add(q.id);
      if (back === was) last = { ...p.pos };
      // (off the stub and half a second on lower ground, or in the river: this try is over)
      down = p.body.grounded && p.pos.y < STUB.top - 0.5 ? down + 1 : 0;
      gone = down >= 30 || p.body.mode === 'swim';
    }
    const at = back > was ? last : { ...p.pos };
    let free = true;
    if (!gone && back === was && isLoose(p)) {
      for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
      free = !isLoose(p) || Math.hypot(p.pos.x - at.x, p.pos.y - at.y, p.pos.z - at.z) >= 0.3;
    }
    sum.tries++;
    if (on.size) sum.touched++;
    for (const q of on) sum.tops.set(q, (sum.tops.get(q) ?? 0) + 1);
    const said = [w.out.hang >= 120 ? 'hangs' : '', w.out.shake >= 4 ? 'shakes' : '', free ? '' : 'not free after letting go', back > was ? 'the game put him back' : ''].filter(Boolean);
    if (w.out.hang >= 120) sum.hangs++;
    if (w.out.shake >= 4) sum.shakes++;
    if (!free) sum.notFree++;
    if (back > was) sum.returned++;
    if (said.length) sum.faults.push(`${what}: ${said.join(', ')} at ${show(at)}`);
    if (w.out.hang > sum.hang.ticks) sum.hang = { ticks: w.out.hang, what };
    if (w.out.shake > sum.shake.turns) sum.shake = { turns: w.out.shake, what };
  };
  return { go, sum };
}
const tell = (s: ReturnType<typeof holds>['sum']) => `${s.tries} tries, ${s.touched} touched a shedding top (each of them: ${[...s.tops].sort((a, b) => b[0] - a[0]).map(([q, n]) => `${-9000 - q}: ${n}`).join(', ')}): ${s.hangs} hang, ${s.shakes} shake, ${s.notFree} not free 0.5 s after letting go, ${s.returned} put back; worst: ${(s.hang.ticks * FIXED_DT).toFixed(2)} s without ground ${s.hang.what}, ${s.shake.turns} turns in a second ${s.shake.what}`;
const YAWS = Array.from({ length: 24 }, (_, k) => (k * Math.PI) / 12);

const Y = 300, X = 0, Z = -300;
type Piece = { b: [number, number, number, number, number, number]; sheds?: boolean };
const cases: Record<string, { pieces: Piece[]; top: number; over: [number, number, number, number]; step: number }> = {
  // [x0, y0, z0, x1, y1, z1] over the floor
  'T the barracks one way: 1.9 and 5 x 1.42 m from the wall, 0.35 m a step': { top: 5.5, over: [0, 0, 9, 24], step: 1, pieces: [{ b: [0, 0, 0, 1.9, 5.5, 24], sheds: true }, { b: [1.9, 0, 0, 3.32, 5.15, 24], sheds: true }, { b: [3.32, 0, 0, 4.74, 4.8, 24], sheds: true }, { b: [4.74, 0, 0, 6.16, 4.45, 24], sheds: true }, { b: [6.16, 0, 0, 7.58, 4.1, 24], sheds: true }, { b: [7.58, 0, 0, 9.0, 3.75, 24], sheds: true }, { b: [-1.5, 0, -10, 0, 17, 34] }] },
  'U the same with piers at the front, their caps level with the last strip': { top: 5.5, over: [0, 0, 9.5, 24], step: 1, pieces: [{ b: [0, 0, 0, 1.9, 5.5, 24], sheds: true }, { b: [1.9, 0, 0, 3.32, 5.15, 24], sheds: true }, { b: [3.32, 0, 0, 4.74, 4.8, 24], sheds: true }, { b: [4.74, 0, 0, 6.16, 4.45, 24], sheds: true }, { b: [6.16, 0, 0, 7.58, 4.1, 24], sheds: true }, { b: [7.58, 0, 0, 9.0, 3.75, 24], sheds: true }, { b: [-1.5, 0, -10, 0, 17, 34] }, { b: [9, 0, 2, 9.5, 3.45, 3] }, { b: [9, 3.45, 2, 9.5, 3.75, 3], sheds: true }, { b: [9, 0, 10, 9.5, 3.45, 11] }, { b: [9, 3.45, 10, 9.5, 3.75, 11], sheds: true }, { b: [9, 0, 18, 9.5, 3.45, 19] }, { b: [9, 3.45, 18, 9.5, 3.75, 19], sheds: true }] },
  'V the same with piers, their caps 0.35 m under the last strip': { top: 5.5, over: [0, 0, 9.5, 24], step: 1, pieces: [{ b: [0, 0, 0, 1.9, 5.5, 24], sheds: true }, { b: [1.9, 0, 0, 3.32, 5.15, 24], sheds: true }, { b: [3.32, 0, 0, 4.74, 4.8, 24], sheds: true }, { b: [4.74, 0, 0, 6.16, 4.45, 24], sheds: true }, { b: [6.16, 0, 0, 7.58, 4.1, 24], sheds: true }, { b: [7.58, 0, 0, 9.0, 3.75, 24], sheds: true }, { b: [-1.5, 0, -10, 0, 17, 34] }, { b: [9, 0, 2, 9.5, 3.1, 3] }, { b: [9, 3.1, 2, 9.5, 3.4, 3], sheds: true }, { b: [9, 0, 10, 9.5, 3.1, 11] }, { b: [9, 3.1, 10, 9.5, 3.4, 11], sheds: true }, { b: [9, 0, 18, 9.5, 3.1, 19] }, { b: [9, 3.1, 18, 9.5, 3.4, 19], sheds: true }] },
  'P strips stepping down 0.4 m each from a ridge to both sides, 9 m wide, free': { top: 5.5, over: [0, 0, 9, 24], step: 1, pieces: [{ b: [0, 0, 0, 1.75, 4.7, 24], sheds: true }, { b: [1.75, 0, 0, 3.5, 5.1, 24], sheds: true }, { b: [3.5, 0, 0, 5.5, 5.5, 24], sheds: true }, { b: [5.5, 0, 0, 7.25, 5.1, 24], sheds: true }, { b: [7.25, 0, 0, 9, 4.7, 24], sheds: true }] },
  'S the storehouse as built: 1.9 / 1.5 / 1.5 m, 0.35 m a step, highest at the wall': { top: 5.5, over: [0, 0, 4.9, 12], step: 0.5, pieces: [{ b: [0, 0, 0, 1.9, 5.5, 24], sheds: true }, { b: [1.9, 0, 0, 3.4, 5.15, 24], sheds: true }, { b: [3.4, 0, 0, 4.9, 4.8, 24], sheds: true }, { b: [-1.5, 0, -10, 0, 16, 34] }] },
  'W the storehouse, 12 m long, piers on its top strip and at its front every 8 m': { top: 5.5, over: [0, 0, 5.4, 12], step: 0.5, pieces: [{ b: [0, 0, 0, 0.95, 5.5, 12], sheds: true }, { b: [0.95, 0, 0, 1.9, 5.5, 12], sheds: true }, { b: [1.9, 0, 0, 3.4, 5.15, 12], sheds: true }, { b: [3.4, 0, 0, 4.9, 4.8, 12], sheds: true }, { b: [-1.5, 0, -10, 0, 16, 34] }, { b: [0, 5.5, 1, 0.5, 15.4, 2] }, { b: [0, 15.4, 1, 0.5, 15.7, 2], sheds: true }, { b: [0, 5.5, 9, 0.5, 15.4, 10] }, { b: [0, 15.4, 9, 0.5, 15.7, 10], sheds: true }, { b: [4.9, 0, 0, 5.4, 4.5, 1] }, { b: [4.9, 4.5, 0, 5.4, 4.8, 1], sheds: true }, { b: [4.9, 0, 8, 5.4, 4.5, 9] }, { b: [4.9, 4.5, 8, 5.4, 4.8, 9], sheds: true }] },
  'X the same with piers every 5 m': { top: 5.5, over: [0, 0, 5.4, 12], step: 0.5, pieces: [{ b: [0, 0, 0, 0.95, 5.5, 12], sheds: true }, { b: [0.95, 0, 0, 1.9, 5.5, 12], sheds: true }, { b: [1.9, 0, 0, 3.4, 5.15, 12], sheds: true }, { b: [3.4, 0, 0, 4.9, 4.8, 12], sheds: true }, { b: [-1.5, 0, -10, 0, 16, 34] }, { b: [0, 5.5, 0, 0.5, 15.4, 1] }, { b: [0, 15.4, 0, 0.5, 15.7, 1], sheds: true }, { b: [0, 5.5, 5, 0.5, 15.4, 6] }, { b: [0, 15.4, 5, 0.5, 15.7, 6], sheds: true }, { b: [0, 5.5, 10, 0.5, 15.4, 11] }, { b: [0, 15.4, 10, 0.5, 15.7, 11], sheds: true }, { b: [4.9, 0, 0, 5.4, 4.5, 1] }, { b: [4.9, 4.5, 0, 5.4, 4.8, 1], sheds: true }, { b: [4.9, 0, 5, 5.4, 4.5, 6] }, { b: [4.9, 4.5, 5, 5.4, 4.8, 6], sheds: true }, { b: [4.9, 0, 10, 5.4, 4.5, 11] }, { b: [4.9, 4.5, 10, 5.4, 4.8, 11], sheds: true }] },
  'Y the drum tower: 1.9 and 5 x 1.22 m from the wall, 8 m long, 0.35 m a step': { top: 9.75, over: [0, 0, 8, 8], step: 0.5, pieces: [{ b: [0, 0, 0, 0.95, 9.75, 8], sheds: true }, { b: [0.95, 0, 0, 1.9, 9.75, 8], sheds: true }, { b: [1.9, 0, 0, 3.12, 9.4, 8], sheds: true }, { b: [3.12, 0, 0, 4.34, 9.05, 8], sheds: true }, { b: [4.34, 0, 0, 5.56, 8.7, 8], sheds: true }, { b: [5.56, 0, 0, 6.78, 8.35, 8], sheds: true }, { b: [6.78, 0, 0, 8, 8, 8], sheds: true }, { b: [-1.5, 0, -10, 0, 16, 34] }] },
  'Z the same with piers on its top strip every 5 m': { top: 9.75, over: [0, 0, 8, 8], step: 0.5, pieces: [{ b: [0, 0, 0, 0.95, 9.75, 8], sheds: true }, { b: [0.95, 0, 0, 1.9, 9.75, 8], sheds: true }, { b: [1.9, 0, 0, 3.12, 9.4, 8], sheds: true }, { b: [3.12, 0, 0, 4.34, 9.05, 8], sheds: true }, { b: [4.34, 0, 0, 5.56, 8.7, 8], sheds: true }, { b: [5.56, 0, 0, 6.78, 8.35, 8], sheds: true }, { b: [6.78, 0, 0, 8, 8, 8], sheds: true }, { b: [-1.5, 0, -10, 0, 16, 34] }, { b: [0, 9.75, 1, 0.5, 15.4, 2] }, { b: [0, 15.4, 1, 0.5, 15.7, 2], sheds: true }, { b: [0, 9.75, 6, 0.5, 15.4, 7] }, { b: [0, 15.4, 6, 0.5, 15.7, 7], sheds: true }] },
  "D the corner of a railing on a deck": { top: 6.1, over: [-0.3, -0.3, 3, 3], step: 0.25, pieces: [{ b: [0, 0, 0, 12, 4.8, 12] }, { b: [0, 4.8, 0, 12, 6.1, 0.3], sheds: true }, { b: [0, 4.8, 0.3, 0.3, 6.1, 12], sheds: true }] },
  "I the pagoda's lowest eave, 2.0 m of overhang": { top: 4.765, over: [0, 0, 16.52, 13.6], step: 0.75, pieces: [{ b: [2.34, 0, 1.95, 14.18, 4.27, 11.65] }, { b: [0, 4.272, 0, 16.52, 4.765, 13.6], sheds: true }, { b: [2, 4.765, 2, 14.52, 9.39, 11.6] }, { b: [0.74, 9.39, 0.61, 15.78, 9.885, 12.99], sheds: true }] },
  'M one roof 3.2 m wide, free': { top: 5.5, over: [0, 0, 3.2, 24], step: 0.8, pieces: [{ b: [0, 0, 0, 3.2, 5.5, 24], sheds: true }] },
  'N one roof 1.9 m wide against a wall': { top: 5.5, over: [0, 0, 1.9, 24], step: 0.475, pieces: [{ b: [0, 0, 0, 1.9, 5.5, 24], sheds: true }, { b: [-1.5, 0, -10, 0, 16.7, 34] }] },
  'R the control: one level roof 9 m wide against a wall': { top: 5.5, over: [0, 0, 9, 24], step: 1, pieces: [{ b: [0, 0, 0, 9, 5.5, 24], sheds: true }, { b: [-1.5, 0, -10, 0, 16.7, 34] }] },
};
describe('a shedding top beside something higher', () => {
  const base = buildJourney(1);
  for (const [name, c] of Object.entries(cases))
    it(name, () => {
      const mk = (p: Piece, i: number): Solid => ({ id: -9000 - i, box: box3(X + p.b[0], Y + p.b[1], Z + p.b[2], X + p.b[3], Y + p.b[4], Z + p.b[5]), material: 'stone', tag: 'test', ...(p.sheds ? { slideTop: true } : {}) });
      const floor: Piece = { b: [-60, -2, -60, 80, 0, 90] };
      const L: Level = { ...base, solids: [...base.solids, ...[floor, ...c.pieces].map(mk)] };
      STUB.top = Math.min(...c.pieces.filter((q) => q.sheds).map((q) => Y + q.b[4])) + 0.2; // (a try is over once he stands under the LOWEST shedding top)
      const sheds = L.solids.filter((q) => q.id <= -9000 && q.slideTop);
      const h = holds(L, sheds), ph = new PhysicsWorld(L);
      let starts = 0;
      for (let x = c.over[0]; x <= c.over[2] + 1e-6; x += c.step) for (let z = c.over[1]; z <= c.over[3] + 1e-6; z += c.step) {
        const at = { x: X + x, y: Y + c.top + 2.5, z: Z + z };
        if (!ph.isFree({ min: { x: at.x - 0.35, y: at.y, z: at.z - 0.35 }, max: { x: at.x + 0.35, y: at.y + 1.75, z: at.z + 0.35 } })) continue;
        starts++;
        h.go(at, null, false);
        for (const yaw of YAWS) for (const sprint of [false, true]) h.go(at, yaw, sprint);
      }
      console.log(`ROOF ${name}: ${starts} starts, ${tell(h.sum)}${h.sum.faults.length ? `; ${h.sum.faults.slice(0, 6).join(' | ')}` : ''}`);
      expect(starts).toBeGreaterThan(20);
      expect(h.sum.touched, 'he really touches a shedding top').toBeGreaterThan(200);
    }, T);
});
