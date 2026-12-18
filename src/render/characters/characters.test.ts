import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadLibrary, type Library } from './library';

let library: Library;
beforeAll(async () => {
  // Test the actual runtime GLBs; only replace the browser transport.
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async (url) => {
    const bytes: Uint8Array = await fs.readFile('public' + url);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  });
  library = await loadLibrary();
});
afterAll(() => {
  library.dispose();
  vi.restoreAllMocks();
});
import * as T from 'three';
import { BODY_SIZE, type CharacterView } from '../../core/contract';
import { rightFromYaw } from '../../core/math';
import { InkCharacterRenderer } from './index';
import { Rig } from './pose';
import { model, joints, type Joint } from './model';
import { Scarf } from './scarf';
import { Traces } from './traces';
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

// Read the same rigid joint palette used by the vertex shader.
function samples(r: Rig, g: T.BufferGeometry, measure: (p: T.Vector3, joint: Joint) => void) {
  const { position, swatch } = g.attributes;
  const point = new T.Vector3(),
    turn = new T.Matrix4().makeRotationY(r.yaw);
  for (let i = 0; i < position.count; ++i) {
    const j = swatch.getX(i);
    measure(point.fromBufferAttribute(position, i).applyMatrix4(r.matrices[j]).applyMatrix4(turn), joints[j]);
  }
}

