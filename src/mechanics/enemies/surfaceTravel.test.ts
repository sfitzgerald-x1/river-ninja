// A WAY ASKS THE WORLD ONCE PER STRETCH (steer.ts `surfaceTravel`, core/physics.ts `groundHeightAmong`): the solids near 3 m of it are fetched together, and its samples
// look at those only. Nothing may be missed for it, least of all at the edge of a stretch: the same ways with a list fetched 5 m wider come out the same to the bit.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { Rng, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { TACTICS } from './tactics';
import { surfaceTravel } from './steer';

const level = buildJourney(1), phys = new PhysicsWorld(level), rng = new Rng(41);
/** The solids a way can go wrong on: bridges, stairs and decks he walks on, round trunks, thin rails; and anything at all. */
const KINDS: Record<string, (s: Solid) => boolean> = {
  bridge: (s) => s.tag === 'bridge', stair: (s) => /stair|step/.test(s.tag ?? ''), round: (s) => s.shape === 'cylinder', slope: (s) => !!s.slideTop,
  thin: (s) => Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) < 0.2, any: () => true,
};
/** A place beside, on or under one of them. */
const beside = (s: Solid, far: number) => ({ x: rng.range(s.box.min.x - far, s.box.max.x + far), z: rng.range(s.box.min.z - far, s.box.max.z + far) });
const grown = (b: Box3, m: number): Box3 => ({ min: { x: b.min.x - m, y: b.min.y, z: b.min.z - m }, max: { x: b.max.x + m, y: b.max.y, z: b.max.z + m } });

describe('the ground along a way, from the solids near a stretch of it', () => {
  for (const [kind, is] of Object.entries(KINDS)) {
    const those = level.solids.filter(is);
    it(`${kind}: every height is the one the world gives when it is asked for that point alone`, () => {
      expect(those.length, 'solids of this kind').toBeGreaterThan(3);
      const near: Solid[] = [];
      let onSolid = 0;
      for (let i = 0; i < 500; i++) {
        const s = rng.pick(those), at = beside(s, 1.5), box = { min: { x: at.x - 1.5, y: -1e6, z: at.z - 1.5 }, max: { x: at.x + 1.5, y: 1e6, z: at.z + 1.5 } }, n = phys.queryInto(box, near);
        for (let k = 0; k < 12; k++) {
          const x = rng.range(at.x - 1.4, at.x + 1.4), z = rng.range(at.z - 1.4, at.z + 1.4), top = s.box.max.y, fromY = rng.pick([top, top + 0.001, top - 0.001, top + 0.5, top - 0.4, top + 30]);
          const alone = phys.groundHeight(x, z, fromY);
          if (alone.solid) onSolid++;
          if (!Object.is(phys.groundHeightAmong(near, n, x, z, fromY), alone.y)) expect.fail(`at (${x}, ${z}) from ${fromY}: ${phys.groundHeightAmong(near, n, x, z, fromY)}, alone ${alone.y}`);
        }
      }
      expect(onSolid, 'points on a solid').toBeGreaterThan(300);
    });
    it(`${kind}: a way goes as far with the solids of its own stretches as with those 5 m round them`, () => {
      const wide = Object.create(phys) as PhysicsWorld;
      wide.queryInto = (b, out) => phys.queryInto(grown(b, 5), out);
      wide.groundHeight = phys.groundHeight.bind(phys); // (the way's own lists alone: these two take whatever their list holds)
      wide.isFree = phys.isFree.bind(phys);
      let short = 0, whole = 0;
      for (let i = 0; i < 400; i++) {
        const at = beside(rng.pick(those), 12), a = rng.range(-Math.PI, Math.PI), dir = { x: Math.sin(a), y: 0, z: Math.cos(a) }, want = rng.range(2, 40), steered = i % 3 !== 0;
        const from = { ...at, y: phys.groundHeight(at.x, at.z, phys.terrainHeight(at.x, at.z) + rng.pick([0.1, 4, 12])).y };
        const go = (w: PhysicsWorld) => surfaceTravel(w, from, dir, want, TACTICS.defensiveMaxDrop, !steered);
        const far = go(phys);
        if (!Object.is(far, go(wide))) expect.fail(`from (${from.x}, ${from.y}, ${from.z}) along ${a}: ${far} m, with a wider list ${go(wide)} m`);
        if (far < want - 0.3) short++;
        else whole++;
      }
      expect(Math.min(short, whole), 'ways that end early, and ways that do not').toBeGreaterThan(5);
    });
  }

  it('a way of 40 m asks for its solids 14 times, not at each of its 1000 points', () => {
    const counted = Object.create(phys) as PhysicsWorld;
    let lists = 0, points = 0;
    counted.queryInto = (b, out) => (lists++, phys.queryInto(b, out));
    counted.groundHeight = (x, z, y, out) => (points++, phys.groundHeight(x, z, y, out));
    counted.terrainHeight = phys.terrainHeight.bind(phys);
    const p = level.spawns.player, far = surfaceTravel(counted, { ...p, y: phys.groundHeight(p.x, p.z, p.y + 1).y }, { x: 0, y: 0, z: 1 }, 40, 100, false, false);
    expect(far).toBeGreaterThan(39);
    expect(lists).toBeLessThanOrEqual(14);
    expect(points, 'the start alone').toBeLessThanOrEqual(5);
  });
});
