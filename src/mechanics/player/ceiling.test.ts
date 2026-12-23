// HOW HIGH CAN HIS FEET GET ABOVE WHERE HE STOOD? (the Mechanics Lead, 2026-12-23: at the palace it is 6.3 m, in every metre of a long wall; is that
// his ceiling everywhere?) A flat floor at y 0 and nothing else but: WALL one wall 30 m high; CORNER two such walls at a right angle; OPEN no wall.
// Every metre of distance to the wall keeps its own best flight and builds on it. The floor is the only place to stand, so every height is one flight's.
//   KIT=all | nophase | base    WORLD=wall | corner | open    SECS=40    SEED=101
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
const WORLD = env.WORLD ?? 'wall';
const KIT = env.KIT ?? 'all';

it.skipIf(env.CEILING !== '1')(`his ceiling: ${WORLD}, ${KIT}`, () => {
  const walls: Solid[] = [];
  if (WORLD !== 'open') walls.push({ id: 9001, box: box3(-40, -1, 0, 40, 30, 1), material: 'stone' });
  if (WORLD === 'corner') walls.push({ id: 9002, box: box3(5, -1, -40, 6, 30, 0), material: 'stone' });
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
  const N = 9;
  const best: (Best | null)[] = Array.from({ length: N }, () => null);
  const seen = new Array<number>(N).fill(0);
  let tries = 0, thrown = 0, withStep = 0, late = 0, top = -Infinity;
  const t0 = Date.now();
  while (Date.now() - t0 < SECS * 1000) {
    const kept = best.filter((b): b is Best => !!b);
    const old = tries % 3 && kept.length ? kept[Math.floor(rnd() * kept.length)].gene : null;
    const gene: Gene = old
      ? { ...old, yaw: old.yaw + (rnd() - 0.5) * 0.3, plans: old.plans.map((g) => mutate(g, rnd, PHASE)) }
      : { x: (rnd() - 0.5) * 8, z: -0.4 - rnd() * 10, yaw: (rnd() - 0.5) * 2 * Math.PI, plans: [plan(rnd, tries, PHASE)] };
    p.respawn({ x: gene.x, y: 0.02, z: gene.z }, sim.context(inp({}), FIXED_DT));
    (p.body as unknown as { yaw: number }).yaw = gene.yaw;
    kit.combat.ab.refill();
    for (let k = 0; k < 6; k++) sim.step(inp({ yaw: gene.yaw }), FIXED_DT);
    tries++;
    if (!stands(p) || Math.abs(p.pos.y) > 0.05) continue;
    steps = 0;
    far = 0;
    const mine = new Map<number, { y: number; at: string; steps: number }>();
    climbRun(sim, p, () => gene.yaw, () => gene.plans[0], new Map(), () => {
      const b = Math.min(N - 1, Math.floor(Math.max(0, -p.pos.z)));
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
  console.log(`CEILING ${WORLD}, ${KIT}, seed ${env.SEED ?? 101}: ${tries} tries (${withStep} with a real Phase step, ${thrown} thrown away); his feet at most ${top.toFixed(2)} m above where he stood, last raised at try ${late}`);
  for (let b = 0; b < N; b++) {
    const v = best[b];
    console.log(`CEILING ${WORLD}, ${KIT}: ${b}..${b + 1} m before the wall: ${v ? `${v.y.toFixed(2)} at ${v.at}, Phase steps ${v.steps}` : 'never there'}, ${seen[b]} tries`);
  }
  const first = best.filter((b): b is Best => !!b).sort((a, b) => b.y - a.y)[0];
  if (first) console.log(`CEILING KEYS ${WORLD}, ${KIT}: from (${first.gene.x.toFixed(3)}, 0, ${first.gene.z.toFixed(3)}) yaw ${first.gene.yaw.toFixed(4)} ${JSON.stringify(first.gene.plans)}`);
  expect(tries).toBeGreaterThan(100);
}, 900_000);
