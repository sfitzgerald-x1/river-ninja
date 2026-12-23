// THE NEW BAMBOO VALLEY's AUDIT, shared pieces (the forest owner's map, 2026-12-22, seed 1 first): a cliff at z 658 across the whole
// valley to both rims, the river falling over it; bridges at (75, 630) and (75, 691); the only way up a broad slope on the east
// bank (World Terrain's second shape: cut INTO the cliff, x 98 … 112, from the floor at z 652 to the top at z 684). MAP is that sheet: pointers only — the slope's width, the cliff's foot and top, the river and
// the ground on either side are read from the level. Nothing here reads the old forest's records. Test helper, not game code.
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Box3, Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { closedLevel } from '../../poc/world/motorAttempts';
import { buildJourney } from '../../world/ascent/journey';
import { realKit } from './forestMoves';
import { createPlayer, type Player } from './index';
import { inp } from './testkit';

export const MAP = { cliffZ: 658, climb: { x: 105, z0: 650, z1: 686 }, lowBridge: { x: 75, z: 630 }, highBridge: { x: 75, z: 691 }, start: { x: 22, z: 563 }, oldFallZ: 538, x0: -80, x1: 140 } as const;
export const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
export const SEEDS = (env.FS ?? '1').split(',').map(Number);
export const RUNS = env.RUNS ? Number(env.RUNS) : 40;
/** the player's own walk limit (50° and the 0.74° he keeps once standing) */
const WALK = 50.74;
export const at = (q: Vec3): string => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
const levels = new Map<number, Level>();
/** the journey with its gates shut and no enemies */
export function valley(seed: number): Level { if (!levels.has(seed)) { const L = closedLevel(buildJourney(seed)); L.spawns.enemies = []; levels.set(seed, L); } return levels.get(seed)!; }
export function rig(L: Level, all: boolean): { sim: Sim; p: Player } {
  const sim = new Sim(structuredClone(L)), p = createPlayer({ spawn: { x: 0, y: 100, z: 0 }, yaw: 0, combat: realKit(all) });
  (p as unknown as { unstuck: () => boolean }).unstuck = () => false; sim.add(p); return { sim, p };
}
export const box = (p: Player): Box3 => (p.body as unknown as { bounds(): Box3 }).bounds();
export const swims = (p: Player): boolean => p.motor.mode === 'swim';
/** resting on something: grounded, not swimming, not running on the water */
export const stands = (p: Player): boolean => p.motor.grounded && !swims(p) && !(p.motor as unknown as { skimming?: boolean }).skimming;
/** put him at (x, z) on the ground (or afloat), the camera heading `yaw`; true = he stands (or swims) where he was put */
export function put(sim: Sim, p: Player, hf: Heightfield, x: number, z: number, yaw = 0): boolean {
  const w = sim.physics.waterAt(x, z), t = hf.height(x, z), deck = sim.physics.groundHeight(x, z, t + 6), on = !!deck.solid && deck.y > t + 0.6 && sim.physics.isFree({ min: { x: x - 0.4, y: deck.y + 0.05, z: z - 0.4 }, max: { x: x + 0.4, y: deck.y + 1.75, z: z + 0.4 } }); // (a bridge's deck, when there is one over him)
  const g = on ? deck.y : sim.physics.groundHeight(x, z, t + 0.6).y, y = on ? deck.y : w && w.depth > 0.8 ? Math.max(g, w.surfaceY - 0.6) : g;
  // no room for his body there: the cell may stand for a wall's top, and the earth under it lies inside that wall
  if (!sim.physics.isFree({ min: { x: x - 0.3, y: y + 0.6, z: z - 0.3 }, max: { x: x + 0.3, y: y + 1.6, z: z + 0.3 } })) return false;
  p.respawn({ x, y, z }, sim.context(emptyInput(), FIXED_DT)); (p.body as unknown as { yaw: number }).yaw = yaw; const i = inp({ yaw });
  if (Math.abs(i.cameraYaw - yaw) > 1e-9) throw new Error('the camera does not head where asked');
  for (let k = 0; k < 4; k++) sim.step(i, FIXED_DT);
  return (p.motor.grounded || swims(p)) && Math.hypot(p.pos.x - x, p.pos.z - z) < 0.4 && Math.abs(p.pos.y - y) < 0.8;
}

