import { describe, it, expect } from 'vitest';
import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { InkCharacterRenderer } from './index';
import { Rig } from './pose';
import { model } from './model';
import { Scarf } from './scarf';
import { brushTexture, washes } from './paint';

function hero(): CharacterView {
  return {
    id: 1,
    kind: 'player',
    pos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    yaw: 0,
    anim: 'idle',
    animTime: 0,
    animProgress: 0,
    comboIndex: 0,
    charge: 0,
    grounded: true,
    wallNormal: null,
    climbDir: null,
    height: 1.7,
    hp: 5,
    maxHp: 5,
    invulnerable: false,
    hitFlash: 0,
    awareness: 'unaware',
    hidden: false,
    aim: null,
    targetId: null,
  };
}

describe('3D character renderer', () => {
  it.each([30, 60, 144])('keeps cloth trailing and attached across turns and teleport at %i Hz', (hz) => {
    const v = hero(),
      scarf = new Scarf(washes(brushTexture()), true, false);
    const neck = new T.Vector3(0, 1, 0);
    for (let i = 0; i < hz * 2; i++) {
      v.vel.z = i < hz ? 10 : -10;
      neck.z += v.vel.z / hz;
      scarf.update(v, neck, i < hz ? 0 : Math.PI, 1 / hz, i / hz);
      expect(scarf.points[0].distanceTo(neck)).toBeLessThan(0.0001);
      expect(scarf.points.every((p) => p.y > 0.09 && p.distanceTo(neck) < 3.1)).toBe(true);
      if (i === hz - 1) expect(scarf.points.at(-1)!.z).toBeLessThan(neck.z - 2.1);
    }
    expect(scarf.points.at(-1)!.z).toBeGreaterThan(neck.z + 2.1);
    neck.x = 200;
    scarf.update(v, neck, 0, 15, 3);
    expect(scarf.points.every((p) => p.distanceTo(neck) < 3.1)).toBe(true);
    const old = scarf.points.map((p) => p.clone());
    scarf.update(v, neck, 0, 0, 3);
    expect(scarf.points).toEqual(old);
  });
  it('aligns the climb to the wall and throws along world aim', () => {
    const r = new Rig(),
      v = hero();
    v.anim = 'climb';
    v.wallNormal = { x: 1, y: 0, z: 0 };
    r.pose(v, 0.016);
    expect(Math.sin(r.yaw)).toBeCloseTo(-1);
    v.anim = 'throw';
    v.aim = { x: 0.6, y: 0.8, z: 0 };
    v.animProgress = 0.56;
    r.pose(v, 0.016);
    const hand = new T.Vector3().setFromMatrixPosition(r.parts.handR.matrixWorld);
    const start = new T.Vector3().setFromMatrixPosition(r.parts.upperR.matrixWorld);
    expect(
      hand
        .sub(start)
        .normalize()
        .applyAxisAngle(new T.Vector3(0, 1, 0), r.yaw)
        .dot(v.aim),
    ).toBeCloseTo(1);
  });
  it('lowers neck and crown while keeping feet planted for low actions', () => {
    const r = new Rig(),
      v = hero();
    v.height = 1.05;
    const { position, swatch } = model('player').attributes;
    const point = new T.Vector3();
    for (const a of ['crouch', 'slide', 'sneak', 'throw', 'hurt', 'idle'] as const) {
      v.anim = a;
      r.pose(v, 0.016);
      let top = -Infinity,
        bottom = Infinity,
        lowest = 0;
      for (let i = 0; i < position.count; i++) {
        const y = point.fromBufferAttribute(position, i).applyMatrix4(r.matrices[swatch.getX(i)]).y;
        top = Math.max(top, y);
        if (y < bottom) {
          lowest = swatch.getX(i);
          bottom = y;
        }
      }
      expect.soft(top, a).toBeLessThanOrEqual(1.05);
      expect.soft(bottom, `${a} joint ${lowest}`).toBeGreaterThanOrEqual(-0.015);
      expect(r.parts.footR.matrixWorld.elements[13]).toBe(0);
    }
  });
  it('removes stale IDs, handles kind changes, and disposes all scene objects', () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene(),
      v = hero();
    renderer.init(scene);
    renderer.sync([v, { ...v, id: 2, kind: 'shogun' }], 0.016, 0);
    renderer.sync([{ ...v, kind: 'ninja' }], 0.016, 0.016);
    expect(scene.children.length).toBe(2);
    expect(scene.getObjectByName('ninja')).toBeDefined();
    const star = {
      id: 3,
      kind: 'shuriken' as const,
      owner: 'player' as const,
      pos: v.pos,
      vel: v.vel,
      spin: 4,
      stuck: false,
    };
    renderer.syncProjectiles([star], 0, 0);
    renderer.syncProjectiles([{ ...star, stuck: true }], 0, 0);
    expect(scene.children.length).toBe(3);
    renderer.syncProjectiles([], 0, 0);
    expect(scene.children.length).toBe(2);
    renderer.dispose();
    expect(scene.children.length).toBe(0);
  });
});
