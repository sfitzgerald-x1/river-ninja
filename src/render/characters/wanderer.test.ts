import { afterAll, beforeAll, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT, type CharacterView, type NinjaClass } from '../../core/contract';
import { Library } from './library';
import { model } from './model';
import { Rig } from './pose';

let library: Library;
beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  const load = async (name: string) => {
    const bytes: Uint8Array = await fs.readFile(`public/models/ual-${name}.glb`);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  };
  library = new Library(await load('body'), await load('moves'));
});
afterAll(() => library.dispose());

const sample = (rig: Rig, anim: CharacterView['anim'], p: number, changes: Partial<CharacterView> = {}) => {
  rig.pose(
    {
      id: 2,
      kind: 'ninja',
      ninjaClass: 'wanderer' as NinjaClass,
      pos: { x: 0, y: 0, z: 0 },
      vel: { x: 0, y: 0, z: 0 },
      yaw: 0,
      anim,
      animTime: p,
      animProgress: p,
      comboIndex: 0,
      charge: 0,
      grounded: true,
      wallNormal: null,
      climbDir: null,
      height: 1.85,
      radius: 0.4,
      hp: 5,
      maxHp: 5,
      invulnerable: false,
      hitFlash: 0,
      awareness: 'alert',
      hidden: false,
      aim: null,
      targetId: null,
      ...changes,
    },
    FIXED_DT,
  );
  const { sword, arrow, hood, armR } = rig.parts;
  const tip = new Vector3(0, 0.122, 1.059).applyMatrix4(sword.matrixWorld);
  const grip = new Vector3().setFromMatrixPosition(arrow.matrixWorld);
  const fist = new Vector3(0, 0.359, 0).applyMatrix4(armR.matrixWorld);
  return { tip, grip, fist, height: hood.matrixWorld.elements[13] };
};

it('plants a low draw, clears the saya, and passes the target on the sword side', () => {
  const rig = new Rig(library, 'ninja', 'wanderer');
  const walk = sample(rig, 'walk', 0.2, { awareness: 'unaware' });
  expect(rig.drawn).toBe(false);
  expect(rig.parts.arrow.matrixWorld.equals(rig.parts.bow.matrixWorld)).toBe(true);
  const ready = sample(rig, 'windup', 1, { telegraph: 'rush' });
  expect(ready.height).toBeLessThan(walk.height - 0.12);
  expect(ready.fist.distanceTo(ready.grip)).toBeLessThan(0.1);
  expect(rig.drawn).toBe(false);
  for (let i = 0; i <= 24; i++) {
    const { tip, grip, fist } = sample(rig, 'rush', i / 24);
    if (i >= 14) {
      expect(tip.x).toBeLessThan(-1.2);
      expect(grip.distanceTo(fist)).toBeLessThan(0.01);
    }
  }
  const end = sample(rig, 'recover', 0.1);
  expect(end.height).toBeLessThan(walk.height - 0.12);
  expect(end.tip.x).toBeLessThan(-1);
  rig.dispose();
});

it('presents steel across the guard, recoils, and drops it on a guard break', () => {
  const rig = new Rig(library, 'ninja', 'wanderer');
  const guard = sample(rig, 'idle', 0, { guard: 'deflect' });
  expect(guard.tip.y - guard.grip.y).toBeGreaterThan(0.65);
  expect(guard.tip.x).toBeGreaterThan(0.18);
  const block = sample(rig, 'recoil', 0.1, { guard: 'deflect' });
  expect(block.tip.z).toBeLessThan(guard.tip.z);
  const broken = sample(rig, 'stagger', 0.22, { guard: 'open', guardBroken: true });
  expect(broken.tip.x).toBeLessThan(-1);
  expect(broken.tip.y).toBeLessThan(broken.grip.y);
  rig.dispose();
});

it('cuts through the forward line in the first third of the close strike', () => {
  const rig = new Rig(library, 'ninja', 'wanderer');
  sample(rig, 'windup', 1, { telegraph: 'slash' });
  const cut = sample(rig, 'attack', 1 / 3, { attackPhase: 'active' });
  expect(Math.abs(cut.tip.x)).toBeLessThan(0.45);
  expect(cut.tip.z).toBeGreaterThan(1.48);
  rig.dispose();
});

it('keeps steel hidden during throws, falls and execution clips, including reusing a live rig', () => {
  const rig = new Rig(library, 'ninja', 'wanderer');
  for (const anim of ['throw', 'knockdown', 'getUp', 'assassinated', 'finished', 'dead'] as const) {
    sample(rig, 'idle', 0, { guard: 'deflect' });
    for (let i = 0; i < 12; i++) {
      sample(rig, anim, i / 12, anim === 'throw' ? { aim: { x: 0, y: 0, z: 1 } } : {});
      expect(rig.drawn).toBe(false);
      expect(new Vector3().setFromMatrixColumn(rig.parts.sword.matrixWorld, 2).lengthSq()).toBe(0);
      expect(rig.matrices.every((m) => m.elements.every(Number.isFinite))).toBe(true);
    }
  }
  rig.dispose();
});

