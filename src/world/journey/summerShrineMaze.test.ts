// The River shrine on the trail before the walled village's bridge (summerFights.ts `shrines.outside`), with the bridge guard in: the Mechanics
// Lead's conditions of 2026-12-22. Every printed row starts with `SHRINE`. With the gate keepers on it stands behind the main gate instead:
// summerKeepers.test.ts holds that one, and here only that nothing of the old place is left.
import { afterEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { denseDepth } from '../../mechanics/shared/growth';
import { buildJourney } from '../ascent/journey';
import { ownLanternBody } from './lanternBodies';
import { SUMMER_KEEPERS, TOWN_FIGHTS } from './summerFights';
import { TOWN_ROAD } from './summerRoad';
import { SUMMER_TOWN } from './summerTown';
import { summerSwitches } from './summerWood';

const undo: (() => void)[] = [];
const keep = SUMMER_KEEPERS as { on: boolean };
const keepWas = keep.on;
afterEach(() => { while (undo.length) undo.pop()!(); keep.on = keepWas; });
const GUARD = [2046, 2047, 2048];
const CAMP2 = [2040, 2041, 2042];
const NEAR = [...GUARD, ...CAMP2];
const S = TOWN_FIGHTS.shrines.outside;
const far = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

describe('the River shrine', () => {
  for (const seed of [1, 8]) it(`seed ${seed}: beside the trail, dry, clear, and quiet for a man who comes back there`, () => {
    undo.push(summerSwitches(true));
    keep.on = false;
    const l = buildJourney(seed);
    const c = l.checkpoints.find((q) => q.name === S.name)!;
    // (the ground and the sight lines without the shrine's own lantern, by its number; the player below has it)
    const own = ownLanternBody(l, c), ph = new PhysicsWorld({ ...l, solids: l.solids.filter((q) => q.id !== own) });
    expect([c.pos.x, c.pos.z, c.shrine]).toEqual([...S.at, true]);
    const trail = TOWN_ROAD.map(([x, z]) => ({ x, z }));
    const off = Math.min(...trail.map((p) => far(p, c.pos)));
    const guards = l.spawns.enemies.filter((e) => GUARD.includes(e.id)).map((e) => far(e.pos, c.pos));
    // (free ground 3 m round it: no wall, no water)
    let near = 0;
    for (let a = 0; a < 16; a++) {
      const [x, z] = [c.pos.x + 3 * Math.cos((a * Math.PI) / 8), c.pos.z + 3 * Math.sin((a * Math.PI) / 8)];
      const eye = { x: c.pos.x, y: c.pos.y + 1, z: c.pos.z };
      if (ph.waterAt(x, z) || !ph.lineOfSight(eye, { x, y: ph.terrainHeight(x, z) + 1, z })) near++;
    }
    console.log(`SHRINE seed ${seed}: ${off.toFixed(1)} m from the trail's middle; the guard ${guards.map((d) => d.toFixed(1)).join(', ')} m; ${far(c.pos, { x: SUMMER_TOWN.main.x, z: 137.5 }).toFixed(0)} m from the main gate; ${near} of 16 ways out blocked or wet`);
    expect(guards.length).toBe(3);
    // (the level check's own rule: nobody posted has a line to it within 30 m; the bridge guard ahead, the second bandit camp behind)
    const chest = { x: c.pos.x, y: c.pos.y + 1.2, z: c.pos.z };
    const sees = l.spawns.enemies.filter((e) => far(e.pos, c.pos) < 30 && ph.lineOfSight({ x: e.pos.x, y: e.pos.y + 1.55, z: e.pos.z }, chest)).map((e) => `${e.id} from ${far(e.pos, c.pos).toFixed(1)} m`);
    expect(sees, 'a line to it within 30 m').toEqual([]);
    const camp = l.spawns.enemies.filter((e) => CAMP2.includes(e.id)).map((e) => far(e.pos, c.pos));
    expect(camp.length).toBe(3);
    // (he cannot run past without seeing it: in sight from the trail over the last 12 m before it; and he wakes facing the way on)
    const here = trail.reduce((b, p, i) => (far(p, c.pos) < far(trail[b], c.pos) ? i : b), 0);
    const blind = trail.slice(here - 12, here).filter((p) => !ph.lineOfSight({ x: p.x, y: ph.terrainHeight(p.x, p.z) + 1.6, z: p.z }, chest));
    expect(blind.map((p) => `(${p.x}, ${p.z})`), 'hidden from the trail before it').toEqual([]);
    const on = trail[here + 8];
    const turn = Math.abs(((c.yaw! - Math.atan2(on.x - c.pos.x, on.z - c.pos.z) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
    expect(turn, 'he wakes facing the way on').toBeLessThan(0.6);
    console.log(`SHRINE seed ${seed}: the second bandit camp ${camp.map((d) => d.toFixed(1)).join(', ')} m; he wakes ${((turn * 180) / Math.PI).toFixed(0)} deg off the way on`);
    expect(off).toBeLessThan(2.5);
    expect(near).toBe(0);

    // he is put back there, stands still for 30 s, then goes 5 m up the trail at a run (louder than a walk)
    l.spawns.player = { ...c.pos };
    l.spawns.playerYaw = c.yaw!;
    const sim = new Sim(l, { activation: true });
    const player = components.createPlayer(sim, l) as unknown as Actor;
    components.spawnSome(sim, l, l.spawns.enemies.filter((e) => NEAR.includes(e.id)));
    const foes = (sim.actors as Actor[]).filter((a) => NEAR.includes(a.id));
    const awake = () => foes.filter((a) => a.awareness() !== 'unaware').map((a) => `${a.id} ${a.awareness()}`);
    const noticed: string[] = [];
    for (let k = 0; k < 30 / FIXED_DT && !noticed.length; k++) {
      sim.step(emptyInput(), FIXED_DT);
      noticed.push(...awake().map((q) => `${q} after ${(k * FIXED_DT).toFixed(1)} s standing`));
    }
    let k = trail.reduce((b, p, i) => (far(p, c.pos) < far(trail[b], c.pos) ? i : b), 0) + 1;
    let gone = 0;
    for (let n = 0; n < 600 && gone < 5 && !noticed.length; n++) {
      if (far(trail[k], player.pos) < 0.8) k++;
      const was = { ...player.pos };
      const inp = emptyInput();
      inp.cameraYaw = Math.atan2(trail[k].x - was.x, trail[k].z - was.z);
      inp.move = { x: 0, y: 1 };
      inp.down.forward = true;
      sim.step(inp, FIXED_DT);
      gone += far(was, player.pos);
      noticed.push(...awake().map((q) => `${q} after ${gone.toFixed(1)} m up the trail`));
    }
    console.log(`SHRINE seed ${seed}: noticed by ${noticed.join(', ') || 'nobody'}; went ${gone.toFixed(1)} m`);
    expect(noticed).toEqual([]);
    expect(gone).toBeGreaterThanOrEqual(5);
  }, 240_000);

  for (const seed of [1, 8]) it(`seed ${seed}, the keepers on: gone from here, lantern and all; the wood closes there and the road stays`, () => {
    undo.push(summerSwitches(true));
    keep.on = true;
    const l = buildJourney(seed);
    const ph = new PhysicsWorld(l);
    const at = { x: S.at[0], z: S.at[1] };
    expect(l.checkpoints.filter((q) => q.name === S.name || q.name === S.was).map((q) => q.name)).toEqual([]);
    expect(l.checkpoints.filter((q) => far(q.pos, at) < 10).map((q) => q.name)).toEqual([]);
    expect(l.decor.filter((d) => d.tag === 'resume-shrine' && far(d.pos, at) < 10).length, 'its lantern').toBe(0);
    // (growth again within the old shrine's 3.5 m, off the road)
    let [grown, open] = [0, 0];
    for (let dx = -3.5; dx <= 3.5; dx += 0.5) for (let dz = -3.5; dz <= 3.5; dz += 0.5) {
      if (Math.hypot(dx, dz) > 3.5) continue;
      const q = { x: at.x + dx, y: ph.terrainHeight(at.x + dx, at.z + dz), z: at.z + dz };
      if (denseDepth({ level: l, physics: ph }, q) > 0) grown++;
      else open++;
    }
    const inRoad = TOWN_ROAD.filter(([x, z]) => denseDepth({ level: l, physics: ph }, { x, y: ph.terrainHeight(x, z), z }) > 0);
    console.log(`SHRINE seed ${seed}, the keepers on: round its old place ${grown} half-metre cells in the growth, ${open} open`);
    expect(grown).toBeGreaterThan(0);
    expect(inRoad, 'growth on the road').toEqual([]);
  }, 240_000);
});
