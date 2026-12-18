// CUT 1A — spawn to the first fort: the opening stretch's acceptance rules (pure geometry; the real-player frames are
// in src/poc/world/spawnFrame.test.ts). The user: "No path through the bamboo · the forest … should fill the valley,
// which is tight · you start on the road with a closed gate behind you · the clearing is the only clearing in the bamboo
// along the path · … · random structures … incomplete … Houses/walls should only exist if they are complete."
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { buildAscent, GLADE, REVEAL_CLEARING, SPAWN_GROVE } from './build';
import { ascentOf } from './memo';
import { AIR_REACH_MAX, reachClosure } from './closure';
import { SPAWN_GATE } from './layout';
import { structureProblems } from './validate';

/** Distance (m) from (x, z) to the nearest flowing river's bank (negative in the water). */
function bankDist(level: ReturnType<typeof buildAscent>, x: number, z: number): number {
  let best = Infinity;
  for (const r of level.rivers) {
    if (!(r.flow > 0)) continue;
    for (let i = 1; i < r.points.length; i++) {
      const a = r.points[i - 1];
      const c = r.points[i];
      const ex = c.x - a.x;
      const ez = c.y - a.y;
      const L2 = ex * ex + ez * ez || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.y) * ez) / L2));
      const half = (r.widths[i - 1] + (r.widths[i] - r.widths[i - 1]) * t) / 2;
      best = Math.min(best, Math.hypot(x - (a.x + ex * t), z - (a.y + ez * t)) - half);
    }
  }
  return best;
}
/** West of the flowing river where it crosses z (the far bank from the road). */
function farBank(level: ReturnType<typeof buildAscent>, x: number, z: number): boolean {
  let best: number | null = null;
  for (const r of level.rivers) {
    if (!(r.flow > 0)) continue;
    for (let i = 1; i < r.points.length; i++) {
      const a = r.points[i - 1];
      const c = r.points[i];
      if ((a.y - z) * (c.y - z) > 0 || a.y === c.y) continue;
      const rx = a.x + ((c.x - a.x) * (z - a.y)) / (c.y - a.y);
      if (best === null || Math.abs(rx - x) < Math.abs(best - x)) best = rx;
    }
  }
  return best !== null && x < best;
}
/** The top of the valley sides' walkable toe over the road (m). */
const TOE_TOP = 5;
const roadOf = (level: ReturnType<typeof buildAscent>) => level.paths!.find((p) => p.id === 'grove')!;
/** Distance (x/z) from the road's centre line and the road's height there. */
function nearRoad(level: ReturnType<typeof buildAscent>, x: number, z: number): { d: number; y: number } {
  const r = roadOf(level);
  let best = { d: Infinity, y: 0 };
  for (let k = 1; k < r.points.length; k++) {
    const a = r.points[k - 1];
    const b = r.points[k];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
    if (d < best.d) best = { d, y: a.y + (b.y - a.y) * t };
  }
  return best;
}

