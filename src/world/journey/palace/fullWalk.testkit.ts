// THE SKIP RUNNER (the movement coder's, 9ab450b3; handed to the end-to-end walk on the lead's ruling, kept as he wrote it but for its place).
// Runner for "from the gate box with every gate shut, he reaches no court past the first barred gate" (movement → walk agent).
// The real player, W + sprint through waypoints, Space where he is stopped (and at a ledge). On rn/palace-main 20f10ffa the
// EAST route reaches the garden 10 / 10 in 13.5 s; with the strip wall (x 62.5–68, z 841–842, top 86.2) every route must stop.
// THE EAST WARD (EW) IS REACHABLE with gate 1 shut (over the yard wall #2167, top 71.5): a dead end by design, so not in PAST.
// Usage in fullWalk.test.ts:
//   const level = buildJourney(1); level.spawns.enemies = [];
//   for (const [name, pts] of Object.entries(SKIP_ROUTES)) for (let n = 0; n < 10; n++)
//     for (const phase of [false, true]) expect(skipRun(level, pts, n, phase).past, name).toBeNull();
import type { Action, Level } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { BarredGates } from '../../../core/barredGates';
import type { Vec3 } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { createPlayer } from '../../../mechanics/player';
import { phaseKit } from '../../../mechanics/player/jumpkit';
import { inp } from '../../../mechanics/player/testkit';
import { fortGraph } from './graph';

/** From the gate box: straight at gate 1, by the east yard (the known way), by the west yard, and at W1's tower door. */
export const SKIP_ROUTES: Record<string, [number, number][]> = {
  front: [[26, 770], [28, 786], [28, 800]],
  east: [[26, 770], [37.9, 770], [45, 776], [57, 785], [66, 787], [66, 815], [64.5, 840], [62.5, 844.5], [48, 846], [36, 847]],
  west: [[26, 770], [14, 770], [5, 776], [-20, 784], [-20, 800]],
  w1Door: [[26, 770], [19.5, 772], [16, 785], [16, 790.5], [30, 790.5]],
};
/** Every space past gate 1 but the east ward (see above). */
const PAST = ['KD', 'W1', 'W2', 'K3', 'W3', 'W4', 'K5', 'HALL', 'W5', 'S3', 'TERRACE', 'K6', 'NW', 'K7', 'K8', 'K9', 'BOSS'];

/** One run; `past` = the space past gate 1 he stood in (3 steps grounded), or null. `phase`: the full kit, two Phase
 *  steps after every jump. `opened`: gate ids already lifted. */
export function skipRun(level: Level, pts: [number, number][], n: number, phase = false, opened: number[] = [], maxS = 40): { past: string | null; at: Vec3; seconds: number; jumps: number } {
  const boxes = fortGraph(level).spaces.filter((s) => PAST.includes(s.id)).flatMap((s) => (s.parts ?? [s.box]).map((b) => ({ id: s.id, b })));
  const sim = new Sim(structuredClone(level));
  new BarredGates(sim, { opened, warn: () => {} }); // (never stepped: with no enemies in the level a step would lift every gate)
  const s = { x: pts[0][0] + (n % 3) * 0.3, y: 0, z: pts[0][1] + (n % 2) * 0.3 };
  s.y = sim.physics.groundHeight(s.x, s.z, 72).y;
  const p = createPlayer({ spawn: s, yaw: 0, combat: phase ? phaseKit() : undefined });
  sim.add(p);
  let i = 1, stall = 0, jumps = 0, stand = 0, k = 0, jumpedAt = -999;
  let last = { ...p.pos };
  for (; k < maxS / FIXED_DT; k++) {
    const yaw = Math.atan2(pts[i][0] - p.pos.x, pts[i][1] - p.pos.z);
    stall = Math.hypot(p.pos.x - last.x, p.pos.z - last.z) < 0.02 ? stall + 1 : 0;
    last = { ...p.pos };
    const jump = (stall > 6 + (n % 4) && p.motor.grounded) || p.motor.mode === 'ledgeHang';
    if (jump) { jumps++; stall = 0; jumpedAt = k; }
    const step = phase && (k === jumpedAt + 10 + n || k === jumpedAt + 34 + n);
    const rising = !p.motor.grounded && p.vel.y > 0;
    sim.step(inp({ yaw, down: ['forward', 'sprint', ...(jump || rising ? ['jump' as Action] : [])], pressed: jump ? ['jump'] : step ? ['ability3' as Action] : [] }), FIXED_DT);
    stand = p.motor.grounded ? stand + 1 : 0;
    if (stand >= 3) {
      const q = p.pos;
      const hit = boxes.find(({ b }) => q.x > b.min.x + 0.1 && q.x < b.max.x - 0.1 && q.z > b.min.z + 0.1 && q.z < b.max.z - 0.1 && q.y > b.min.y - 0.1 && q.y < b.max.y + 0.5);
      if (hit) return { past: hit.id, at: { ...q }, seconds: k * FIXED_DT, jumps };
    }
    if (Math.hypot(pts[i][0] - p.pos.x, pts[i][1] - p.pos.z) < 1.2 && i < pts.length - 1) i++;
  }
  return { past: null, at: { ...p.pos }, seconds: k * FIXED_DT, jumps };
}