describe('3D character renderer', () => {
  it.each(['player', 'ninja', 'shogun'] as const)('fits the neutral %s skin into the collision box', (kind) => {
    const v = hero(),
      r = new Rig(library, kind),
      g = model(kind);
    v.kind = kind;
    const { height, radius } = BODY_SIZE[kind];
    v.height = height;
    const box = new T.Box3();
    for (let i = 0; i < 16; i++) {
      v.animTime = i * 0.155;
      r.pose(v, 1 / 60);
      samples(r, g, (p, j) => {
        if (j !== 'neck' && j !== 'sword' && j !== 'sash') box.expandByPoint(p);
      });
      const p = new T.Vector3();
      for (let j = 0; j < library.skin.attributes.position.count; j++)
        box.expandByPoint(r.body.getVertexPosition(j, p));
    }
    for (const axis of ['x', 'z'] as const)
      expect.soft(Math.max(-box.min[axis], box.max[axis]), `${kind} ${axis}`).toBeLessThanOrEqual(radius);
    expect.soft(box.min.y).toBeCloseTo(0, 1);
    expect.soft(box.max.y).toBeLessThanOrEqual(height);
  });
  it.each(['wallRun', 'climb', 'wallRunUp'] as const)('plants %s contact surfaces on both wall sides', (anim) => {
    const v = hero(),
      r = new Rig(library, 'player'),
      g = model('player');
    v.anim = anim;
    v.grounded = false;
    v.vel.z = 10;
    for (const side of [-1, 1])
      for (let i = 0; i < 12; i++) {
        v.yaw = side * 1.3;
        v.animTime = i / 15;
        v.climbDir = { x: 0.6 * side, y: 0.8 };
        const normal = new T.Vector3().copy(rightFromYaw(v.yaw + 0.032)).multiplyScalar(side);
        v.wallNormal = normal;
        r.pose(v, 1 / 30);
        let maximum = -Infinity;
        const axis = normal.clone().applyAxisAngle(T.Object3D.DEFAULT_UP, -r.yaw).negate();
        const p = new T.Vector3();
        const support = (indices: number[]) => {
          let m = -Infinity;
          for (const index of indices) m = Math.max(m, r.body.getVertexPosition(index, p).dot(axis));
          return m;
        };
        samples(r, g, (p, j) => {
          if (j !== 'sash') maximum = Math.max(maximum, -p.dot(normal));
        });
        const c = library.contacts;
        const contacts =
          anim === 'wallRun'
            ? [Math.max(support(c.foot_r), support(c.foot_l)), support(side < 0 ? c.hand_r : c.hand_l)]
            : Object.values(c).map(support);
        expect(maximum).toBeLessThanOrEqual(BODY_SIZE.player.radius + 0.01);
        for (const reach of contacts)
          expect(Math.abs(BODY_SIZE.player.radius - reach), `${anim} ${side} ${i}: ${reach}`).toBeLessThan(0.01);
      }
  });
  it('keeps every blade vertex above the floor throughout recovery, slam, and all swipes', () => {
    const v = hero();
    for (const kind of ['player', 'shogun'] as const) {
      const g = model(kind),
        r = new Rig(library, kind);
      v.kind = kind;
      for (const a of kind === 'player' ? (['swipe'] as const) : (['recover', 'slam', 'attack', 'sweep'] as const))
        for (const height of kind === 'player' ? [1.7, 1.05] : [2.9])
          for (const combo of [0, 1, 2]) {
            v.height = height;
            v.anim = a;
            v.comboIndex = combo;
            let lowest = Infinity;
            for (let i = 0; i <= 25; i++) {
              v.animProgress = i / 25;
              r.pose(v, 1 / 60);
              samples(r, g, (p, j) => {
                if (j === 'sword') lowest = Math.min(lowest, p.y);
              });
            }
            expect.soft(lowest, `${a} ${height} ${combo}`).toBeGreaterThan(0);
          }
    }
  });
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
  it('shares UAL tracks but isolates mixers, skinning, and progress on concurrent strikes', () => {
    const a = new Rig(library, 'player'),
      b = new Rig(library, 'ninja');
    expect(library.clips.size).toBe(88);
    expect(a.body.skeleton).not.toBe(b.body.skeleton);
    expect(a.body.skeleton.bones[0]).not.toBe(b.body.skeleton.bones[0]);
    expect(a.mixer).not.toBe(b.mixer);
    const v = hero();
    v.anim = 'swipe';
    v.animTime = 500;
    v.animProgress = 0.38;
    a.pose(v, 0);
    const first = a.parts.handR.matrixWorld.clone();
    for (const [comboIndex, suffix] of ['A', 'B', 'C'].entries()) {
      b.pose({ ...v, comboIndex, animProgress: 0.92 }, 0);
      const clip = library.clips.get('Sword_Light_' + suffix)!;
      expect(b.mixer.existingAction(clip)?.time).toBeCloseTo(0.92 * clip.duration);
      expect(a.parts.handR.matrixWorld.equals(first)).toBe(true);
    }
    a.dispose();
    b.dispose();
  });
  it('scrubs the Shogun phase roar without accumulating or leaking additive bone rotations', () => {
    const r = new Rig(library, 'shogun');
    const v = hero();
    v.kind = 'shogun';
    v.height = BODY_SIZE.shogun.height;
    r.pose(v, 0);
    const rest = r.parts.hood.matrixWorld.clone();
    v.anim = 'alerted';
    v.animProgress = 0.58;
    r.pose(v, 0);
    const roar = r.parts.hood.matrixWorld.clone();
    expect(roar.equals(rest)).toBe(false);
    r.pose(v, 0);
    expect(r.parts.hood.matrixWorld.equals(roar)).toBe(true);
    v.anim = 'idle';
    r.pose(v, 0);
    expect(r.parts.hood.matrixWorld.equals(rest)).toBe(true);
    r.dispose();
  });
  it('does not bridge adjacent swipes with stale brush history', () => {
    const brush = brushTexture(),
      traces = new Traces(brush, false),
      r = new Rig(library, 'player'),
      root = new T.Group();
    const v = hero();
    v.anim = 'swipe';
    let t = 0;
    const sample = (progress: number, combo: number) => {
      v.animProgress = progress;
      v.comboIndex = combo;
      r.pose(v, 1 / 60);
      traces.update(v, r, root, (t += 1 / 60));
      const tangent = traces.mesh.geometry.attributes.tangent;
      return tangent.array.some((x) => Math.abs(x) > 1e-5);
    };
    expect(sample(0.27, 0)).toBe(false);
    expect(sample(0.32, 0)).toBe(true);
    expect(sample(0.38, 1)).toBe(false);
    expect(sample(0.42, 1)).toBe(true);
    expect(sample(0.01, 1)).toBe(false);
    traces.dispose();
    brush.dispose();
    r.dispose();
  });
  it('aligns the climb to the wall and throws along world aim', () => {
    const r = new Rig(library, 'player'),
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
    const r = new Rig(library, 'player'),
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
      const sole = Math.min(...library.sole.map((j) => r.body.getVertexPosition(j, point).y));
      expect.soft(Math.abs(sole), a).toBeLessThan(0.045);
    }
  });
  it('removes stale IDs, handles kind changes, and disposes all scene objects', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene(),
      v = hero();
    renderer.init(scene);
    await renderer.ready;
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
    const shape = scene.children[2].children[0] as T.Mesh;
    const { geometry, material } = shape;
    renderer.syncProjectiles([{ ...star, kind: 'kunai', owner: 'enemy', stuck: true }], 0, 0);
    expect(shape.geometry).not.toBe(geometry);
    expect(shape.material).not.toBe(material);
    expect(scene.children[2].children[1].visible).toBe(false);
    expect(scene.children.length).toBe(3);
    renderer.syncProjectiles([], 0, 0);
    expect(scene.children.length).toBe(2);
    renderer.dispose();
    expect(scene.children.length).toBe(0);
  });
});
