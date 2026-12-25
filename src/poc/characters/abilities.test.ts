import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { Quaternion, Scene, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT, type Action, type CharacterView, type GameEvents } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createCombatKit } from '../../mechanics/combat';
import { AT, makeArena } from '../../mechanics/combat/testing';
import { createNinja } from '../../mechanics/enemies';
import { spawn } from '../../mechanics/enemies/testkit';
import { createPlayer } from '../../mechanics/player';
import { graveyard } from '../../mechanics/ronin/testkit';
import { InkCharacterRenderer } from '../../render/characters';
import { forestScarf } from '../../render/ink/forest';
import { Rig } from '../../render/characters/pose';
import { Scarf } from '../../render/characters/scarf';
import { brushTexture, washes } from '../../render/characters/paint';

const renderer = new InkCharacterRenderer();
const scene = new Scene();
beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async (url) => {
    const bytes: Uint8Array = await fs.readFile('public' + url);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  });
  renderer.init(scene);
  await renderer.ready;
});
afterAll(() => {
  renderer.dispose();
  vi.restoreAllMocks();
});

it('starts swipe and shuriken ink on the hit step despite opposite damage timer ordering', () => {
  function replay(action: 'attack' | 'throw') {
    const w = makeArena((o) => createPlayer(o), AT(-20, 0), 0);
    const n = createNinja(spawn(970, AT(-20, action === 'attack' ? 1.6 : 6), 0), w.sim.physics.level, {
      shuriken: w.kit.shuriken,
    });
    w.sim.add(n);
    w.settle();
    renderer.sync([], 0, 0);
    renderer.attach(w.sim.events, () => w.sim.time + FIXED_DT);
    function draw(dt: number) {
      renderer.sync([n.view()], dt, w.sim.time);
      return renderer['actors'].get(n.id)!['coats'][0].uniforms.impact.value as number;
    }
    draw(0);
    for (let i = 0; i < 45 && !w.events('hit').length; i++) {
      const input = w.input([], i === 0 ? [action] : [], i === 1 ? [action] : []);
      input.cameraPos = { x: -20, y: 1.4, z: -3 };
      input.aimDir = { x: 0, y: 0, z: 1 };
      w.step(input);
    }
    expect(w.events('hit')[0]).toMatchObject({ targetId: n.id, kind: action === 'attack' ? 'swipe' : 'shuriken' });
    const samples = [draw(FIXED_DT), draw(0)]; // contact and hit-stop
    w.step(w.input([]), 2); // skip the next render
    samples.push(draw(2 * FIXED_DT), draw(0));
    w.step(w.input([]), 3);
    samples.push(draw(3 * FIXED_DT));
    return samples;
  }
  for (const samples of [replay('attack'), replay('throw')]) {
    [1, 1, 0.9376, 0.9376, 0.2843].forEach((expected, i) => expect(samples[i]).toBeCloseTo(expected, 3));
  }
});

function range() {
  const sim = new Sim(graveyard());
  const { combat } = createCombatKit();
  for (const id of ['fire', 'phase', 'berserk'] as const) combat.grantAbility!(id);
  const player = createPlayer({ spawn: { x: 0, y: 0, z: -11 }, yaw: 0, combat });
  sim.add(player);
  renderer.sync([], 0, 0);
  renderer.attach(sim.events, () => sim.time + FIXED_DT);
  function actor() {
    const { root, rig, scarf } = renderer['actors'].get(player.id)!;
    if (!scarf) throw new Error('Player missing scarf');
    return { root, rig, scarf };
  }
  return { sim, player, actor, combat };
}

it('shares the current world-space scarf with bamboo through movement and held Phase', () => {
  const { player, actor } = range();
  const v = player.view();
  v.presence = 1;
  renderer.sync([v], FIXED_DT, 0);
  const live = forestScarf.get(scene)!;
  const { mesh } = actor().scarf;
  expect(live.halfWidth).toBe(mesh.material.uniforms.width.value);
  for (const anim of ['walk', 'sprint', 'dodge', 'jump'] as const) {
    v.anim = anim;
    v.phased = anim === 'jump';
    v.presence = v.phased ? 0.25 : 1;
    v.grounded = !v.phased;
    v.pos = { x: 7, y: v.phased ? 2 : 0, z: v.pos.z + 0.2 };
    v.animTime += FIXED_DT;
    renderer.sync([v], FIXED_DT, v.animTime);
    expect(forestScarf.get(scene)).toBe(live);
    expect(mesh.position.distanceTo(live.points[0])).toBeLessThan(1e-5);
    const { position } = mesh.geometry.attributes;
    const tip = new Vector3().fromBufferAttribute(position, position.count - 1).add(mesh.position);
    expect(tip.distanceTo(live.points.at(-1)!)).toBeLessThan(1e-5);
  }
  renderer.sync([], 0, 0);
  expect(forestScarf.has(scene)).toBe(false);
});

it.each([43, 44])('keeps a blank beat on a 30 Hz Step after missing tick %i', (start) => {
  const { sim, player, actor } = range();
  let hidden = false;
  for (let tick = 0; tick < start + 10; tick++) {
    sim.step(scriptedInput(['forward'], tick === start ? ['ability3'] : []), FIXED_DT);
    if (tick % 2 || tick === start) continue;
    const v = player.view();
    renderer.sync([v], 1 / 30, sim.time);
    if (tick >= start && !actor().root.visible) {
      expect(v.presence).toBe(0);
      expect(actor().scarf.mesh.visible).toBe(false);
      hidden = true;
    }
  }
  expect(hidden && actor().root.visible).toBe(true);
});

it('ages the imprint from the scaled step even when rendering resumes late', () => {
  const { sim, player, actor } = range();
  const dt = FIXED_DT * 0.4;
  renderer.attach(sim.events, () => sim.time + dt);
  for (let tick = 0; tick < 65; tick++) {
    sim.step(scriptedInput(['forward'], tick === 54 ? ['ability3'] : []), dt);
    if (tick >= 48 && tick < 57) continue;
    renderer.sync([player.view()], FIXED_DT, sim.time);
    if (tick === 57) expect(actor().rig.abilities!.launching).toBe(true);
    if (tick === 62) expect(actor().root.visible).toBe(false);
  }
});

