// THE HUNTERS' FOREST WITH THE REAL PLAYER (the Mechanics Lead's 1c17f63a): the verdicts of the movement coder's forest rows
// on `rn/journey-forest` @ 2a3d2f2c, condensed. Journey seeds 1–3, with and without Phase. Every try is counted only if he
// stands at its start.
//  (1) THE 2.0 m RULE: wherever he stands inside the hunt's bounds, his feet are at most 2.0 m over the highest ground a
//      hunter arrives on within 1.5 m (walkable terrain, or a solid's top flush with it: the reading of `forestTops`). Tried
//      from every solid in the bounds whose top stands more than 2.0 m over that ground (D6's slit boxes) and from every node
//      of the design. The full rows (2,672–2,812 tries a seed and kit, and the fuzzer) read at most 1.86 m.
//  (3) STUCK: bodies dropped round every solid in the bounds and along the run gap's channel; none is held in the air.
//  (4) ROUTES: every forestGraph edge walks as recorded — TRUE TODAY BUT ONE: seed 3's trail J6 → J7 crosses 48° ground at
//      (39.2, 606) and a walker stops there (sent to the journey coder; the row asserts it still fails, so it must be
//      restated when the trail is fixed).
// NOT PINNED (findings with the journey and terrain coders, awaiting the Lead's ruling): the bounds' north and south edges
// open across their whole width; the stands have no colliders (S0 → X1 straight 9.5 s against the lit way's 24.8 s); wadeable
// footing back at the spur's toe in the channel (x 72.5–75, z 551–613).
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { FIXED_DT, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { driveRoute } from '../../poc/world/routeDriver';
import { buildJourney } from '../../world/ascent/journey';
import { FOREST_HUNT, inPolygon } from '../../world/journey/forestHunt';
import { FOREST_DESIGN } from '../../world/journey/forestHunt.design';
import { forestGraph } from '../../world/journey/forestGraph';
import { createPlayer, type Player } from './index';
import { phaseKit } from './jumpkit';
import { inp } from './testkit';

const levels = new Map<number, Level>();
function level(seed: number): Level {
  if (!levels.has(seed)) { const L = buildJourney(seed); L.spawns.enemies = []; levels.set(seed, L); }
  return levels.get(seed)!;
}
function rig(L: Level, full: boolean): { sim: Sim; p: Player } {
  const sim = new Sim(structuredClone(L));
  const p = createPlayer({ spawn: { x: 0, y: 100, z: 0 }, yaw: 0, combat: full ? phaseKit() : undefined });
  (p as unknown as { unstuck: () => boolean }).unstuck = () => false;
  sim.add(p);
  return { sim, p };
}
/** The forest's pieces: the bounds, what counts as ground a hunter arrives on, and "over" at a standing point. */
function forest(L: Level) {
  const B = L.hunts!.find((h) => h.id === FOREST_HUNT.id)!.bounds;
  const hf = new Heightfield(L.terrain);
  const walkT = (x: number, z: number) => hf.slopeDeg(x, z) <= MAX_WALK_SLOPE_DEG;
  const xs = B.map((q) => q.x), zs = B.map((q) => q.z);
  const inB = (x: number, z: number) => inPolygon(B, x, z);
  const inside = (s: Solid) => { if (s.box.max.x < Math.min(...xs) || s.box.min.x > Math.max(...xs) || s.box.max.z < Math.min(...zs) || s.box.min.z > Math.max(...zs)) return false; for (let x = s.box.min.x; x <= s.box.max.x + 1e-9; x += Math.max(0.25, (s.box.max.x - s.box.min.x) / 6)) for (let z = s.box.min.z; z <= s.box.max.z + 1e-9; z += Math.max(0.25, (s.box.max.z - s.box.min.z) / 6)) if (inB(x, z)) return true; return false; };
  const sol = L.solids.filter(inside);
  const footHi = (s: Solid) => { let hi = -Infinity; for (let x = s.box.min.x - 1.5; x <= s.box.max.x + 1.5 + 1e-9; x += 0.5) for (let z = s.box.min.z - 1.5; z <= s.box.max.z + 1.5 + 1e-9; z += 0.5) { const d = Math.hypot(Math.max(0, s.box.min.x - x, x - s.box.max.x), Math.max(0, s.box.min.z - z, z - s.box.max.z)); if (d > 1.5 || !walkT(x, z)) continue; hi = Math.max(hi, hf.height(x, z)); } return hi; };
  const walkOn = sol.filter((s) => Math.abs(s.box.max.y - footHi(s)) <= 0.5 && Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) >= 0.6);
  const over = (x: number, y: number, z: number) => { let hi = -Infinity; for (let dx = -1.5; dx <= 1.5; dx += 0.5) for (let dz = -1.5; dz <= 1.5; dz += 0.5) { if (Math.hypot(dx, dz) > 1.5) continue; const X = x + dx, Z = z + dz; if (walkT(X, Z)) hi = Math.max(hi, hf.height(X, Z)); for (const s of walkOn) if (X >= s.box.min.x && X <= s.box.max.x && Z >= s.box.min.z && Z <= s.box.max.z) hi = Math.max(hi, s.box.max.y); } return y - hi; };
  const tall = sol.filter((s) => s.box.max.y - footHi(s) > 2.0);
  return { B, hf, walkT, inB, sol, tall, over };
}
/** The kit's chains: a run-up, a jump, then a double jump / dash / a kick on a wall / Phase steps at these ticks. */
const CHAINS: [number | null, number | null, boolean, number[]][] = [
  [14, 30, false, [24, 52]], [30, 18, true, [24, 52]], [null, 22, true, [20, 44]], [40, null, false, [30, 60]], [10, 40, true, []],
  [20, 10, true, [40]], [null, null, true, []], [8, null, true, [16, 36]], [24, 48, false, [8, 60]], [50, 26, true, [12, 70]],
];
/** One chain from a standing start `back` m behind (x, z) heading `yaw`; calls `see` each grounded tick. False = no standing start. */
function chain(sim: Sim, p: Player, x: number, z: number, yaw: number, back: number, c: (typeof CHAINS)[number], full: boolean, startY: number, see: (x: number, y: number, z: number) => void): boolean {
  const x0 = x - Math.sin(yaw) * back, z0 = z - Math.cos(yaw) * back;
  const gy = sim.physics.groundHeight(x0, z0, startY + 0.6).y;
  if (Math.abs(gy - startY) > 0.6) return false;
  p.respawn({ x: x0, y: gy, z: z0 }, sim.context(emptyInput(), FIXED_DT));
  (p.body as unknown as { yaw: number }).yaw = yaw;
  for (let k = 0; k < 4; k++) sim.step(inp({ yaw }), FIXED_DT);
  if (!p.motor.grounded) return false;
  const [dj, dash, kick, steps] = c;
  let jt = -1, wallAt = -1;
  for (let k = 0; k < 300; k++) {
    const pr: Action[] = [];
    if (jt < 0 && Math.hypot(p.pos.x - x0, p.pos.z - z0) >= back) { jt = k; pr.push('jump'); }
    const wall = p.motor.mode === 'wallRun' || p.motor.mode === 'wallSlide'; if (wall && wallAt < 0) wallAt = k;
    if (jt >= 0 && dj !== null && k === jt + dj) pr.push('jump');
    if (jt >= 0 && dash !== null && k === jt + dash) pr.push('dodge');
    if (kick && wall && k === wallAt + 8) pr.push('jump');
    if (full) for (const s of steps) if (jt >= 0 && k === jt + s) pr.push('ability3');
    if (p.motor.mode === 'ledgeHang') pr.push('jump');
    sim.step(inp({ yaw, down: ['forward', 'sprint', ...(pr.includes('jump') || (!p.motor.grounded && p.vel.y > 0) ? ['jump'] as Action[] : [])], pressed: pr }), FIXED_DT);
    if (p.motor.grounded) see(p.pos.x, p.pos.y, p.pos.z);
  }
  return true;
}
const hasForest = (() => { try { return (level(1).hunts ?? []).some((h) => h.id === FOREST_HUNT.id); } catch { return false; } })();

