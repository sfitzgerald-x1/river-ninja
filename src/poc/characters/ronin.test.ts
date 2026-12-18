import { afterAll, beforeAll, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { at, engage, graveyard, roninSpawns, setup, setupReal, solid } from '../../mechanics/ronin/testkit';
import { RONIN } from '../../mechanics/shared/tuning';
import { Library } from '../../render/characters/library';
import { joints, model } from '../../render/characters/model';
import { Rig } from '../../render/characters/pose';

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

it('recovers from the displayed partial iai when a grave stops the live dash on tick one', () => {
  const level = graveyard();
  level.solids.push(solid(box3(-2, 0, 1.1, 2, 0.9, 1.4), 'stone', 'grave'));
  const w = setupReal(roninSpawns(), at(0, 0, -5), level);
  const rig = new Rig(library, 'shogun', 'hollowRonin');
  const previous = new Vector3();
  let thrust = 0,
    recovery = 0;
  for (let tick = 0; tick < 240; tick++) {
    w.step();
    const v = w.ronin.view();
    rig.pose(v, FIXED_DT);
    const tip = new Vector3(0, 0.122, 1.059).applyMatrix4(rig.parts.sword.matrixWorld);
    if (v.anim === 'thrust') {
      thrust++;
      expect(v.animProgress).toBeCloseTo(0.093, 2);
    } else if (thrust && v.anim === 'recover') {
      expect(tip.distanceTo(previous), `recovery ${recovery}`).toBeLessThan(recovery ? 0.08 : 0.003);
      if (++recovery === 30) break;
    }
    previous.copy(tip);
  }
  expect(thrust).toBe(1);
  expect(recovery).toBe(30);
  expect(w.events('hit')).toHaveLength(0);
  rig.dispose();
});

function planted(rig: Rig) {
  for (const s of [-1, 1]) {
    const foot = s < 0 ? rig.parts.footR : rig.parts.footL;
    const ball = new Vector3().setFromMatrixPosition(foot.matrixWorld);
    expect(ball.distanceTo(new Vector3(s * 0.564, 0.014, 0.12 - 0.232 * s))).toBeLessThan(0.001);
  }
}

function brim(rig: Rig) {
  return new Vector3(0, 0, 1).applyMatrix4(rig.parts.hood.matrixWorld).y;
}

it('dips the near reeds and shifts his weight without dragging either foot', () => {
  const w = setup(roninSpawns(), at(0, 0, -12));
  const rig = new Rig(library, 'shogun', 'hollowRonin');
  const v = w.ronin.view();
  v.anim = 'idle';
  v.grounded = true;
  const heights = [],
    hips = [];
  for (let tick = 0; tick < 210; tick++) {
    v.animTime = tick * FIXED_DT;
    rig.pose(v, FIXED_DT);
    planted(rig);
    heights.push(brim(rig));
    hips.push(rig.parts.hips.matrixWorld.elements[13]);
  }
  expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.12);
  expect(Math.max(...hips) - Math.min(...hips)).toBeGreaterThan(0.04);
  expect(Math.max(...hips)).toBeLessThan(0.54);
  rig.dispose();
});

// dashStep's capsule ends 60 cm in front of the Ronin at chest height.
const iaiReach = 0.6 + RONIN.iaiDash.halfWidth;
function onLine(tip: Vector3) {
  expect(Math.abs(tip.x)).toBeLessThan(0.01);
  expect(tip.z).toBeGreaterThan(iaiReach - 0.005);
  expect(Math.hypot(tip.x, tip.y - RONIN.height * 0.62, tip.z - 0.6)).toBeLessThanOrEqual(RONIN.iaiDash.halfWidth);
}