it.each([false, true])('does not stamp a Step silhouette on respawn (stationary Phase: %s)', (veil) => {
  const { sim, player, actor } = range();
  sim.step(scriptedInput([], []), FIXED_DT);
  const v = player.view();
  renderer.sync([v], FIXED_DT, sim.time);
  if (veil) sim.events.emit('abilityUsed', { ownerId: v.id, id: 'phase', pos: v.pos, dir: v.vel });
  sim.events.emit('teleport', { actorId: v.id, phase: 'vanish', from: v.pos, to: v.pos, duration: 0.1 });
  renderer.sync([{ ...v, presence: 0 }], FIXED_DT, sim.time + FIXED_DT);
  expect(actor().root.visible || actor().scarf.mesh.visible).toBe(false);
});

it.each(['throw', 'cancel'] as const)('keeps the raised palm on the motor through a walking turn, leap and %s', (end) => {
  const { sim, player, actor, combat } = range();
  const base = new Rig(renderer['library']!, 'player');
  const seen = new Set<number>();
  let airborne = false, released = false;
  let last: Vector3 | undefined, reach = -Infinity, drift = 0, jump = 0;
  sim.events.on('abilityUsed', e => { if (e.id === 'fire') released = true; });
  try {
    for (let tick = 0; tick < 172; tick++) {
      const holding = tick >= 18 && tick < 136;
      if (tick === 136 && end === 'cancel') combat.interrupt('hurt');
      const down: Action[] = ['forward'];
      if (holding) down.push('ability2');
      const yaw = -Math.max(0, Math.min(1.52, (tick - 31) / 32));
      const input = scriptedInput(down, tick === 18 ? ['ability2'] : tick === 94 ? ['jump'] : [],
        tick === 136 ? ['ability2'] : [], yaw);
      input.cameraPitch = Math.sin(tick * 0.055) * 0.65;
      input.aimDir = new Vector3(Math.sin(yaw), Math.tan(input.cameraPitch), Math.cos(yaw)).normalize();
      sim.step(input, FIXED_DT);
      const v = player.view();
      const charge = combat.hud().fireCharge;
      scene.userData.fireCharge = charge;
      renderer.sync([v], FIXED_DT, sim.time);
      const { rig, root } = actor();
      base.pose(v, FIXED_DT, FIXED_DT, sim.time);
      for (const j of ['hips', 'footL', 'footR'] as const)
        drift = Math.max(drift, new Vector3().setFromMatrixPosition(rig.parts[j].matrixWorld)
          .distanceTo(new Vector3().setFromMatrixPosition(base.parts[j].matrixWorld)));
      const palm = new Vector3(0, 0.09, 0).applyMatrix4(rig.parts.handL.matrixWorld);
      if (last && tick >= 18) jump = Math.max(jump, last.distanceTo(palm));
      last = palm;
      const ball = scene.userData.breathPalm as Vector3 | undefined;
      if (!holding) {
        expect(ball).toBeUndefined();
        if (tick >= 136 && tick < 146) reach = Math.max(reach, palm.z);
        continue;
      }
      expect(charge).toBeDefined();
      seen.add(charge!.level);
      if (!v.grounded) airborne = true;
      const world = palm.clone().applyQuaternion(root.quaternion).add(root.position);
      world.y += [0, 0.1, 0.17, 0.24][charge!.level] + 0.026;
      expect(ball!.distanceTo(world)).toBeLessThan(1e-6);
      if (tick >= 36) {
        expect(palm.x).toBeGreaterThan(0.38);
        expect(new Vector3().setFromMatrixColumn(rig.parts.handL.matrixWorld, 0).normalize().y).toBeGreaterThan(0.99);
      }
    }
    expect([...seen]).toEqual([1, 2, 3]);
    expect(airborne).toBe(true);
    expect(drift).toBeLessThan(1e-6);
    expect(released).toBe(end === 'throw');
    expect(jump).toBeLessThan(0.21);
    if (released) expect(reach).toBeGreaterThan(0.39);
    else expect(reach).toBeLessThan(0.39);
    expect(last!.distanceTo(new Vector3(0, 0.09, 0).applyMatrix4(base.parts.handL.matrixWorld))).toBeLessThan(1e-5);
  } finally {
    delete scene.userData.fireCharge;
    renderer.sync([], 0, 0);
    base.dispose();
  }
});

