// THE FAR BANK IS NOT A FREE WAY PAST THE FIGHTS (the user: "have a few enemies to punish players from just crossing the river to
// avoid fights"). The Mechanics Lead's bar, 2026-12-22: no line across the far bank may be better than the road in BOTH time and hearts
// for the same kind of player. That player is THE REAL ONE holding sprint, never fighting, past every enemy of the stretch; the road's
// two numbers are measured here beside the lines', from the same start to the same place, so a change to the road's fights moves the
// bar with it.
import { expect, it } from 'vitest';
import { FIXED_DT, type Actor, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Rng } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../ascent/journey';
import { farBankTrail } from './farBank';
import { GATES_FORK } from './gatesFork';
import { longForm } from './mode';

type XZ = readonly [number, number];
/** HE IS HELD UP when he has come less than `metres` nearer to his next point in `secs`: then he hops and steps aside for `aside` s. (Until 2026-12-23
 *  he did so after 2 s on any stretch, held or not, and swerved on open ground: his own fault, not the wood's) */
const STUCK = { metres: 0.5, secs: 0.5, aside: 0.5 };
const HEARTS = 6;
const IN: XZ[] = [[22, 286], [34, 292], [46, 294], [58, 294]];
// (out of the wood: over the fork's red footbridge along its middle, and up to where both paths meet. Before there was a bridge the way led slantwise
// through the river here; its north rail stands across that line and held the runner while they caught up with him: Sol on #653)
const OUT: XZ[] = [[104, 410], [GATES_FORK.bridge.x1 + 1, GATES_FORK.bridge.z], [GATES_FORK.bridge.x0 - 1.5, GATES_FORK.bridge.z], ...GATES_FORK.top.line.slice(1)];
const ROAD: XZ[] = [[22, 286], [26, 297], [27, 304], [27, 318], [28, 328], [31, 336], [35, 344], [40, 352], [46, 364], [49, 372], [54, 382], [58, 392], [60, 400], [36, 401], [14, 402], [7, 404.5], [5, 408], [8, 411.5], [14, 413], [36, 414], [60, 415], [67, 417.5], [69, 421], [66, 424.5], [60, 426]];
const LINES: { name: string; pts: XZ[] }[] = [
  { name: 'up the slope', pts: [...IN, [70, 296], [76, 308], [78, 320], [78, 332], [78, 344], [78, 356], [78, 368], [84, 380], [98, 390], [108, 398], [110, 404], ...OUT] },
  // (past the rock at (94, 361) on its east side: a point inside it cannot be reached, and one walk in a hundred hopped before it for good)
  { name: 'up the middle', pts: [...IN, [74, 294], [88, 302], [94, 320], [94, 340], [96.8, 361], [94, 380], [102, 396], ...OUT] },
  { name: 'close to the water', pts: [...IN, [70, 294], [76, 306], [78, 322], [77, 338], [76, 352], [79, 366], [84, 378], [87.5, 388], [94, 389.5], [97, 396], [100, 401], ...OUT] },
  { name: 'the trail', pts: [...IN, ...farBankTrail()[0].filter((_, i) => i % 3 === 0), ...OUT.slice(2)] },
];

