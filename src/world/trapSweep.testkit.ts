// NO PLACE MAY TRAP HIM (the lead, 80999af2; test helper): wherever ground he can stand on ENDS (a cut, a stair or a level strip that stops short
// of the piece it should meet, a groove between a floor and the rock), the real player walks over that end with his ordinary keys, and must come to
// stand on ground somewhere, swim, or be given back by a zone. HELD: he stays half a metre's worth of nowhere for a second without ground under his
// feet, or the game has to free him (`playerReturned`, 'unstuck').
//  HOW IT LOOKS: a 0.5 m grid of the places he can stand on (ground within the walk limit and every top he may stand on, his whole body free).
//  A trap's mouth is an EDGE of that: a place beside which, in one of eight directions, there is room for his body but no such place. From each he
//  walks 0.7 s that way, lets go, and is watched for up to 4 s. So each try starts lawfully, on his feet, and a trap found is one he walks into.
//  WHAT IT MISSES: a hole narrower than the grid between two places both standable; what only a jump, a dash or a fall from higher up leads to
//  (the drop tests); a place that needs two directions in turn.
//  (rn/terrain-falls-hill's `rockWedge.testkit.ts` asks the same of an edit's own rock, from placed starts.)
import { emptyInput } from '../core/input';
import { FIXED_DT, MAX_WALK_SLOPE_DEG, type Level } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { createPlayer } from '../mechanics/player';
import { isUnstandableTop } from '../mechanics/shared/kinematics';

type P3 = { x: number; y: number; z: number };
export interface Region { x0: number; z0: number; x1: number; z1: number }
export interface Edge { from: P3; dir: number }
export interface Trap { from: P3; dir: number; at: P3; how: 'freed by the game' | 'held'; mode: string }
const C = 0.5, R = 0.35, TALL = 1.75;
const body = (p: P3, grow = 0) => ({ min: { x: p.x - R - grow, y: p.y + 0.12, z: p.z - R - grow }, max: { x: p.x + R + grow, y: p.y + TALL, z: p.z + R + grow } });

/** every place he can stand on in the region, and the edges of it he can walk over */
export function walkEdges(level: Level, g: Region): { places: P3[]; edges: Edge[] } {
  const ph = new PhysicsWorld(level), nx = Math.ceil((g.x1 - g.x0) / C), nz = Math.ceil((g.z1 - g.z0) / C);
  const at: P3[][] = Array.from({ length: nx * nz }, () => []);
  const hazard = (p: P3) => ph.inZone(body(p), 'deepWater') || ph.inZone(body(p), 'killVolume');
  const places: P3[] = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const x = g.x0 + (i + 0.5) * C, z = g.z0 + (j + 0.5) * C, ys: number[] = [];
    if (ph.terrain.slopeDeg(x, z) <= MAX_WALK_SLOPE_DEG) ys.push(ph.terrain.height(x, z));
    for (const s of ph.querySolids({ min: { x: x - 0.01, y: -1e4, z: z - 0.01 }, max: { x: x + 0.01, y: 1e4, z: z + 0.01 } })) if (!isUnstandableTop(s)) ys.push(s.box.max.y);
    for (const y of ys) {
      const p = { x, y, z };
      if (at[i * nz + j].some((q) => Math.abs(q.y - y) < 0.3) || !ph.isFree(body(p)) || ph.terrain.height(x, z) > y + 0.05 || hazard(p)) continue;
      const w = ph.waterAt(x, z);
      if (w && w.surfaceY > y + 0.6) continue; // (he swims there)
      at[i * nz + j].push(p);
      places.push(p);
    }
  }
  const edges: Edge[] = [];
  for (let i = 1; i < nx - 1; i++) for (let j = 1; j < nz - 1; j++) for (const p of at[i * nz + j]) for (let d = 0; d < 8; d++) {
    const a = (d * Math.PI) / 4, di = Math.round(Math.sin(a)), dj = Math.round(Math.cos(a)), next = at[(i + di) * nz + j + dj];
    if (next.some((q) => Math.abs(q.y - p.y) < 0.55)) continue; // (the floor goes on)
    const q = { x: p.x + di * C, y: p.y, z: p.z + dj * C };
    // (room for his body over the edge, and the ground there lower or too steep: a wall in the way is no edge)
    if (!ph.isFree({ min: { x: q.x - 0.2, y: q.y + 0.5, z: q.z - 0.2 }, max: { x: q.x + 0.2, y: q.y + TALL, z: q.z + 0.2 } }) || ph.terrain.height(q.x, q.z) > p.y + 0.5) continue;
    edges.push({ from: p, dir: d });
  }
  return { places, edges };
}

