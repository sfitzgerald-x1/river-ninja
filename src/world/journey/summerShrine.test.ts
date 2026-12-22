// The River shrine on the trail before the walled village's bridge (summerFights.ts `shrines.outside`), with the bridge guard in: the Mechanics
// Lead's conditions of 2026-12-22. Every printed row starts with `SHRINE`.
import { afterEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../ascent/journey';
import { FALLS_HILL_ON } from '../fallsHill';
import { RING_GROUND_ON } from '../ringGround';
import { TOWN_FIGHTS } from './summerFights';
import { TOWN_ROAD } from './summerRoad';
import { SUMMER_TOWN, SUMMER_TOWN_ON } from './summerTown';
import { SUMMER_WOOD_ON } from './summerWood';

const SWITCHES = [SUMMER_TOWN_ON, SUMMER_WOOD_ON, RING_GROUND_ON, FALLS_HILL_ON];
const WERE = SWITCHES.map((s) => s.on);
afterEach(() => SWITCHES.forEach((s, k) => { s.on = WERE[k]; }));
const GUARD = [2046, 2047, 2048];
const S = TOWN_FIGHTS.shrines.outside;
const far = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

describe('the River shrine', () => {
  for (const seed of [1, 8]) it(`seed ${seed}: beside the trail, dry, clear, and quiet for a man who comes back there`, () => {
    for (const s of SWITCHES) s.on = true;
    const l = buildJourney(seed);
    const ph = new PhysicsWorld(l);
    const c = l.checkpoints.find((q) => q.name === S.name)!;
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
    expect(Math.min(...guards)).toBeGreaterThan(20);
    expect(off).toBeLessThan(2.5);
    expect(near).toBe(0);

    // he is put back there, stands still for 30 s, then goes 5 m up the trail at a run (louder than a walk)
    l.spawns.player = { ...c.pos };
    l.spawns.playerYaw = c.yaw!;
    const sim = new Sim(l, { activation: true });
    const player = components.createPlayer(sim, l) as unknown as Actor;
    components.spawnSome(sim, l, l.spawns.enemies.filter((e) => GUARD.includes(e.id)));
    const foes = (sim.actors as Actor[]).filter((a) => GUARD.includes(a.id));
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
});
