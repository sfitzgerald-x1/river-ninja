// THE SKIP RUNNER (the movement coder's, 9ab450b3; handed to the end-to-end walk on the lead's ruling, kept as he wrote it but for its place).
// Runner for "from the gate box with every gate shut, he reaches no court past the first barred gate" (movement → walk agent).
// The real player, W + sprint through waypoints, Space where he is stopped (and at a ledge). On rn/palace-main 20f10ffa the
// EAST route reaches the garden 10 / 10 in 13.5 s; with the strip wall (x 62.5–68, z 841–842, top 86.2) every route must stop.
// THE EAST WARD (EW) IS REACHABLE with gate 1 shut (over the yard wall #2167, top 71.5): a dead end by design, so not in PAST.
// Usage in fullWalk.test.ts:
//   const level = buildJourney(1); level.spawns.enemies = [];
//   for (const [name, pts] of Object.entries(SKIP_ROUTES)) for (let n = 0; n < 10; n++)
//     for (const phase of [false, true]) expect(skipRun(level, pts, n, phase).past, name).toBeNull();
import type { Action, Level, Solid } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { BarredGates } from '../../../core/barredGates';
import { Rng, type Vec3 } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { createCombatKit } from '../../../mechanics/combat';
import { createPlayer } from '../../../mechanics/player';
import { phaseKit } from '../../../mechanics/player/jumpkit';
import { inp } from '../../../mechanics/player/testkit';
import { fortGraph, palaceLift } from './graph';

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
  s.y = sim.physics.groundHeight(s.x, s.z, 72 + palaceLift(level)).y;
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

// ——— THE LAST STAIRWELL'S WALL (the captain's and the lead's word: past the stair there is no way but the stair) ———
// The real player with his real sword, from a random place of each start, plays random runs, turns, jumps, wall-kicks and dashes (and
// attacks, and Phase, where asked); the second half of the tries are small changes to the best so far (the highest his feet came beside
// the wall). A try is OVER when he stands beyond the wall, on the second flight or the top landing, never having come in by the stair's own
// opening on the middle landing (z 924, east of the wall).

/** [x0, x1, z0, z1, the height his feet are dropped from, as the palace is built: `palaceLift` goes on top] */
export const WELL_STARTS: Record<string, [number, number, number, number, number]> = {
  floor: [-32.2, -28.3, 909, 918.6, 73.5],
  'floor south of the landing': [-32, -22.6, 904.2, 908.3, 73.5],
  'ledge by the court wall': [-22.75, -22.36, 904.8, 908.3, 77.5],
  'first flight, halfway': [-32.2, -28.2, 920.8, 922.2, 75],
  'first flight, its head': [-32.2, -28.2, 922.9, 925, 76],
  'middle landing': [-27.2, -22.5, 924.5, 927.6, 76],
};
interface WellTry { x: number; z: number; sprint: boolean; heads: [number, number][]; jumps: [number, number][]; dash: number; attacks: [number, number][]; steps: number[] }
export interface WellResult { tries: number; over: number; highest: number; first: string }
export const wellWall = (L: Level): Solid[] => L.solids.filter((s) => s.tag === 'stair-partition');