// Use actual published ticks: neither the first thrust progress nor the
// duration of the feint's invisible half is specified by the renderer.
it.each(['step', 'feint', 'dash'] as const)('draws clear through live Ronin %s contact and follow-through', (kind) => {
  const dash = kind === 'dash';
  const w = setup(roninSpawns(), at(0, 0, dash ? -6 : -2));
  w.run(0.05);
  engage(w);
  expect(w.ronin.debugStartAttack(kind, w.ctx())).toBe(true);
  const rig = new Rig(library, 'shogun', 'hollowRonin');
  let prev: Vector3 | undefined,
    held = 0,
    previousAnim = '',
    struck = false,
    follow = 0;
  for (let tick = 0; tick < 110; tick++) {
    w.step();
    const v = w.ronin.view();
    rig.pose(v, FIXED_DT);
    const m = rig.parts.sword.matrixWorld;
    const tip = new Vector3(0, 0.122, 1.059).applyMatrix4(m);
    planted(rig);
    if (prev) expect(tip.distanceTo(prev), `tip step at ${tick}`).toBeLessThan(dash ? 0.54 : 0.33);
    const collar = new Vector3(0.224, 0.015, 0.398).applyMatrix4(rig.parts.hips.matrixWorld);
    const grip = rig.parts.arrow.matrixWorld;
    const guard = new Vector3(0, 0, 0.132).applyMatrix4(grip);
    const root = new Vector3(0, 0, 0.154);
    expect(root.clone().applyMatrix4(m).distanceTo(root.applyMatrix4(grip))).toBeLessThan(0.001);
    if (v.anim === 'windup' && v.animProgress >= 0.36 && v.animProgress <= 0.8) {
      expect(guard.distanceTo(collar)).toBeLessThan(0.035);
      expect(grip.determinant()).toBeGreaterThan(0.7);
      expect(m.determinant()).toBe(0);
      const wrist = new Vector3().setFromMatrixPosition(rig.parts.handL.matrixWorld);
      expect(wrist.distanceTo(collar)).toBeLessThan(0.005);
      if (held > 0) expect(tip.distanceTo(prev!)).toBeLessThan(0.005);
      held++;
    }
    // Include the curved edge, not just the hilt and tip. The trailing
    // shawl is behind the shoulder; the cut must stay on the open side.
    for (let i = 0; i <= 16; i++) {
      const f = i / 16;
      const edge = new Vector3(0, 0.122 * f * f, 0.154 + 0.905 * f).applyMatrix4(m);
      // The collar sits 40 cm off centre. Only a point actually inside
      // the mouth/guard can fall inside the free-blade clearance circle.
      if (edge.distanceTo(collar) > 0.08) expect(Math.hypot(edge.x, edge.z)).toBeGreaterThan(0.44);
      expect(edge.z).toBeGreaterThan(0.23);
    }
    if (v.anim === (dash ? 'thrust' : 'attack') && previousAnim !== v.anim)
      expect(previousAnim).toBe(dash ? 'windup' : 'portal');
    if (!struck && w.events(dash ? 'hit' : 'swipe').length) {
      expect(v.anim).toBe(dash ? 'thrust' : 'attack');
      expect(tip.z).toBeGreaterThan(1.45);
      expect(Math.abs(tip.x)).toBeLessThan(0.24);
      expect(tip.y).toBeGreaterThan(0.8);
      expect(tip.z).toBeCloseTo(dash ? iaiReach : 1.573, 2);
      if (dash) expect(held).toBeGreaterThanOrEqual(16);
      struck = true;
    } else if (struck && ++follow === 9) {
      if (!dash) {
        expect(v.exposed).toBe(true);
        expect(brim(rig)).toBeLessThan(0.98);
        expect(tip.y).toBeLessThan(0.5);
      }
      break;
    }
    previousAnim = v.anim;
    prev = tip;
  }
  expect(follow).toBe(9);
  rig.dispose();
});

it.each([0, 7, 14])('centres the actual enemyRush hit against a player advancing after %i ticks', (delay) => {
  const w = setupReal(roninSpawns(), at(0, 0, -6));
  w.run(0.05);
  engage(w);
  expect(w.ronin.debugStartAttack('dash', w.ctx())).toBe(true);
  const rig = new Rig(library, 'shogun', 'hollowRonin');
  const forward = scriptedInput(['forward']);
  let length = 0,
    drawing = 0,
    struck = false;
  for (let i = 0; i < 60; i++) {
    w.step(i >= delay ? forward : undefined);
    const v = w.ronin.view();
    rig.pose(v, FIXED_DT);
    const m = rig.parts.sword.matrixWorld;
    const tip = new Vector3(0, 0.122, 1.059).applyMatrix4(m);
    const steel = tip.distanceTo(new Vector3(0, 0, 0.154).applyMatrix4(m));
    if (v.anim === 'windup' && v.animProgress > 0.8) {
      expect(steel).toBeGreaterThan(length);
      expect(steel - length).toBeLessThan(0.2);
      length = steel;
      drawing++;
    }
    if (v.anim === 'thrust') {
      expect(steel).toBeGreaterThan(0.83);
      onLine(tip);
    }
    if (w.events('hit', (h) => h.kind === 'enemyRush' && h.targetId === w.player.id).length) {
      expect(v.anim).toBe('thrust');
      expect(v.animProgress).toBeLessThan(0.4);
      expect(tip.z).toBeGreaterThanOrEqual(v.pos.z - w.player.bounds().max.z);
      struck = true;
      break;
    }
  }
  expect(drawing).toBeGreaterThanOrEqual(6);
  expect(struck).toBe(true);
  rig.dispose();
});

