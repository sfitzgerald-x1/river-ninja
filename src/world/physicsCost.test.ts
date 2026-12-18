// Physics cost probe: a body sprinting through the densest stand of tree trunks, 10,000 moveAndCollide steps.
import { expect, it } from 'vitest';
import { BENCH } from './bench';
import { FIXED_DT } from '../core/contract';
import { PhysicsWorld, type Body } from '../core/physics';
import { buildRiverValley } from './riverValley';

it('physics cost: 10,000 moveAndCollide steps through the densest forest (ms per 1,000 steps)', () => {
  const level = buildRiverValley(1);
  const phys = new PhysicsWorld(level);
  const trunks = level.solids.filter((s) => s.tag === 'trunk');
  // densest 40 × 40 m window (8 m grid of window origins)
  let best = { x: 0, z: 0, n: -1 };
  for (let x = -290; x < 250; x += 8)
    for (let z = -290; z < 250; z += 8) {
      let n = 0;
      for (const t of trunks) if (t.box.min.x >= x && t.box.max.x <= x + 40 && t.box.min.z >= z && t.box.max.z <= z + 40) n++;
      if (n > best.n) best = { x, z, n };
    }
  const run = () => {
    let contacts = 0;
    let lane = 0;
    const body: Body = { pos: { x: best.x, y: 0, z: best.z + 2 }, vel: { x: 12.5, y: 0, z: 1.3 }, radius: 0.35, height: 1.7 };
    body.pos.y = phys.groundHeight(body.pos.x, body.pos.z).y;
    let grounded = true;
    const t0 = performance.now();
    for (let k = 0; k < 10000; k++) {
      body.vel.y = grounded ? 0 : body.vel.y - 32 * FIXED_DT;
      const c = phys.moveAndCollide(body, FIXED_DT, { wasGrounded: grounded, stepHeight: 0.4, snapDown: 0.3 });
      grounded = c.grounded;
      contacts += c.walls.length;
      // bounce inside the window, shifting lanes so the body sweeps the whole stand
      if (body.pos.x > best.x + 40 || body.pos.x < best.x || c.walls.length) body.vel.x = body.pos.x > best.x + 20 ? -12.5 : 12.5;
      if (body.pos.z > best.z + 38 || body.pos.z < best.z + 2) {
        lane++;
        body.vel.z = body.pos.z > best.z + 20 ? -1.3 - (lane % 3) * 0.4 : 1.3 + (lane % 3) * 0.4;
      }
    }
    return { ms: performance.now() - t0, contacts };
  };
  run(); // warm
  const runs = [run(), run(), run()].sort((a, b) => a.ms - b.ms);
  const r = runs[1];
  console.log(`physics cost: ${trunks.length} trunks, ${level.solids.length} solids; densest 40 × 40 m window at (${best.x}, ${best.z}) holds ${best.n} trunks; ${(r.ms / 10).toFixed(2)} ms per 1,000 steps median (best ${(runs[0].ms / 10).toFixed(2)}; ${r.contacts} wall contacts in 10,000 steps)`);
  // the best run (load only adds), generous ceiling
  if (BENCH) expect(runs[0].ms / 10).toBeLessThan(20); // wall clock: opt-in (RN_BENCH=1)
});