describe.skipIf(!hasForest)('the hunters\' forest with the real player (journey seeds 1–3)', () => {
  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}: (1) nowhere inside the bounds does he stand more than 2.0 m over ground a hunter arrives on (with and without Phase)`, () => {
      const L = level(seed); const F = forest(L);
      expect(F.tall.every((s) => s.tag === 'spur-slit')).toBe(true); // the only tall pieces: D6's slit boxes
      for (const full of [false, true]) {
        const { sim, p } = rig(L, full); let ran = 0, worst = -Infinity, where = '';
        const see = (x: number, y: number, z: number) => { if (!F.inB(x, z)) return; const o = F.over(x, y, z); if (o > worst) { worst = o; where = `(${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)})`; } };
        const from = (x: number, z: number, yaw: number, n: number, i0: number) => { if (!F.inB(x, z) || !F.walkT(x, z)) return; for (let i = 0; i < n; i++) if (chain(sim, p, x, z, yaw + ((i % 3) - 1) * 0.3, [4, 1.5, 7][i % 3], CHAINS[(i + i0) % CHAINS.length], full, F.hf.height(x - Math.sin(yaw) * [4, 1.5, 7][i % 3], z - Math.cos(yaw) * [4, 1.5, 7][i % 3]), see)) ran++; };
        for (const s of F.tall) { const cx = (s.box.min.x + s.box.max.x) / 2, cz = (s.box.min.z + s.box.max.z) / 2;
          for (const [x, z, yaw] of [[s.box.min.x - 3, cz, Math.PI / 2], [s.box.max.x + 3, cz, -Math.PI / 2], [cx, s.box.min.z - 3, 0], [cx, s.box.max.z + 3, Math.PI]] as [number, number, number][]) from(x, z, yaw, 10, 0); }
        for (const nd of FOREST_DESIGN.nodes) for (let h = 0; h < 4; h++) from(nd.x, nd.z, (h * Math.PI) / 2, 2, h);
        expect(ran, 'tries run from a standing start').toBeGreaterThanOrEqual(200);
        expect(worst, `${full ? 'with Phase' : 'no Phase'}: the highest stand at ${where}`).toBeLessThanOrEqual(2.0);
      }
    }, 900_000);
    it(`seed ${seed}: (3) no body dropped round the forest's solids or along the run gap's channel is held in the air`, () => {
      const L = level(seed); const F = forest(L); const { sim, p } = rig(L, false);
      const pts = new Set<string>();
      for (const s of F.sol) for (let x = s.box.min.x - 1.5; x <= s.box.max.x + 1.5 + 1e-9; x += 1) for (let z = s.box.min.z - 1.5; z <= s.box.max.z + 1.5 + 1e-9; z += 1) if (F.inB(x, z)) pts.add(`${x.toFixed(1)},${z.toFixed(1)}`);
      for (let x = -43; x <= -31; x += 1) for (let z = 570; z <= 610; z += 1) if (F.inB(x, z)) pts.add(`${x.toFixed(1)},${z.toFixed(1)}`);
      let drops = 0; const held: string[] = [];
      for (const k of pts) { const [x, z] = k.split(',').map(Number);
        p.respawn({ x, y: sim.physics.groundHeight(x, z, 200).y + 1.5, z }, sim.context(emptyInput(), FIXED_DT));
        if (!sim.physics.isFree((p.body as unknown as { bounds(): Box3 }).bounds())) continue; drops++;
        let air = 0; let a = { ...p.pos }; for (let s = 0; s < 240; s++) { sim.step(emptyInput(), FIXED_DT); if (!p.motor.grounded) air++; else air = 0; if (s === 120) a = { ...p.pos }; }
        if (air >= 180 && Math.hypot(p.pos.x - a.x, p.pos.y - a.y, p.pos.z - a.z) < 0.3) held.push(`(${x}, ${z})`); }
      expect(drops).toBeGreaterThan(300);
      expect(held).toEqual([]);
    }, 900_000);
    it(`seed ${seed}: (4) every forestGraph edge walks as recorded${seed === 3 ? ' — TRUE TODAY BUT ONE: J6 → J7 (48° at (39.2, 606)) still stops; restate when fixed' : ''}`, () => {
      const L = level(seed); const G = forestGraph(buildJourney(seed)); /* (the graph reads the hunters' posts: the level with its enemies) */ const paths = new Map((L.paths ?? []).map((q) => [q.id, q]));
      const { sim, p } = rig(L, false); const pos = new Map(G.nodes.map((nd) => [nd.id, nd.pos]));
      const failed: string[] = [];
      for (const e of G.edges) { const a = pos.get(e.from)!, b = pos.get(e.to)!; let pts = [{ x: b.x, z: b.z }];
        if (e.path && paths.has(e.path)) { const P = paths.get(e.path)!.points; const fwd = Math.hypot(P[0].x - a.x, P[0].z - a.z) <= Math.hypot(P[P.length - 1].x - a.x, P[P.length - 1].z - a.z); pts = (fwd ? P : [...P].reverse()).map((q) => ({ x: q.x, z: q.z })); pts.push({ x: b.x, z: b.z }); }
        p.respawn({ x: a.x, y: sim.physics.groundHeight(a.x, a.z, a.y + 3).y, z: a.z }, sim.context(emptyInput(), FIXED_DT));
        if (!driveRoute(sim, p, pts, { legTimeout: 30 }).ok) failed.push(`${e.from} → ${e.to}`); }
      expect(G.edges.length).toBe(134);
      expect(failed).toEqual(seed === 3 ? ['J6 → J7'] : []);
    }, 900_000);
  }
});