it.each([1, 2, 3])('drives the planted raised palm through a level %i release without delaying fire', (level) => {
  const { sim, player, actor, combat } = range();
  const base = new Rig(renderer['library']!, 'player');
  const at = (rig: Rig, key: 'hips' | 'upperL' | 'handL' | 'handR' | 'footL' | 'footR' | 'hood' | 'bootR') =>
    new Vector3().setFromMatrixPosition(rig.parts[key].matrixWorld);
  let tick = -40 * level - 15, fired = -1, lift = 0, returning = 0;
  sim.events.on('abilityUsed', e => { if (e.id === 'fire') fired = tick; });
  try {
    for (; tick <= 38; tick++) {
      const held = tick >= -40 * level && tick < 0;
      sim.step(scriptedInput(held ? ['ability2'] : [], tick === -40 * level ? ['ability2'] : [],
        tick === 0 ? ['ability2'] : []), FIXED_DT);
      const v = player.view();
      scene.userData.fireCharge = combat.hud().fireCharge;
      renderer.sync([v], FIXED_DT, sim.time);
      const { rig } = actor();
      base.pose(v, FIXED_DT, FIXED_DT, sim.time);
      if (tick === -1) {
        expect(scene.userData.fireCharge.level).toBe(level);
        expect(scene.userData.breathPalm).toBeDefined();
        expect(at(rig, 'handL').z).toBeLessThan(0.04);
      }
      if (tick < 0) continue;
      expect(fired).toBe(0);
      expect(scene.userData.breathPalm).toBeUndefined();
      // The back toe stays put while the heel rolls off the floor. The
      // leading shoe clears the floor on both strokes, not just the lunge.
      expect(at(rig, 'footR').distanceTo(at(base, 'footR'))).toBeLessThan(0.002);
      const step = at(rig, 'footL').sub(at(base, 'footL'));
      if (tick < 10) lift = Math.max(lift, step.y);
      if (tick > 14) returning = Math.max(returning, step.y);
      const planted = level === 3 ? tick >= 9 && tick <= 11 : tick >= 10 && tick <= 10 + 4 * level;
      if (planted) {
        expect(step.z).toBeCloseTo(0.145 + 0.0925 * (level - 1), 2);
        expect(Math.abs(step.y)).toBeLessThan(0.003);
        expect(at(rig, 'hips').z - at(base, 'hips').z).toBeGreaterThan(0.04 + 0.05 * level);
        expect(at(rig, 'bootR').y).toBeGreaterThan(at(base, 'bootR').y + 0.015);
        expect(at(rig, 'hood').z).toBeGreaterThan(0.1 * level);
        expect(at(rig, 'handL').z).toBeGreaterThan(0.54 + level * 0.1);
        expect(at(rig, 'handR').z).toBeLessThan(-0.15);
      }
      if (level === 3) {
        // Keep the full step and thrust, but take the weight off the front
        // foot before the arm comes down. Otherwise the silhouette breaks
        // as the scarf folds back over the shoulder during recovery.
        if (tick === 9) {
          expect(at(rig, 'handL').z).toBeGreaterThan(0.875);
          expect(at(rig, 'hips').z - at(base, 'hips').z).toBeCloseTo(0.215, 2);
        }
        if (tick >= 10 && tick <= 22) {
          expect(at(rig, 'handL').z - at(rig, 'upperL').z).toBeGreaterThan(0.485);
        }
        if (tick === 22) {
          expect(step.length()).toBeLessThan(0.002);
          expect(at(rig, 'hips').distanceTo(at(base, 'hips'))).toBeLessThan(0.002);
          expect(at(rig, 'hood').z).toBeLessThan(0.15);
        }
      }
      if (tick === 38) for (const j of ['footL', 'hips', 'handL', 'handR'] as const)
        expect(at(rig, j).distanceTo(at(base, j))).toBeLessThan(1e-5);
    }
    expect(Math.min(lift, returning)).toBeGreaterThan(0.06);
  } finally {
    delete scene.userData.fireCharge;
    renderer.sync([], 0, 0);
    base.dispose();
  }
});

it.each(['sprint', 'jump', 'dodge'] as const)('breaks the planted raised palm into a %s', (action) => {
  const { sim, player, actor, combat } = range();
  const base = new Rig(renderer['library']!, 'player');
  let previous: Vector3 | undefined;
  try {
    for (let t = -138; t <= 20; t++) {
      const down: Action[] = t >= -120 && t < 0 ? ['ability2'] : t >= 12 && action === 'sprint' ? ['forward', 'sprint'] : [];
      const pressed: Action[] = t === -120 ? ['ability2'] : t === 12 && action !== 'sprint' ? [action] : [];
      sim.step(scriptedInput(down, pressed, t === 0 ? ['ability2'] : []), FIXED_DT);
      const v = player.view();
      scene.userData.fireCharge = combat.hud().fireCharge;
      renderer.sync([v], FIXED_DT, sim.time);
      const { rig } = actor();
      base.pose(v, FIXED_DT, FIXED_DT, sim.time);
      const hand = new Vector3().setFromMatrixPosition(rig.parts.handL.matrixWorld);
      if (t === 11) previous = hand;
      if (t === 12) {
        expect(v.anim).not.toBe('idle');
        expect(previous!.z).toBeGreaterThan(0.85);
        expect(hand.distanceTo(previous!)).toBeLessThan(0.3);
      }
      if (t >= 18) for (const j of ['hips', 'footL', 'footR', 'handL', 'handR'] as const) {
        if (t < 20 && j.startsWith('hand')) continue;
        const ref = new Vector3().setFromMatrixPosition(base.parts[j].matrixWorld);
        expect(new Vector3().setFromMatrixPosition(rig.parts[j].matrixWorld).distanceTo(ref)).toBeLessThan(1e-5);
      }
    }
  } finally {
    delete scene.userData.fireCharge;
    renderer.sync([], 0, 0);
    base.dispose();
  }
});

it.each(['tap', 'dodge'])('hands off the raised palm without a false throw on a %s', (end) => {
  const { sim, player, actor, combat } = range();
  const release = end === 'tap' ? 11 : 45;
  let fireAt = -1, last: Vector3 | undefined, maxStep = 0;
  sim.events.on('abilityUsed', e => { if (e.id === 'fire') fireAt = sim.time; });
  try {
    for (let i = 0; i < release + (end === 'tap' ? 20 : 8); i++) {
      const down = i >= 10 && i < release;
      const dodge = i === release && end === 'dodge';
      const input = scriptedInput(down || dodge ? ['ability2'] : [], i === 10 ? ['ability2'] :
        dodge ? ['dodge'] : [], i === release && !dodge ? ['ability2'] : []);
      sim.step(input, FIXED_DT);
      const v = player.view();
      scene.userData.fireCharge = combat.hud().fireCharge;
      renderer.sync([v], FIXED_DT, sim.time);
      expect(!!scene.userData.breathPalm).toBe(down);
      if (i === release) {
        expect(v.anim).toBe(end === 'tap' ? 'cast' : 'dodge');
        expect(fireAt).toBe(-1);
      }
      const palm = new Vector3(0, 0.09, 0).applyMatrix4(actor().rig.parts.handL.matrixWorld);
      if (last) maxStep = Math.max(maxStep, last.distanceTo(palm));
      last = palm;
    }
    expect(fireAt >= 0).toBe(end === 'tap');
    expect(maxStep).toBeLessThan(end === 'tap' ? 0.21 : 0.3);
  } finally {
    delete scene.userData.fireCharge;
    renderer.sync([], 0, 0);
  }
});

