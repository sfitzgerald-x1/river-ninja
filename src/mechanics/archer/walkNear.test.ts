// AN ARCHER'S WALK ASKS THE WORLD ONCE PER STRETCH (archer.ts `walkLen`, enemies/steer.ts `GroundNear`): looking for a better place he tries twelve ways in one step, a sample every 0.3 m and up to
// fifteen points a sample. They look at the solids near 3 m of the way, fetched together; nothing may be missed for it, nor may another solid be the one that carries him.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { Rng, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { GroundNear } from '../enemies/steer';
import { ArcherActor } from './archer';

const level = buildJourney(1), phys = new PhysicsWorld(level), rng = new Rng(31);
const grown = (b: Box3, m: number): Box3 => ({ min: { x: b.min.x - m, y: b.min.y, z: b.min.z - m }, max: { x: b.max.x + m, y: b.max.y, z: b.max.z + m } });
const KINDS: Record<string, (s: Solid) => boolean> = {
  'trunks and posts': (s) => s.shape === 'cylinder', stairs: (s) => /stair|step/.test(s.tag ?? ''), 'slopes and caps': (s) => !!s.slideTop, bridges: (s) => s.tag === 'bridge', anything: () => true,
};
const beside = (those: Solid[], far: number) => { const { min, max } = rng.pick(those).box; return { x: rng.range(min.x - far, max.x + far), z: rng.range(min.z - far, max.z + far), top: max.y }; };

describe('an archer looking for a better place', () => {
  const sim = new Sim(level), he = components.createPlayer(sim, level);
  components.spawnEnemies(sim, level);
  sim.player = he;
  const archer = sim.actors.find((a): a is ArcherActor => a instanceof ArcherActor && !level.spawns.enemies.find((e) => e.id === a.id)?.watch)!;

  for (const [kind, is] of Object.entries(KINDS)) {
    const those = level.solids.filter(is);
    it(`${kind}: along a stretch the height and the solid that carries it are the world's`, () => {
      const near = new GroundNear();
      let carried = 0;
      for (let i = 0; i < 400; i++) {
        const a = beside(those, 2), yaw = rng.range(-Math.PI, Math.PI), end = { x: a.x + Math.sin(yaw) * 3, z: a.z + Math.cos(yaw) * 3 };
        near.fetch(phys, a.x, a.z, end.x, end.z, 0.4);
        for (let k = 0; k < 12; k++) {
          const f = rng.next(), x = a.x + (end.x - a.x) * f + rng.range(-0.38, 0.38), z = a.z + (end.z - a.z) * f + rng.range(-0.38, 0.38), y = a.top + rng.pick([0, 0.001, 0.5, -0.4, 20]);
          const got = near.groundHeight(x, z, y), world = phys.groundHeight(x, z, y);
          if (world.solid) carried++;
          if (!Object.is(got.y, world.y) || got.solid !== world.solid) expect.fail(`(${x}, ${z}) from ${y}: ${got.y} on ${got.solid?.id}, the world ${world.y} on ${world.solid?.id}`);
        }
      }
      expect(carried, 'points on a solid').toBeGreaterThan(200);
    });
    it(`${kind}: a walk goes as far as with wider lists`, () => {
      const wide = Object.create(phys) as PhysicsWorld;
      wide.queryInto = (b, out) => phys.queryInto(grown(b, 5), out);
      wide.isFree = phys.isFree.bind(phys);
      wide.groundHeight = phys.groundHeight.bind(phys);
      let whole = 0, short = 0;
      for (let i = 0; i < 300; i++) {
        const a = beside(those, 5), yaw = rng.range(-Math.PI, Math.PI), dir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) }, max = rng.range(2, 15);
        const from = { x: a.x, y: phys.groundHeight(a.x, a.z, phys.terrainHeight(a.x, a.z) + rng.pick([0.1, 3, 12])).y, z: a.z }, len = archer.walkLen(phys, from, dir, max, undefined, [2.5, 5]);
        expect(len, `from (${from.x}, ${from.y}, ${from.z}) along ${yaw}, ${max} m`).toBe(archer.walkLen(wide, from, dir, max, undefined, [2.5, 5]));
        if (len >= max - 1e-9) whole++;
        else short++;
      }
      expect(Math.min(whole, short), 'walks to the end, and walks that stop').toBeGreaterThan(5);
    });
  }

  it('a walk of 15 m fetches five lists, and asks for no height by itself', () => {
    const counted = Object.create(phys) as PhysicsWorld, p = level.spawns.player, from = { ...p, y: phys.groundHeight(p.x, p.z, p.y + 1).y };
    let lists = 0, points = 0;
    counted.queryInto = (b, out) => (lists++, phys.queryInto(b, out));
    counted.groundHeight = (x, z, y, out) => (points++, phys.groundHeight(x, z, y, out));
    counted.isFree = phys.isFree.bind(phys);
    expect(archer.walkLen(counted, from, { x: 0, y: 0, z: 1 }, 15)).toBeGreaterThan(14);
    expect(points).toBe(0);
    expect(lists).toBeLessThanOrEqual(5);
  });
});
