import { beforeAll, afterAll, expect, it, vi } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Matrix4, Vector3 } from 'three';
import type { CharacterView } from '../../core/contract';
import { loadLibrary, type Library } from './library';
import { model, joints, type Joint } from './model';
import { Rig } from './pose';
import { hideSockets, Hide } from './hide';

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

it('parts the lieutenant’s hide below the belt without lifting the hip tabs', () => {
  const v: CharacterView = {
    id: 4, kind: 'ninja', ninjaClass: 'lieutenant', height: 1.9,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0,
    anim: 'walk', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0,
    grounded: true, wallNormal: null, climbDir: null, hp: 5, maxHp: 5,
    invulnerable: false, hitFlash: 0, awareness: 'unaware', hidden: false, aim: null, targetId: null,
  };
  const g = model(v.kind, 'lieutenant'), rig = new Rig(library, v.kind, 'lieutenant', g);
  const hide = new Hide(g), { position, swatch } = g.attributes;
  const inverse = new Matrix4(), local = new Matrix4(), belt = new Matrix4();
  const relative = new Vector3();
  function mesh(joint: Joint) {
    const rest: Vector3[] = [];
    for (let i = 0; i < position.count; i++) {
      if (joints[swatch.getX(i)] !== joint) continue;
      const p = new Vector3().fromBufferAttribute(position, i);
      if (!joint.startsWith('shin') || p.y <= .23) rest.push(p);
    }
    expect(rest.length).toBeGreaterThan(0);
    const points = rest.map(p => p.clone());
    return { points, rest, update() {
      local.multiplyMatrices(inverse, rig.parts[joint].matrixWorld);
      rest.forEach((p, i) => points[i].copy(p).applyMatrix4(local));
    } };
  }
  const legs = (['thighL', 'thighR', 'shinL', 'shinR'] as const).map(mesh);
  const panels = hideSockets.map(mesh);
  expect(panels.map(p => p.points.length)).toEqual([56, 56, 84, 84]);
  for (const [k, panel] of panels.slice(0, 2).entries()) {
    // Measure the face seen from the front, not the edge-on loft radius.
    const width = (ring: number) => Math.abs(panel.rest[ring * 7].x - panel.rest[ring * 7 + 3].x);
    expect(width(1)).toBeGreaterThan(.095);
    expect(width(5)).toBeGreaterThan(.065);
    let brown = 0;
    for (let i = 0; i < swatch.count; i++)
      if (joints[swatch.getX(i)] === hideSockets[k] && swatch.getY(i) === 11) brown++;
    expect(brown).toBe(28);
  }
  const down = new Vector3(0, -1, 0), axis = new Vector3(), drop = new Vector3();
  let angle = 0, top = -Infinity, swing = 0, gap = Infinity, frames = 0;
  const walkWidths: number[] = [];
  let strideReach = 0;
  function play(anim: CharacterView['anim'], ticks: number, speed = 0, turn = 0) {
    v.anim = anim;
    for (let i = 0; i < ticks; i++) {
      v.animTime = i / 60;
      v.animProgress = i / ticks;
      v.yaw += turn / 60;
      v.pos.x += (v.vel.x = Math.sin(v.yaw) * speed) / 60;
      v.pos.z += (v.vel.z = Math.cos(v.yaw) * speed) / 60;
      rig.pose(v, 1 / 60, 1 / 60, ++frames / 60);
      hide.update(rig.parts, 1 / 60);
      inverse.copy(rig.parts.hips.matrixWorld).invert();
      belt.copy(rig.parts.sash.matrixWorld).invert().multiply(rig.parts.hips.matrixWorld);
      legs.forEach(l => l.update());
      for (const [k, panel] of panels.entries()) {
        panel.update();
        const { points, rest } = panel;
        if (k < 2 && anim === 'walk') walkWidths.push(Math.abs(points[7].x - points[10].x));
        for (let j = 0; j < points.length; j++) {
          top = Math.max(top, relative.copy(points[j]).applyMatrix4(belt).y);
          if (k < 2 && j >= 28) swing = Math.max(swing, points[j].distanceTo(rest[j]));
          // The tip used to stick out past the raised knee, edge-on to the camera.
          if (k < 2 && j >= 21 && j < 28 && (anim === 'walk' || anim === 'run'))
            strideReach = Math.max(strideReach, Math.abs(points[j].x));
        }
        // Measure each hanging strip from its top ring to the tip, not
        // just the socket rotation. A lateral shear can also make a tutu.
        for (let j = 0; j < points.length; j += 28) {
          drop.set(0, 0, 0);
          for (let a = 0; a < 6; a++) drop.add(points[j + 21 + a]).sub(points[j + a]);
          angle = Math.max(angle, drop.transformDirection(rig.parts.hips.matrixWorld).angleTo(down));
        }
        // Project the actual posed surfaces, independent of the contact calculation.
        for (const leg of legs) {
          let best = -Infinity;
          for (const y of [.11, .4, .67, .87]) for (const q of [-.55, -.25, 0, .35, 1, 2, 4]) {
            axis.set((k % 2 ? -1 : 1) * (k < 2 ? 1 : q), y, k < 2 ? q : -1).normalize();
            let inside = Infinity, outside = -Infinity;
            for (const p of points) inside = Math.min(inside, p.dot(axis));
            for (const p of leg.points) outside = Math.max(outside, p.dot(axis));
            best = Math.max(best, inside - outside);
          }
          gap = Math.min(gap, best);
        }
      }
    }
  }
  play('walk', 130, 4);
  v.guard = 'deflect';
  v.awareness = 'alert';
  play('idle', 72);
  play('walk', 120, 1.8);
  play('walk', 60, 2.4, 1.5);
  play('run', 120, 6);
  play('idle', 24);
  for (const cue of ['slash', 'sweep'] as const) {
    v.guard = 'open';
    v.comboIndex = cue === 'slash' ? 0 : 1;
    v.telegraph = cue;
    play('windup', 36);
    v.telegraph = undefined;
    play('attack', cue === 'slash' ? 8 : 9, 4);
    play('recover', 42);
  }
  play('stagger', 30);
  v.guardBroken = true;
  play('stagger', 150);
  const walkWidth = walkWidths.sort((a, b) => a - b)[Math.floor(walkWidths.length / 2)];
  console.log({ frames, angle: angle * 180 / Math.PI, top, swing, gap, walkWidth, strideReach });
  rig.dispose();
  g.dispose();
  expect(walkWidth).toBeGreaterThan(.08);
  expect(strideReach).toBeLessThan(.36);
  expect(angle).toBeLessThan(Math.PI / 4);
  expect(top).toBeLessThan(.099); // centre of the braided belt
  expect(swing).toBeLessThan(.10);
  expect(gap).toBeGreaterThan(.002);
}, 30000);
