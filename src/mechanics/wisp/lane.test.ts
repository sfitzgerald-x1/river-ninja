// A GHOST'S CHARGE ASKS THE WORLD ONCE PER STRETCH (wisp.ts `chargeIsClear`): the solids near 3 m of its lane, and those round its cut, are fetched together and its samples (one every 4 cm)
// look at those only. Nothing may be missed for it: with lists fetched 5 m wider every charge ends at the same place to the bit, or not at all.
import { describe, expect, it } from 'vitest';
import type { SimContext, Solid } from '../../core/contract';
import { Rng, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { chargeIsClear, ghostMove, WISP, type WispHost } from './wisp';

const level = buildJourney(1), phys = new PhysicsWorld(level), rng = new Rng(23), host = { wispInCourt: () => true } as unknown as WispHost;
const at = (physics: PhysicsWorld) => ({ physics, level }) as unknown as SimContext;
const grown = (b: Box3, m: number): Box3 => ({ min: { x: b.min.x - m, y: b.min.y, z: b.min.z - m }, max: { x: b.max.x + m, y: b.max.y, z: b.max.z + m } });
const KINDS: Record<string, (s: Solid) => boolean> = {
  'round trunks and posts': (s) => s.shape === 'cylinder', stairs: (s) => /stair|step/.test(s.tag ?? ''), 'low things it hovers over': (s) => s.box.max.y - s.box.min.y < WISP.overStep,
  'slopes and caps': (s) => !!s.slideTop, 'thin rails': (s) => Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) < 0.2, anything: () => true,
};
/** A charge that begins beside one of them. */
function lane(those: Solid[]) {
  const { min, max } = rng.pick(those).box, x = rng.range(min.x - 6, max.x + 6), z = rng.range(min.z - 6, max.z + 6);
  return { from: { x, y: phys.groundHeight(x, z, phys.terrainHeight(x, z) + rng.pick([0.1, 1, 3])).y, z }, yaw: rng.range(-Math.PI, Math.PI), len: rng.range(WISP.charge.minLen, WISP.charge.maxLen) };
}

describe("a ghost's charge, from the solids near its lane", () => {
  for (const [kind, is] of Object.entries(KINDS))
    it(`${kind}: it ends where it does with wider lists, and its way is the one it could drift`, () => {
      const those = level.solids.filter(is), wide = Object.create(phys) as PhysicsWorld;
      wide.queryInto = (b, out) => phys.queryInto(grown(b, 5), out);
      wide.querySolids = phys.querySolids.bind(phys);
      wide.isFree = phys.isFree.bind(phys);
      wide.groundHeight = phys.groundHeight.bind(phys);
      let clear = 0, blocked = 0;
      for (let i = 0; i < 500; i++) {
        const { from, yaw, len } = lane(those), end = chargeIsClear(at(phys), host, from, yaw, len);
        expect(end, `from (${from.x}, ${from.y}, ${from.z}) along ${yaw} for ${len} m`).toEqual(chargeIsClear(at(wide), host, from, yaw, len));
        if (end) clear++;
        else blocked++;
        if (i % 5) continue;
        // (drifted there step by step, each asking the world by itself)
        const n = Math.ceil(len / 0.2);
        let q: typeof end = from;
        for (let k = 1; k <= n && q; k++) q = ghostMove(at(phys), host, q, from.x + Math.sin(yaw) * (k / n) * len, from.z + Math.cos(yaw) * (k / n) * len);
        if (end) expect(q).toEqual(end);
      }
      expect(Math.min(clear, blocked), 'charges that are clear, and charges that are not').toBeGreaterThan(10);
    });

  it('a clear charge of 11 m asks for its solids five times, and for no ground by itself', () => {
    const counted = Object.create(phys) as PhysicsWorld, those = level.solids.filter(() => true);
    let lists = 0, points = 0;
    counted.queryInto = (b, out) => (lists++, phys.queryInto(b, out));
    for (const f of ['groundHeight', 'isFree', 'querySolids'] as const) (counted as unknown as Record<string, unknown>)[f] = (...a: never[]) => (points++, (phys[f] as (...b: never[]) => unknown)(...a));
    for (let i = 0; i < 4000; i++) {
      const { from, yaw } = lane(those);
      if (!chargeIsClear(at(phys), host, from, yaw, 11)) continue;
      chargeIsClear(at(counted), host, from, yaw, 11);
      expect(lists).toBeLessThanOrEqual(5);
      expect(points, 'questions at single points').toBeLessThanOrEqual(56);
      return;
    }
    expect.fail('no clear charge');
  });
});
