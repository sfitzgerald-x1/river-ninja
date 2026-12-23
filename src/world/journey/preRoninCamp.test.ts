// THE CAMP BEFORE THE RONIN (preRoninCamp.ts) on the finished journey, seed 1: its four stand dry and free and keep to their ground, its fire
// stands free, nobody follows THE REAL PLAYER to the ronin, and with its switch off nothing of it is left.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Actor, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { denseDepth } from '../../mechanics/shared/growth';
import { buildJourney } from '../ascent/journey';
import { farBankTrail } from './farBank';
import { PRE_RONIN_CAMP, PRE_RONIN_CAMP_ON } from './preRoninCamp';

const T = 1_800_000;
type XZ = readonly [number, number];
type Rect = { x0: number; z0: number; x1: number; z1: number };
// (the ruling's numbers, written out again)
const IDS = [2108, 2123, 2124, 2125];
const BOX: Rect = { x0: 68, z0: 302, x1: 82, z1: 312 };
const RONIN: Rect = { x0: 84, z0: 336, x1: 96, z1: 354 };
const SPLIT: XZ = [22, 286];
const [FX, FZ] = PRE_RONIN_CAMP.fire;

const apart = (a: Rect, b: Rect) => Math.hypot(Math.max(a.x0 - b.x1, 0, b.x0 - a.x1), Math.max(a.z0 - b.z1, 0, b.z0 - a.z1));
const spot = (x: number, z: number): Rect => ({ x0: x, z0: z, x1: x, z1: z });
const inBox = (p: { x: number; z: number }) => p.x >= BOX.x0 - 1e-6 && p.x <= BOX.x1 + 1e-6 && p.z >= BOX.z0 - 1e-6 && p.z <= BOX.z1 + 1e-6;
const campOf = (l: Level) => l.spawns.enemies.filter((e) => IDS.includes(e.id)).sort((a, b) => a.id - b.id);

