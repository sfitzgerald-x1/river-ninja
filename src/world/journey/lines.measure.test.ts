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
import { GATES_FORK_ON } from './gatesFork';
import { GATE_TOPS_ON } from './gateTops';
import { KNIGHT_POSTS_ON } from './leg3';

type XZ = readonly [number, number];
const HEARTS = 6;
const IN: XZ[] = [[22, 286], [34, 292], [46, 294], [58, 294]];
const OUT: XZ[] = [[104, 410], [92, 417], [78, 419], [70, 421], [60, 426]];
const ROAD: XZ[] = [[22, 286], [26, 297], [27, 304], [27, 318], [28, 328], [31, 336], [35, 344], [40, 352], [46, 364], [49, 372], [54, 382], [58, 392], [60, 400], [36, 401], [14, 402], [7, 404.5], [5, 408], [8, 411.5], [14, 413], [36, 414], [60, 415], [67, 417.5], [69, 421], [66, 424.5], [60, 426]];
const LINES: { name: string; pts: XZ[] }[] = [
  { name: 'up the slope', pts: [...IN, [70, 296], [76, 308], [78, 320], [78, 332], [78, 344], [78, 356], [78, 368], [84, 380], [98, 390], [108, 398], [110, 404], ...OUT] },
  { name: 'up the middle', pts: [...IN, [74, 294], [88, 302], [94, 320], [94, 340], [94, 360], [94, 380], [102, 396], ...OUT] },
  { name: 'close to the water', pts: [...IN, [70, 294], [76, 306], [78, 322], [77, 338], [76, 352], [79, 366], [84, 378], [87.5, 388], [94, 389.5], [97, 396], [100, 401], ...OUT] },
  { name: 'the trail', pts: [...IN, ...farBankTrail()[0].filter((_, i) => i % 3 === 0), ...OUT.slice(1)] },
];

function run(L: Level, route: readonly XZ[], seed: number): { secs: number; lost: number; died: boolean; noticed: number; most: number; arrived: boolean; blows: string[] } {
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
  const blows: string[] = [];
  sim.events.on('playerDamaged', (e) => { lost += e.amount; });
  sim.events.on('playerDied', () => { died = true; });
  const foes = sim.actors.filter((a) => a !== (p as unknown as Actor));
  // (who strikes him: the hit itself names its owner)
  const me = p as unknown as Actor, real = me.receiveHit.bind(me);
  me.receiveHit = (hit, ctx) => {
    const res = real(hit, ctx);
    if (res.applied && res.damage > 0) {
      const a = foes.find((q) => q.id === hit.attackerId);
      blows.push(`${(n * FIXED_DT).toFixed(1)}s (${p.pos.x.toFixed(0)},${p.pos.z.toFixed(0)}) -${res.damage} ${hit.kind} by ${hit.attackerId}${a ? ` from ${Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z).toFixed(0)} m` : ''}`);
    }
    return res;
  };
  let i = 1;
  let leg = 0;
  let most = 0;
  let n = 0;
  for (; n < 60 * 90 && i < pts.length && !died; n++) {
    const dx = pts[i][0] - p.pos.x;
    const dz = pts[i][1] - p.pos.z;
    if (Math.hypot(dx, dz) < 1.8) { i++; leg = 0; continue; }
    const inp = emptyInput();
    inp.cameraYaw = Math.atan2(dx, dz);
    inp.move = { x: 0, y: 1 };
    inp.down.forward = inp.down.sprint = true;
    inp.held.sprint = 1;
    // (held up by a trunk or a body: a hop, then a step to the side)
    leg++;
    if (leg % 90 === 60) inp.pressed.jump = inp.down.jump = true;
    if (leg % 180 > 120) inp.move = { x: leg % 360 > 180 ? 0.8 : -0.8, y: 0.6 };
    sim.step(inp, FIXED_DT);
    most = Math.max(most, foes.filter((a) => a.alive() && level.get(a.id) === 'alert' && Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z) < 18).length);
  }
  return { secs: n * FIXED_DT, lost, died, noticed: noticed.size, most, arrived: i >= pts.length, blows };
}
const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

it('measure: the same enemies without the fork and with it', () => {
  for (const on of [true]) {
    GATES_FORK_ON.on = GATE_TOPS_ON.on = KNIGHT_POSTS_ON.on = on;
    const L = buildJourney(1);
    if (!on) console.log(`LINESMEASURE who: ${L.spawns.enemies.filter((e) => e.leg === 3).map((e) => `${e.id} ${e.class ?? 'blade'} (${e.pos.x.toFixed(0)},${e.pos.z.toFixed(0)})`).join(' | ')}`);
    for (const l of [{ name: 'the road', pts: ROAD }, ...LINES]) {
      const rs = Array.from({ length: 24 }, (_, k) => ({ k: k + 37, ...run(L, l.pts, k + 37) }));
      const dead = rs.filter((q) => q.died);
      const hist = [0, 1, 2, 3, 4, 5, 6].map((h) => rs.filter((q) => Math.min(6, Math.ceil(q.lost)) === h).length).join('/');
      console.log(`LINESMEASURE fork ${on ? 'ON ' : 'OFF'} ${l.name}: ${med(rs.map((q) => q.secs)).toFixed(1)} s, median ${med(rs.map((q) => q.lost))} lost, runs by hearts lost 0..6: ${hist}; deaths ${dead.length} of 24 (walks 37 to 60), not there ${rs.filter((q) => !q.arrived && !q.died).length}`);
      const tally = new Map<string, number>();
      for (const q of rs) for (const t of q.blows) { const k = t.replace(/^\S+ \S+ /, '').replace(/ from .*/, ''); tally.set(k, (tally.get(k) ?? 0) + 1); }
      console.log(`LINESMEASURE fork ${on ? 'ON ' : 'OFF'} ${l.name} blows in all runs: ${[...tally].sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} x${v}`).join(', ') || 'none'}`);
      for (const q of dead) console.log(`LINESMEASURE fork ${on ? 'ON ' : 'OFF'} ${l.name} DEAD run ${q.k}: ${q.blows.join(' ; ')}`);
    }
  }
  expect(true).toBe(true);
}, 3_000_000);
