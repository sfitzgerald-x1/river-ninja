// THE SIDE TRAILS of the bamboo valley (the user, walking it: "this demo has no secondary trails, which we should add to make
// it a proper maze"). On the built level, seeds 1–3:
//  - every place of the design is joined to the start; a dead end has one trail, and there is more than one way round;
//  - each side trail starts and ends on the trails it joins, bends no tighter than 4 m, and lies on dry, gentle, open ground;
//  - none runs within 6 m of the river but those at the first bridge and the third camp's bank (the lead's rule:
//    out of the canes he is too slow to jump the water);
//  - THE REAL PLAYER walks each one, there and back.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { createPlayer } from '../../mechanics/player';
import { driveRoute } from '../../poc/world/routeDriver';
import { buildJourney } from '../ascent/journey';
import { FOREST_DESIGN } from './forestHunt.design';
import { evenly, turnRadius } from './smoothWay';

const SIDES = FOREST_DESIGN.trails.filter((t) => !t.lit);
const RIVERSIDE = ['B1E-C3', 'C3-J19'];

describe('the side trails through the bamboo valley', () => {
  it('make a maze: all joined, true dead ends, more than one way round', () => {
    const links = (id: string) => FOREST_DESIGN.trails.filter((t) => t.a === id || t.b === id);
    const seen = new Set<string>(['S0']);
    const open: string[] = ['S0'];
    while (open.length) {
      const id = open.pop()!;
      for (const t of links(id)) for (const o of [t.a, t.b]) if (!seen.has(o)) (seen.add(o), open.push(o));
    }
    expect(FOREST_DESIGN.nodes.filter((n) => !seen.has(n.id)).map((n) => n.id)).toEqual([]);
    // (each trail is drawn from its one place to its other: a place moved without its trails would leave the way doubling back)
    const off = FOREST_DESIGN.trails.flatMap((t) =>
      ([[t.a, t.pts[0]], [t.b, t.pts[t.pts.length - 1]]] as const).flatMap(([id, [x, z]]) => {
        const n = FOREST_DESIGN.nodes.find((q) => q.id === id)!;
        const d = Math.hypot(n.x - x, n.z - z);
        return d > 1 ? [`${t.a}-${t.b} is drawn ${d.toFixed(1)} m from ${id}`] : [];
      }));
    expect(off).toEqual([]);
    const ends = FOREST_DESIGN.nodes.filter((n) => n.kind === 'deadEnd');
    for (const n of ends) expect(links(n.id).length, n.id).toBe(1);
    expect(ends.length).toBeGreaterThanOrEqual(10);
    // (independent loops, trails − places + 1: the short way against the long one, and round the glade. No side trail joins the two
    // ways between start and bridge: each leads back to the way it left)
    expect(FOREST_DESIGN.trails.length - FOREST_DESIGN.nodes.length + 1).toBeGreaterThanOrEqual(2);
  });

  for (const seed of [1, 2, 3])
    it(`seed ${seed}: each lies on good ground and the real player walks it both ways`, { timeout: 900_000 }, () => {
      const L = buildJourney(seed);
      const hf = new Heightfield(L.terrain);
      const phys = new PhysicsWorld(L);
      const all = L.paths!.filter((p) => p.id.startsWith('forest-trail-'));
      const problems: string[] = [];
      const bare = structuredClone(L);
      bare.spawns.enemies = [];
      let metres = 0;
      for (const t of SIDES) {
        const id = `${t.a}-${t.b}`;
        const p = all.find((q) => q.id === `forest-trail-${id}`)!;
        const say = (what: string, x: number, z: number) => problems.push(`${id}: ${what} at (${x.toFixed(1)}, ${z.toFixed(1)})`);
        for (const e of [p.points[0], p.points[p.points.length - 1]])
          if (!all.some((q) => q !== p && q.points.some((o) => Math.hypot(o.x - e.x, o.z - e.z) < 0.01)) && !FOREST_DESIGN.nodes.some((n) => n.kind === 'deadEnd' && Math.hypot(n.x - e.x, n.z - e.z) < 0.01)) say('an end on no trail', e.x, e.z);
        const line = evenly(p.points.map((q): [number, number] => [q.x, q.z]), 1);
        for (let i = 2; i < line.length - 2; i++) {
          const r = turnRadius(line[i - 2], line[i], line[i + 2]);
          if (r < 4) say(`a ${r.toFixed(1)} m turn`, line[i][0], line[i][1]);
        }
        let prev: number | null = null;
        for (const [x, z] of evenly(p.points.map((q): [number, number] => [q.x, q.z]), 0.5)) {
          const top = phys.groundHeight(x, z);
          const deck = top.solid?.tag === 'bridge';
          if (prev !== null && Math.abs(top.y - prev) > 0.5) say(`a ${(top.y - prev).toFixed(2)} m step`, x, z);
          if (!deck && hf.slopeDeg(x, z) > 30) say(`${hf.slopeDeg(x, z).toFixed(0)}°`, x, z);
          if (!deck && phys.waterAt(x, z)) say('water', x, z);
          const s = L.solids.find((q) => q.tag !== 'bridge' && x > q.box.min.x - 0.6 && x < q.box.max.x + 0.6 && z > q.box.min.z - 0.6 && z < q.box.max.z + 0.6 && q.box.min.y < top.y + 1.8 && q.box.max.y > top.y + 0.3);
          if (s) say(`#${s.id} ${s.tag ?? s.material} across it`, x, z);
          // the main river only: x 60 and east (the brook is crossed on its own small bridge)
          if (!RIVERSIDE.includes(id)) for (let k = 0; k < 24; k++) {
            const wx = x + 6 * Math.cos((k * Math.PI) / 12);
            if (wx > 69 && phys.waterAt(wx, z + 6 * Math.sin((k * Math.PI) / 12))) { say('within 6 m of the river', x, z); break; }
          }
          prev = top.y;
        }
        for (const route of [p.points, [...p.points].reverse()]) {
          const sim = new Sim(structuredClone(bare));
          const a = route[0];
          const player = createPlayer({ spawn: { x: a.x, y: phys.groundHeight(a.x, a.z).y, z: a.z }, yaw: 0 });
          sim.add(player);
          for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
          const r = driveRoute(sim, player, route.map((q) => ({ x: q.x, z: q.z })), { legTimeout: 20 });
          if (r.failure) problems.push(`${id}: the player: ${JSON.stringify(r.failure).slice(0, 120)}`);
        }
        metres += p.points.reduce((s, q, i) => (i ? s + Math.hypot(q.x - p.points[i - 1].x, q.z - p.points[i - 1].z) : 0), 0);
      }
      console.log(`SIDES seed ${seed}: ${SIDES.length} side trails, ${metres.toFixed(0)} m; problems ${problems.length}`);
      expect([...new Set(problems)].slice(0, 40)).toEqual([]);
    });
});
