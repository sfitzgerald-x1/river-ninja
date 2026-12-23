// MEASURE ONLY: a real player who comes out of the far bank's wood slantwise: how long do the footbridge's rails hold him?
import { expect, it } from 'vitest';
import { FIXED_DT, type Action } from '../../core/contract';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { buildJourney } from '../ascent/journey';
import { GATES_FORK } from './gatesFork';
it('measure: slantwise at the footbridge', () => {
  const B = GATES_FORK.bridge;
  for (const seed of [1, 2, 3]) {
    const L = buildJourney(seed);
    for (const mode of ['only sprints', 'jumps when held', 'jumps before the rail'] as const) {
      const rows: { from: string; to: string; held: number; at: string; over: boolean; fell: boolean }[] = [];
      for (const x of [91.5, 93, 95, 98]) for (const z of [408, 411, 414, 416.5, 419, 422]) for (const [tx, tz] of [[60, 426], [66, 421], [70, 412], [64, 406]] as const) {
        const sim = new Sim(L);
        const y = sim.physics.groundHeight(x, z).y;
        if (sim.physics.querySolids({ min: { x: x - 0.5, y: y + 0.2, z: z - 0.5 }, max: { x: x + 0.5, y: y + 1.8, z: z + 0.5 } }).length) continue;
        const p = createPlayer({ spawn: { x, y, z }, yaw: Math.atan2(tx - x, tz - z), autoRespawn: false });
        sim.add(p);
        let [now, held, at, over, fell, slow] = [0, 0, '', false, false, 0];
        for (let t = 0; t < 60 * 8; t++) {
          const was = { x: p.pos.x, z: p.pos.z };
          const rail = p.motor.grounded && p.pos.x > B.x0 && p.pos.x < B.x1 && Math.abs(p.pos.z - B.z) > 0.5 && Math.abs(p.pos.z - B.z) < 1.4;
          const press = mode === 'jumps when held' ? slow > 9 && p.motor.grounded : mode === 'jumps before the rail' && rail;
          const down: Action[] = ['forward', 'sprint', ...(press || p.vel.y > 0 ? (['jump'] as Action[]) : [])];
          sim.step(inp({ yaw: Math.atan2(tx - p.pos.x, tz - p.pos.z), down, pressed: press ? ['jump'] : [] }), FIXED_DT);
          const v = Math.hypot(p.pos.x - was.x, p.pos.z - was.z) / FIXED_DT;
          const near = p.pos.x > B.x0 - 1 && p.pos.x < B.x1 + 1 && Math.abs(p.pos.z - B.z) < 3;
          slow = t > 20 && near && v < 3 ? slow + 1 : 0;
          now = slow * FIXED_DT;
          if (now > held) { held = now; at = `(${p.pos.x.toFixed(1)}, ${p.pos.z.toFixed(1)}, ${p.pos.y.toFixed(1)})`; }
          if (p.pos.x > B.x0 && p.pos.x < B.x1 && p.pos.y < 50.3) fell = true;
          if (p.pos.x < B.x0 - 0.5) { over = true; break; }
        }
        rows.push({ from: `(${x}, ${z})`, to: `(${tx}, ${tz})`, held, at, over, fell });
      }
      const n = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).length;
      console.log(`RAIL seed ${seed} ${mode}: ${rows.length} tries, across ${n((r) => r.over)}, by the river ${n((r) => r.fell)}; held over 0.3 s ${n((r) => r.held > 0.3)}, over 1 s ${n((r) => r.held > 1)}, over 3 s ${n((r) => r.held > 3)}`);
      for (const r of [...rows].sort((a, b) => b.held - a.held).slice(0, 8)) console.log(`RAIL seed ${seed} ${mode} worst: ${r.from} to ${r.to} held ${r.held.toFixed(2)} s at ${r.at}, ${r.over ? 'across' : 'NOT across in 8 s'}`);
    }
  }
  expect(true).toBe(true);
}, 1_800_000);
