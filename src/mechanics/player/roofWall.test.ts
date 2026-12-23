// IS A SHEDDING ROOF BESIDE A PLAIN WALL A NEW START UP THAT WALL? (World Construction, 2026-12-23, for the temple court: the covered way's roof
// beside the south wall, the barracks' roof edge before the inner wall.) ceiling.test.ts's floor and plain wall (z 0), and against its half
// x >= 0 a block 3 m deep whose top sheds him (slideTop), ROOF m high. Beside a plain wall alone he gets 6.33 m above the floor. TOUCHED: his
// highest feet after his feet were on the roof. Clearly more than 6.33 there = the roof gave him height.
//   ROOFWALL=1  ROOF=6 (m)  HARD=1 (the control: the same block as plain stone, a footing)  KIT=all | nophase | base  SECS=40  SEED=101
import { expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, dist3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { createCombatKit } from '../combat';
import { climbRun, mutate, plan, type Plan } from './forestMoves';
import { createPlayer } from './index';
import { flatLevel } from './kickkit';
import { inp } from './testkit';
import { at, env, stands } from './valleyKit';

const SECS = Number(env.SECS ?? 40);
const ROOF = Number(env.ROOF ?? 6);
const HARD = env.HARD === '1';
const DEEP = 3;
const WORLD = `roof ${ROOF} m${HARD ? ', PLAIN' : ''}`;
const KIT = env.KIT ?? 'all';

it.skipIf(env.ROOFWALL !== '1')(`a roof beside a wall: ${WORLD}, ${KIT}`, () => {
  const walls: Solid[] = [];
  walls.push({ id: 9001, box: box3(-40, -1, 0, 40, 30, 1), material: 'stone' });
  walls.push({ id: 9002, box: box3(0, -1, -DEEP, 30, ROOF, 0), material: 'stone', ...(HARD ? {} : { slideTop: true }) });
  const L = makeTestLevel();
  flatLevel(walls)(L);
  L.terrain = terrainFromFn(-80, -80, 2, 81, 81, () => 0);
  L.bounds = box3(-78, -30, -78, 78, 80, 78);
  L.spawns.player = { x: 0, y: 0, z: -8 };
  const kit = createCombatKit();
  if (KIT !== 'base') {
    kit.combat.ab.grant('berserk');
    kit.combat.ab.grant('fire');
  }
  if (KIT === 'all') kit.combat.ab.grant('phase');
  const PHASE = KIT === 'all';
  const sim = new Sim(L);
  const p = createPlayer({ spawn: { x: 0, y: 0, z: -8 }, yaw: 0, combat: kit.combat });
  sim.add(p);
  let steps = 0, far = 0;
  const plain = sim.step.bind(sim);
  sim.step = (input, dt) => {
    const a = { ...p.pos };
    const out = plain(input, dt);
    if (p.body.snapResult === 'applied') steps++;
    else far = Math.max(far, dist3(a, p.pos));
    return out;
  };
  let sd = Number(env.SEED ?? 101);
  const rnd = (): number => (sd = (sd * 48271) % 2147483647) / 2147483647;
  interface Gene { x: number; z: number; yaw: number; plans: Plan[] }
  interface Best { y: number; at: string; steps: number; gene: Gene }
  const M = 9;
  const N = 2 * M; // (the second half: only after his feet were on the roof)
  let touches = 0;
  const best: (Best | null)[] = Array.from({ length: N }, () => null);
  const seen = new Array<number>(N).fill(0);
  let tries = 0, thrown = 0, withStep = 0, late = 0, top = -Infinity;
  const t0 = Date.now();
  while (Date.now() - t0 < SECS * 1000) {
    const kept = best.filter((b): b is Best => !!b);
    const old = tries % 3 && kept.length ? kept[Math.floor(rnd() * kept.length)].gene : null;
    const gene: Gene = old
      ? { ...old, yaw: old.yaw + (rnd() - 0.5) * 0.3, plans: old.plans.map((g) => mutate(g, rnd, PHASE)) }
      : { x: rnd() * 14 - 8, z: -0.4 - rnd() * 10, yaw: (rnd() - 0.5) * 2 * Math.PI, plans: [plan(rnd, tries, PHASE)] };
    if (gene.x > -0.4 && gene.z > -DEEP - 0.4) gene.x = -0.4 - rnd() * 6;
    p.respawn({ x: gene.x, y: 0.02, z: gene.z }, sim.context(inp({}), FIXED_DT));
    (p.body as unknown as { yaw: number }).yaw = gene.yaw;
    kit.combat.ab.refill();
    for (let k = 0; k < 6; k++) sim.step(inp({ yaw: gene.yaw }), FIXED_DT);
    tries++;
    if (!stands(p) || Math.abs(p.pos.y) > 0.05) continue;
    steps = 0;
    far = 0;
    const mine = new Map<number, { y: number; at: string; steps: number }>();
    let touched = false;
    climbRun(sim, p, () => gene.yaw, () => gene.plans[0], new Map(), () => {
      if (p.pos.x > -0.35 && p.pos.z > -DEEP - 0.35 && Math.abs(p.pos.y - ROOF) < 0.03) touched = true;
      const b = Math.min(M - 1, Math.floor(Math.max(0, -p.pos.z))) + (touched ? M : 0);
      if (p.pos.z < 0) {
        const had = mine.get(b);
        if (!had || p.pos.y > had.y) mine.set(b, { y: p.pos.y, at: `${at(p.pos)} ${p.motor.mode}`, steps });
      }
      return false;
    }, 1);
    if (far > 2.5) {
      thrown++;
      continue;
    }
    if (steps) withStep++;
    if (touched) touches++;
    for (const [b, v] of mine) {
      seen[b]++;
      const had = best[b];
      if (had && v.y <= had.y) continue;
      best[b] = { ...v, gene };
      if (v.y > top + 0.005) {
        top = v.y;
        late = tries;
      }
    }
  }
  console.log(`CEILING ${WORLD}, ${KIT}, seed ${env.SEED ?? 101}: ${tries} tries (${withStep} with a real Phase step, ${thrown} thrown away); on the roof in ${touches}; his feet at most ${top.toFixed(2)} m above the floor, last raised at try ${late}`);
  const peak = (from: number): string => {
    const v = best.slice(from, from + M).filter((q): q is Best => !!q).sort((q, r) => r.y - q.y)[0];
    return v ? `${v.y.toFixed(2)} above the floor, ${(v.y - ROOF).toFixed(2)} above the roof, at ${v.at}, Phase steps ${v.steps}` : 'never';
  };
  console.log(`CEILING ${WORLD}, ${KIT}: WITHOUT the roof ${peak(0)}`);
  console.log(`CEILING ${WORLD}, ${KIT}: TOUCHED the roof before: ${peak(M)}`);
  for (let b = 0; b < N; b++) {
    const v = best[b];
    console.log(`CEILING ${WORLD}, ${KIT}: ${b >= M ? 'after the roof, ' : ''}${b % M}..${(b % M) + 1} m before the wall: ${v ? `${v.y.toFixed(2)} at ${v.at}, Phase steps ${v.steps}` : 'never there'}, ${seen[b]} tries`);
  }
  const first = best.slice(M).filter((b): b is Best => !!b).sort((a, b) => b.y - a.y)[0];
  if (first) console.log(`CEILING KEYS ${WORLD}, ${KIT}: from (${first.gene.x.toFixed(3)}, 0, ${first.gene.z.toFixed(3)}) yaw ${first.gene.yaw.toFixed(4)} ${JSON.stringify(first.gene.plans)}`);
  expect(tries).toBeGreaterThan(100);
  expect(touches, 'flights that touched the roof').toBeGreaterThan(50);
}, 900_000);