it('keeps the block readable through guarded pursuit, backstep, recoil and release', () => {
  const rig = new Rig(library, 'ninja', 'wanderer');
  for (let i = 0; i < 48; i++) {
    const p = (i % 12) / 12;
    const { tip, grip } = sample(rig, i < 12 ? 'run' : i < 24 ? 'walk' : i < 36 ? 'recoil' : 'idle', p, {
      guard: 'deflect',
      pos: { x: 0, y: 0, z: i < 12 ? i / 18 : i < 24 ? (24 - i) / 18 : 0 },
      footwork: i >= 12 && i < 24 ? 'backstep' : undefined,
      footworkT: p,
    });
    expect(tip.y - grip.y).toBeGreaterThan(0.65);
  }
  const open = sample(rig, 'idle', 0, { guard: 'open' });
  expect(open.tip.y).toBeLessThan(open.grip.y);
  rig.dispose();
});

it('sets a low, broad two-handed guard and catches a heavy without giving up the blade', () => {
  const rig = new Rig(library, 'ninja', 'wanderer');
  const { footL, footR, armL, arrow, hood } = rig.parts;
  const width = () => Math.abs(footL.matrixWorld.elements[12] - footR.matrixWorld.elements[12]);
  const normal = sample(rig, 'idle', 0, { guard: 'deflect', stance: 'guard' });
  const narrow = width(), upright = hood.matrixWorld.elements[14];
  const planted = { guard: 'deflect', stance: 'planted' } as const;
  const ready = sample(rig, 'idle', 0, planted);
  expect(ready.height).toBeLessThan(normal.height - 0.15);
  expect(width()).toBeGreaterThan(narrow + 0.22);
  expect(hood.matrixWorld.elements[14]).toBeGreaterThan(upright + 0.13);
  expect(ready.tip.x).toBeLessThan(-0.7);
  for (let i = 0; i <= 15; i++) {
    const p = i / 15;
    const { tip, grip, height } = sample(rig, 'idle', p * 0.25, {
      ...planted, footwork: 'backstep', footworkT: p, pos: { x: 0, y: 0, z: -1.6 * p },
    });
    const rear = new Vector3(0, 0.359, 0).applyMatrix4(armL.matrixWorld);
    expect(rear.distanceTo(new Vector3(0, 0, -0.157).applyMatrix4(arrow.matrixWorld))).toBeLessThan(0.065);
    expect(tip.z).toBeGreaterThan(grip.z + 0.25);
    expect(width()).toBeGreaterThan(narrow + 0.2);
    if (i === 4) expect(grip.z).toBeLessThan(ready.grip.z - 0.07);
    if (i === 15) expect(Math.abs(height - ready.height)).toBeLessThan(0.035);
  }
  rig.dispose();
});

it.each(['guard', 'planted'] as const)('keeps the %s blade forward through retreat and counter wind-up', (stance) => {
  const rig = new Rig(library, 'ninja', 'wanderer');
  const defence = { guard: 'deflect', stance } as const;
  for (const anim of ['walk', 'jump', 'windup'] as const) {
    for (let i = 0; i <= 24; i++) {
      const p = i / 24;
      const { tip, grip } = sample(rig, anim, p, {
        ...defence, grounded: anim !== 'jump', footwork: anim === 'jump' ? 'hop' : undefined,
        footworkT: p, telegraph: anim === 'windup' ? 'slash' : undefined,
      });
      expect(tip.z).toBeGreaterThan(grip.z + 0.23);
      expect(tip.y).toBeGreaterThan(grip.y);
      if (anim === 'jump' && i === 12) {
        expect(rig.parts.footR.matrixWorld.elements[13]).toBeGreaterThan(0.23);
      }
      if (anim === 'windup' && i === 24) expect(tip.x).toBeGreaterThan(0.72);
    }
  }
  rig.dispose();
});

it('does not carry the brace into open cuts, the sheathed draw or the strike', () => {
  const a = new Rig(library, 'ninja', 'wanderer'), b = new Rig(library, 'ninja', 'wanderer');
  for (const anim of ['windup', 'attack', 'recover'] as const) {
    for (const telegraph of ['slash', 'rush'] as const) {
      const regular = sample(a, anim, 0.77, { guard: 'open', telegraph });
      const held = sample(b, anim, 0.77, { guard: 'open', telegraph, stance: 'planted' });
      expect(held).toEqual(regular);
    }
  }
  a.dispose();
  b.dispose();
});

it('fits the red ninja triangle budget without the mannequin or its scarf', () => {
  const regular = model('ninja', 'blade'),
    wandering = model('ninja', 'wanderer');
  expect(wandering.index!.count).toBeLessThan(regular.index!.count + library.skin.index!.count);
  regular.dispose();
  wandering.dispose();
});