it('keeps the raised palm level while aiming high and low, and clears it on a paused abort or missing player', () => {
  const { player, actor } = range();
  const v: CharacterView = { ...player.view(), anim: 'cast', animTime: 1, motorAnim: 'idle', motorAnimTime: 1 };
  scene.userData.fireCharge = { holding: true, level: 2, progress: 0 };
  try {
    for (let i = 0; i < 45; i++) {
      const yaw = i * 0.09;
      v.aim = new Vector3(Math.sin(yaw), 2.1 * Math.cos(i * 0.12), Math.cos(yaw)).normalize();
      v.animTime += FIXED_DT;
      renderer.sync([v], FIXED_DT, v.animTime);
      const { root, rig } = actor();
      expect(rig.yaw).toBe(v.yaw); // Never swivel the planted feet to the press-time aim.
      const hand = rig.parts.handL.matrixWorld;
      const palm = new Vector3(0, 0.09, 0).applyMatrix4(hand).applyQuaternion(root.quaternion).add(root.position);
      expect(new Vector3().setFromMatrixColumn(hand, 0).normalize().y).toBeGreaterThan(0.999);
      const ball = scene.userData.breathPalm.clone();
      expect(ball.distanceTo(palm)).toBeCloseTo(0.196, 5);
      renderer.sync([v], 0, v.animTime);
      expect(scene.userData.breathPalm.distanceTo(ball)).toBeLessThan(1e-5);
    }
    renderer.sync([], 0, v.animTime);
    expect(scene.userData.breathPalm).toBeUndefined();
    renderer.sync([v], FIXED_DT, v.animTime);
    expect(scene.userData.breathPalm).toBeDefined();
    scene.userData.fireCharge.holding = false;
    renderer.sync([v], 0, v.animTime);
    expect(scene.userData.breathPalm).toBeUndefined();
  } finally {
    delete scene.userData.fireCharge;
    renderer.sync([], 0, 0);
  }
});

it.each([true, false])('ages Fire through three missed release ticks (event clock: %s)', (clock) => {
  const { sim, player, actor } = range();
  if (!clock) renderer.attach(sim.events);
  const continuous = new Rig(renderer['library']!, 'player');
  let fired = -1;
  let tick = 0;
  sim.events.on('abilityUsed', (e) => {
    if (e.id === 'fire') {
      fired = tick;
      continuous.abilities!.use(e);
    }
  });
  for (; tick <= 60; tick++) {
    sim.step(scriptedInput(['forward', 'sprint'], tick === 44 ? ['ability2'] : []), FIXED_DT);
    const v = player.view();
    continuous.pose(v, FIXED_DT);
    if (fired >= 0 && tick - fired < 3) continue;
    const late = tick === fired + 3 && fired >= 0;
    renderer.sync([v], late ? 4 * FIXED_DT : FIXED_DT, sim.time);
    if (late) {
      const palm = (r: Rig) => new Vector3(0, 0.085, 0).applyMatrix4(r.parts.handR.matrixWorld);
      expect(palm(actor().rig).distanceTo(palm(continuous))).toBeLessThan(0.02);
    }
  }
  expect(fired).toBeGreaterThan(0);
  continuous.dispose();
});

// Like game/main, sample the latest directive at the interpolated body root.
const rates = [30, 60, 144];
it('faces the real stationary cast aim even when the motor reports idle', () => {
  const { sim, player, actor } = range();
  const fallback = new Rig(renderer['library']!, 'player');
  let samples = 0;
  for (let tick = -22; tick < 8; tick++) {
    sim.step(scriptedInput([], tick === 0 ? ['ability2'] : [], [], Math.PI / 2), FIXED_DT);
    const v = player.view();
    renderer.sync([v], FIXED_DT, sim.time);
    fallback.pose({ ...v, motorAnim: undefined, motorAnimTime: undefined, motorAnimProgress: undefined }, FIXED_DT);
    if (v.anim !== 'cast') continue;
    samples++;
    expect(v.motorAnim).toBe('idle');
    const { root, rig } = actor();
    const aim = Math.atan2(v.aim!.x, v.aim!.z);
    expect(aim).toBeGreaterThan(0.9);
    expect(root.rotation.y).toBeCloseTo(aim);
    const hand = new Vector3(0, 0.085, 0).applyMatrix4(rig.parts.handR.matrixWorld).applyQuaternion(root.quaternion);
    const previous = new Vector3(0, 0.085, 0)
      .applyMatrix4(fallback.parts.handR.matrixWorld)
      .applyAxisAngle(new Vector3(0, 1, 0), fallback.yaw);
    expect(hand.distanceTo(previous)).toBeLessThan(0.002);
  }
  expect(samples).toBeGreaterThan(5);
  fallback.dispose();
});

