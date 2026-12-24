import { beforeAll, afterAll, expect, it, vi } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Vector3 } from 'three';
import type { CharacterView } from '../../core/contract';
import { loadLibrary, type Library } from './library';
import { model, joints, type Joint } from './model';
import { Rig } from './pose';
import { KnightSkirt, panels } from './knightSkirt';

let library: Library;
beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async url =>
    new GLTFLoader().parseAsync(new Uint8Array(await fs.readFile('public' + url)).buffer, ''));
  library = await loadLibrary();
});
afterAll(() => {
  library.dispose();
  vi.restoreAllMocks();
});

function knight(): CharacterView & { towerEntranceS?: number } {
  return {
    id: 1, kind: 'ninja', ninjaClass: 'heavy', guard: 'deflect', height: 2.05,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0,
    anim: 'idle', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0,
    grounded: true, wallNormal: null, climbDir: null, hp: 5, maxHp: 5,
    invulnerable: false, hitFlash: 0, awareness: 'unaware', hidden: false, aim: null, targetId: null,
  };
}

it('separates every rigid panel from both thighs and knee courses', () => {
  const rig = new Rig(library, 'ninja', 'heavy'), skirt = new KnightSkirt(), v = knight();
  const geometry = model('ninja', 'heavy', true);
  const { position, swatch } = geometry.attributes;
  function vertices(joint: Joint) {
    const points: Vector3[] = [];
    for (let i = 0; i < position.count; i++) {
      if (joints[swatch.getX(i)] !== joint) continue;
      const p = new Vector3().fromBufferAttribute(position, i);
      if (!joint.startsWith('shin') || p.y < .19) points.push(p);
    }
    expect(points.length).toBeGreaterThan(0);
    return { matrix: rig.parts[joint].matrixWorld, points };
  }
  const plates = panels.map(([j]) => vertices(j));
  const legs = (['thighL', 'thighR', 'shinL', 'shinR'] as const).map(vertices);
  const normal = new Vector3(), point = new Vector3(), diagonal = new Vector3();
  const minimum = plates.map(() => Infinity), peak = plates.map(() => 0);
  let frames = 0;
  function play(anim: CharacterView['anim'], ticks: number, speed = 0, turn = 0, lateral = 0) {
    for (let i = 1; i <= ticks; i++) {
      v.anim = anim;
      v.animTime = i / 60;
      v.animProgress = i / ticks;
      v.yaw += turn / 60;
      v.vel.x = Math.sin(v.yaw) * speed + Math.cos(v.yaw) * lateral;
      v.vel.z = Math.cos(v.yaw) * speed - Math.sin(v.yaw) * lateral;
      v.pos.x += v.vel.x / 60;
      v.pos.z += v.vel.z / 60;
      if (v.id === 3110) {
        const t = v.towerEntranceS = i / 60;
        const u = Math.max(0, Math.min(1, (t - .9) / .65));
        v.anim = u > 0 && u < 1 ? 'run' : 'idle';
        v.yaw = Math.atan2(-57.4, 18.1);
        v.pos = { x: 95.5 - 7.1 * u, y: 90.5, z: 843.5 + 4.4 * u };
        v.vel = { x: v.anim === 'run' ? -7.1 / .65 : 0, y: 0, z: v.anim === 'run' ? 4.4 / .65 : 0 };
      }
      rig.pose(v, 1 / 60);
      skirt.update(rig.parts, 1 / 60, rig.heavy?.stomp);
      frames++;
      // A separating axis bounds every triangle, including interiors.
      for (const [k, plate] of plates.entries()) {
        normal.setFromMatrixColumn(plate.matrix, 2).normalize();
        peak[k] = Math.max(peak[k], normal.angleTo(point.setFromMatrixColumn(rig.parts.hips.matrixWorld, 1)) * -1 + Math.PI / 2);
        diagonal.setFromMatrixColumn(plate.matrix, 0).normalize().multiplyScalar(k === 0 ? 1 : -1).add(normal).normalize();
        let inside = Infinity, seam = Infinity;
        for (const p of plate.points) {
          point.copy(p).applyMatrix4(plate.matrix);
          inside = Math.min(inside, point.dot(normal));
          if (k < 2) seam = Math.min(seam, point.dot(diagonal));
        }
        for (const leg of legs) {
          let outside = -Infinity, across = -Infinity;
          for (const p of leg.points) {
            point.copy(p).applyMatrix4(leg.matrix);
            outside = Math.max(outside, point.dot(normal));
            if (k < 2) across = Math.max(across, point.dot(diagonal));
          }
          const gap = k < 2 ? Math.max(inside - outside, seam - across) : inside - outside;
          minimum[k] = Math.min(minimum[k], gap);
        }
      }
    }
  }
  v.id = 3110;
  play('idle', 240);
  Object.assign(v, knight(), { towerEntranceS: undefined });
  play('idle', 20);
  play('walk', 120, 2.4);
  play('walk', 60, 0, 1.5, 2);
  play('walk', 60, 0, -1.5, -2);
  play('walk', 60, 0, 4);
  play('walk', 60, 3.6);
  play('idle', 24);
  for (const [anim, cue, tell, active, recovery] of [
    ['slam', 'slam', 48, 8, 78], ['sweep', 'sweep', 42, 9, 60],
    ['thrust', 'thrust', 36, 12, 66], ['shove', 'slash', 36, 6, 36],
  ] as const) {
    v.guard = 'heavy';
    v.telegraph = cue;
    play('windup', tell);
    v.telegraph = undefined;
    play(anim, active, anim === 'thrust' ? 20.5 : 4);
    v.guard = 'light';
    play('recover', recovery);
  }
  v.grounded = false;
  play('fall', 24, 4);
  v.grounded = true;
  play('slam', 8);
  play('rush', 30, 3.6);
  play('sweep', 9);
  play('stagger', 30);
  v.guard = 'open';
  v.guardBroken = true;
  play('stagger', 48);
  v.hp = 0;
  play('dead', 90);
  expect(frames).toBeGreaterThan(1000);
  rig.dispose();
  geometry.dispose();
  expect(Math.min(...minimum)).toBeGreaterThanOrEqual(-.01);
  expect(Math.max(peak[0], peak[1])).toBeGreaterThan(.35);
}, 30000);