export interface Ground { hf: Heightfield; ok: (x: number, z: number) => boolean; flood: (seeds: [number, number][], stop?: (x: number, z: number) => boolean) => Flood; climb: { x0: number; x1: number }; z0: number; z1: number }
export interface Flood { has: (x: number, z: number) => boolean; n: number; path: (x: number, z: number) => string }
/** walking (and wading) on 1 m cells between z0 and z1; bridges and other decks count as ground where a body fits on them */
export function ground(L: Level, z0 = 500, z1 = 720): Ground {
  const hf = new Heightfield(L.terrain), sim = new Sim(structuredClone(L)), ph = sim.physics, X0 = Number(env.X0 ?? MAP.x0), C = MAP.x1 - X0 + 1, R = z1 - z0 + 1;
  const hs = new Float64Array(C * R).fill(NaN);
  // a cell is ground when it can be stood on AND no solid fills the metre round it above a step (a shut gate or a wall taller than
  // the probe has its top out of sight: without this the flood walks through it)
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    const x = X0 + c, z = z0 + r, t = hf.height(x, z), g = ph.groundHeight(x, z, t + 6), w = ph.waterAt(x, z), deck = !!g.solid && g.y > t + 0.3;
    if (!deck && !(hf.slopeDeg(x, z) <= WALK && (!w || w.depth <= 0.8))) continue;
    if (ph.isFree({ min: { x: x - 0.5, y: g.y + 0.6, z: z - 0.5 }, max: { x: x + 0.5, y: g.y + 1.6, z: z + 0.5 } })) hs[r * C + c] = g.y;
  }
  const id = (x: number, z: number) => { const c = Math.round(x) - X0, r = Math.round(z) - z0; return c >= 0 && r >= 0 && c < C && r < R ? r * C + c : -1; };
  const ok = (x: number, z: number) => { const k = id(x, z); return k >= 0 && !Number.isNaN(hs[k]); };
  const flood = (seeds: [number, number][], stop?: (x: number, z: number) => boolean): Flood => {
    const from = new Int32Array(C * R).fill(-2), q: number[] = []; for (const [x, z] of seeds) { const k = id(x, z); if (ok(x, z) && from[k] === -2) { from[k] = -1; q.push(k); } }
    for (let i = 0; i < q.length; i++) { const k = q[i], c = k % C, r = (k - c) / C; for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = c + dc, b = r + dr, j = b * C + a; if (a < 0 || b < 0 || a >= C || b >= R || from[j] !== -2 || Number.isNaN(hs[j]) || Math.abs(hs[j] - hs[k]) > 1.25 || stop?.(X0 + a, z0 + b)) continue; from[j] = k; q.push(j); } }
    return { n: q.length, has: (x, z) => { const k = id(x, z); return k >= 0 && from[k] !== -2; }, path: (x, z) => { const o: string[] = []; for (let k = id(x, z), n = 0; k >= 0 && n < 2000; k = from[k], n++) if (n % 6 === 0) o.push(`(${X0 + (k % C)}, ${hs[k].toFixed(0)}, ${z0 + Math.floor(k / C)})`); return o.reverse().join(' → '); } };
  };
  // the climb: the unbroken stretch of walkable ground on the cliff's row round the map's x
  let a = MAP.climb.x, b = MAP.climb.x; while (ok(a - 1, MAP.cliffZ)) a--; while (ok(b + 1, MAP.cliffZ)) b++;
  return { hf, ok, flood, climb: { x0: a, x1: b }, z0, z1 };
}
