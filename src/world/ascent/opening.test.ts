// CUT 1A — spawn to the first fort: the opening stretch's acceptance rules (pure geometry; the real-player frames are
// in src/poc/world/spawnFrame.test.ts). The user: "No path through the bamboo · the forest … should fill the valley,
// which is tight · you start on the road with a closed gate behind you · the clearing is the only clearing in the bamboo
// along the path · … · random structures … incomplete … Houses/walls should only exist if they are complete."
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { buildAscent, GLADE, SPAWN_GROVE } from './build';
import { ascentOf } from './memo';
import { reachClosure } from './closure';
import { SPAWN_GATE } from './layout';
import { structureProblems } from './validate';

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

  it('the valley floor: from the spawn the reach closure (MOTOR_REACH) reaches nothing up on the valley walls; the bamboo covers ≥ 95 % of the floor beside the road and the glade', { timeout: 120_000 }, () => {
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
      // (the great sakura's trunk top and branch are the glade's perch, 4.6 m)
      if (over > 3 && !(n.solid && n.solid.tag === 'trunk')) high++;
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
      floor++;
      if (thickets.some((t) => n.x >= t.box.min.x && n.x <= t.box.max.x && n.z >= t.box.min.z && n.z <= t.box.max.z)) covered++;
      else miss.set(`${Math.floor(n.x / 10) * 10},${Math.floor(n.z / 10) * 10}`, (miss.get(`${Math.floor(n.x / 10) * 10},${Math.floor(n.z / 10) * 10}`) ?? 0) + 1);
    }
    if (covered / floor < 0.95) console.log(`uncovered floor (10 m bins): ${[...miss].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${k}:${v}`).join(' ')}`);
    console.log(`opening: ${nodes.length} reached cells from the spawn; behind the gate ${behind}; above the road + 3 m ${high} (highest ${worst.y.toFixed(1)} m at (${worst.x.toFixed(1)}, ${worst.z.toFixed(1)})); floor beside the road ${floor} cells, thicket-covered ${((covered / floor) * 100).toFixed(1)} %`);
    if (behind) console.log(`behind the gate: ${behindAt.join(' | ')}`);
    expect(high).toBe(0);
    expect(covered / floor).toBeGreaterThanOrEqual(0.95);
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
  // them, and the gatehouse / wing tops must stay ≥ 8.2 m over everything reachable within 18 m of them
  const STANDS: Record<number, [number, number, number][]> = { 1: [[42.6, 12.7, -414.5]], 2: [[44.6, 12.9, -419.9]], 3: [[46.8, 13.4, -423.6]] };
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: the closure reaches the motor's stand points, and the gate's tops keep the 8.2 m margin`, { timeout: 120_000 }, () => {
      const level = buildAscent(seed);
      const sp = level.spawns.player;
      const cl = reachClosure(level, { x0: 20, z0: -460, x1: 110, z1: -380 }, [{ x: sp.x, z: sp.z, y: sp.y }]);
      const reached = cl.nodes.filter((_, i) => cl.reached[i]);
      const phys = new PhysicsWorld(level);
      for (const [x, y, z] of STANDS[seed]) {
        const g = phys.terrainHeight(x, z);
        const near = reached.filter((n) => Math.hypot(n.x - x, n.z - z) < 1.5);
        const best = Math.max(...near.map((n) => n.y));
        console.log(`gate (seed ${seed}): the stand point (${x}, ${z}) — the review's motor ${y}, terrain ${g.toFixed(2)}, the closure ${best.toFixed(2)}`);
        expect(best).toBeGreaterThanOrEqual(y - 0.15);
      }
      // (the open tops: posts, roofs, wing palisades — the doors, the grate and the gatehouse's body lie under the roofs)
      const tops = level.solids.filter((s) => s.group === 1300 && s.box.min.z < -433 && s.box.max.z > -435 && !['gate-door', 'grate', 'gatehouse'].includes(s.tag ?? ''));
      const topY = Math.min(...tops.map((s) => s.box.max.y));
      const within = reached.filter((n) => n.z > -433 && !(n.solid && n.solid.group === 1300) && tops.some((s) => Math.hypot(Math.max(s.box.min.x - n.x, 0, n.x - s.box.max.x), Math.max(s.box.min.z - n.z, 0, n.z - s.box.max.z)) <= 18));
      const hi = Math.max(...within.map((n) => n.y));
      console.log(`gate (seed ${seed}): tops ${topY.toFixed(2)}, the highest reachable within 18 m ${hi.toFixed(2)} → margin ${(topY - hi).toFixed(2)} m`);
      expect(topY - hi).toBeGreaterThanOrEqual(8.2);
    });
});