it.each(rates)('meets the Fire flick in a continuous running stride at %i Hz', (hz) => {
  for (const sprint of [false, true]) {
    const { sim, player, actor } = range();
    const control = new Rig(renderer['library']!, 'player');
    let muzzle: Vector3 | undefined;
    let error = Infinity,
      release = 0,
      drift = 0;
    sim.events.on('abilityUsed', (e) => {
      if (e.id === 'fire') muzzle = new Vector3().copy(e.pos).addScaledVector(e.dir, 0.4);
    });
    const held: Action[] = sprint ? ['forward', 'sprint'] : ['forward'];
    let frame = 0;
    for (let tick = 0; tick < 70; tick++) {
      const previous = new Vector3().copy(player.pos);
      sim.step(scriptedInput(held, tick === 44 ? ['ability2'] : []), FIXED_DT);
      for (; frame * 60 < (tick + 1) * hz; frame++) {
        const v = player.view();
        v.pos = new Vector3().lerpVectors(previous, v.pos, (frame * 60) / hz - tick);
        renderer.sync([v], 1 / hz, sim.time);
        const { rig, root } = actor();
        const plain: CharacterView = v.anim === 'cast' ? { ...v, anim: sprint ? 'sprint' : 'run', aim: null } : v;
        control.pose(plain, 1 / hz);
        if (tick >= 44) {
          for (const joint of ['footL', 'footR', 'hips'] as const) {
            const a = new Vector3().setFromMatrixPosition(rig.parts[joint].matrixWorld);
            const b = new Vector3().setFromMatrixPosition(control.parts[joint].matrixWorld);
            drift = Math.max(drift, a.distanceTo(b));
          }
        }
        if (muzzle && !release) {
          release = tick;
          const palm = new Vector3(0, 0.085, 0)
            .applyMatrix4(rig.parts.handR.matrixWorld)
            .applyQuaternion(root.quaternion)
            .add(root.position);
          error = palm.distanceTo(muzzle);
          const bolt = sim.projectiles[0].view();
          expect(bolt.kind).toBe('fireBolt');
          expect(muzzle.distanceTo(bolt.pos)).toBeLessThan(0.002);
        }
      }
    }
    expect(error).toBeLessThan(0.002);
    expect(drift).toBeLessThan(0.001);
    control.dispose();
  }
});

it.each(rates)('plants the Step crouch at the old portal, cuts, then lands at the live root at %i Hz', (hz) => {
  const { sim, player, actor } = range();
  let blink: GameEvents['teleport'] | undefined;
  sim.events.on('teleport', (e) => {
    if (e.phase === 'appear') blink = e;
  });
  let launch = false,
    gap = false,
    landing = false;
  let frame = 0;
  for (let tick = 0; tick < 70; tick++) {
    const previous = new Vector3().copy(player.pos);
    sim.step(scriptedInput(['forward'], tick === 44 ? ['ability3'] : []), FIXED_DT);
    for (; frame * 60 < (tick + 1) * hz; frame++) {
      const v = player.view();
      v.pos = new Vector3().lerpVectors(previous, v.pos, (frame * 60) / hz - tick);
      renderer.sync([v], 1 / hz, sim.time);
      if (!blink) continue;
      const { rig, root, scarf } = actor();
      expect(forestScarf.get(scene)?.points).toBe(scarf.mesh.visible ? scarf.points : undefined);
      const head = rig.parts.hood.matrixWorld.elements[13];
      if (!root.visible) {
        expect(scarf.mesh.visible).toBe(false);
        gap = true;
      } else if (v.presence === 0) {
        expect(root.position.distanceTo(blink.from)).toBeLessThan(0.001);
        expect(head).toBeLessThan(1);
        launch = true;
      } else if (!landing) {
        expect(root.position.distanceTo(v.pos)).toBeLessThan(0.001);
        expect(root.position.distanceTo(blink.to)).toBeLessThan(1.1);
        expect(head).toBeLessThan(1.05);
        expect(scarf.points.at(-1)!.distanceTo(scarf.points[0])).toBeLessThan(3.1);
        landing = true;
      }
    }
  }
  expect(launch && gap && landing).toBe(true);
  expect(actor().rig.parts.hood.matrixWorld.elements[13]).toBeGreaterThan(1.15);
});

it.each(rates)('eases out of Berserk before the first ordinary idle sample at %i Hz', (hz) => {
  const { sim, player, actor } = range();
  const reference = new Rig(renderer['library']!, 'player');
  let previous = 0,
    max = 0,
    expired = false,
    frame = 0;
  for (let tick = 0; tick < 315; tick++) {
    sim.step(scriptedInput([], tick === 10 ? ['ability1'] : []), FIXED_DT);
    for (; frame * 60 < (tick + 1) * hz; frame++) {
      const v = player.view();
      renderer.sync([v], 1 / hz, sim.time);
      reference.pose({ ...v, berserk: false }, 1 / hz);
      const offset = reference.parts.hips.matrixWorld.elements[13] - actor().rig.parts.hips.matrixWorld.elements[13];
      if (tick === 288) expect(offset).toBeGreaterThan(0.1);
      if (tick > 289) {
        max = Math.max(max, Math.abs(offset - previous));
        if (!v.berserk && !expired) {
          expect(offset).toBe(0);
          expect(previous).toBe(0);
          expired = true;
        }
      }
      previous = offset;
    }
  }
  expect(expired).toBe(true);
  expect(max).toBeLessThan(0.026);
  reference.dispose();
});