// A full dash can deal damage even on the last, fractional travel tick.
// Check the entire active interval, not just the first frame that hit.
it.each([6, 8, 9, 9.6, 9.94])(
  'holds the iai line through a real stationary hit at z = -%s and sweeps only in recovery',
  (distance) => {
    const w = setupReal(roninSpawns(), at(0, 0, -distance));
    w.run(0.05);
    engage(w);
    expect(w.ronin.debugStartAttack('dash', w.ctx())).toBe(true);
    const rig = new Rig(library, 'shogun', 'hollowRonin');
    let hitAt = 0,
      lastTravel = 0,
      swept = false;
    const previous = new Vector3();
    for (let i = 0; i < 75; i++) {
      w.step();
      const v = w.ronin.view();
      rig.pose(v, FIXED_DT);
      const tip = new Vector3(0, 0.122, 1.059).applyMatrix4(rig.parts.sword.matrixWorld);
      if (!hitAt && w.events('hit', (h) => h.kind === 'enemyRush' && h.targetId === w.player.id).length) {
        expect(v.anim).toBe('thrust');
        hitAt = v.animProgress;
        // In this straight −Z lane, the body's max Z is its near face.
        expect(tip.z).toBeGreaterThanOrEqual(v.pos.z - w.player.bounds().max.z);
      }
      if (v.anim === 'thrust') {
        planted(rig);
        onLine(tip);
        lastTravel = v.animProgress;
      } else if (v.anim === 'recover') {
        expect(tip.distanceTo(previous)).toBeLessThan(v.animProgress === 0 ? 0.01 : 0.3);
        if (tip.x > 0.9 && tip.y < 0.55) {
          swept = true;
          break;
        }
      }
      previous.copy(tip);
    }
    expect(hitAt).toBeGreaterThan(distance >= 8 ? 0.8 : 0.6);
    if (distance >= 9.6) expect(hitAt).toBe(1);
    expect(lastTravel).toBe(1);
    expect(swept).toBe(true);
    rig.dispose();
  },
);

it.each([9.951, 10])('keeps the visible edge short of the real player on a miss at z = -%s', (distance) => {
  const w = setupReal(roninSpawns(), at(0, 0, -distance));
  w.run(0.05);
  engage(w);
  expect(w.ronin.debugStartAttack('dash', w.ctx())).toBe(true);
  const rig = new Rig(library, 'shogun', 'hollowRonin');
  // Check the actual steel, including the thickness of the final ring.
  const geometry = model('shogun', 'hollowRonin');
  const { position, swatch } = geometry.attributes;
  const blade = [];
  for (let i = 0; i < position.count; i++) {
    if (joints[swatch.getX(i)] === 'sword') blade.push(new Vector3().fromBufferAttribute(position, i));
  }
  expect(blade.length).toBeGreaterThan(0);
  const point = new Vector3();
  let finished = false;
  for (let i = 0; i < 120; i++) {
    w.step();
    const v = w.ronin.view();
    rig.pose(v, FIXED_DT);
    if (v.anim === 'recover' && v.animProgress > 0.95) {
      finished = true;
      break;
    }
    let farthest = -Infinity;
    for (const vertex of blade) {
      point.copy(vertex).applyMatrix4(rig.parts.sword.matrixWorld);
      farthest = Math.max(farthest, point.z);
    }
    if (v.anim === 'thrust') expect(farthest).toBeLessThanOrEqual(iaiReach);
    expect(farthest, `${v.anim} ${v.animProgress}`).toBeLessThan(v.pos.z - w.player.bounds().max.z);
  }
  expect(finished).toBe(true);
  expect(w.events('hit', (h) => h.kind === 'enemyRush')).toHaveLength(0);
  geometry.dispose();
  rig.dispose();
});