describe('the camp before the ronin, seed 1', () => {
  let on: Level;
  let off: Level;
  let ph: PhysicsWorld;
  beforeAll(() => {
    on = buildJourney(1);
    PRE_RONIN_CAMP_ON.on = false;
    try {
      off = buildJourney(1);
    } finally {
      PRE_RONIN_CAMP_ON.on = true;
    }
    ph = new PhysicsWorld(on);
  }, T);

  it('four reds in group 234, on level, dry, free ground out of the slow growth; each keeps to the camp', () => {
    const camp = campOf(on);
    expect(on.spawns.enemies.filter((e) => e.groupId === 234).map((e) => e.id).sort()).toEqual(IDS);
    expect(new Set(on.spawns.enemies.map((e) => e.id)).size, 'an enemy id used twice').toBe(on.spawns.enemies.length);
    expect(camp.map((e) => [e.id, e.leg, e.class, e.rest])).toEqual([[2108, 3, 'blade', undefined], [2123, 3, 'blade', 'sit'], [2124, 3, 'blade', 'sit'], [2125, 3, 'blade', undefined]]);
    expect(camp[0].patrol?.map((p) => [p.x, p.z])).toEqual([[79.4, 303], [81.5, 311]]);
    const bad: string[] = [];
    for (const e of camp) {
      const b = e.guardBox!;
      expect([b.min.x, b.min.z, b.max.x, b.max.z], `${e.id}'s box`).toEqual([BOX.x0, BOX.z0, BOX.x1, BOX.z1]);
      // (the sentry's whole beat, every half metre)
      const line = e.patrol ? Array.from({ length: 19 }, (_, i) => ({ x: e.patrol![0].x + ((e.patrol![1].x - e.patrol![0].x) * i) / 18, z: e.patrol![0].z + ((e.patrol![1].z - e.patrol![0].z) * i) / 18 })) : [e.pos];
      for (const { x, z } of line) {
        const at = `${e.id} at (${x.toFixed(1)}, ${z.toFixed(1)})`;
        const y = ph.terrainHeight(x, z);
        if (!inBox({ x, z })) bad.push(`${at}: outside the box`);
        if (denseDepth({ physics: ph, level: on }, { x, y: y + 0.01, z }) > 0) bad.push(`${at}: in the slow growth`);
        if (ph.querySolids(box3(x - 0.35, y + 0.1, z - 0.35, x + 0.35, y + 1.8, z + 0.35)).length) bad.push(`${at}: in a solid`);
        for (const [dx, dz] of [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) {
          if (ph.waterAt(x + dx, z + dz)) bad.push(`${at}: water`);
          // (the bank's own slope is 18 degrees: 0.17 m)
          if (Math.abs(ph.terrainHeight(x + dx, z + dz) - y) > 0.25) bad.push(`${at}: steep, ${(ph.terrainHeight(x + dx, z + dz) - y).toFixed(2)} m in half a metre`);
        }
      }
    }
    expect([...new Set(bad)]).toEqual([]);
    expect(apart(BOX, RONIN)).toBeGreaterThanOrEqual(24);
    expect(apart(BOX, spot(...SPLIT))).toBeGreaterThanOrEqual(30);
  });

  it('THE FIRE STANDS FREE: on dry ground, 3 m and more from every solid, tent, tree and shrub; seen from the crossing', () => {
    const fires = on.decor.filter((d) => d.kind === 'campfire' && Math.hypot(d.pos.x - FX, d.pos.z - FZ) < 12);
    expect(fires.map((d) => [d.pos.x, d.pos.z])).toEqual([[FX, FZ]]);
    for (let a = 0; a < 16; a++) expect(ph.waterAt(FX + Math.cos((a * Math.PI) / 8), FZ + Math.sin((a * Math.PI) / 8)), 'water within 1 m of it').toBeNull();
    const near = on.solids.map((s) => ({ s, d: apart(spot(FX, FZ), { x0: s.box.min.x, z0: s.box.min.z, x1: s.box.max.x, z1: s.box.max.z }) })).filter((q) => q.d < 3);
    expect(near.map((q) => `${q.s.tag ?? q.s.material} #${q.s.id} ${q.d.toFixed(2)} m`)).toEqual([]);
    const plants = on.decor.filter((d) => ['maple', 'pine', 'blossom', 'bamboo', 'grass', 'reeds', 'rock'].includes(d.kind) && Math.hypot(d.pos.x - FX, d.pos.z - FZ) < 3);
    expect(plants.map((d) => `${d.kind} #${d.id}`)).toEqual([]);
    // (the tents are drawn only: their footprint as drawn, turned with them)
    const tents = on.decor.filter((d) => d.tag === 'bandit-tent' && Math.hypot(d.pos.x - FX, d.pos.z - FZ) < 12);
    expect(tents.length).toBe(PRE_RONIN_CAMP.tents.at.length);
    const [across, along] = PRE_RONIN_CAMP.tents.half;
    for (const d of tents) {
      const [dx, dz] = [FX - d.pos.x, FZ - d.pos.z];
      const u = Math.abs(dx * Math.cos(d.yaw) - dz * Math.sin(d.yaw));
      const v = Math.abs(dx * Math.sin(d.yaw) + dz * Math.cos(d.yaw));
      expect(Math.hypot(Math.max(u - across * d.scale, 0), Math.max(v - along * d.scale, 0)), `the tent at (${d.pos.x}, ${d.pos.z})`).toBeGreaterThanOrEqual(3);
    }
    const flame = { x: FX, y: ph.terrainHeight(FX, FZ) + 1.2, z: FZ };
    const sees = (x: number, z: number) => ph.lineOfSight({ x, y: ph.terrainHeight(x, z) + 1.6, z }, flame);
    console.log(`PRE-RONIN CAMP: the fire is ${sees(...SPLIT) ? '' : 'NOT '}seen from the fork (${SPLIT.join(', ')})`);
    expect(sees(57, 296), 'from the near bank').toBe(true);
  });

  it('NOBODY FOLLOWS: the real player wakes the camp and sprints up the trail onto the ronin\'s ground; not one leaves the box', () => {
    const start = { x: 81.8, y: ph.groundHeight(81.8, 306.6).y, z: 306.6 };
    const lv: Level = { ...on, spawns: { ...on.spawns, player: start, playerYaw: 0, enemies: campOf(on).map((e) => ({ ...e })) } };
    const sim = new Sim(lv);
    const p = components.createPlayer(sim, lv);
    components.spawnEnemies(sim, lv);
    const { health } = p as unknown as { health: { max: number; hp: number } };
    const reds = sim.actors.filter((a) => a !== (p as unknown as Actor));
    expect(reds.length).toBe(4);
    const awake = new Set<number>();
    sim.events.on('awareness', (e) => { if (e.level === 'alert') awake.add(e.enemyId); });
    const strays = new Set<string>();
    const step = (inp = emptyInput()) => {
      health.hp = health.max;
      sim.step(inp, FIXED_DT);
      for (const a of reds) if (!inBox(a.pos)) strays.add(`${a.id} at (${a.pos.x.toFixed(1)}, ${a.pos.z.toFixed(1)})`);
    };
    for (let n = 0; n < 60 * 15 && !awake.size; n++) step();
    expect(awake.size, 'the camp wakes').toBeGreaterThan(0);

    const trail = farBankTrail()[0];
    const near = (x: number, z: number) => trail.reduce((b, q, i) => (Math.hypot(q[0] - x, q[1] - z) < Math.hypot(trail[b][0] - x, trail[b][1] - z) ? i : b), 0);
    const way: XZ[] = [...trail.slice(near(86, 312), near(90, 342)).filter((_, i) => i % 3 === 0), [90, 342]];
    let i = 0;
    for (let n = 0; n < 60 * 60 && i < way.length; n++) {
      const [dx, dz] = [way[i][0] - p.pos.x, way[i][1] - p.pos.z];
      if (Math.hypot(dx, dz) < 1.6) { i++; continue; }
      const inp = emptyInput();
      inp.cameraYaw = Math.atan2(dx, dz);
      inp.move = { x: 0, y: 1 };
      inp.down.forward = inp.down.sprint = true;
      inp.held.sprint = n * FIXED_DT;
      step(inp);
    }
    expect(i, `he arrives; he is at (${p.pos.x.toFixed(1)}, ${p.pos.z.toFixed(1)})`).toBe(way.length);
    // (and 10 s more, on the ronin's ground)
    for (let n = 0; n < 60 * 10; n++) step();
    expect([...strays]).toEqual([]);
  }, T);

  it('SWITCHED OFF: no fire, no tent, no crate, no new red; 2108 stands at (87, 312) again, and every other enemy is the same in both', () => {
    expect(campOf(off).map((e) => [e.id, e.groupId, e.pos.x, e.pos.z, e.patrol, e.guardBox])).toEqual([[2108, 234, 87, 312, undefined, undefined]]);
    expect(off.decor.filter((d) => (d.kind === 'campfire' || d.tag === 'bandit-tent') && Math.hypot(d.pos.x - FX, d.pos.z - FZ) < 12)).toEqual([]);
    const crates = (l: Level) => l.solids.filter((s) => s.tag === 'crate' && apart(spot(FX, FZ), { x0: s.box.min.x, z0: s.box.min.z, x1: s.box.max.x, z1: s.box.max.z }) < 12).length;
    expect([crates(on), crates(off)]).toEqual([PRE_RONIN_CAMP.crates.length, 0]);
    expect(off.zones.filter((z) => z.tag === PRE_RONIN_CAMP.growthTag)).toEqual([]);
    const others = (l: Level) => l.spawns.enemies.filter((e) => !IDS.includes(e.id));
    expect(others(on)).toEqual(others(off));
  });
});