it.each(rates)('keeps the actual jumping and falling shoes through an airborne cast at %i Hz', (hz) => {
  for (const [takeoff, fire, second, sprint] of [
    [30, 33, -1, false],
    [30, 37, -1, false],
    [30, 41, -1, false],
    [30, 45, -1, false],
    [31, 46, -1, false],
    // Fire can overlap the second impulse, start before that jump was
    // displayed at 30 Hz, or span the first planted stride on landing.
    [29, 37, 39, true],
    [29, 40, 39, true],
    [29, 47, -1, true],
  ] as const) {
    const { sim, player, actor } = range();
    const compare = new Sim(graveyard());
    const plain = createPlayer({ spawn: { x: 0, y: 0, z: -11 }, yaw: 0, combat: createCombatKit().combat });
    compare.add(plain);
    const control = new Rig(renderer['library']!, 'player');
    let muzzle: Vector3 | undefined;
    sim.events.on('abilityUsed', (e) => {
      if (e.id === 'fire') muzzle = new Vector3().copy(e.pos).addScaledVector(e.dir, 0.4);
    });
    let frame = 0,
      drift = 0,
      casts = 0;
    for (let tick = 0; tick < 76; tick++) {
      const jump: Action[] = tick === takeoff || tick === second ? ['jump'] : [];
      const held: Action[] = ['forward', ...jump];
      if (sprint) held.push('sprint');
      const last = player.view().pos;
      sim.step(scriptedInput(held, tick === fire ? ['ability2'] : jump), FIXED_DT);
      compare.step(scriptedInput(held, jump), FIXED_DT);
      for (; frame * 60 < (tick + 1) * hz; frame++) {
        const v = player.view();
        const ref = plain.view();
        expect(v.pos).toEqual(ref.pos);
        // Interpolated feet can be above the ground on a planted tick.
        const alpha = (frame * 60) / hz - tick;
        v.pos = new Vector3().lerpVectors(last, v.pos, alpha);
        ref.pos = new Vector3().lerpVectors(last, ref.pos, alpha);
        if (v.anim === 'cast' && !v.grounded) casts++;
        if (sprint && tick === (second === 39 ? 44 : 54)) {
          expect(v.anim).toBe('cast');
          expect(ref.anim).toBe(second === 39 ? 'doubleJump' : 'sprint');
        }
        // VFX and HUD still consume the original cast after the body pose.
        renderer.sync([Object.freeze(v)], 1 / hz, sim.time);
        control.pose(ref, 1 / hz);
        // The 30 Hz replay skips tick 45. Do not pin a later frame to a
        // stale muzzle: check the handoff only on the release tick itself.
        if (fire === 37 && second === 39 && tick === 45 && alpha < 1e-6) {
          const { rig, root } = actor();
          const palm = new Vector3(0, 0.085, 0)
            .applyMatrix4(rig.parts.handR.matrixWorld)
            .applyQuaternion(root.quaternion)
            .add(root.position);
          expect(v.anim).toBe('doubleJump');
          expect(muzzle!.distanceTo(sim.projectiles[0].view().pos)).toBeLessThan(0.002);
          expect(palm.distanceTo(muzzle!)).toBeLessThan(0.002);
        }
        for (const key of ['hips', 'thighL', 'thighR', 'footL', 'footR'] as const) {
          const a = new Vector3().setFromMatrixPosition(actor().rig.parts[key].matrixWorld);
          const b = new Vector3().setFromMatrixPosition(control.parts[key].matrixWorld);
          drift = Math.max(drift, a.distanceTo(b));
        }
      }
    }
    control.dispose();
    expect(casts).toBeGreaterThan(0);
    expect(drift, `jump ${takeoff}, cast ${fire}, second jump ${second}`).toBeLessThan(0.002);
  }
});

it.each([false, true])('limits airborne Fire recovery through fall and touchdown (fallback: %s)', (fallback) => {
  for (const [hz, yaw, cast] of [
    [60, 1, 47],
    [30, -1, 47],
    [60, -1, 37],
  ]) {
    const { sim, player, actor } = range();
    const release = cast + 8;
    const transition = cast === 37 ? 48 : 60;
    const chest = new Quaternion();
    const hood = new Vector3();
    let muzzle: Vector3 | undefined;
    sim.events.on('abilityUsed', (e) => {
      if (e.id === 'fire') muzzle = new Vector3().copy(e.pos).addScaledVector(e.dir, 0.4);
    });
    for (let tick = 0; tick <= release + 20; tick++) {
      const previous = player.view().pos;
      const jump: Action[] = tick === 29 || tick === 39 ? ['jump'] : [];
      sim.step(
        scriptedInput(['forward', 'sprint', ...jump], tick === cast ? ['ability2'] : jump, [], tick >= cast ? yaw : 0),
        FIXED_DT,
      );
      // Even ticks only at 30 Hz: the release itself is never rendered.
      if (hz === 30 && tick % 2) continue;
      const v = player.view();
      v.pos = previous; // game interpolation at alpha = 0
      if (fallback) v.motorAnim = v.motorAnimTime = v.motorAnimProgress = undefined;
      renderer.sync([v], 1 / hz, sim.time);
      const { root, rig } = actor();
      if (tick === release) {
        const palm = new Vector3(0, 0.085, 0)
          .applyMatrix4(rig.parts.handR.matrixWorld)
          .applyQuaternion(root.quaternion)
          .add(root.position);
        expect(palm.distanceTo(muzzle!)).toBeLessThan(0.002);
      }
      const next = rig.parts.chest.getWorldQuaternion(new Quaternion());
      const pos = new Vector3().setFromMatrixPosition(rig.parts.hood.matrixWorld);
      const step = (chest.angleTo(next) * 180) / Math.PI;
      const context = `${hz} Hz, yaw ${yaw}, cast ${cast}, tick ${tick}`;
      if (tick === transition) {
        expect(v.anim).toBe(cast === 37 ? 'fall' : 'sprint');
        expect(hood.distanceTo(pos), context).toBeLessThan(0.1);
      }
      if (tick > release && tick <= release + 12) expect(step, context).toBeLessThan(360 / hz + 0.01);
      // Include the handoff back to the unfiltered run, not just the cut.
      if (tick > release) {
        expect(step, context).toBeLessThan((14 * 60) / hz);
        expect(hood.distanceTo(pos), context).toBeLessThan((0.11 * 60) / hz);
      }
      chest.copy(next);
      hood.copy(pos);
    }
  }
});

