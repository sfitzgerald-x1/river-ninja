import { describe, expect, it } from 'vitest';
import { Raycaster, Vector3 } from 'three';
import { winterCave } from '../../render/world/winterCave';
import { ThirdPersonCamera, cameraPasses } from '../../core/camera';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { Finds } from '../../game/finds';
import { applySaveToLevel, parseSave } from '../../game/runSave';
import { inQuiet } from '../../mechanics/phantom/hunt';
import { createPlayer } from '../../mechanics/player';
import { buildJourney } from '../ascent/journey';
import { WINTER_CAVE as C } from './winterCave';

const point = (x: number, z: number, h = 0) => ({ x, y: C.floor + h, z });
function walk(l: Level) {
  const sim = new Sim(l),
    camera = new ThirdPersonCamera();
  const p = createPlayer({ spawn: point(-37, 650), yaw: 0 });
  sim.add(p);
  const finds = Finds.of(l, null, l.finds!.length);
  const stone = C.stone;
  const mesh = winterCave(l.solids.filter((s) => s.group === C.group));
  const ray = new Raycaster();
  const from = new Vector3(),
    dir = new Vector3();
  let frames = 0,
    clips = 0,
    minBoom = Infinity;
  for (const [x, z] of [
    [-37, 664.5],
    [-38.5, 666],
    [-49, 666],
    [-52, 671.2],
    [stone.x, stone.z],
    [-51, 671],
    [-50, 674.2],
    [-50, 666],
    [-39, 666],
    [-37, 664],
    [-37, 650],
  ]) {
    for (let i = 0; i < 360; i++) {
      const dx = x - p.pos.x,
        dz = z - p.pos.z;
      if (x === stone.x ? finds.takenIds().includes(704) : Math.hypot(dx, dz) < 0.36) break;
      const input = emptyInput();
      input.cameraYaw = Math.atan2(dx, dz);
      input.move.y = 1;
      sim.step(input, FIXED_DT);
      finds.step(p, sim.physics, sim.events);
      camera.yaw = input.cameraYaw;
      camera.follow(p.pos, FIXED_DT, sim.physics, { passes: cameraPasses });
      const a = camera.position,
        b = camera.target;
      minBoom = Math.min(minBoom, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
      // The last 30 cm before a collision box can still contain a painted
      // lip or icicle. Test the actual triangles, not only the boxes.
      ray.far = from.copy(b).distanceTo(a);
      ray.set(from, dir.copy(a).sub(from).normalize());
      if (sim.physics.raycast(b, a, cameraPasses) || ray.intersectObject(mesh).length) clips++;
      frames++;
    }
    if (x === stone.x) expect(finds.takenIds()).toEqual([704]);
    else expect(Math.hypot(x - p.pos.x, z - p.pos.z), `stuck at ${JSON.stringify(p.pos)}, goal ${x},${z}`).toBeLessThan(0.36);
  }
  mesh.geometry.dispose();
  mesh.material.dispose();
  expect(clips).toBe(0);
  return { frames, clips, minBoom };
}
function oldSave(l: Level, seed: number, taken: boolean) {
  const key = { level: 'journey', seed };
  const saved = parseSave(
    JSON.stringify({
      ...key,
      v: 1,
      edition: 8,
      shrines: [],
      shrine: null,
      pose: null,
      time: 12,
      kills: 0,
      deaths: 0,
      bosses: 0,
      beaten: [],
      rung: [],
      abilities: [],
      killed: [],
      counted: [],
      spent: [],
      savedAt: 1,
      finds: taken ? [701, 704] : [701],
    }),
    key
  )!;
  expect(saved).not.toBeNull();
  const level = { ...l, spawns: { ...l.spawns } };
  applySaveToLevel(level, saved);
  expect(level.finds!.map((f) => f.id).sort()).toEqual(taken ? [702, 703] : [702, 703, 704]);
  const f = Finds.of(level, saved, l.finds!.length);
  expect(f.takenIds().sort()).toEqual(saved.finds);
  if (!taken) expect(level.finds!.find((f) => f.id === 704)?.pos).toEqual(C.stone);
}

describe('D5 • behind the snow canes', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: walk in, collect 704, visit the niche and walk out; the cliff is still sealed`, () => {
      const l = buildJourney(seed),
        ph = new PhysicsWorld(l);
      oldSave(l, seed, true);
      oldSave(l, seed, false);
      const quiet = l.hunts!.find((h) => h.id === 1)!.quiet!;
      for (const [x, z] of [
        [-37, 656],
        [-37, 660],
        [-37, 666],
        [-44, 666],
        [-50, 674.2],
        [-55.1, 671.2],
      ])
        expect(inQuiet(quiet, x, z)).toBe(true);
      expect(inQuiet(quiet, -37, 650)).toBe(false);
      for (const x of [-36, -37, -39])
        for (const z of [664, 666, 668])
          for (const h of [1.6, 3.11]) {
            const from = point(x, z, h);
            expect(ph.lineOfSight(from, point(-50, 674.2, 1.6)), 'niche exposed').toBe(false);
          }
      expect(ph.lineOfSight(point(-50, 674.2, 1), point(-50, 666, 1))).toBe(true);
      // A vertical and two horizontal sections through the finished collision,
      // including all the joints. The entrance is the only open surface.
      let holes = 0;
      for (let x = -60; x <= -32; x += 0.25)
        for (let z = 658; z <= 678; z += 0.25) {
          if (ph.groundHeight(x, z).y < 78.49) holes++;
          if (x >= -54.5 && x <= -45.2 && z >= 662 && z <= 672 && ph.groundHeight(x, z, C.floor + 3).y !== C.floor) holes++;
        }
      for (const h of [0.1, 1.7, 3.1]) {
        for (let z = 663.5; z <= 668.5; z += 0.25) for (const x of [-64, -28]) if (ph.lineOfSight(point(-50, z, h), point(x, z, h))) holes++;
        for (let x = -56; x <= -34.5; x += 0.25) if (ph.lineOfSight(point(x, 666, h), point(x, 681, h))) holes++;
      }
      expect(holes).toBe(0);
      console.log('D5', seed, walk(l));
    }, 180_000);
});
