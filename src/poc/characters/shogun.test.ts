import { afterAll, beforeAll, expect, it } from 'vitest';
import { Object3D, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT } from '../../core/contract';
import { harness } from '../../mechanics/boss/testing';
import { at, setup } from '../../mechanics/boss/master/testkit';
import { Library } from '../../render/characters/library';
import { Rig } from '../../render/characters/pose';

// Replay actual views (including progress resets and the one-tick idle).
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

it.each(['approach', 'chain', 'rush', 'step'] as const)(
  'holds the centred salute through spawn placement, then draws into %s without a wrist pop',
  (mode) => {
    const w = setup(at(0, 0, -20));
    const rig = new Rig(library, 'shogun', 'shogun');
    const { sword, handL, handR, footL, footR } = rig.parts;
    const tip = new Vector3(),
      left = new Vector3(),
      right = new Vector3();
    const prevTip = new Vector3(),
      prevL = new Vector3(),
      prevR = new Vector3();
    const grip = new Vector3();
    let held = 0,
      ran = false;
    for (let tick = -150; tick < 24; tick++) {
      if (tick === 0) {
        w.player.pos.z = mode === 'chain' ? 4 : -3;
        if (mode !== 'approach') expect(w.master.debugStartAttack(mode, w.ctx())).toBe(true);
      }
      // Include the ungrounded first view and the single fall tick.
      if (tick !== -150) w.step();
      const view = w.master.view();
      rig.pose(view, FIXED_DT);
      tip.set(0, 0, 1.059 * 1.85).applyMatrix4(sword.matrixWorld);
      left.setFromMatrixPosition(handL.matrixWorld);
      right.setFromMatrixPosition(handR.matrixWorld);
      if (tick < 0 && view.grounded) {
        held++;
        grip.setFromMatrixPosition(sword.matrixWorld);
        expect(Math.hypot(tip.x, tip.y, tip.z - grip.z, grip.x)).toBeLessThan(0.002);
        expect(footL.matrixWorld.elements[12] - footR.matrixWorld.elements[12]).toBeGreaterThan(0.7);
        for (const hand of [left, right]) {
          expect(Math.hypot(hand.x, hand.z - grip.z)).toBeLessThan(0.082);
          expect(hand.y - grip.y).toBeGreaterThan(0);
          expect(hand.y - grip.y).toBeLessThan(0.156);
        }
        expect(left.y - right.y).toBeGreaterThan(0.045);
      }
      if (tick >= 0) {
        ran ||= view.anim === 'run';
        if (mode === 'chain') {
          // Close over a metre during the tell without folding over a
          // pinned rear boot or suspending both boots above the floor.
          expect(rig.scene.position.y).toBeGreaterThan(-0.24);
          expect(Math.min(footL.matrixWorld.elements[13], footR.matrixWorld.elements[13])).toBeLessThan(0.025);
        }
        expect(left.distanceTo(prevL)).toBeLessThan(0.07);
        expect(right.distanceTo(prevR)).toBeLessThan(0.07);
        expect(tip.distanceTo(prevTip)).toBeLessThan(0.32);
      }
      prevTip.copy(tip);
      prevL.copy(left);
      prevR.copy(right);
    }
    expect(held).toBeGreaterThan(140);
    if (mode === 'approach') expect(ran).toBe(true);
    expect(tip.y).toBeGreaterThan(0.37);
    rig.dispose();
  },
);