it.each([30, 60, 144])('opens Berserk on the +150 ms eruption without stopping the motor at %i Hz', (hz) => {
  for (const sprint of [false, true]) {
    const { sim, player, actor } = range();
    const control = new Rig(renderer['library']!, 'player');
    const brush = brushTexture();
    const normal = new Scarf(washes(brush), true, false);
    const chest = new Quaternion();
    const hood = new Vector3();
    const hand = new Vector3();
    let frame = 0,
      hit = false,
      settled = false,
      whip = 0;
    // Tick 33 is intentionally skipped at 30 Hz. Tick 42 is the VFX hit.
    for (let tick = 0; tick < 72; tick++) {
      const prev = new Vector3().copy(player.pos);
      sim.step(scriptedInput(sprint ? ['forward', 'sprint'] : [], tick === 33 ? ['ability1'] : []), FIXED_DT);
      for (; frame * 60 < (tick + 1) * hz; frame++) {
        const v = player.view();
        v.pos = new Vector3().lerpVectors(prev, v.pos, (frame * 60) / hz - tick);
        renderer.sync([v], 1 / hz, sim.time);
        const { rig, scarf } = actor();
        control.pose({ ...v, berserk: false }, 1 / hz, 1 / hz, sim.time);
        normal.update(v, scarf.points[0], rig.yaw, 1 / hz, sim.time);
        const point = (key: 'hood' | 'handR' | 'handL' | 'hips' | 'footL' | 'footR', r = rig) =>
          new Vector3().setFromMatrixPosition(r.parts[key].matrixWorld);
        const q = rig.parts.chest.getWorldQuaternion(new Quaternion());
        const h = point('hood'),
          wrist = point('handR');
        if (tick >= 33) {
          const ticks = Math.max(1, 60 / hz);
          expect(chest.angleTo(q)).toBeLessThan(0.26 * ticks);
          expect(hood.distanceTo(h)).toBeLessThan(0.15 * ticks);
          expect(hand.distanceTo(wrist)).toBeLessThan(0.19 * ticks);
          if (tick <= 58) {
            for (const key of ['footL', 'footR'] as const)
              expect(point(key).distanceTo(point(key, control))).toBeLessThan(0.003);
            if (sprint) expect(point('hips').distanceTo(point('hips', control))).toBeLessThan(0.001);
            whip = Math.max(whip, scarf.points.at(-1)!.distanceTo(normal.points.at(-1)!));
          }
          const tip = new Vector3(0, -0.122, 1.059).applyMatrix4(rig.parts.sword.matrixWorld);
          if (tick === 42) {
            expect(rig.abilities!.roarAge).toBeCloseTo(0.15);
            if (!sprint) expect(point('hips', control).y - point('hips').y).toBeGreaterThan(0.21);
            expect(point('handL').x - wrist.x).toBeGreaterThan(1.04);
            expect(h.z).toBeLessThan(point('hood', control).z - 0.18);
            expect(tip.x).toBeLessThan(wrist.x - 0.55);
            expect(tip.y).toBeLessThan(wrist.y);
            hit = true;
          }
          if (tick === 68) {
            expect(point('hips', control).y - point('hips').y).toBeCloseTo(0.105, 2);
            expect(tip.distanceTo(wrist)).toBeLessThan(0.001);
            settled = true;
          }
        }
        chest.copy(q);
        hood.copy(h);
        hand.copy(wrist);
      }
    }
    expect(hit && settled).toBe(true);
    expect(whip).toBeGreaterThan(0.75);
    normal.dispose();
    brush.dispose();
    control.dispose();
  }
});

const draws = rates.flatMap((hz) => [false, true].map((skip) => ({ hz, skip })));
it.each(draws)('carries the Berserk torso through attacks at $hz Hz (skip startup: $skip)', ({ hz, skip }) => {
  for (const rate of [1, 2] as const) {
    for (const [key, anim] of [
      ['forward', 'lunge'],
      ['back', 'backSlash'],
      ['right', 'wideSlash'],
      ['sprint', 'sprintAttack'],
      ['jump', 'airSwipe'],
      ['attack', 'swipe'],
      ['heavy', 'heavyAttack'],
    ] as const) {
      const { sim, player, actor } = range();
      const control = new Rig(renderer['library']!, 'player');
      const chain = ['spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', 'clavicle_l', 'clavicle_r'].map((name) => ({
        name,
        previous: new Quaternion(),
      }));
      const tip = new Vector3();
      const live = rate === 1 && anim === 'swipe';
      const context = `${anim} at ${live ? 'live speed' : `${rate}×`}, ${hz} Hz, ${skip ? 'missed draw' : 'full startup'}`;
      let frame = 0,
        last = -1,
        entered = false,
        hit = false;
      // Trigger on tick 33; interrupt on the +150 ms beat. Replay the combat
      // clock at double speed without doubling the display or ability clock.
      // Include the heavy's longer wind-up and the last active frame.
      for (let tick = 0; tick <= (key === 'heavy' ? 75 : 57); tick++) {
        const jump = key === 'jump' && tick === 27;
        const directional = key === 'forward' || key === 'back' || key === 'right';
        const held: Action[] =
          key === 'sprint' ? ['forward', 'sprint'] : jump || (directional && tick >= 42) ? [key] : [];
        // Reproduce the standing swipe through the actual ability binding.
        // Synthesize only the overlay for the clock-controlled recordings
        // so combat's own speed multiplier cannot double them again.
        if (!live && tick === 33)
          sim.events.emit('abilityUsed', {
            ownerId: player.id,
            id: 'berserk',
            pos: player.pos,
            dir: player.view().vel,
          });
        const strike = key === 'heavy' ? 'heavy' : 'attack';
        const pressed: Action[] = jump ? ['jump'] : live && tick === 33 ? ['ability1'] : tick === 42 ? [strike] : [];
        sim.step(scriptedInput(held, pressed), FIXED_DT);
        if (tick > 42 && rate === 2) sim.step(scriptedInput(held), FIXED_DT);
        const v = live ? player.view() : { ...player.view(), berserk: tick >= 33, attackRate: rate };
        if (live && tick === 42) expect(v.berserk).toBe(true);
        for (; frame * 60 < (tick + 1) * hz; frame++) {
          if (skip && v.attackPhase === 'startup') continue;
          const dt = (frame - last) / hz;
          last = frame;
          const time = (tick + 1) * FIXED_DT;
          renderer.sync([v], dt, time);
          control.pose(v, dt, dt, time);
          const { rig } = actor();
          // The pelvis is animated independently: measure in rig space,
          // including first contact and the frames after the weapon blend.
          for (const { name, previous } of chain) {
            const q = rig['nodes'][name].getWorldQuaternion(new Quaternion()).normalize();
            if (tick >= 42 && v.attackPhase) {
              const limit = entered ? Math.min(0.25, 15 / hz) : 0.1;
              expect(previous.angleTo(q), `${context}, ${name} ${v.attackPhase} tick ${tick}`).toBeLessThan(limit);
            }
            previous.copy(q);
          }
          const next = new Vector3(0, -0.122, 1.059).applyMatrix4(rig.parts.sword.matrixWorld);
          if (tick >= 42 && !entered) {
            expect(v.anim, context).toBe(anim);
            expect(v.attackPhase, context).toBe(skip ? 'active' : 'startup');
            if (!skip) expect(tip.distanceTo(next), context).toBeLessThan(0.16);
            entered = true;
          }
          // Check the length of each link, not the shoulder-to-hand chord:
          // a bent elbow could otherwise conceal an overstretched sleeve.
          for (const name of ['lowerarm_r', 'hand_r']) {
            const length = rig['nodes'][name].position.length();
            expect(length, `${context}, ${name} tick ${tick}`).toBeLessThanOrEqual(
              1.15 * control['nodes'][name].position.length(),
            );
          }
          if (tick >= 42 && v.attackPhase !== 'active') {
            for (const name of ['clavicle_r', 'lowerarm_r', 'hand_r']) {
              expect(rig['nodes'][name].position.equals(control['nodes'][name].position), context).toBe(true);
            }
          }
          if (v.attackPhase === 'active') {
            // A hidden or partially drawn sword can agree with a second
            // delayed rig and still miss. Check real reach and grip as well.
            const hand = new Vector3().setFromMatrixPosition(rig.parts.handR.matrixWorld);
            const shortBlade = anim === 'airSwipe' || anim === 'swipe';
            expect(next.distanceTo(hand), context).toBeGreaterThan(shortBlade ? 0.7 : 0.9);
            expect(rig.parts.sword.matrixWorld.elements, context).toEqual(control.parts.sword.matrixWorld.elements);
            for (const foot of ['footL', 'footR'] as const) {
              const pos = new Vector3().setFromMatrixPosition(rig.parts[foot].matrixWorld);
              expect(
                pos.distanceTo(new Vector3().setFromMatrixPosition(control.parts[foot].matrixWorld)),
                context,
              ).toBeLessThan(0.002);
            }
            expect(
              hand.distanceTo(new Vector3().setFromMatrixPosition(control.parts.handR.matrixWorld)),
              context,
            ).toBeLessThan(0.002);
            hit = true;
          }
          tip.copy(next);
        }
      }
      expect(entered && hit, context).toBe(true);
      control.dispose();
    }
  }
});

