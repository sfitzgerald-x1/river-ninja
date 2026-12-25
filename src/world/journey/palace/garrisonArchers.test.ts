// THE PALACE'S ARCHERS (the Lead's ruling): the Arrow Walk's two (3012, 3013) shoot at a player in the lane; the garden's one (3014)
// is held by the no-draw rule over his own court's whole ground, and answers a hit as any archer does. The real archer code on the
// built level, seed 1.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { arena } from '../../../mechanics/archer/testkit';
import { deliverHit, makeHit } from '../../../mechanics/shared/damage';
import { ARCHER } from '../../../mechanics/shared/tuning';
import { buildJourney } from '../../ascent/journey';
import { placeGarrison } from './garrison';
import { fortGraph, palaceLift } from './graph';

const T = { timeout: 1_800_000 };

describe("the palace's archers (seed 1)", () => {
  let L: Level, ph: PhysicsWorld;
  beforeAll(() => { L = buildJourney(1); placeGarrison(L); ph = new PhysicsWorld(L); }, T.timeout);
  /** `from`: a height as the palace is built, before the valley's lift */
  const at = (id: number, x: number, z: number, from: number) => {
    const w = arena([structuredClone(L.spawns.enemies.find((e) => e.id === id)!)], { x, y: ph.groundHeight(x, z, from + palaceLift(L)).y, z }, { level: L });
    return { w, draws: () => w.events('enemyTelegraph', (p) => p.enemyId === id && p.kind === 'shoot') };
  };

  it('3012 and 3013 draw on a player in the Arrow Walk, with the full warning: at least 16 and 12 of 20 places down its length', T, () => {
    const lane = [-36, -30, -26, -22, -18, -14, -10, -6, -2, 2, 6, 10, 14, 18, 22, 26, 30, 33, 36, 38];
    for (const [id, least] of [[3012, 16], [3013, 12]]) {
      let drew = 0;
      for (const x of lane) {
        const s = at(id, x, 825.8, 68.6);
        s.w.alertAll();
        s.w.run(10, undefined, () => s.draws().length > 0);
        if (!s.draws().length) continue;
        drew++;
        expect(s.draws()[0].p.duration).toBe(ARCHER.drawTelegraph);
      }
      console.log(`PALACE ARCHERS: ${id} draws at ${drew} of ${lane.length} places in the lane`);
      expect.soft(drew, `${id}`).toBeGreaterThanOrEqual(least); // (soft: both are judged, neither hides behind the other)
    }
  });

  it("3014 never draws first: every place on the garden's floor and the drawbridge is in his no-draw ground, and alerted he holds his fire; a hit is answered", T, () => {
    const g = fortGraph(L), K5 = g.spaces.find((s) => s.id === 'K5')!.box, bridge = g.links.find((l) => l.a === 'K5' && (l.b === 'HALL' || l.b === 'STAIRHALL'))!.at;
    const s = at(3014, 0, 862, 68.6), a = s.w.archers[0], c = s.w.ctx(), open: string[] = [];
    let cells = 0;
    for (const b of [K5, bridge]) for (let x = b.min.x; x <= b.max.x; x += 1) for (let z = b.min.z; z <= b.max.z; z += 1) {
      cells++;
      if (!a.inNoDrawZone(c, { x, y: ph.groundHeight(x, z, 71 + palaceLift(L)).y, z })) open.push(`(${x}, ${z})`);
    }
    expect(cells).toBeGreaterThan(3000);
    expect(open).toEqual([]);
    for (const [x, z] of [[-20, 862], [-10, 857], [0, 857], [10, 862], [-7, 866], [-26, 856]]) {
      const q = at(3014, x, z, 69.6);
      q.w.alertAll();
      q.w.run(6);
      expect(q.draws().length, `at (${x}, ${z})`).toBe(0);
    }
    // (his answer to a hit, as today)
    const h = at(3014, 0, 857, 68.6);
    h.w.alertAll();
    h.w.run(1);
    expect(h.draws().length).toBe(0);
    const v = h.w.archers[0];
    deliverHit(h.w.ctx(), v, makeHit(h.w.player, v, { kind: 'shuriken', damage: 1, knockback: 0, poiseDamage: 0 }));
    h.w.run(5, undefined, () => h.draws().length > 0);
    expect(h.draws().length, 'answers a hit').toBeGreaterThan(0);
  });
});