const beyond = (p: Vec3, up: number) => p.x > -27.6 && p.x < -21.95 && p.z > 909 && p.z < 924 && p.y > 74.9 + up;
function playWell(sim: Sim, s: WellTry, from: number, phase: boolean, up: number): { over: boolean; high: number; at: Vec3 } {
  const kit = createCombatKit();
  if (phase) kit.combat.ab.grant('phase');
  const p = createPlayer({ spawn: { x: s.x, y: sim.physics.groundHeight(s.x, s.z, from).y + 0.02, z: s.z }, yaw: s.heads[0][1], combat: kit.combat });
  sim.actors = [];
  sim.add(p);
  let yaw = s.heads[0][1], high = 0, was = { ...p.pos }, inside = false, byStair = false, stood = 0, held = 0;
  for (let n = 0; n < 170; n++) {
    for (const [t, h] of s.heads) if (n === t) yaw = h;
    const down: Action[] = s.sprint ? ['forward', 'sprint'] : ['forward'], pressed: Action[] = [], released: Action[] = [];
    for (const [t, h] of s.jumps) { if (n === t) pressed.push('jump'); if (n >= t && n < t + h) down.push('jump'); }
    if (n === s.dash) pressed.push('dodge');
    if (s.attacks.some(([a, b]) => n >= a && n < b)) { if (!held++) pressed.push('attack'); down.push('attack'); } else if (held) { released.push('attack'); held = 0; }
    if (s.steps.includes(n)) pressed.push('ability3');
    sim.step(inp({ yaw, down, pressed, released, held: { attack: held * FIXED_DT } }), FIXED_DT);
    const q = p.pos, now = beyond(q, up);
    if (now && !inside && was.z >= 924 && was.x + ((q.x - was.x) * (was.z - 924)) / (was.z - q.z) > -27.6) byStair = true;
    inside = now;
    stood = now && !byStair && p.motor.grounded ? stood + 1 : 0;
    if (stood >= 3) return { over: true, high, at: { ...q } };
    if (!now && ((q.x <= -27.6 && q.x > -28.6 && q.z > 908 && q.z < 924) || (q.z <= 909 && q.z > 907.9 && q.x > -28.6 && q.x < -21.9))) high = Math.max(high, q.y);
    was = { ...q };
  }
  return { over: false, high, at: { ...p.pos } };
}
/** `tries` from one start; stops at nothing: every try is played. The level must have no enemies. */
export function searchWell(L: Level, start: string, tries: number, o: { attacks?: boolean; phase?: boolean } = {}): WellResult {
  const up = palaceLift(L), [x0, x1, z0, z1, from] = WELL_STARTS[start], r = new Rng(0x9a1 + Math.round(x0 * 7 + z0 * 13)), sim = new Sim(L), E = Math.PI / 2;
  const u = (a: number, b: number) => r.range(a, b), ri = (a: number, b: number) => Math.floor(u(a, b + 1)), cl = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v)), j = (v: number, d: number) => Math.max(0, v + ri(-d, d));
  const head = () => { const k = r.next(); return (k < 0.45 ? E : k < 0.75 ? -E : k < 0.87 ? 0 : Math.PI) + u(-0.6, 0.6); };
  const random = (): WellTry => {
    const heads: [number, number][] = [[0, head()]], jumps: [number, number][] = [], attacks: [number, number][] = [];
    for (let t = ri(8, 50), k = ri(0, 3); k > 0; k--) { heads.push([t, head()]); t += ri(6, 45); }
    for (let t = ri(2, 30), k = ri(1, 4); k > 0; k--) { jumps.push([t, ri(4, 30)]); t += ri(7, 40); }
    if (o.attacks) for (let t = ri(0, 40), k = ri(1, 3); k > 0; k--) { const h = r.next() < 0.7 ? ri(14, 45) : ri(1, 5); attacks.push([t, t + h]); t += h + ri(2, 25); }
    return { x: u(x0, x1), z: u(z0, z1), sprint: r.next() < 0.6, heads, jumps, dash: r.next() < 0.4 ? ri(8, 100) : -1, attacks, steps: o.phase && r.next() < 0.7 ? [ri(5, 60), ri(40, 110)] : [] };
  };
  const nudge = (s: WellTry): WellTry => ({
    x: cl(s.x + u(-0.5, 0.5), x0, x1), z: cl(s.z + u(-0.5, 0.5), z0, z1), sprint: s.sprint,
    heads: s.heads.map(([t, h], i) => [i ? j(t, 3) : 0, h + u(-0.15, 0.15)]), jumps: s.jumps.map(([t, h]) => [j(t, 3), Math.max(3, h + ri(-4, 6))]),
    dash: s.dash < 0 ? (r.next() < 0.1 ? ri(8, 100) : -1) : j(s.dash, 4), attacks: s.attacks.map(([a, b]) => { const q = j(a, 3); return [q, Math.max(q + 1, b + ri(-3, 3))]; }), steps: s.steps.map((t) => j(t, 4)),
  });
  const best: { v: number; s: WellTry }[] = [], out: WellResult = { tries, over: 0, highest: 0, first: '' };
  for (let i = 0; i < tries; i++) {
    const s = i < tries / 2 ? random() : nudge(best[ri(0, best.length - 1)].s), q = playWell(sim, s, from + up, !!o.phase, up);
    if (q.over) { out.over++; out.first ||= `try ${i + 1}, to (${q.at.x.toFixed(1)}, ${q.at.y.toFixed(1)}, ${q.at.z.toFixed(1)}): ${JSON.stringify(s, (_, v) => (typeof v === 'number' ? +v.toFixed(2) : v))}`; } else out.highest = Math.max(out.highest, q.high);
    best.push({ v: q.over ? 1000 : q.high, s });
    best.sort((a, b) => b.v - a.v);
    best.length = Math.min(best.length, 12);
  }
  return out;
}