describe('cut 1A: the opening stretch (spawn → the first fort)', () => {
  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}: every structure is complete and belongs to a declared site (0 site-less solids)`, { timeout: 30_000 }, () => {
      const level = ascentOf(seed);
      const r = structureProblems(level, new PhysicsWorld(level));
      console.log(`seed ${seed}: structures — ${r.siteless} site-less solids, ${r.problems.length} problems`);
      expect(r.siteless).toBe(0);
      expect(r.problems).toEqual([]);
    });
  }

  // (the terrain coder's 8de67aa shut the river's east bank south of the reveal: a closed gorge with hazard water)
  it('the valley is closed: from the spawn the reach closure reaches nothing behind the gate (the river runs in a closed gorge)', { timeout: 120_000 }, () => {
    const level = ascentOf(1);
    const sp = level.spawns.player;
    const dom = { x0: 0, z0: SPAWN_GATE.z0 - 4, x1: 110, z1: SPAWN_GROVE.zEnd };
    const cl = reachClosure(level, dom, [{ x: sp.x, z: sp.z, y: sp.y }]);
    expect(cl.reachedIn(dom).filter((n) => n.z < SPAWN_GATE.z0).length).toBe(0);
  });

  it('the valley floor: from the spawn the reach closure (MOTOR_REACH) reaches nothing above the walkable toe of the valley sides (nothing behind the gate); the bamboo covers ≥ 95 % of the floor beside the road and the glade', { timeout: 120_000 }, () => {
    const level = ascentOf(1);
    const sp = level.spawns.player;
    const dom = { x0: 0, z0: SPAWN_GATE.z0 - 4, x1: 110, z1: SPAWN_GROVE.zEnd };
    const cl = reachClosure(level, dom, [{ x: sp.x, z: sp.z, y: sp.y }]);
    const nodes = cl.reachedIn(dom);
    let behind = 0;
    let high = 0;
    let worst = { y: 0, x: 0, z: 0 };
    const behindAt: string[] = [];
    for (const n of nodes) {
      if (n.z < SPAWN_GATE.z0) {
        behind++;
        if (behindAt.length < 1) behindAt.push(`(${n.x.toFixed(1)}, ${n.y.toFixed(1)}, ${n.z.toFixed(1)}) ${n.solid?.tag ?? 'ground'} ← ${cl.chain(cl.nodes.indexOf(n)).filter((_, i, a) => i % Math.max(1, Math.floor(a.length / 12)) === 0 || i === a.length - 1).join(' → ')}`);
      }
      const r = nearRoad(level, n.x, n.z);
      const over = n.y - r.y;
      if (over > worst.y) worst = { y: over, x: n.x, z: n.z };
      // the valley sides are a walkable talus TOE (the terrain coder's band: 30–45°, 3–4 m; with the motor's footing the
      // real player stands up to ≈ 3.4 m over the road there — the review's gate stand points) under a hillside it slides
      // off: nothing reached may be above the toe band (5 m over the road)
      if (over > TOE_TOP && !(n.solid && n.solid.tag === 'trunk')) high++;
    }
    // the floor: every reached ground cell; the bamboo's thicket zones cover it outside the road (its half width + 2.5 m)
    // and the glade
    const thickets = level.zones.filter((z) => z.kind === 'thicket');
    const phys = new PhysicsWorld(level);
    let floor = 0;
    let covered = 0;
    const miss = new Map<string, number>();
    for (const n of nodes) {
      // (cells behind the gate or out on the river bank west of the valley fail the test above)
      if (n.solid || n.z < SPAWN_GATE.z0 || n.x < 24) continue;
      const r = nearRoad(level, n.x, n.z);
      // (not floor for the bamboo: the road and its verge, the glade and its rim (tents, the sakura), the reveal's last
      // metres, and the overlook round the spawn — canes there would stand in the opening frame)
      if (r.d < roadOf(level).width / 2 + 2.5 || Math.hypot(n.x - GLADE.x, n.z - GLADE.z) < GLADE.r + 4 || n.z > SPAWN_GROVE.zEnd - 4 || Math.hypot(n.x - sp.x, n.z - sp.z) < 12) continue;
      // (the river runs inside the valley now: its water and the metre of bank beside it are not floor — a thicket is
      // never over water)
      if ([[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => phys.waterAt(n.x + dx, n.z + dz))) continue;
      // (the reveal's river-bank clearing is open by design — the last 20 m, within 6 m of the bank — and so is the far
      // bank before the reveal, the open valley widening into A1)
      if (n.z >= REVEAL_CLEARING.z0 && bankDist(level, n.x, n.z) < REVEAL_CLEARING.bank) continue;
      if (n.z >= REVEAL_CLEARING.z0 - 10 && farBank(level, n.x, n.z)) continue;
      // (the toe is not floor: the floor is the valley bottom, ≤ 30° and within 1.5 m of the road's height)
      if (phys.terrain.slopeDeg(n.x, n.z) > 30 || n.y - r.y > 1.5) continue;
      floor++;
      if (thickets.some((t) => n.x >= t.box.min.x && n.x <= t.box.max.x && n.z >= t.box.min.z && n.z <= t.box.max.z)) covered++;
      else miss.set(`${Math.floor(n.x / 10) * 10},${Math.floor(n.z / 10) * 10}`, (miss.get(`${Math.floor(n.x / 10) * 10},${Math.floor(n.z / 10) * 10}`) ?? 0) + 1);
    }
    if (covered / floor < 0.95) console.log(`uncovered floor (10 m bins): ${[...miss].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${k}:${v}`).join(' ')}`);
    console.log(`opening: ${nodes.length} reached cells from the spawn; behind the gate ${behind}; above the toe band (road + ${TOE_TOP} m) ${high} (highest ${worst.y.toFixed(1)} m at (${worst.x.toFixed(1)}, ${worst.z.toFixed(1)})); floor beside the road ${floor} cells, thicket-covered ${((covered / floor) * 100).toFixed(1)} %`);
    if (behind) console.log(`behind the gate: ${behindAt.join(' | ')}`);
    expect(behind).toBe(0);
    expect(high).toBe(0);
    expect(covered / floor).toBeGreaterThanOrEqual(0.95);
  });

  it('the reveal opens onto the river: no cane within 6 m of the bank in the last 20 m before the reveal; reeds and grass there', { timeout: 30_000 }, () => {
    const level = ascentOf(1);
    const canes = level.decor.filter((d) => d.kind === 'bamboo' && d.pos.z >= REVEAL_CLEARING.z0 && d.pos.z <= SPAWN_GROVE.zEnd + 2 && bankDist(level, d.pos.x, d.pos.z) < REVEAL_CLEARING.bank - 0.05);
    expect(canes.map((c) => `(${c.pos.x.toFixed(1)}, ${c.pos.z.toFixed(1)})`)).toEqual([]);
    const reeds = level.decor.filter((d) => d.kind === 'grass' && d.tag === 'reed' && d.pos.z >= REVEAL_CLEARING.z0 && d.pos.z <= SPAWN_GROVE.zEnd + 2);
    const rocks = level.decor.filter((d) => d.kind === 'rock' && d.tag === 'bank');
    console.log(`reveal bank: ${reeds.length} reeds, ${rocks.length} rocks`);
    expect(reeds.length).toBeGreaterThan(8);
  });

  it('the glade is the only clearing on the road: no open stretch longer than 6 m beside the road outside it (canes within 6 m of the road every 6 m)', { timeout: 30_000 }, () => {
    const level = ascentOf(1);
    const canes = level.decor.filter((d) => d.kind === 'bamboo');
    const r = roadOf(level);
    let gap = 0;
    let worst = 0;
    let worstAt = '';
    for (let k = 1; k < r.points.length; k++) {
      const a = r.points[k - 1];
      const b = r.points[k];
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      for (let t = 0; t < L; t += 1) {
        const x = a.x + ((b.x - a.x) * t) / L;
        const z = a.z + ((b.z - a.z) * t) / L;
        if (z < SPAWN_GATE.z1 + 3 || z > SPAWN_GROVE.zEnd - 3 || Math.hypot(x - GLADE.x, z - GLADE.z) < GLADE.r + 4) {
          gap = 0;
          continue;
        }
        const near = canes.some((c) => Math.hypot(c.pos.x - x, c.pos.z - z) < 6);
        gap = near ? 0 : gap + 1;
        if (gap > worst) worstAt = `(${x.toFixed(1)}, ${z.toFixed(1)})`;
        worst = Math.max(worst, gap);
      }
    }
    console.log(`opening: longest bamboo-free stretch beside the road outside the glade ${worst} m (ending at ${worstAt})`);
    expect(worst).toBeLessThanOrEqual(6);
  });
});