function run(L: Level, route: readonly XZ[], seed: number): { secs: number; lost: number; died: boolean; noticed: number; most: number; arrived: boolean; longest: number; asides: number } {
  const rng = new Rng(seed * 9973 + 7);
  // (each run its own course: every point up to 0.8 m off)
  const pts = route.map(([x, z]): XZ => [x + rng.range(-0.8, 0.8), z + rng.range(-0.8, 0.8)]);
  const lv: Level = { ...L, spawns: { ...L.spawns, enemies: L.spawns.enemies.filter((e) => e.leg === 3).map((e) => ({ ...e })) } };
  const sim = new Sim(lv);
  lv.spawns.player = { x: pts[0][0], y: sim.physics.groundHeight(pts[0][0], pts[0][1]).y, z: pts[0][1] };
  lv.spawns.playerYaw = Math.atan2(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
  const p = components.createPlayer(sim, lv);
  components.spawnEnemies(sim, lv);
  // (the hearts he has by this stretch)
  const { health } = p as unknown as { health: { max: number; hp: number } };
  health.max = health.hp = HEARTS;
  const level = new Map<number, string>();
  const noticed = new Set<number>();
  let lost = 0;
  let died = false;
  sim.events.on('awareness', (e) => { level.set(e.enemyId, e.level); if (e.level === 'alert') noticed.add(e.enemyId); });
  sim.events.on('playerDamaged', (e) => { lost += e.amount; });
  sim.events.on('playerDied', () => { died = true; });
  const foes = sim.actors.filter((a) => a !== (p as unknown as Actor));
  let i = 1;
  // (what holds him up, and for how long he pushed against it: STUCK)
  const way: { x: number; z: number }[] = [];
  let [aside, side, press, longest, asides] = [0, 1, 0, 0, 0];
  let most = 0;
  let n = 0;
  for (; n < 60 * 90 && i < pts.length && !died; n++) {
    const dx = pts[i][0] - p.pos.x;
    const dz = pts[i][1] - p.pos.z;
    if (Math.hypot(dx, dz) < 1.8) { i++; way.length = 0; continue; }
    const inp = emptyInput();
    inp.cameraYaw = Math.atan2(dx, dz);
    inp.move = { x: 0, y: 1 };
    inp.down.forward = inp.down.sprint = true;
    inp.held.sprint = 1;
    // (no headway: a hop and a step to the side that is open; both open, in turn)
    way.push({ x: p.pos.x, z: p.pos.z });
    if (way.length > STUCK.secs * 60) way.shift();
    const gained = Math.hypot(pts[i][0] - way[0].x, pts[i][1] - way[0].z) - Math.hypot(dx, dz);
    if (aside <= 0 && way.length === STUCK.secs * 60 && gained < STUCK.metres) {
      const [fx, fz] = [Math.sin(inp.cameraYaw), Math.cos(inp.cameraYaw)];
      const open = (s: number) => { const [x, z] = [p.pos.x + fx * 0.5 - fz * s, p.pos.z + fz * 0.5 + fx * s]; return !sim.physics.querySolids({ min: { x: x - 0.4, y: p.pos.y + 0.4, z: z - 0.4 }, max: { x: x + 0.4, y: p.pos.y + 1.6, z: z + 0.4 } }).length; };
      const [l, r] = [open(-1), open(1)];
      side = l === r ? -side : r ? 1 : -1;
      aside = STUCK.aside * 60;
      asides++;
      way.length = 0;
      inp.pressed.jump = inp.down.jump = true;
    }
    if (aside-- > 0) inp.move = { x: 0.8 * side, y: 0.6 };
    const from = { x: p.pos.x, z: p.pos.z };
    sim.step(inp, FIXED_DT);
    // (the check on the walker himself, the Mechanics Lead: nearly standing still with something close before him)
    const [ax, az] = [p.pos.x + (dx / Math.hypot(dx, dz)) * 0.45, p.pos.z + (dz / Math.hypot(dx, dz)) * 0.45];
    const still = Math.hypot(p.pos.x - from.x, p.pos.z - from.z) / FIXED_DT < 1.5;
    press = still && sim.physics.querySolids({ min: { x: ax - 0.2, y: p.pos.y + 0.4, z: az - 0.2 }, max: { x: ax + 0.2, y: p.pos.y + 1.6, z: az + 0.2 } }).length ? press + FIXED_DT : 0;
    longest = Math.max(longest, press);
    most = Math.max(most, foes.filter((a) => a.alive() && level.get(a.id) === 'alert' && Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z) < 18).length);
  }
  return { secs: n * FIXED_DT, lost, died, noticed: noticed.size, most, arrived: i >= pts.length, longest, asides };
}
const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

it('no line across the far bank is better than the road in both time and hearts; none kills a runner, none puts more than five on him', () => {
  const L = buildJourney(1);
  const runs = longForm() ? 60 : 12;
  const row = (name: string, pts: readonly XZ[]) => {
    const rs = Array.from({ length: runs }, (_, k) => run(L, pts, k + 1));
    const r = { name, secs: med(rs.map((q) => q.secs)), lost: med(rs.map((q) => q.lost)), worst: Math.max(...rs.map((q) => q.lost)), deaths: rs.filter((q) => q.died).length, away: rs.filter((q) => !q.arrived && !q.died).length, most: Math.max(...rs.map((q) => q.most)), noticed: med(rs.map((q) => q.noticed)), press: Math.max(...rs.map((q) => q.longest)), asides: rs.reduce((m, q) => m + q.asides, 0) };
    console.log(`FAR BANK LINES ${name}: ${r.secs.toFixed(1)} s, ${r.lost} hearts lost (worst ${r.worst}), ${r.deaths} deaths and ${r.away} not there of ${runs}, noticed by ${r.noticed}, most on him ${r.most}; he stepped aside ${r.asides} times in all, pressed against something for ${r.press.toFixed(2)} s at most`);
    return r;
  };
  const road = row('the road', ROAD);
  expect(road.deaths + road.away, 'the road runner arrives').toBeLessThan(runs / 2);
  const bad: string[] = [];
  for (const l of LINES) {
    const r = row(l.name, l.pts);
    if (r.away) bad.push(`${l.name}: ${r.away} runs did not arrive`);
    if (r.deaths) bad.push(`${l.name}: ${r.deaths} deaths`);
    if (r.press > 1) bad.push(`${l.name}: the walker pressed against something for ${r.press.toFixed(2)} s: the count says nothing about the wood`);
    if (r.most > 5) bad.push(`${l.name}: ${r.most} on him at once`);
    if (r.secs < road.secs && r.lost < road.lost) bad.push(`${l.name}: ${r.secs.toFixed(1)} s and ${r.lost} hearts, the road ${road.secs.toFixed(1)} s and ${road.lost}`);
  }
  expect(bad).toEqual([]);
}, 1_800_000);
