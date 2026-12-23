// WHICH ZONES ONLY GIVE BACK (`Zone.returnOnly`): whoever looks ahead passes over them, so a zone that carries the mark by mistake would no longer
// keep anyone off it. Exactly six carry it on the finished journey: the four strips outside the west walls, the spring's shelf over the wards and the crease
// at the map's north edge.
// Their boxes are typed here, not read from the code. And the last two lie where nobody's way goes; the shelf's gives back whoever falls into it (the crease's:
// World Terrain's own test).
import { describe, expect, it } from 'vitest';
import type { Level } from '../../../core/contract';
import { boxesOverlap, box3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { rig } from '../../../mechanics/player/testkit';
import { buildJourney } from '../../ascent/journey';
import { STRETCH_OF } from '../../stretch';

const T = { timeout: 1_800_000 };
/** tag, then the box: x, y, z from and to */
const MARKED: [string, number[]][] = [
  ['closed hillside', [-90, -40.5, 60, 76, 788.6, 822]],
  ['closed hillside', [-90, -41, 60, 76, 822, 833]],
  ['closed hillside', [-90, -42, 60, 76, 833, 869]],
  ['closed hillside', [-90, -58, 60, 76, 869, 935]],
  ['closed shelf', [83, 87, 92, 104, 900, 914]],
  ['closed crease', [50, 61, 84, 106, 988, 990]],
];
const flat = (b: ReturnType<typeof box3>) => [b.min.x, b.max.x, b.min.y, b.max.y, b.min.z, b.max.z].map((v) => Math.round(v * 1000) / 1000);

describe('the zones that only give back', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: exactly these six carry the mark, all deep water, all recorded as the palace's own`, T, () => {
      const L = buildJourney(seed), marked = L.zones.filter((z) => z.returnOnly);
      expect(marked.map((z) => [z.tag, flat(z.box)])).toEqual(MARKED);
      expect(marked.map((z) => z.kind)).toEqual(MARKED.map(() => 'deepWater'));
      const own = (STRETCH_OF.get(L)?.replaced ?? []).filter((r) => r.kind === 'zone' && r.added).map((r) => r.id);
      for (const z of marked) expect(own, `zone ${z.id}`).toContain(z.id);
    });

  it.each(['closed shelf', 'closed crease'])('the zone "%s" touches no way: every path, every run-rock and every enemy\'s post stays 5 m clear of it', T, (tag) => {
    const L = buildJourney(1), z = L.zones.find((q) => q.tag === tag)!.box;
    const near = box3(z.min.x - 5, z.min.y - 5, z.min.z - 5, z.max.x + 5, z.max.y + 5, z.max.z + 5);
    const body = (p: { x: number; y: number; z: number }) => box3(p.x - 0.35, p.y, p.z - 0.35, p.x + 0.35, p.y + 1.8, p.z + 0.35);
    const out: string[] = [];
    for (const p of L.paths ?? []) for (const q of p.points) if (boxesOverlap(near, body(q))) out.push(`path ${p.id} at (${q.x}, ${q.y}, ${q.z})`);
    for (const e of L.spawns.enemies) if (boxesOverlap(near, body(e.pos))) out.push(`enemy ${e.id}`);
    for (const c of L.checkpoints) if (boxesOverlap(near, body(c.pos))) out.push(`checkpoint ${c.id}`);
    for (const s of L.solids) if (boxesOverlap(near, box3(s.box.min.x, s.box.max.y, s.box.min.z, s.box.max.x, s.box.max.y + 1.8, s.box.max.z))) out.push(`the top of solid ${s.id} ${s.tag}`);
    expect(out).toEqual([]);
  });

  it('whoever is set down on the shelf is back where he last stood, unhurt, within 2 s', T, () => {
    const L = buildJourney(1), ph = new PhysicsWorld(L), bad: string[] = [];
    const alone = (l: Level) => void Object.assign(l, { ...L, barredGates: [], checkpoints: [], spawns: { ...L.spawns, enemies: [] } });
    let n = 0;
    for (const x of [84.7, 85, 85.4]) for (let z = 900.6; z <= 911.3; z += 1) {
      const g = ph.terrainHeight(x, z), r = rig({ x: 0, y: 78, z: 925 }, { yaw: 0, settle: 30, level: alone }), hp = r.p.hp(), stood = { ...r.p.pos };
      Object.assign(r.p.pos, { x, y: g + 0.6, z });
      Object.assign(r.p.vel, { x: 0, y: 0, z: 0 });
      n++;
      r.run(120);
      const p = r.p.pos;
      if (Math.hypot(p.x - stood.x, p.z - stood.z) > 3 || Math.abs(p.y - stood.y) > 1 || r.p.hp() !== hp) bad.push(`(${x}, ${g.toFixed(2)}, ${z.toFixed(1)}): at (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}), hp ${r.p.hp()} of ${hp}`);
    }
    expect(n).toBeGreaterThan(30);
    expect(bad).toEqual([]);
  });
});