// NEVER A HEAVY UNDER AN ARCHER (the Mechanics Lead). `archerFields.test.ts` counts 3014's points in the whole circle in which the hall's heavy wakes, 19 m wide: it reaches over the garden 3014 guards and into the stair hall
// behind the open drawbridge door. THIS asks for the ground the heavy holds, as far as the wall across the hall: whatever window the archer has, nobody who fights the heavy there stands in it
it('the pagoda’s archer (3014) has no line from anywhere on his ring to anywhere on the ground of the hall’s heavy (3020)', () => {
  const L = buildJourney(1), ph = new PhysicsWorld(L), A = L.spawns.enemies.find((e) => e.id === 3014)!, G = L.spawns.enemies.find((e) => e.id === 3020)!.ambush!.leash!;
  const ring: { x: number; y: number; z: number }[] = [];
  for (let x = A.pos.x - 9; x <= A.pos.x + 9; x += 0.75) for (let z = A.pos.z - 13; z <= A.pos.z + 5; z += 0.75) { const y = ph.groundHeight(x, z, A.pos.y + 0.5).y; if (Math.abs(y - A.pos.y) <= 0.2) ring.push({ x, y: y + 1.5, z }); }
  expect(ring.length).toBeGreaterThan(40);
  const sees = (level: PhysicsWorld, x0: number, z0: number, x1: number, z1: number) => {
    const out: string[] = [];
    for (let x = x0 + 0.25; x < x1; x += 0.5) for (let z = z0 + 0.25; z < z1; z += 0.5) { const y = level.groundHeight(x, z, G.min.y + 2).y; if (ring.some((r) => Math.hypot(x - r.x, z - r.z) <= 42.5 && level.lineOfSight(r, { x, y: y + 1.2, z }))) out.push(`(${x}, ${z})`); }
    return out;
  };
  expect(sees(ph, G.min.x, G.min.z, G.max.x, G.max.z)).toEqual([]);
  // THE CONTROL: without the hall's walls he would see them there
  const bare = new PhysicsWorld({ ...L, solids: L.solids.filter((s) => s.box.max.x < G.min.x - 3 || s.box.min.x > G.max.x + 3 || s.box.max.z < G.min.z - 3 || s.box.min.z > G.max.z + 3 || s.box.max.y < A.pos.y - 3) });
  expect(sees(bare, G.min.x, G.min.z, G.max.x, G.max.z).length).toBeGreaterThan(20);
}, 600000);

// ... AND WHERE THE HEAVY CAN BE DRAWN OUT TO: struck from beyond his leash he comes twice as far for 6 s (#830), as far as the stair hall behind the open drawbridge door. There the archer does have a line. HE NEVER USES IT:
// he stands inside the white assassins' own box (group 507's leash), and nobody draws from in there at a player outside it
it('at a player in the stair hall behind the drawbridge door, where the heavy can follow him, the pagoda’s archer (3014) draws nowhere in 30 s, though he sees him', () => {
  const L = buildJourney(1);
  placeGarrison(L);
  const ph = new PhysicsWorld(L), A = L.spawns.enemies.find((e) => e.id === 3014)!, floor = L.spawns.enemies.find((e) => e.id === 3020)!.pos.y;
  const ring: { x: number; y: number; z: number }[] = [];
  for (let dx = -2.5; dx <= 2.5; dx += 0.5) for (let dz = -2.5; dz <= 2.5; dz += 0.5) { const y = ph.groundHeight(A.pos.x + dx, A.pos.z + dz, A.pos.y + 0.5).y; if (Math.hypot(dx, dz) <= 2.5 && Math.abs(y - A.pos.y) <= 0.2) ring.push({ x: A.pos.x + dx, y: y + 1.5, z: A.pos.z + dz }); }
  const seen: { x: number; y: number; z: number; by: number }[] = [];
  for (let x = -40.5; x <= -28.5; x += 1) for (let z = 853; z <= 870; z += 1) {
    const y = ph.groundHeight(x, z, floor + 5).y, by = ring.filter((r) => Math.hypot(x - r.x, z - r.z) <= ARCHER.maxRange && ph.lineOfSight(r, { x, y: y + 1.2, z })).length;
    if (by && y < floor + 5 && ph.isFree(box3(x - 0.35, y + 0.45, z - 0.35, x + 0.35, y + 1.75, z + 0.35))) seen.push({ x, y, z, by });
  }
  // (the twelve he sees from the most of his ring)
  const places = seen.sort((a, b) => b.by - a.by).slice(0, 12);
  console.log(`STAIR HALL: ${seen.length} places in his sight; asked ${places.map((p) => `(${p.x}, ${p.z}) from ${p.by} of ${ring.length}`).join(', ')}`);
  expect(places.length).toBeGreaterThan(4);
  const draws = (level: Level, secs: number) => places.filter(({ x, y, z }) => {
    const w = arena([structuredClone(A)], { x, y, z }, { level }), drew = () => w.events('enemyTelegraph', (p) => p.enemyId === 3014 && p.kind === 'shoot').length > 0;
    w.alertAll();
    w.run(secs, undefined, drew);
    return drew();
  }).map((p) => `(${p.x}, ${p.z})`);
  expect(draws(L, 30)).toEqual([]);
  // THE CONTROL: without the white assassins and their box he draws there
  expect(draws({ ...L, spawns: { ...L.spawns, enemies: L.spawns.enemies.filter((e) => e.groupId !== 507) } }, 15).length).toBeGreaterThan(0);
}, 1_800_000);
