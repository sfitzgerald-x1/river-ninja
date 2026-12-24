import { beforeAll, afterAll, expect, it, vi } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Matrix3, Vector3 } from 'three';
import type { CharacterView } from '../../core/contract';
import { loadLibrary, type Library } from './library';
import { model, joints, type Joint } from './model';
import { Rig } from './pose';
import { armourSockets, sectors, WaistPanels } from './waistPanels';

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

function fighter(): CharacterView {
  return {
    id: 1, kind: 'shogun', boss: 'shogun', height: 2.5, stance: 'guard',
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0,
    anim: 'idle', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0,
    grounded: true, wallNormal: null, climbDir: null, hp: 5, maxHp: 5,
    invulnerable: false, hitFlash: 0, awareness: 'unaware', hidden: false, aim: null, targetId: null,
  };
}

it('keeps every Shogun waist section clear of both thighs and knees', () => {
  const v = fighter();
  const g = model(v.kind, 'shogun', true);
  const rig = new Rig(library, v.kind, 'shogun', g);
  const waist = new WaistPanels(g, joints);
  const { position, swatch } = g.attributes;
  function vertices(joint: Joint) {
    const points: Vector3[] = [];
    for (let i = 0; i < position.count; i++) {
      if (joints[swatch.getX(i)] !== joint) continue;
      const p = new Vector3().fromBufferAttribute(position, i);
      if (!joint.startsWith('shin') || p.y <= .23) points.push(p);
    }
    expect(points.length).toBeGreaterThan(0);
    return { matrix: rig.parts[joint].matrixWorld, points };
  }
  const plates = armourSockets.map((joint, i) => {
    const planes = sectors(i).map(axis => ({ axis, points: [] as Vector3[] }));
    const index = g.index!;
    for (let j = 0; j < index.count; j += 3) {
      if (joints[swatch.getX(index.getX(j))] !== joint) continue;
      const face = [0, 1, 2].map(k => new Vector3().fromBufferAttribute(position, index.getX(j + k)));
      const distance = (n: Vector3) => Math.min(...face.map(p => p.dot(n)));
      const plane = planes.reduce((a, b) => distance(a.axis) >= distance(b.axis) ? a : b);
      plane.points.push(...face);
    }
    return { ...vertices(joint), planes: planes.filter(p => p.points.length) };
  });
  // All 26 courses (14 split on centre).
  // This also catches accidentally sharing a slot with other costume pieces.
  expect(plates.reduce((n, p) => n + p.points.length, 0)).toBe(992);
  // Each moving upper edge has a matching pair of triangles tied to the sash.
  let ties = 0;
  for (let j = 0; j < g.index!.count; j += 3) {
    const names = [0, 1, 2].map(k => joints[swatch.getX(g.index!.getX(j + k))]);
    if (names[0] === 'hips' && names.some(n => armourSockets.some(s => s === n))) ties++;
  }
  expect(ties).toBe(2 * 8 * 8);
  const legs = (['thighL', 'thighR', 'shinL', 'shinR'] as const).map(vertices);
  const point = new Vector3(), normal = new Vector3(), rest = new Vector3();
  const transform = new Matrix3();
  const minimum = plates.map(() => Infinity);
  let frames = 0, peak = 0;
  function play(anim: CharacterView['anim'], ticks: number, speed = 0, turn = 0) {
    v.anim = anim;
    for (let i = 1; i <= ticks; i++) {
      v.animTime = i / 60;
      v.animProgress = i / ticks;
      if (v.footwork === 'engage') v.footworkT = v.animProgress;
      v.yaw += turn / 60;
      v.vel.x = Math.sin(v.yaw) * speed;
      v.vel.z = Math.cos(v.yaw) * speed;
      v.pos.x += v.vel.x / 60;
      v.pos.z += v.vel.z / 60;
      rig.pose(v, 1 / 60, 1 / 60, ++frames / 60);
      waist.update(rig.parts, 1 / 60);
      for (const [k, plate] of plates.entries()) for (const { axis, points } of plate.planes) {
        // Project the actual rendered vertices independently of the solver.
        // Separation of these extrema also bounds every triangle interior.
        rest.copy(axis);
        normal.copy(rest).applyNormalMatrix(transform.getNormalMatrix(plate.matrix));
        rest.applyNormalMatrix(transform.getNormalMatrix(rig.parts.hips.matrixWorld));
        peak = Math.max(peak, rest.angleTo(normal));
        let inside = Infinity;
        for (const p of points)
          inside = Math.min(inside, point.copy(p).applyMatrix4(plate.matrix).dot(normal));
        for (const leg of legs) {
          let outside = -Infinity;
          for (const p of leg.points)
            outside = Math.max(outside, point.copy(p).applyMatrix4(leg.matrix).dot(normal));
          minimum[k] = Math.min(minimum[k], inside - outside);
        }
      }
    }
  }

  v.footwork = 'engage';
  play('idle', 72);
  v.footwork = undefined;
  v.footworkT = undefined;
  v.awareness = 'alert';
  play('walk', 120, 1.8);
  play('walk', 60, 2.4, 1.5);
  play('run', 120, 6);
  play('idle', 24);
  for (const cue of ['slash', 'sweep'] as const) {
    v.comboIndex = cue === 'slash' ? 0 : 1;
    v.telegraph = cue;
    play('windup', 36);
    v.telegraph = undefined;
    play('attack', 21, 4);
    play('recover', 42);
  }
  play('stagger', 30);
  v.armourCracked = true;
  play('stagger', 150);
  expect(frames).toBe(774);
  rig.dispose();
  g.dispose();
  expect(Math.min(...minimum)).toBeGreaterThan(.0019);
  expect(peak).toBeGreaterThan(.1);
}, 30000);
