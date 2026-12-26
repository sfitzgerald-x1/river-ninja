// THE CLOSED STRIP OUTSIDE THE WEST WALLS gives him back (`hillsideReturn.ts`), with the real player: he first STANDS in a court (so he has a last
// safe ground), is then set down on every 2 m of the strip, and is back in THAT court within 2 s, unhurt. Seeds 1-3.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../../core/contract';
import { PhysicsWorld } from '../../../core/physics';
import { rig } from '../../../mechanics/player/testkit';
import { buildJourney } from '../../ascent/journey';
import { STRETCH_OF } from '../../stretch';
import { RETURN_ZONE_TAGS } from '../../slideTop';
import { HILLSIDE } from './hillsideReturn';
import { asBuilt } from './lift.testkit';

/** the level with these gates' bars still down, nobody in it */
const shut = (L: Level, open: number[]) => (l: Level): void => {
  let id = Math.max(...L.solids.map((s) => s.id));
  const bars: Solid[] = (L.barredGates ?? []).filter((g) => !open.includes(g.id)).flatMap((g) => g.bar.map((box) => ({ id: ++id, box, material: 'wood' as const, tag: 'gate-bar', slideTop: true })));
  Object.assign(l, { ...L, solids: [...L.solids, ...bars], barredGates: [], checkpoints: [], spawns: { ...L.spawns, enemies: [] } });
};

describe('the closed strip outside the west walls', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: from every place on it he is back in the court he came from, unhurt, within 2 s`, () => {
      const L = asBuilt(() => buildJourney(seed)), ph = new PhysicsWorld(L), Z = L.zones.filter((z) => z.tag === HILLSIDE.tag);
      expect(Z.length).toBe(HILLSIDE.strips.length);
      expect(RETURN_ZONE_TAGS).toContain(HILLSIDE.tag); // (so a fall into it counts as a way off a slide-off top)
      for (const z of Z) expect((STRETCH_OF.get(L)!.replaced ?? []).some((r) => r.kind === 'zone' && r.id === z.id && r.added)).toBe(true);
      // EVERY marked zone is deep water and belongs to a known return-zone tag (the west strip or the garden's pockets: whoever looks ahead
      // passes over a marked zone of any kind (`PhysicsWorld.inZone`), so a killing zone marked by mistake would be walked into — Sol on #572)
      const marked = L.zones.filter((z) => z.returnOnly);
      expect(marked.map((z) => `${z.id} ${z.kind}`)).toEqual(marked.map((z) => `${z.id} deepWater`));
      expect(marked.filter((z) => !RETURN_ZONE_TAGS.includes(z.tag ?? '')).map((z) => `${z.id} ${z.tag}`)).toEqual([]);
      for (const z of Z) expect(marked.some((m) => m.id === z.id)).toBe(true);
      const kept: string[] = [], bare: string[] = [];
      let n = 0;
      // (the first court with only gate 1 open; the garden with gates 1 to 3 open; loop over the built Z boxes, which templeCourt.ts clips where winter's sand garden begins at z 853)
      for (const [name, from, open] of [['the drill yard', { x: -32, y: 68, z: 806 }, [1]], ['the garden', { x: -15, y: 68, z: 858 }, [1, 2, 3]]] as const)
        for (const zone of Z) for (let z = zone.box.min.z + 0.6; z < zone.box.max.z - 0.4; z += 2) for (let x = zone.box.max.x - 0.4; x > zone.box.max.x - 34; x -= 2) {
          const g = ph.terrainHeight(x, z);
          if (ph.terrain.normal(x, z).y <= 0.65) continue; // (steep rock: nobody stands there)
          if (g > HILLSIDE.y1 - 0.5) { if (g < 80) bare.push(`(${x.toFixed(1)}, ${g.toFixed(1)}, ${z.toFixed(1)})`); continue; }
          const r = rig({ ...from }, { yaw: 0, settle: 30, level: shut(L, [...open]) }), hp = r.p.hp(), stood = { ...r.p.pos };
          Object.assign(r.p.pos, { x, y: g + 0.6, z });
          Object.assign(r.p.vel, { x: 0, y: 0, z: 0 });
          n++;
          r.run(120);
          const p = r.p.pos;
          if (Math.hypot(p.x - stood.x, p.z - stood.z) > 3 || Math.abs(p.y - stood.y) > 1 || r.p.hp() !== hp) kept.push(`${name}, (${x.toFixed(1)}, ${g.toFixed(1)}, ${z.toFixed(1)}): at (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}), ${r.p.hp()} of ${hp}`);
        }
      console.log(`HILLSIDE seed ${seed}: ${n} places on the strip, ${kept.length} do not give him back; ${bare.length} standing places between the zone's top and 80 m`);
      expect(n).toBeGreaterThan(100);
      expect(bare.slice(0, 10)).toEqual([]);
      expect(kept.slice(0, 10)).toEqual([]);
    }, 3_600_000);
});
