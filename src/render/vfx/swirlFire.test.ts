import * as T from 'three';
import { expect, it } from 'vitest';
import type { CharacterView } from '../../core/contract';
import { BreathAura } from './breathAura';
import { LowFire } from './lowFire';

function setup(mobile = false) {
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera();
  const aura = new BreathAura(scene, mobile);
  const mesh = scene.children[0] as T.Mesh;
  const player = { hp: 3, anim: 'chargeWindup', grounded: true, pos: { x: 0, y: 1, z: 0 }, yaw: 0 } as CharacterView;
  const blade = { grip: { x: 1, y: 2, z: 0 }, tip: { x: 2, y: 2, z: 0 } };
  const radii: number[] = [];
  const fire = new LowFire(scene);
  function draw(dt: number, level?: 1 | 2 | 3) {
    radii.length = 0;
    fire.clear();
    aura.begin(dt, camera, player, undefined);
    aura.swordFire(
      dt,
      { ...player, swirlFire: level },
      blade,
      (x, z, y) => {
        radii.push(Math.hypot(x, z));
        return { y, normal: { x: 0, y: 1, z: 0 } };
      },
      fire,
    );
    aura.finish();
    return mesh.visible ? mesh.geometry.drawRange.count : 0;
  }
  return { aura, mesh, draw, player, radii, camera, fire };
}

it('charges on the blade as well as at the feet, scaling with level; ordinary releases have no fire', () => {
  const { aura, draw, mesh, player } = setup();
  aura.releaseWave({ ownerId: 1, charge: 1, pos: player.pos, radius: 3.8 });
  expect(draw(0.01)).toBe(0);
  const a = draw(0.01, 1),
    b = draw(0.01, 2),
    c = draw(0.01, 3);
  expect(c).toBeGreaterThan(b);
  expect(b).toBeGreaterThan(a);
  const p = mesh.geometry.getAttribute('position');
  expect(p.getY(0)).toBeGreaterThanOrEqual(2);
  expect(p.getY(4)).toBeLessThan(1.5);
  expect(draw(0.016)).toBe(0);
});

it.each([5, 6.5, 8])('moves to the %s m rim in a quarter second then holds the floor and fades', (radius) => {
  const { aura, draw, player, radii, fire } = setup();
  aura.releaseWave({ ownerId: 1, charge: 1, pos: player.pos, radius: 3.8, groundY: 1, fireLevel: 3, fireRadius: radius, fireDuration: 0.9 });
  player.pos.x = 22;
  draw(0.125);
  expect(Math.max(...radii)).toBeCloseTo(radius / 2, 0);
  const lit = draw(0.125);
  expect(Math.max(...radii)).toBeCloseTo(radius, 0);
  expect(Math.min(...radii)).toBeCloseTo(3.8, 0);
  expect(fire.count).toBeGreaterThan(96);
  const ash = draw(0.8);
  expect(fire.count).toBe(0);
  expect(radii).toHaveLength(0);
  expect(ash).toBeGreaterThan(0);
  expect(ash).toBeLessThan(lit);
  expect(draw(1.2)).toBe(0);
});

it('shares the held ball batch and stays within the phone burst triangle count', () => {
  const { aura, draw, player, camera, mesh, fire } = setup(true);
  const hand = new T.Vector3(0, 2, 0);
  aura.begin(0.016, camera, player, { level: 3, holding: true, progress: 1 }, hand);
  aura.launch(2, hand, new T.Vector3(0, 0, 20));
  aura.begin(0.016, camera, player, undefined);
  aura.finish();
  const burst = mesh.geometry.drawRange.count;
  aura.clear();
  aura.releaseWave({ ownerId: 1, charge: 1, pos: player.pos, radius: 3.8, groundY: 1, fireLevel: 3, fireRadius: 8, fireDuration: 0.9 });
  expect(draw(0.25)).toBeLessThanOrEqual(burst);
  expect(fire.count).toBe(0);
  aura.clear();
  expect(draw(0.03)).toBe(0);
});
