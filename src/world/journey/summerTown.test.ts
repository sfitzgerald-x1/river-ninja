// The walled village (summerTown.ts): the switch changes nothing while off; on, the ring has no gap, its boxes
// keep the slide-off rule's width, the grate stands in the river, both gateways are open to a body, and nobody walks, wades
// or swims round it. The real player's tries at the houses' roofs: summerHouses.test.ts and summerRoofRows.test.ts.
import { afterEach, describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { lateBlockProblems } from './lateOrder';
import { bridgeTop, FALLS_CHERRIES, SUMMER_TOWN, SUMMER_TOWN_ON, tallBoulder, TOWN_TOWERS, type TownGate } from './summerTown';
import { HOUSE_GROUPS, TOWN_FIGHTS } from './summerFights';
import { CAMP_ALARM } from './summerAlarm';
import { SUMMER_SIDE_ON } from './summerSide';
import { townSwitches } from './summerTown.testkit';
import { STRETCH_OF } from '../stretch';
import { OLD_ROAD, TOWN_ROAD, TOWN_ROAD_ID, TOWN_TAKES } from './summerRoad';

const undo: (() => void)[] = [];
/** off: the village and its two grounds off; on: the village on its two grounds, nothing planted inside (summerSide.test.ts has that) */
const build = (on: boolean, seed = 1, shut: TownGate[] = []): Level => {
  undo.push(townSwitches(on));
  SUMMER_TOWN.shut.clear();
  for (const g of shut) SUMMER_TOWN.shut.add(g);
  return buildJourney(seed);
};
/** the village's two grounds with nothing built on them: what the village itself changes is measured against this */
const ground = (seed = 1): Level => {
  undo.push(townSwitches(true));
  SUMMER_TOWN_ON.on = false;
  return buildJourney(seed);
};
afterEach(() => { while (undo.length) undo.pop()!(); SUMMER_TOWN.shut.clear(); });
const town = (l: Level): Solid[] => l.solids.filter((s) => s.tag?.startsWith('town-') || s.tag?.startsWith('brook-arch-') || (s.group === undefined && s.tag === 'bridge-step'));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Where a walker, wader or swimmer gets from `start`: a 0.5 m flood over the real physics (step ≤ 0.45 m up, any drop),
 *  each cell at every height he comes to (the river's bed under a bridge, and its deck). */
function reach(level: Level, start: [number, number]): (x: number, z: number) => boolean {
  const ph = new PhysicsWorld(level);
  const X0 = -100, Z0 = -20, C = 0.5, W = 380, H = 380;
  const ys = new Map<number, number[]>();
  const add = (k: number, y: number) => { const v = ys.get(k); if (v?.some((q) => Math.abs(q - y) < 0.6)) return false; if (v) v.push(y); else ys.set(k, [y]); return true; };
  const feet = (x: number, z: number, from: number) => {
    const g = ph.groundHeight(x, z, from + 0.45);
    const w = ph.waterAt(x, z);
    return { y: w && w.surfaceY - 0.8 > g.y ? w.surfaceY - 0.8 : g.y, walk: !!g.solid || ph.terrain.normal(x, z).y >= Math.cos((50 * Math.PI) / 180) || !!w };
  };
  const i0 = Math.round((start[0] - X0) / C), j0 = Math.round((start[1] - Z0) / C);
  const q: [number, number][] = [[j0 * W + i0, ph.groundHeight(start[0], start[1], 60).y]];
  add(...q[0]);
  while (q.length) {
    const [k, y] = q.pop()!;
    const i = k % W, j = (k - i) / W;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const I = i + a, J = j + b, K = J * W + I;
      if (I < 0 || J < 0 || I >= W || J >= H) continue;
      const x = X0 + I * C, z = Z0 + J * C;
      const f = feet(x, z, y);
      if (!f.walk || f.y > y + 0.45 || ys.get(K)?.some((v) => Math.abs(v - f.y) < 0.6)) continue;
      const lift = Math.max(f.y, y) + 0.46; // (from a step above the feet: the next stair tread is no wall)
      if (!ph.isFree(box3(x - 0.3, lift, z - 0.3, x + 0.3, lift + 1.2, z + 0.3))) continue;
      add(K, f.y);
      q.push([K, f.y]);
    }
  }
  return (x, z) => ys.has(Math.round((z - Z0) / C) * W + Math.round((x - X0) / C));
}
const START: [number, number] = [-29, 0];
const VILLAGE: [number, number] = [24, 96];
const OUT: [number, number] = [-28, 152.5];

describe('the walled village', () => {
  it('both switches are off by default', () => expect([SUMMER_TOWN_ON.on, SUMMER_SIDE_ON.on]).toEqual([false, false]));

  for (const seed of [1, 8])
    it(`off, seed ${seed}: exactly as without it — nothing of the town, the same with the switch flipped back, and the wood inside it is never built alone`, () => {
      const a = build(false, seed);
      expect(a.solids.some((s) => s.tag?.startsWith('town-'))).toBe(false);
      expect(town(a).filter((s) => s.tag !== 'bridge-step')).toEqual([]);
      expect(a.solids.filter((s) => HOUSE_GROUPS.some((g) => g === s.group))).toEqual([]);
      expect((a.paths ?? []).filter((p) => p.id === TOWN_ROAD_ID)).toEqual([]);
      for (const id of OLD_ROAD) expect(a.paths!.some((p) => p.id === id), `leg 2's own ${id}`).toBe(true);
      const F = TOWN_FIGHTS;
      const enemies = a.spawns.enemies.map((e) => e.id);
      expect([...F.camp.bandits.map((b) => b.id), F.camp.archer.id, F.duel.id].filter((id) => enemies.includes(id))).toEqual([]);
      expect(F.out.filter((id) => !enemies.includes(id)), 'who leaves only for the village').toEqual([]);
      expect((a.pickups ?? []).filter((p) => p.id === F.cache.id)).toEqual([]);
      expect(a.checkpoints.map((c) => c.name)).toContain(F.shrines.outside.was);
      build(true, seed);
      expect(same(build(false, seed), a)).toBe(true);
      undo.push(townSwitches(false));
      SUMMER_SIDE_ON.on = true;
      expect(same(buildJourney(seed), a), 'the side wood switched on without the village').toBe(true);
    }, 240_000);

  it('on: appended as one late block on its ground; every solid that stays keeps its id and box', () => {
    const a = ground();
    const b = build(true);
    // (the palace is built after every late structure and counts on from the highest id there is: its own solids are compared apart)
    const palace = (l: Level) => new Set((STRETCH_OF.get(l)?.replaced ?? []).filter((q) => q.kind === 'solid' && q.added).map((q) => Number(q.id)));
    const [pa, pb] = [palace(a), palace(b)];
    const [sa, sb] = [a.solids.filter((s) => !pa.has(s.id)), b.solids.filter((s) => !pb.has(s.id))];
    const top = Math.max(...sa.map((q) => q.id));
    const mine = sb.filter((s) => s.id > top);
    expect(lateBlockProblems(b, mine)).toEqual([]);
    const [xa, xb] = [a.solids.filter((s) => pa.has(s.id)), b.solids.filter((s) => pb.has(s.id))];
    expect(xb.length, "the palace's own solids").toBe(xa.length);
    // Three kinds of number: after the legs' last solid they count on from the highest there is, so those move on by ours; below zero is a number of its
    // own (the pond's bridge) and never moves; and one takes the SMALLEST FREE number (the rib in the bamboo valley's gorge, valleyGorge.ts), which
    // changes when our trees free one: it is held to its shape and place, and its number to being nobody else's.
    for (const [k, s] of xb.entries()) {
      const id = xa[k].id;
      const spare = id >= 0 && id <= top;
      expect({ ...s, id: spare ? id : s.id - (id > top ? mine.length : 0) }, `the stretches' solid ${id}${id > top ? `, moved on by our ${mine.length}` : ''}`).toEqual(xa[k]);
      if (spare) expect(b.solids.filter((q) => q.id === s.id).length, `number ${s.id}, given to the stretches' ${s.tag}`).toBe(1);
    }
    expect(xa.filter((s) => s.id >= 0 && s.id <= top).map((s) => s.tag), 'who takes a free number').toEqual(['gorge-rib']);
    const was = new Map(sa.map((s) => [s.id, s]));
    for (const s of sb) if (was.has(s.id)) expect(same(s, was.get(s.id)), `solid ${s.id}`).toBe(true);
    const gone = sa.filter((s) => !sb.some((q) => q.id === s.id));
    // what goes: plants and boulders, and the two farmhouses whose roofs were steps over the wall
    const scatter = ['trunk', 'rock', 'outcrop'];
    const houses = gone.filter((s) => !scatter.includes(s.tag ?? ''));
    expect([...new Set(houses.map((s) => s.tag))].sort()).toEqual(['farm-thatch', 'farm-tile', 'porch', 'village-roof']);
    for (const s of houses) {
      const [x, z] = [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2];
      expect(Math.min(Math.hypot(x + 7.5, z - 134.5), Math.hypot(x - 8, z - 131)), `solid ${s.id} ${s.tag} at (${x}, ${z}) is one of the two farmhouses`).toBeLessThan(8);
    }
    // the enemies: four go, five come (the rice camp and the berserker), 2010 moves; everyone else, and the player's start, is as it was
    const ids = (l: Level) => l.spawns.enemies.map((e) => e.id);
    expect(ids(a).filter((id) => !ids(b).includes(id)).sort()).toEqual([2002, 2003, 2006, 2009]);
    expect(ids(b).filter((id) => !ids(a).includes(id)).sort()).toEqual([2020, 2021, 2022, 2023, 2024]);
    // (one thing more: the last red gate calls the two reds at the pond, `CAMP_ALARM`; but for that they are who they were)
    const called: readonly number[] = CAMP_ALARM.reds;
    expect(b.spawns.enemies.filter((e) => e.alarm).map((e) => e.id).sort()).toEqual([...called, ...a.spawns.enemies.filter((e) => e.alarm).map((e) => e.id)].sort());
    for (const e of b.spawns.enemies) { const w = a.spawns.enemies.find((q) => q.id === e.id); if (w && e.id !== 2010) expect(called.includes(e.id) ? { ...e, alarm: undefined } : e, `enemy ${e.id}`).toEqual(w); }
    expect({ ...b.spawns, enemies: [] }).toEqual({ ...a.spawns, enemies: [] });
    // the shrines: the same ones in the same order; two of them move
    expect(b.checkpoints.length).toBe(a.checkpoints.length);
    expect(b.checkpoints.filter((c, k) => !same(c, a.checkpoints[k])).length).toBe(2);
  }, 120_000);

  it('every wall, tower, grate and gate piece sheds a body: slide-off tops, 1.5 m or less across', () => {
    const l = build(true, 1, ['main', 'exit']);
    const w = l.solids.filter((s) => s.tag?.startsWith('town-') && s.tag !== 'town-bridge-deck');
    expect(w.length).toBeGreaterThan(30);
    for (const s of w) {
      expect(s.slideTop, `${s.tag} #${s.id}`).toBe(true);
      expect(Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z)).toBeLessThanOrEqual(1.5 + 1e-6);
    }
    expect(TOWN_TOWERS.length).toBe(6);
  }, 60_000);

  for (const seed of [1, 8]) {
    it(`seed ${seed}: the grate stands in the river from under its bed to the wall's top`, () => {
      const l = build(true, seed);
      const ph = new PhysicsWorld(l);
      const g = l.solids.find((s) => s.tag === 'town-grate')!;
      for (let x = -48.4; x <= -39.4; x += 0.5) {
        expect(ph.waterAt(x, 145.5), `water at ${x}`).toBeTruthy();
        expect(g.box.min.y).toBeLessThan(ph.terrain.height(x, 147) - 0.5);
      }
    }, 60_000);

    it(`seed ${seed}: under the main gate it is stone down into the river's bed, and with the bar shut there is no gap up to the wall's top`, () => {
      const l = build(true, seed, ['main']);
      const ph = new PhysicsWorld(l);
      const M = SUMMER_TOWN.main;
      for (let z = M.z0 - 1; z <= M.z1 + 1; z += 0.1)
        for (let y = Math.min(ph.terrain.height(M.x - 0.5, z), ph.terrain.height(M.x + 0.5, z)) - 0.3; y < SUMMER_TOWN.top - 0.1; y += 0.1)
          expect(ph.isFree(box3(M.x - 0.5, y, z - 0.02, M.x + 0.5, y + 0.05, z + 0.02)), `a gap at z ${z.toFixed(1)}, y ${y.toFixed(1)}`).toBe(false);
    }, 120_000);

    it(`seed ${seed}: on foot, wading or swimming — shut, nobody gets in; the main gate lets him in, not out; both, through`, () => {
      const at = (shut: TownGate[], from = START) => { const r = reach(build(true, seed, shut), from); return { village: r(...VILLAGE), out: r(...OUT), start: r(...START) }; };
      expect(at(['main', 'exit'])).toEqual({ village: false, out: false, start: true });
      expect(at(['exit'])).toEqual({ village: true, out: false, start: true });
      expect(at([])).toEqual({ village: true, out: true, start: true });
      expect(at(['main', 'exit'], VILLAGE)).toEqual({ village: true, out: false, start: false });
    }, 240_000);
  }
  it('the arched bridge: only its deck can be stood on, 8.2 m or more under the wall; treads a walker takes in stride; room to fight; no slot', () => {
    const l = build(true);
    const B = SUMMER_TOWN.bridge;
    const decks = l.solids.filter((s) => s.tag === 'town-bridge-deck').sort((a, b) => a.box.min.x - b.box.min.x);
    const rest = l.solids.filter((s) => /^town-bridge-(rail|lamp|pier)$/.test(s.tag ?? ''));
    for (const s of decks) expect(s.box.max.y).toBeLessThanOrEqual(SUMMER_TOWN.top - 8.2);
    for (const s of rest) expect(s.slideTop, `${s.tag} #${s.id}`).toBe(true);
    for (let k = 1; k < decks.length; k++) {
      expect(decks[k].box.min.x).toBeCloseTo(decks[k - 1].box.max.x, 6);
      expect(Math.abs(decks[k].box.max.y - decks[k - 1].box.max.y)).toBeLessThan(0.2);
    }
    const ph = new PhysicsWorld(l);
    expect(decks[0].box.max.y - ph.terrain.height(B.ramp - 0.3, B.z)).toBeLessThan(0.4);
    expect(bridgeTop(-46)).toBeCloseTo(B.top + B.crown, 6);
    // a 3 m way between the railings, all along
    for (let x = B.x0; x < B.x1 - 0.5; x += 0.25) expect(ph.isFree(box3(x, bridgeTop(x) + 0.45, B.z - 1.5, x + 0.2, bridgeTop(x) + 2, B.z + 1.5)), `x ${x}`).toBe(true);
    // every tall piece beside the bridge (lamp, rail, tower, wall, gate head) is nearer than 0.5 m to its neighbour, or over 1.4 m off
    const tall = l.solids.filter((s) => s.tag?.startsWith('town-') && !/deck|pier/.test(s.tag) && s.box.max.y > 25.2 && s.box.min.y < 25 && s.box.max.x > -60 && s.box.min.x < -34 && s.box.max.z > 130 && s.box.min.z < 145);
    for (const a of tall) for (const b of tall) {
      if (a.id >= b.id) continue;
      const dx = Math.max(a.box.min.x - b.box.max.x, b.box.min.x - a.box.max.x);
      const dz = Math.max(a.box.min.z - b.box.max.z, b.box.min.z - a.box.max.z);
      if (dx > 0 && dz > 0) continue; // (corner to corner: no slot between two faces)
      const d = Math.max(dx, dz);
      if (d <= 0) continue;
      // (a slot is open space: a third piece filling it, as a tower's middle slab does, leaves none)
      const mid = (k: 'x' | 'y' | 'z') => {
        const lo = Math.max(a.box.min[k], b.box.min[k]);
        const hi = Math.min(a.box.max[k], b.box.max[k]);
        return (lo + hi) / 2;
      };
      const [mx, mz] = [mid('x'), mid('z')];
      const open = [23, 24.6, 26].some((y) => y > Math.max(a.box.min.y, b.box.min.y) && y < Math.min(a.box.max.y, b.box.max.y) && ph.isFree(box3(mx - 0.02, y, mz - 0.02, mx + 0.02, y + 0.05, mz + 0.02)));
      if (!open) continue;
      expect(d < 0.5 || d > 1.4, `${a.tag} and ${b.tag}: ${d.toFixed(2)} m apart`).toBe(true);
    }
  }, 60_000);

  it('no tree on the bank between the last bend and the bridge', () => {
    const V = SUMMER_TOWN.view;
    const inView = (x: number, z: number) => x > V.x0 && x < V.x1 && z > V.z0 && z < V.z1;
    const l = build(true);
    expect(l.solids.filter((s) => s.tag === 'trunk' && inView((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2))).toEqual([]);
    expect(build(false).solids.filter((s) => s.tag === 'trunk' && inView((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2)).length).toBeGreaterThan(0);
  }, 60_000);

  it('no boulder beside the ring is a step over it (seeds 1, 3, 9: the scatter differs)', () => {
    let was = 0;
    for (const seed of [1, 3, 9]) {
      was += build(false, seed).solids.filter(tallBoulder).length;
      expect(build(true, seed).solids.filter(tallBoulder).map((s) => s.id), `seed ${seed}`).toEqual([]);
    }
    expect(was).toBeGreaterThan(0);
  }, 120_000);

  for (const seed of [1, 8])
    it(`seed ${seed}: one road from the red gate through both gates to the cliff road: dry, gentle, nothing in the way; the walked road is the drawn one`, () => {
      const l = build(true, seed);
      const paths = l.paths!.filter((p) => p.leg === 2);
      expect(paths.filter((p) => OLD_ROAD.includes(p.id))).toEqual([]);
      const road = paths.filter((p) => p.id === TOWN_ROAD_ID);
      expect(road.length).toBe(1);
      const pts = road[0].points;
      const next = paths.find((p) => p.id === 'cliff-road')!.points[0];
      expect(Math.hypot(pts[pts.length - 1].x - next.x, pts[pts.length - 1].z - next.z)).toBeLessThan(0.6);
      const ph = new PhysicsWorld(l);
      const bad: string[] = [];
      for (let k = 1; k < pts.length; k++) {
        const [a, b] = [pts[k - 1], pts[k]];
        const L = Math.hypot(b.x - a.x, b.z - a.z);
        for (let s = 0; s < L; s += 0.25) {
          const [x, z] = [a.x + ((b.x - a.x) * s) / L, a.z + ((b.z - a.z) * s) / L];
          const y = ph.groundHeight(x, z, a.y + 1).y;
          const at = `(${x.toFixed(1)}, ${z.toFixed(1)})`;
          const w = ph.waterAt(x, z);
          if (w && w.surfaceY > y + 0.02) bad.push(`${at} under water`);
          if (!ph.isFree(box3(x - 0.9, y + 0.5, z - 0.9, x + 0.9, y + 1.9, z + 0.9))) bad.push(`${at} blocked`);
          const y2 = ph.groundHeight(x + ((b.x - a.x) / L) * 0.25, z + ((b.z - a.z) / L) * 0.25, a.y + 1).y;
          if (Math.abs(y2 - y) > 0.41) bad.push(`${at} a step of ${(y2 - y).toFixed(2)} m`);
        }
      }
      expect(bad).toEqual([]);
      const T = TOWN_TAKES.terrace;
      expect(l.zones.filter((z) => z.tag === 'paddy' && z.box.max.x > T.x0 && z.box.min.x < T.x1 && z.box.max.z > 88 && z.box.min.z < 118).length, 'no rice is left on the lowest terrace').toBe(0);
      const walked = JOURNEY_PARTS.get(l)!.legs.find((q) => q.leg === 2)!.checks.road;
      for (const p of pts) expect(walked.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 0.6)).toBe(true);
      for (const [fx, fz] of TOWN_TAKES.farmhouses) expect(l.solids.filter((s) => !HOUSE_GROUPS.some((g) => g === s.group) && /^(farm-|village-roof|porch)/.test(s.tag ?? '') && Math.hypot((s.box.min.x + s.box.max.x) / 2 - fx, (s.box.min.z + s.box.max.z) / 2 - fz) < 5)).toEqual([]);
    }, 120_000);

  it('cherry trees at the falls cliff: with the village, on the checked spots, none beside a standing trunk (six on seed 1)', () => {
    const near = (l: Level) => l.decor.filter((d) => d.kind === 'blossom' && FALLS_CHERRIES.some(([x, z]) => Math.hypot(d.pos.x - x, d.pos.z - z) < 0.01)).map((d) => [d.pos.x, d.pos.z]);
    const off = ground();
    const on = build(true);
    expect(near(off)).toEqual([]);
    expect(near(on)).toEqual([[-84, -46], [-86, -52], [-82, -58], [-84, -64], [-86, -70], [-78, -16]]);
    const trunks = on.solids.filter((s) => s.tag === 'trunk').map((s) => ({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2, top: s.box.max.y }));
    for (const [x, z] of near(on)) {
      const around = trunks.filter((t) => Math.hypot(t.x - x, t.z - z) < 2.5);
      expect(around.length, `(${x}, ${z})`).toBe(1); // (its own)
      expect(around[0].top - on.terrain.heights[Math.round((z - on.terrain.originZ) / on.terrain.cellSize) * on.terrain.cols + Math.round((x - on.terrain.originX) / on.terrain.cellSize)]).toBeLessThanOrEqual(2.6);
    }
  }, 120_000);

  it('the stone bridge over the brook: flush with both banks, no step on it, closed below, the road straight on past both ends', () => {
    for (const seed of [1, 3, 8, 11]) {
      const l = build(true, seed);
      const ph = new PhysicsWorld(l);
      const deck = l.solids.filter((s) => s.tag === 'brook-arch-deck').sort((p, q) => p.box.min.z - q.box.min.z);
      expect(deck.length).toBe(16);
      const ends = [[deck[0], 117.95], [deck[15], 126.05]] as const;
      for (const [q, z] of ends) for (const x of [-23.6, -22, -20.4]) expect(Math.abs(q.box.max.y - ph.terrainHeight(x, z)), `seed ${seed}: the end at z ${z}, x ${x}`).toBeLessThan(0.12);
      const steps = deck.slice(1).map((q, k) => Math.abs(q.box.max.y - deck[k].box.max.y));
      expect(Math.max(...steps)).toBeLessThan(0.16);
      for (const q of deck) expect(q.box.min.y).toBeLessThan(ph.terrainHeight(-22, (q.box.min.z + q.box.max.z) / 2));
      const over = Math.max(...deck.map((q) => q.box.max.y));
      expect(over).toBeLessThan(24.5);
      console.log(`BROOK ARCH seed ${seed}: ends ${deck[0].box.max.y.toFixed(2)} and ${deck[15].box.max.y.toFixed(2)}, top ${over.toFixed(2)}, highest step ${Math.max(...steps).toFixed(3)} m`);
    }
    expect(TOWN_ROAD.filter(([x, z]) => x < -15 && x > -25 && z > 115 && z < 128).every(([x]) => Math.abs(x + 22) < 0.05)).toBe(true);
  }, 240_000);

  it('town pieces are found by the helper (tags are what the renderer reads)', () => {
    const t = new Set(town(build(true, 1, ['main', 'exit'])).map((s) => s.tag));
    for (const k of ['town-wall', 'town-tower', 'town-grate', 'town-gate-head', 'town-gate-bar', 'town-bridge-deck', 'town-bridge-rail', 'town-bridge-lamp', 'town-bridge-pier', 'bridge-step']) expect(t.has(k), k).toBe(true);
  }, 60_000);
});