/** he walks over each edge and lets go: where is he held? */
export function trapSweep(level: Level, edges: readonly Edge[], log?: (done: number) => void): { tries: number; traps: Trap[] } {
  const quiet: Level = { ...level, spawns: { ...level.spawns, enemies: [] }, checkpoints: [], barredGates: [] };
  const sim = new Sim(quiet), p = createPlayer({ spawn: { x: 0, y: 200, z: 0 }, yaw: 0 }), traps: Trap[] = [];
  sim.add(p);
  let freed: P3 | null = null, before: P3 = { x: 0, y: 0, z: 0 };
  let zone = false;
  sim.events.on('playerReturned', (e) => { if (e.reason === 'unstuck') freed = { ...before }; else zone = true; });
  edges.forEach((e, n) => {
    p.respawn({ ...e.from, y: e.from.y + 0.02 }, sim.context(emptyInput(), FIXED_DT));
    freed = null;
    zone = false;
    const walk = { ...emptyInput(), cameraYaw: (e.dir * Math.PI) / 4, move: { x: 0, y: 1 } } as ReturnType<typeof emptyInput>;
    let mark = { ...e.from }, still = 0;
    for (let k = 0; k < 282 && !freed && !zone; k++) {
      const input = k < 42 ? walk : emptyInput();
      // (hanging from an edge or on a climb he lets go, a press each half second)
      if (k >= 42 && /ledge|climb/i.test(p.body.mode) && k % 30 === 0) input.pressed = { ...input.pressed, sneak: true };
      before = { ...p.pos };
      sim.step(input, FIXED_DT);
      const q = p.pos;
      if (k < 42) continue;
      if (p.body.grounded || p.body.mode === 'swim') return void log?.(n);
      if (Math.hypot(q.x - mark.x, q.y - mark.y, q.z - mark.z) > 0.1) (mark = { ...q }), (still = 0);
      else if (++still >= 60) break;
    }
    if (zone) return;
    if (freed) traps.push({ from: e.from, dir: e.dir, at: freed, how: 'freed by the game', mode: p.body.mode });
    else if (!p.body.grounded && p.body.mode !== 'swim') traps.push({ from: e.from, dir: e.dir, at: { ...p.pos }, how: 'held', mode: p.body.mode });
    log?.(n);
  });
  return { tries: edges.length, traps };
}

/** traps within 1.5 m of each other, as one place */
export function trapPlaces(traps: readonly Trap[]): { n: number; at: P3; x: [number, number]; z: [number, number]; y: [number, number]; first: Trap }[] {
  const left = [...traps], out: ReturnType<typeof trapPlaces> = [];
  while (left.length) {
    const g = [left.pop()!];
    for (let k = 0; k < g.length; k++) for (let i = left.length - 1; i >= 0; i--) if (Math.hypot(left[i].at.x - g[k].at.x, left[i].at.y - g[k].at.y, left[i].at.z - g[k].at.z) < 1.5) g.push(...left.splice(i, 1));
    const span = (f: (t: Trap) => number): [number, number] => [Math.min(...g.map(f)), Math.max(...g.map(f))];
    out.push({ n: g.length, at: g[0].at, x: span((t) => t.at.x), y: span((t) => t.at.y), z: span((t) => t.at.z), first: g[0] });
  }
  return out.sort((a, b) => b.n - a.n);
}
