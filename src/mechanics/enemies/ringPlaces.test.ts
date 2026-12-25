// THE RING ASKS THE WORLD ONCE (squad.ts `support`): with no room round him a squad tries some 1200 places in one step, and their ground is read from the solids near his
// height, fetched once for the whole ring. A place is refused if its ground is more than 1 m from that height, so a lower one may be read wrong, and no other may.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { Rng, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { Squad, type SquadMember } from './squad';
import { innerSupport } from './steer';
import { ringRadius, TACTICS } from './tactics';

const level = buildJourney(1), phys = new PhysicsWorld(level), rng = new Rng(17), reach = ringRadius() + TACTICS.outerRingStep;
const KINDS: Record<string, (s: Solid) => boolean> = {
  'a bridge': (s) => s.tag === 'bridge', 'stairs': (s) => /stair|step/.test(s.tag ?? ''), 'a round trunk or post': (s) => s.shape === 'cylinder', 'a slope': (s) => !!s.slideTop,
  'a thin rail': (s) => Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) < 0.2, 'anything': () => true,
};
type Inner = { center: Vec3; nearCount: number; support(p: PhysicsWorld, x: number, z: number): number };
const member = (id: number, pos: Vec3) => ({ id, pos, alive: () => true }) as unknown as SquadMember;
/** Where he stands: on top of one of them, a little over or under it, or on the ground beside it. */
function stand(those: Solid[]): Vec3 {
  const { min, max } = rng.pick(those).box, x = rng.range(min.x - 1, max.x + 1), z = rng.range(min.z - 1, max.z + 1);
  return { x, y: rng.pick([max.y, max.y - 0.999, max.y + 0.999, max.y + 1, max.y - 1, phys.terrainHeight(x, z)]), z };
}

describe('places on the ring round a player', () => {
  for (const [kind, is] of Object.entries(KINDS))
    it(`${kind}: the ground of every place that can count is the one the world gives`, () => {
      const those = level.solids.filter(is), sq = new Squad(1) as unknown as Inner;
      let counts = 0, onSolid = 0;
      for (let i = 0; i < 250; i++) {
        const c = (sq.center = stand(those));
        sq.nearCount = -1;
        for (let k = 0; k < 40; k++) {
          const far = k % 8 === 7, x = c.x + rng.range(-reach, reach) * (far ? 2 : 1), z = c.z + rng.range(-reach, reach), alone = innerSupport(phys, x, z, c.y + 1), got = sq.support(phys, x, z);
          if (Math.abs(alone - c.y) <= 1) {
            counts++;
            if (alone > phys.terrainHeight(x, z) + 0.5) onSolid++;
            if (!Object.is(got, alone)) expect.fail(`he at (${c.x}, ${c.y}, ${c.z}), place (${x}, ${z}): ${got}, the world ${alone}`);
          } else expect(Math.abs(got - c.y), 'refused, whatever carries it').toBeGreaterThan(1);
        }
      }
      expect(Math.min(counts, onSolid), 'places that count, and those on a solid').toBeGreaterThan(100);
    });

  it('on a pole with nothing round it a step asks for solids once, and at no place for its ground alone; the next step asks anew', () => {
    const counted = Object.create(phys) as PhysicsWorld, sq = new Squad(1);
    let lists = 0, points = 0;
    counted.queryInto = (b, out) => (lists++, phys.queryInto(b, out));
    counted.groundHeight = (x, z, y, out) => (points++, phys.groundHeight(x, z, y, out));
    const c = { x: level.spawns.player.x, y: phys.terrainHeight(level.spawns.player.x, level.spawns.player.z) + 40, z: level.spawns.player.z };
    for (let id = 1; id <= 3; id++) sq.join(member(id, { x: c.x + id * 3, y: c.y - 40, z: c.z }));
    sq.share(c, 1);
    sq.ringSlot(1, 1, counted);
    expect(sq.candidateChecks, 'places tried').toBeGreaterThan(1000);
    expect([lists, points]).toEqual([1, 0]);
    sq.share({ ...c, x: c.x + 3 }, 2);
    sq.ringSlot(1, 2, counted);
    expect([lists, points], 'he has moved on').toEqual([2, 0]);
  });

  it('two squads in one step, round players on two floors: each goes by its own ground, whoever comes first', () => {
    // (floors 1.5 m and more over the terrain that carry all three places: without their own solids there is none)
    const over = (q: Vec3) => q.y - phys.terrainHeight(q.x, q.z) > 1.5;
    let time = 0;
    const slots = (order: readonly Vec3[]) => {
      time++;
      const squads = order.map((c, i) => { const sq = new Squad(i + 1); for (let id = 1; id <= 3; id++) sq.join(member(id, { x: c.x + id, y: c.y, z: c.z + 2 })); sq.share(c, time); return sq; });
      const out = order.map((): Vec3[] => []);
      for (let id = 1; id <= 3; id++) squads.forEach((sq, i) => { const q = sq.ringSlot(id, time, phys)!; if (!sq.isHolding(id)) out[i].push(q); });
      return out;
    };
    const floors = level.solids.filter((s) => s.box.max.x - s.box.min.x > 6 && s.box.max.z - s.box.min.z > 6).map(({ box: b }) => ({ x: (b.min.x + b.max.x) / 2, y: b.max.y, z: (b.min.z + b.max.z) / 2 }))
      .filter((c) => over(c) && slots([c])[0].filter(over).length === 3);
    const one = floors[0], two = floors.find((c) => Math.hypot(c.x - one.x, c.z - one.z) > 50)!;
    expect(two, 'two such floors').toBeDefined();
    for (const order of [[one, two], [two, one]])
      slots(order).forEach((places, i) => {
        expect(places.length, 'members with a place').toBe(3);
        for (const q of places) expect(q.y, 'its ground').toBe(innerSupport(phys, q.x, q.z, order[i].y + 1));
      });
  });
});