describe('cut 1A-2b: the gate holds by the reach rule (the review\'s stand points)', () => {
  // the real motor stood at these points on the west toe by the gate (the review of 328434d): the closure must reach
  // them, and the gatehouse / wing tops must stay ≥ 8.2 m over everything reachable within AIR_REACH_MAX + 2 m of them
  // (the motor's measured air reach), and the closure reaches no top of the gate
  // (x, z of the review's stand points; the heights the motor reached there on the relief of the review — the terrain
  // has since lowered that toe, so the motor's stand is measured again on the current relief: spawned above the point it
  // settles on the ground there)
  const STANDS: Record<number, [number, number, number][]> = { 1: [[42.6, 12.7, -414.5]], 2: [[44.6, 12.9, -419.9]], 3: [[46.8, 13.4, -423.6]] };
  const motorStand = (level: ReturnType<typeof buildAscent>, x: number, z: number): number => {
    const lv = structuredClone(level);
    lv.spawns.enemies = [];
    const sim = new Sim(lv);
    const p = createPlayer({ spawn: { x, y: sim.physics.terrainHeight(x, z) + 1.2, z }, yaw: 0 });
    sim.add(p);
    for (let i = 0; i < 90; i++) sim.step(inp({}), FIXED_DT);
    return p.motor.grounded && Math.hypot(p.pos.x - x, p.pos.z - z) < 0.6 ? p.pos.y : -Infinity;
  };
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: the closure reaches the motor's stand points, and the gate's tops keep the 8.2 m margin`, { timeout: 120_000 }, () => {
      const level = buildAscent(seed);
      const sp = level.spawns.player;
      const cl = reachClosure(level, { x0: 20, z0: -460, x1: 110, z1: -380 }, [{ x: sp.x, z: sp.z, y: sp.y }]);
      const reached = cl.nodes.filter((_, i) => cl.reached[i]);
      const phys = new PhysicsWorld(level);
      // the calibration: at the review's stand points (where the motor still stands there) and at the closure's ten highest
      // reached ground cells by the gate, the motor — set down there — settles no higher than the closure says (its
      // footing model never under-reports a stand)
      const probes: [number, number][] = STANDS[seed].map(([x, , z]) => [x, z]);
      const toe = reached.filter((n) => !n.solid && n.z > -433 && n.z < -400).sort((p, q) => q.y - p.y).slice(0, 10);
      for (const n of toe) probes.push([n.x, n.z]);
      let measured = 0;
      for (const [x, z] of probes) {
        const near = reached.filter((n) => Math.hypot(n.x - x, n.z - z) < 1.5);
        if (!near.length) continue;
        const best = Math.max(...near.map((n) => n.y));
        const m = motorStand(level, x, z);
        if (!Number.isFinite(m)) continue; // (the motor slides off there: no stand to calibrate)
        measured++;
        if (m > best - 0.15) console.log(`gate (seed ${seed}): at (${x.toFixed(1)}, ${z.toFixed(1)}) the motor stands at ${m.toFixed(2)}, the closure ${best.toFixed(2)}, terrain ${phys.terrainHeight(x, z).toFixed(2)}`);
        expect(best, `(${x.toFixed(1)}, ${z.toFixed(1)})`).toBeGreaterThanOrEqual(m - 0.15);
      }
      console.log(`gate (seed ${seed}): the closure's height checked against the motor's stand at ${measured} of ${probes.length} points (the review's points: ${STANDS[seed].map(([x, y, z]) => `(${x}, ${z}) ${Number.isFinite(motorStand(level, x, z)) ? 'standable' : `no longer standable (was ${y})`}`).join(', ')})`);
      expect(measured).toBeGreaterThanOrEqual(3);
      // (the open tops: posts, roofs, wing palisades — the doors, the grate and the gatehouse's body lie under the roofs)
      const tops = level.solids.filter((s) => s.group === 1300 && s.box.min.z < -433 && s.box.max.z > -435 && !['gate-door', 'grate', 'gatehouse'].includes(s.tag ?? ''));
      const topY = Math.min(...tops.map((s) => s.box.max.y));
      const R = AIR_REACH_MAX + 2;
      const within = reached.filter((n) => n.z > -433 && !(n.solid && n.solid.group === 1300) && tops.some((s) => Math.hypot(Math.max(s.box.min.x - n.x, 0, n.x - s.box.max.x), Math.max(s.box.min.z - n.z, 0, n.z - s.box.max.z)) <= R));
      const hi = Math.max(...within.map((n) => n.y));
      const onGate = reached.filter((n) => n.solid && n.solid.group === 1300);
      console.log(`gate (seed ${seed}): tops ${topY.toFixed(2)}, the highest reachable within ${R.toFixed(1)} m ${hi.toFixed(2)} → margin ${(topY - hi).toFixed(2)} m; gate tops reached ${onGate.length}`);
      expect(onGate.map((n) => `${n.solid!.tag} (${n.x.toFixed(1)}, ${n.y.toFixed(1)}, ${n.z.toFixed(1)})`)).toEqual([]);
      expect(topY - hi).toBeGreaterThanOrEqual(8.2);
    });
});