it('ages a skipped Berserk windup from the event and yields to the first sprint cut', () => {
  const { sim, player, actor } = range();
  const control = new Rig(renderer['library']!, 'player');
  let active = false;
  for (let tick = -34; tick <= 30; tick++) {
    sim.step(scriptedInput(['forward', 'sprint'], tick === 0 ? ['ability1'] : tick === 10 ? ['attack'] : []), FIXED_DT);
    if (tick >= 0 && tick < 9) continue;
    const v = player.view();
    const dt = tick === 9 ? 10 * FIXED_DT : FIXED_DT;
    renderer.sync([v], dt, sim.time);
    control.pose(v, dt, dt, sim.time); // same buff, without the abilityUsed event
    const { rig } = actor();
    if (tick === 9) {
      expect(rig.parts.handL.matrixWorld.elements[12] - rig.parts.handR.matrixWorld.elements[12]).toBeGreaterThan(1);
      expect(rig.abilities!.roarAge).toBeCloseTo(0.15);
    }
    if (v.attackPhase === 'active') {
      expect(v.anim).toBe('sprintAttack');
      // The hood and free arm can still be catching up. The strike and
      // the foot plants must already match the uninterrupted attack.
      for (const key of ['sword', 'footL', 'footR'] as const) {
        expect(rig.parts[key].matrixWorld.elements).toEqual(control.parts[key].matrixWorld.elements);
      }
      const wrist = new Vector3().setFromMatrixPosition(rig.parts.handR.matrixWorld);
      expect(wrist.distanceTo(new Vector3().setFromMatrixPosition(control.parts.handR.matrixWorld))).toBeLessThan(
        0.002,
      );
      active = true;
    }
  }
  expect(active).toBe(true);
  control.dispose();
});

it.each(['attack', 'heavy'] as const)(
  'deepens Berserk stance and carries the %s through only after contact',
  (attack) => {
    const { sim, player, actor } = range();
    const control = new Rig(renderer['library']!, 'player');
    const tip = (r: Rig) => new Vector3(0, -0.122, 1.059).applyMatrix4(r.parts.sword.matrixWorld);
    let active = -1,
      follow = 0,
      expired = false;
    for (let tick = -20; tick <= 303; tick++) {
      sim.step(scriptedInput([], tick === 0 ? ['ability1'] : tick === 18 ? [attack] : []), FIXED_DT);
      const v = player.view();
      renderer.sync([v], FIXED_DT, sim.time);
      control.pose({ ...v, berserk: false }, FIXED_DT);
      const { rig, scarf } = actor();
      const diff = tip(rig).distanceTo(tip(control));
      if (tick === 16)
        expect(control.parts.hips.matrixWorld.elements[13] - rig.parts.hips.matrixWorld.elements[13]).toBeGreaterThan(
          0.09,
        );
      if (v.attackPhase === 'active') active = Math.max(active, diff);
      if (v.attackPhase === 'recovery') follow = Math.max(follow, diff);
      if (tick > 290 && !v.berserk && !expired) {
        expect(scarf['rage']).toBe(0);
        for (const key of ['hips', 'hood', 'handL', 'handR'] as const)
          expect(rig.parts[key].matrixWorld.equals(control.parts[key].matrixWorld)).toBe(true);
        expired = true;
      }
    }
    expect(active).toBeGreaterThanOrEqual(0);
    expect(active).toBeLessThan(0.002);
    expect(follow).toBeGreaterThan(0.3);
    expect(expired).toBe(true);
    control.dispose();
  },
);
