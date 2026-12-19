import * as T from 'three';
import { expect, it } from 'vitest';
import { BODY_SIZE } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world';
import { Waymarks } from './waymarks';

it.each([1, 42])('walks the player to every garden pagoda screen on Journey %i', seed => {
  const level = buildJourney(seed), physics = new PhysicsWorld(level);
  const tower = level.solids.find(s => s.tag === 'pagoda')!;
  const landmark = level.decor.find(d => d.kind === 'pagoda' && d.tag === 'landmark')!;
  // Include both emitters: the old axis-aligned box was hidden inside a
  // second, rotated facade that the player could walk straight through.
  const forms = new Waymarks(true);
  forms.solid(tower, physics.terrain);
  forms.decor(landmark, physics.terrain);
  const facade = new T.Mesh(forms.geometry(), new T.MeshBasicMaterial({ side: T.DoubleSide }));
  const { min, max } = tower.box;
  try {
    for (const axis of ['z', 'x'] as const) for (const sign of [1, -1]) {
      const along = axis === 'x' ? 'z' : 'x', face = sign > 0 ? min[axis] : max[axis];
      for (const f of [.5, .005, .15, .31, .46, .69, .85, .995]) {
        const pos = { x: 0, y: 0, z: 0 }, vel = { ...pos };
        pos[axis] = face - sign * 7;
        pos[along] = min[along] + f * (max[along] - min[along]);
        pos.y = physics.terrainHeight(pos.x, pos.z);
        const body = { pos, vel, ...BODY_SIZE.player };
        const ray = new T.Raycaster();
        ray.ray.direction.set(0, 0, 0)[axis] = sign;
        ray.ray.origin.copy(pos);
        for (let tick = 0; tick < 120; tick++) {
          vel[axis] = sign * 4;
          vel.y = -1;
          physics.moveAndCollide(body, 1 / 60);
        }
        const stop = pos[axis] + sign * body.radius;
        // Physics leaves a 1 mm skin between the body and its blocker.
        expect(Math.abs(stop - face)).toBeLessThan(.0011);
        for (let i = 1; i <= 34; i++) {
          ray.ray.origin.y = pos.y + body.height * i / 34;
          const hit = ray.intersectObject(facade, false)[0];
          expect(hit?.point[axis], `face ${axis}=${face}, ${along}=${pos[along]}, row ${i}`).toBeCloseTo(face, 4);
        }
      }
    }
  } finally {
    facade.geometry.dispose();
    facade.material.dispose();
  }
}, 120_000);