it.each(['chain', 'counter', 'antiAir', 'rush', 'step'] as const)(
  'keeps the master sword on the swipe tick during %s',
  (kind) => {
    const w = setup(at(0, 0, kind === 'step' || kind === 'rush' ? -3 : 4));
    const r = new Rig(library, 'shogun', 'shogun');
    const prior = new Vector3();
    let hits = 0;
    let max = 0;
    for (let tick = -60; tick <= 170; tick++) {
      if (tick === 0) expect(w.master.debugStartAttack(kind, w.ctx())).toBe(true);
      if (tick >= 0) w.step();
      const v = w.master.view();
      if (tick < 0) {
        v.anim = 'idle';
        v.grounded = true;
        v.animTime = (tick + 60) / 60;
      }
      r.pose(v, FIXED_DT);
      const tip = new Vector3(0, 0, 1.059 * 1.85).applyMatrix4(r.parts.sword.matrixWorld);
      if (tick >= 0) max = Math.max(max, prior.distanceTo(tip));
      prior.copy(tip);
      const count = w.events('swipe').length;
      if (count > hits) {
        expect(tip.z, `strike at tick ${tick}`).toBeGreaterThan(1.3);
        expect(Math.abs(tip.x)).toBeLessThan(0.25);
        hits = count;
      }
      if (tick > 5 && (v.anim === 'walk' || v.anim === 'idle')) break;
    }
    expect(max).toBeLessThan(0.48);
    expect(hits).toBe(kind === 'chain' ? 3 : kind === 'rush' ? 0 : 1);
    r.dispose();
  },
);

it('eases both hands through the three discrete fire bolt counts, including lift and landing', () => {
  const w = setup(at(0, 0, -3));
  const r = new Rig(library, 'shogun', 'shogun');
  const hands = [r.parts.handL, r.parts.handR];
  const previous = [new Vector3(), new Vector3()];
  const bolts = new Set<number>();
  let landed = false;
  for (let tick = -60; tick < 150; tick++) {
    if (tick === 0) expect(w.master.debugStartAttack('fire', w.ctx())).toBe(true);
    if (tick >= 0) w.step();
    const v = w.master.view();
    if (tick < 0) {
      v.anim = 'idle';
      v.grounded = true;
      v.animTime = (tick + 60) / 60;
    }
    r.pose(v, FIXED_DT);
    if (v.anim === 'cast') bolts.add(v.animProgress);
    for (const [i, hand] of hands.entries()) {
      const atHand = new Vector3().setFromMatrixPosition(hand.matrixWorld);
      if (tick >= 0) expect(previous[i].distanceTo(atHand), `hand ${i} tick ${tick}`).toBeLessThan(0.07);
      previous[i].copy(atHand);
    }
    if (v.anim === 'recover' && !landed) {
      landed = true;
      expect(r.parts.sword.matrixWorld.determinant()).toBe(0);
    }
  }
  expect(landed).toBe(true);
  expect(bolts.size).toBe(4);
  expect(r.parts.sword.matrixWorld.determinant()).toBeGreaterThan(0.1);
  r.dispose();
});

it.each([
  [1, 0],
  [4, 0],
  [4, 1],
  [4, 2],
  [4, 3],
])('keeps one support and carries the blade from sweep into slam at interval %i offset %i', (interval, offset) => {
  const w = harness({ player: at(3, 0, 0.5) });
  const r = new Rig(library, 'shogun');
  let moved = false,
    checked = 0;
  const left = new Vector3(),
    right = new Vector3(),
    tip = new Vector3();
  for (let tick = 0; tick < 199; tick++) {
    w.step();
    const v = w.boss.view();
    if (!moved && v.anim === 'recover' && v.animProgress >= 0.4) {
      w.player.pos.x = v.pos.x + 2 * Math.sin(v.yaw);
      w.player.pos.z = v.pos.z + 2 * Math.cos(v.yaw);
      moved = true;
    }
    if (tick % interval !== offset) continue;
    r.pose(v, FIXED_DT * interval);
    const world = (point: Vector3) => point.applyAxisAngle(Object3D.DEFAULT_UP, r.yaw).add(v.pos);
    const a = world(new Vector3().setFromMatrixPosition(r.parts.footL.matrixWorld));
    const b = world(new Vector3().setFromMatrixPosition(r.parts.footR.matrixWorld));
    const blade = world(new Vector3(0, 0, 1.059 * 1.85).applyMatrix4(r.parts.sword.matrixWorld));
    if (tick >= 187) {
      expect(Math.min(a.distanceTo(left), b.distanceTo(right))).toBeLessThan(0.003);
      expect(blade.distanceTo(tip)).toBeLessThan(0.18);
      if (v.telegraph === 'slam') checked++;
    }
    left.copy(a);
    right.copy(b);
    tip.copy(blade);
  }
  expect(checked).toBeGreaterThan(0);
  r.dispose();
});