it('keeps the support toe in place while steering after a live evade', () => {
  const w = setupReal(roninSpawns(), at(0, 0, -6));
  w.run(0.05);
  engage(w);
  const r = w.ronin;
  r.receiveHit(
    { attackerId: w.player.id, kind: 'shuriken', damage: 6, knockback: at(0, 0, 0), pos: { ...r.pos }, heavy: false },
    w.ctx(),
  );
  const rig = new Rig(library, 'shogun', 'hollowRonin');
  const strafe = scriptedInput(['left']);
  let previous: Vector3[] | undefined,
    plants = 0;
  for (let i = 0; i < 72; i++) {
    w.step(strafe);
    const v = r.view();
    rig.pose(v, FIXED_DT);
    if (v.anim !== 'walk' || !v.exposed) {
      previous = undefined;
      continue;
    }
    const feet = [rig.parts.footL, rig.parts.footR].map((foot) =>
      new Vector3()
        .setFromMatrixPosition(foot.matrixWorld)
        .applyAxisAngle(new Vector3(0, 1, 0), v.yaw)
        .add(new Vector3(v.pos.x, 0, v.pos.z)),
    );
    for (const [j, foot] of feet.entries()) {
      if (previous && foot.y < 0.0141 && previous[j].y < 0.0141) {
        expect(foot.distanceTo(previous[j])).toBeLessThan(0.001);
        plants++;
      }
    }
    previous = feet;
  }
  expect(plants).toBeGreaterThan(30);
  rig.dispose();
});

it.each([30, 60, 144])('leaves a trailing wake and opens the guard after a live evade at %i Hz', (hz) => {
  const w = setup(roninSpawns(), at(0, 0, -6));
  w.run(0.05);
  engage(w);
  const r = w.ronin;
  expect(r.debugStartAttack('dash', w.ctx())).toBe(true);
  const rig = new Rig(library, 'shogun', 'hollowRonin');
  const views = [];
  for (let i = 0; i < 24; i++) {
    w.step();
    views.push(r.view());
  }
  r.receiveHit(
    { attackerId: w.player.id, kind: 'shuriken', damage: 6, knockback: at(0, 0, 0), pos: { ...r.pos }, heavy: false },
    w.ctx(),
  );
  for (let i = 0; i < 48; i++) {
    w.step();
    views.push(r.view());
  }
  let arrived = false,
    open = false,
    folded = false;
  const last = new Vector3();
  const feet = [new Vector3(), new Vector3()];
  let plants = 0;
  for (let f = 0; f * 60 < hz * views.length; f++) {
    const i = Math.floor((60 * f) / hz);
    const v = views[i];
    rig.pose(v, 1 / hz);
    const { bow, chest, offhand, handL, sword } = rig.parts;
    const tip = new Vector3(0, 0.122, 1.059).applyMatrix4(sword.matrixWorld);
    if (i === 24) {
      expect(v.anim).toBe('portal');
      expect(tip.distanceTo(last)).toBeLessThan(0.08);
    }
    last.copy(tip);
    if (v.anim === 'portal') {
      const pivot = new Vector3(0, 0.37, 0);
      expect(
        pivot.clone().applyMatrix4(bow.matrixWorld).distanceTo(pivot.applyMatrix4(chest.matrixWorld)),
      ).toBeLessThan(0.001);
      const tail = new Vector3(0, 0, -0.5);
      folded ||= tail.clone().applyMatrix4(bow.matrixWorld).distanceTo(tail.applyMatrix4(chest.matrixWorld)) > 0.16;
    }
    if (!v.exposed) continue;
    // This evade makes him walk towards the player before countering.
    // Measure support in world space, not relative to his moving centre.
    for (const [j, foot] of [rig.parts.footL, rig.parts.footR].entries()) {
      const current = new Vector3().setFromMatrixPosition(foot.matrixWorld);
      current.applyAxisAngle(new Vector3(0, 1, 0), v.yaw);
      current.x += v.pos.x;
      current.z += v.pos.z;
      if (arrived && current.y < 0.0141 && feet[j].y < 0.0141) {
        expect(current.distanceTo(feet[j])).toBeLessThan(0.002);
        plants++;
      }
      feet[j].copy(current);
    }
    if (!arrived) {
      expect(offhand.matrixWorld.elements[14]).toBeLessThan(-0.2);
      expect(brim(rig)).toBeGreaterThan(1.37);
      expect(handL.matrixWorld.elements[12] - rig.parts.handR.matrixWorld.elements[12]).toBeGreaterThan(1.23);
      expect(tip.x).toBeLessThan(-1.33);
      arrived = true;
    }
    open ||= brim(rig) > 1.3 && handL.matrixWorld.elements[12] > 0.37;
  }
  expect(plants).toBeGreaterThan(5);
  expect(folded).toBe(true);
  expect(arrived).toBe(true);
  expect(open).toBe(true);
  rig.dispose();
});
