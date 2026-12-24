import { afterAll, beforeAll, expect, it } from 'vitest';
import { Group, Line3, Object3D, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT, type CharacterView, type GameEvents } from '../../core/contract';
import { deliverHit, makeHit } from '../../mechanics/shared/damage';
import { harness } from '../../mechanics/boss/testing';
import { scriptedInput } from '../../core/input';
import { angleDiff } from '../../core/math';
import { at, engage, masterSpawn, pastEngageBeat, setup, setupReal } from '../../mechanics/boss/master/testkit';
import { MASTER_AI, MH } from '../../mechanics/boss/master/master';
import { Library } from '../../render/characters/library';
import { Rig } from '../../render/characters/pose';
import { model } from '../../render/characters/model';
import { lastSection, steel as templeSteel, stroke as templeStroke } from '../../render/characters/shogun';
import { Scarf } from '../../render/characters/scarf';
import { Traces } from '../../render/characters/traces';
import { bodyRadius, masterPointZ } from '../../render/characters/dimensions';
import { brushTexture, washes } from '../../render/characters/paint';

// Compare local ranges of motion in units of the original two-metre rig.
// Floor and strike coordinates below remain in world metres.
const size = MH / 2;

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

// Point VITE_SHOGUN_MAIN at a checkout of 48ce5036 for a matrix-by-matrix
// comparison. Keep its full replay fingerprints for shallow CI checkouts.
it.skipIf(size !== 1 || 'foot' in MASTER_AI)('matches main from live 2 m idle through the chain', async () => {
  const root = import.meta.env.VITE_SHOGUN_MAIN;
  const MainRig: typeof Rig | undefined =
    root && (await import(/* @vite-ignore */ `${root}/src/render/characters/pose.ts`)).Rig;
  const main = MainRig && new MainRig(library, 'shogun', 'shogun');
  const rig = new Rig(library, 'shogun', 'shogun');
  const w = setup(at(0, 0, -20));
  w.sim.events.on('swipe', (e) => rig.swipe(e));
  const trace = { hood: [] as number[], hips: [] as number[], sword: [] as number[] };
  const tip = (r: Rig) => new Vector3(0, 0, 1.059 * 1.85).applyMatrix4(r.parts.sword.matrixWorld);
  for (let tick = -60; tick < 120; tick++) {
    if (tick === 0) {
      w.player.pos.z = 1;
      expect(w.master.debugStartAttack('chain', w.ctx())).toBe(true);
    }
    w.step();
    const v = w.master.view();
    expect(v.height).toBe(2);
    expect(v.footwork).toBeUndefined();
    rig.pose(v, FIXED_DT);
    if (main) {
      main.pose(v, FIXED_DT);
      // Check the pelvis bone as well as the fitted armour socket below.
      expect(rig.parts.hips.parent!.matrixWorld.elements, `pelvis ${tick}`).toEqual(
        main.parts.hips.parent!.matrixWorld.elements,
      );
      expect(tip(rig), `steel tip ${tick}`).toEqual(tip(main));
    }
    for (const key of ['hood', 'hips', 'sword'] as const) {
      const matrix = rig.parts[key].matrixWorld.elements;
      if (main) expect(matrix, `${key} ${v.anim} tick ${tick}`).toEqual(main.parts[key].matrixWorld.elements);
      // Quantise to microns so libm rounding doesn't affect the trace.
      for (const value of matrix) trace[key].push(Math.round(value * 1e6));
    }
  }
  expect(w.events('swipe')).toHaveLength(3);
  rig.dispose();
  main?.dispose();
  const { createHash } = await import('node:' + 'crypto');
  const digest = (values: number[]) => createHash('sha256').update(values.join(',')).digest('hex');
  expect({ hood: digest(trace.hood), hips: digest(trace.hips), sword: digest(trace.sword) }).toEqual({
    hood: '3ed2fb37ddd1d7bee1c7f396f8d5727e109195e02fd921e894ba05090cac73f3',
    hips: '32890bccdee8de2e557b50be39f8a7348cd9354633b34ce530176f061a88ca5f',
    sword: '6583f308d46ca401dafe8caa45ded230621db8b456cc67898bf09efe4c80ad96',
  });
});

it('scales the master from the published body and shifts his weight without moving the salute point', () => {
  const rig = new Rig(library, 'shogun', 'shogun');
  const v = setup(at(0, 0, -20)).master.view();
  Object.assign(v, { grounded: true, anim: 'idle', stance: undefined, height: 2 });
  const { hood, sword, hips } = rig.parts;
  rig.pose(v, FIXED_DT);
  const original = new Vector3().setFromMatrixColumn(hood.matrixWorld, 1).length();
  v.height = 2.5;
  const shifts: number[] = [];
  for (let i = 0; i < 150; i++) {
    rig.pose(v, FIXED_DT);
    shifts.push(hips.matrixWorld.elements[12]);
    expect(Math.abs(new Vector3(0, 0, 1.059 * 1.85).applyMatrix4(sword.matrixWorld).y)).toBeLessThan(0.002);
  }
  expect(new Vector3().setFromMatrixColumn(hood.matrixWorld, 1).length() / original).toBeCloseTo(1.25, 2);
  expect(Math.max(...shifts) - Math.min(...shifts)).toBeGreaterThan(0.012);
  rig.dispose();
});

it('distinguishes the master from the valley boss and prefers an explicit radius', () => {
  const v = { ...setup(at(0, 0, 0)).master.view(), radius: undefined };
  expect(bodyRadius({ ...v, height: 2 })).toBe(0.45);
  expect(bodyRadius({ ...v, height: 2.5 })).toBe(0.5625);
  expect(bodyRadius({ ...v, height: 2.5, radius: 0.58 })).toBe(0.58);
  expect(bodyRadius({ ...v, boss: undefined, height: 2.9 })).toBe(0.85);
});

it.each([30, 60, 144])('fits the master’s contact radius, mantle and rush trail to his view at %i Hz', (hz) => {
  const w = setup(at(0, 0, 0));
  const rig = new Rig(library, 'shogun', 'shogun');
  const map = brushTexture();
  const cape = new Scarf(washes(map), false, true, true);
  const traces = new Traces(map, false);
  const root = new Group();
  let tick = 0,
    samples = 0,
    maxError = 0;
  expect(w.master.debugStartAttack('rush', w.ctx())).toBe(true);
  for (let frame = 1; frame <= hz * 2; frame++) {
    while (tick < Math.floor((frame * 60) / hz)) {
      w.step();
      tick++;
    }
    const v = w.master.view();
    const box = w.master.bounds();
    expect(bodyRadius(v)).toBeCloseTo((box.max.x - box.min.x) / 2, 6);
    // Keep the size regression live in CI before the size producer merges.
    if (v.height === 2) v.height = 2.5;
    expect(bodyRadius(v)).toBe(0.5625);
    rig.pose(v, 1 / hz);
    root.position.copy(v.pos);
    root.rotation.y = rig.yaw;
    const neck = new Vector3(0, 0, -0.52)
      .applyMatrix4(rig.parts.neck.matrixWorld)
      .applyQuaternion(root.quaternion)
      .add(v.pos);
    cape.update(v, neck, rig.yaw, 1 / hz, frame / hz);
    expect(cape.mesh.position.distanceTo(neck)).toBeLessThan(1e-6);
    expect(cape.mesh.material.uniforms.width.value).toBeCloseTo(0.185, 6);
    traces.update(v, rig, root, frame / hz);
    if (v.anim !== 'rush') continue;
    expect(traces.mesh.visible).toBe(true);
    const positions = traces.mesh.geometry.attributes.position;
    // Last ribbon, eight samples of two vertices each, newest pair first.
    const trail = new Vector3().fromBufferAttribute(positions, positions.count - 16);
    const steel = new Vector3(0, 0, 1.059 * 1.85)
      .applyMatrix4(rig.parts.sword.matrixWorld)
      .applyQuaternion(root.quaternion);
    // The rushing guard carries the bevel into the lane, not the point.
    // Keep the ribbon on that moving outboard tip, rather than extending
    // the katana to the old capsule's 1.70 m forward extremity.
    const blade = rig.parts.sword.matrixWorld;
    expect(new Vector3().setFromMatrixColumn(blade, 1).normalize().z).toBeGreaterThan(0.98);
    expect(Math.abs(new Vector3().setFromMatrixColumn(blade, 2).normalize().z)).toBeLessThan(0.1);
    maxError = Math.max(maxError, trail.distanceTo(steel));
    samples++;
  }
  traces.dispose();
  cape.dispose();
  map.dispose();
  rig.dispose();
  expect(samples).toBeGreaterThan(1);
  expect(maxError).toBeLessThan(1e-6);
});

it('leads a wrapped turn with the eyes, not the belt', () => {
  const rig = new Rig(library, 'shogun', 'shogun');
  const v = setup(at(0, 0, -20)).master.view();
  Object.assign(v, { grounded: true, anim: 'idle', stance: 'guard', yaw: Math.PI - 0.1, height: 2.5 });
  const turn = (lookYaw: number) => {
    v.lookYaw = lookYaw;
    for (let i = 0; i < 24; i++) rig.pose(v, FIXED_DT);
    return [rig.parts.hood, rig.parts.chest, rig.parts.hips].map(({ matrixWorld: { elements: e } }) =>
      Math.atan2(e[8], e[10]),
    );
  };
  const before = turn(v.yaw);
  const [eyes, chest, belt] = turn(-Math.PI + 0.55).map((angle, i) => angle - before[i]);
  expect(eyes).toBeGreaterThan(0.45);
  expect(chest).toBeGreaterThan(0.08);
  expect(chest).toBeLessThan(eyes * 0.5);
  expect(Math.abs(belt)).toBeLessThan(0.04);
  rig.dispose();
});

it.each([30, 60, 144])('plants a circling master and transfers through the dash and cut at %i Hz', (hz) => {
  const rig = new Rig(library, 'shogun', 'shogun');
  const v: CharacterView = {
    ...setup(at(0, 0, -20)).master.view(),
    height: 2.5,
    anim: 'idle',
    grounded: true,
    stance: 'guard',
    yaw: 0,
    pos: at(0, 0, 0),
    vel: at(0, 0, 0),
  };
  const { footL, footR, hood, hips, handL, handR, sword } = rig.parts;
  let previous: Vector3[] = [],
    crosses = 0,
    contacts = 0;
  const dt = 1 / hz;
  const phase = (anim: CharacterView['anim'], seconds: number, move?: CharacterView['footwork']) => {
    const frames = Math.round(seconds * hz);
    for (let i = 1; i <= frames; i++) {
      const p = i / frames;
      const speed = Math.min(1, p * 6, (1 - p) * 6);
      const side =
        anim === 'walk' ? 4.2 * speed : move === 'sidestep' ? -2.2 / seconds : move === 'hop' ? 2.5 / seconds : 0;
      const forward = move === 'dashIn' ? 20 : move === 'backstep' ? -2.2 / seconds : anim === 'run' ? 8.5 * speed : 0;
      const turn = anim === 'walk' ? -0.85 * speed : anim === 'idle' && !move ? 3.5 * Math.sin(2 * Math.PI * p) : 0;
      v.anim = anim;
      v.animProgress = p;
      v.animTime = i * dt;
      v.telegraph = anim === 'windup' ? 'slash' : undefined;
      v.footwork = move;
      v.footworkT = p;
      v.vel.x = side * Math.cos(v.yaw) + forward * Math.sin(v.yaw);
      v.vel.z = forward * Math.cos(v.yaw) - side * Math.sin(v.yaw);
      // In game the root can be a full sim tick behind the hint. Deliver
      // the last 33 cm on the first wind-up sample, not during dashIn.
      const travel = dt - (move === 'dashIn' && i === 1 ? Math.min(dt, FIXED_DT) : 0);
      const tail = anim === 'windup' && i === 1 ? 20 * Math.min(dt, FIXED_DT) : 0;
      v.pos.x += v.vel.x * travel + Math.sin(v.yaw) * tail;
      v.pos.z += v.vel.z * travel + Math.cos(v.yaw) * tail;
      v.grounded = move !== 'hop' || p === 1;
      v.pos.y = v.grounded ? 0 : 0.34 * Math.sin(Math.PI * p);
      v.yaw += turn * dt;
      v.lookYaw = v.yaw + 0.16 * turn;
      rig.pose(v, dt);
      const points = [footL, footR, hood, hips, handL, handR].map((part) =>
        new Vector3().setFromMatrixPosition(part.matrixWorld),
      );
      points.push(new Vector3(0, 0, 1.059 * 1.85).applyMatrix4(sword.matrixWorld));
      if (move === 'sidestep' && points[0].x < points[1].x && Math.min(points[0].y, points[1].y) > 0.1) crosses++;
      for (const foot of points.slice(0, 2)) foot.applyAxisAngle(Object3D.DEFAULT_UP, v.yaw).add(v.pos);
      if (previous.length) {
        const label = `${move ?? anim} ${i}/${frames}`;
        for (let j = 2; j < points.length; j++) {
          // Through contact both wrists now drive the diagonal (7.56 m/s
          // peak). Keep the old 6 m/s cap on transfers and locomotion.
          const striking = (anim === 'windup' && p > 0.8) || (anim === 'attack' && v.animTime <= 0.14);
          const limit = j === 6 ? 23 : j < 4 ? 4 : striking ? 8 : 6;
          expect(points[j].distanceTo(previous[j]) * hz, `${label} joint ${j}`).toBeLessThan(limit);
        }
        if (anim === 'walk' || (!move && anim === 'run')) {
          if (anim === 'walk') expect(Math.min(points[0].y, points[1].y), label).toBeLessThan(0.026);
          for (const j of [0, 1]) {
            const foot = points[j],
              prior = previous[j];
            if (Math.max(foot.y, prior.y) > 0.04) continue;
            expect(Math.hypot(foot.x - prior.x, foot.z - prior.z), `${label} foot ${j}`).toBeLessThan(0.001);
            contacts++;
          }
        }
      }
      previous = points;
    }
  };
  phase('walk', 1.55);
  phase('dodge', 0.25, 'sidestep');
  phase('idle', 0.6);
  phase('idle', 0.25, 'dashTell');
  phase('run', 0.2, 'dashIn');
  phase('windup', 0.5);
  phase('attack', 0.2);
  phase('recover', 0.55);
  phase('dodge', 0.25, 'backstep');
  phase('idle', 0.35);
  phase('dodge', 0.3, 'hop');
  phase('run', 1.5);
  phase('idle', 0.5);
  expect(crosses).toBeGreaterThan(0);
  expect(contacts).toBeGreaterThan(1.65 * hz);
  rig.dispose();
});

it.each([30, 60, 144])('keeps the displayed arc when a bound ends between ticks at %i Hz', (hz) => {
  const dt = 1 / hz;
  for (const next of ['attack', 'windup', 'recover', 'stagger', 'dodge'] as const) {
    const rig = new Rig(library, 'shogun', 'shogun');
    const { footL, footR, hips, hood, sword } = rig.parts;
    const v = setup(at(0, 0, -20)).master.view();
    const side = next === 'dodge';
    const run = next === 'stagger';
    const dash = !side && !run;
    // Also exercise a producer with footwork but no size increase. The
    // hint ends before the run; the rig must remember it through stagger.
    Object.assign(v, { height: run ? 2 : 2.5, grounded: true, stance: 'guard', yaw: 0, lookYaw: 0 });
    if (run) rig.pose({ ...v, anim: 'idle', footwork: 'dashTell' }, FIXED_DT);
    let prior: Vector3[] = [];
    for (let i = -Math.round(0.9 * hz); i < hz * 0.23; i++) {
      const t = i * dt;
      const flying = dash && t >= -0.2 && i < 0;
      v.anim = i >= 0 ? next : side ? 'walk' : flying || run ? 'run' : 'idle';
      v.telegraph = v.anim === 'windup' ? 'slash' : undefined;
      v.animTime = i < 0 ? t + 1 : t;
      v.animProgress = i < 0 ? 0 : t * 2;
      v.footwork = flying ? 'dashIn' : i >= 0 && side ? 'sidestep' : undefined;
      // Last hint can be a tick older than the interpolated position.
      v.footworkT = flying ? Math.floor((t + 0.2) * 60) / 12 : side && i >= 0 ? t / 0.25 : undefined;
      v.vel.x = side ? (i < 0 ? 4.2 : -8.8) : 0;
      v.vel.z = flying ? 20 : run && i < 0 ? 5.4 : 0;
      v.pos.z = dash ? Math.max(0, Math.min(4, 4 + 20 * t)) : Math.min(t, 0) * v.vel.z;
      v.pos.x += (side && i === 0 ? 4.2 : v.vel.x) * dt;
      rig.pose(v, dt);
      const points = [footL, footR, hips, hood].map((p) => new Vector3().setFromMatrixPosition(p.matrixWorld));
      points.push(new Vector3(0, 0, 1.059 * 1.85).applyMatrix4(sword.matrixWorld));
      if (dash && i === 0) expect(points[4].distanceTo(prior[4])).toBeLessThan(0.001);
      if (i >= 0 && !side) {
        for (let j = 0; j < points.length; j++) {
          const limit = j < 2 ? 10 : j === 4 ? 24 : 4;
          expect(points[j].distanceTo(prior[j]) * hz, `${next} frame ${i} joint ${j}`).toBeLessThan(limit);
        }
      }
      if (side && i === Math.floor(0.125 * hz)) {
        expect(points[3].x - points[2].x).toBeLessThan(-0.04);
        expect(points[1].y - points[0].y).toBeGreaterThan(0.1);
      }
      prior = points;
    }
    rig.dispose();
  }
});

it('drives the three chain planes through contact at peak angular speed', () => {
  const w = setupReal(at(0, 0, -20));
  const rig = new Rig(library, 'shogun', 'shogun');
  const hits: number[] = [],
    tips: Vector3[] = [],
    speeds: number[] = [];
  const axis = new Vector3();
  w.sim.events.on('swipe', (e) => {
    hits.push(tips.length);
    rig.swipe(e);
  });
  for (let tick = -60; tick < 93; ++tick) {
    if (!tick) {
      w.player.pos.z = 2.5;
      expect(w.master.debugStartAttack('chain', w.ctx())).toBe(true);
    }
    w.step();
    rig.pose(w.master.view(), FIXED_DT);
    const sword = rig.parts.sword.matrixWorld;
    const dir = new Vector3().setFromMatrixColumn(sword, 2);
    speeds.push(axis.angleTo(dir));
    axis.copy(dir);
    tips.push(new Vector3(0, 0, masterPointZ).applyMatrix4(sword));
  }
  expect(hits).toHaveLength(3);
  hits.forEach((i, cut) => {
    // The two intervals bracketing impact are the contact sample. The
    // blade can still accelerate for the first interval after damage.
    const peak = Math.max(speeds[i], speeds[i + 1]);
    expect(peak).toBeGreaterThan(0.22);
    expect(peak).toBe(Math.max(...speeds.slice(i - 4, i + 5)));
    expect(speeds[i]).toBeGreaterThan(speeds[i - 1]);
    expect(speeds[i + 1]).toBeGreaterThan(speeds[i] * 0.85);
    expect(tips[i].z).toBeGreaterThan(cut === 2 ? 1.4 : 1.9);
    const through = tips[i + 1].clone().sub(tips[i - 1]);
    expect(through.x * (cut === 1 ? -1 : 1)).toBeGreaterThan(0.45);
    // The old flat third cut read as a jab. Require a steep downward
    // passage off centre instead of a horizontal, forward-facing point.
    if (cut === 2) {
      expect(tips[i].x).toBeGreaterThan(0.8);
      expect(through.y).toBeLessThan(-0.7);
    } else expect(through.y * (cut === 1 ? 1 : -1)).toBeGreaterThan(0.25);
  });
  rig.dispose();
});

function checkRelease(rig: Rig) {
  const hands = [rig.parts.handR, rig.parts.handL];
  const elbows = hands.map((h) => new Vector3().setFromMatrixPosition(h.parent!.matrixWorld));
  const rotations = hands.map((h) => {
    const q = new Quaternion();
    h.matrixWorld.decompose(new Vector3(), q, new Vector3());
    return q.normalize();
  });
  return (first: boolean) => {
    hands.forEach((hand, i) => {
      // Read the displayed, fitted matrix, without asking Three to refresh it.
      const q = new Quaternion(),
        pos = new Vector3();
      hand.matrixWorld.decompose(pos, q, new Vector3());
      expect(pos.distanceTo(hand.position.clone().applyMatrix4(hand.parent!.matrixWorld))).toBeLessThan(0.0001);
      if (first) {
        expect(q.normalize().angleTo(rotations[i])).toBeLessThan(0.01);
        expect(elbows[i].distanceTo(pos.setFromMatrixPosition(hand.parent!.matrixWorld))).toBeLessThan(0.04);
      }
    });
  };
}

it.each(['chain', 'step', 'rush'] as const)(
  'carries both gauntlets from the last %s sample into recovery',
  (attack) => {
    const w = setupReal(at(0, 0, -20));
    const rig = new Rig(library, 'shogun', 'shogun');
    w.sim.events.on('swipe', (e) => rig.swipe(e));
    let check: ReturnType<typeof checkRelease> | undefined,
      frames = 0;
    for (let tick = -60; tick < 180 && frames < 16; tick++) {
      if (!tick) {
        w.player.pos.z = attack === 'chain' ? 2.5 : attack === 'step' ? -3 : 0;
        expect(w.master.debugStartAttack(attack, w.ctx())).toBe(true);
      }
      w.step();
      const v = w.master.view();
      if (!check && v.anim === 'recover') check = checkRelease(rig);
      rig.pose(v, FIXED_DT);
      if (check) check(frames++ === 0);
    }
    expect(frames).toBe(16);
    rig.dispose();
  },
);

it.each([30, 60, 144])('returns a blocked dash to guard without a swipe at %i Hz', (hz) => {
  for (const anim of ['walk', 'idle'] as const) {
    const w = setupReal(at(0, 0, -20));
    const rig = new Rig(library, 'shogun', 'shogun');
    const v: CharacterView = { ...w.master.view(), grounded: true, anim, vel: at(0, 0, 0) };
    const point = () => new Vector3(0, 0, masterPointZ).applyMatrix4(rig.parts.sword.matrixWorld);
    for (let i = 0; i < hz; i++) rig.pose(v, 1 / hz);
    for (const footwork of ['dashTell', 'dashIn'] as const) {
      const frames = Math.ceil(hz * (footwork === 'dashTell' ? 0.35 : 0.12));
      for (let i = 0; i < frames; i++) rig.pose({ ...v, footwork, footworkT: i / frames }, 1 / hz);
    }
    const before = point();
    const check = checkRelease(rig);
    rig.pose(v, 1 / hz);
    check(true);
    expect(point().distanceTo(before)).toBeLessThan(0.001);
    for (let i = 0; i < hz * 0.2; i++) {
      const prev = point();
      rig.pose(v, 1 / hz);
      check(false);
      expect(point().distanceTo(prev) * hz).toBeLessThan(15);
    }
    rig.dispose();
  }
});

// Older mechanics builds have no reactive step. On the footwork producer,
// trigger it with a real swing and consume its views without injecting vel.
it.skipIf(!('foot' in MASTER_AI)).each([30, 60, 144])('banks into the live reactive step at %i Hz', (hz) => {
  const w = setupReal(at(0, 0, -20));
  const rig = new Rig(library, 'shogun', 'shogun');
  let tick = 0,
    travel = 0,
    lead = 0;
  for (let frame = 1; frame < hz * 0.4; frame++) {
    while (tick < Math.floor((frame * 60) / hz)) {
      if (tick === 2) {
        // He only answers a whiff. At 5 m even the light's full lunge falls short.
        w.player.pos.z = w.master.pos.z - 5;
        engage(w);
        // Engage is not a dodge window. Swing on the first combat tick.
        for (let n = 0; n < 80 && w.master.view().footwork === 'engage'; n++) w.step();
        w.step(scriptedInput(['attack'], ['attack']));
        expect(w.events('swipe')).toHaveLength(1);
      } else w.step();
      tick++;
    }
    const v = w.master.view();
    rig.pose(v, 1 / hz);
    if (v.footwork !== 'sidestep') continue;
    // Master starts on the centreline facing -Z. Travel to world -X
    // leads with the left boot; reversing the step reverses that lead.
    travel = Math.max(travel, Math.abs(v.pos.x));
    const { footR, footL } = rig.parts;
    lead = Math.max(lead, Math.sign(v.pos.x) * (footR.matrixWorld.elements[13] - footL.matrixWorld.elements[13]));
  }
  expect(travel).toBeGreaterThan(2);
  expect(lead).toBeGreaterThan(0.14);
  rig.dispose();
});

it.skipIf(!('engageBeat' in MASTER_AI)).each([30, 60, 144])(
  'tracks both ways into a planted pivot before drawing at %i Hz',
  (hz) => {
    const target = Math.PI;
    const up = Object3D.DEFAULT_UP;
    const facing = (part: Object3D) => Math.atan2(part.matrixWorld.elements[8], part.matrixWorld.elements[10]);
    for (const degrees of [60, -60, 90, -90, 175, -175, 180]) {
      const w = setupReal(at(0, 0, -14), masterSpawn(at(0, 0, 5), target - (degrees * Math.PI) / 180));
      const rig = new Rig(library, 'shogun', 'shogun');
      const { hood, chest, footL, footR } = rig.parts;
      let tick = -60,
        lead = 0,
        bothDown = 0;
      let previous: Vector3[] | undefined;
      for (let frame = -hz; frame < hz * 1.2; frame++) {
        while (tick <= Math.floor((frame * 60) / hz)) {
          if (tick === 0) {
            w.player.pos.z = -11.25;
            engage(w);
          }
          w.step();
          tick++;
        }
        const v = w.master.view();
        rig.pose(v, 1 / hz);
        const feet = [footL, footR].map((b) =>
          new Vector3().setFromMatrixPosition(b.matrixWorld).applyAxisAngle(up, v.yaw).add(v.pos),
        );
        if (v.footwork === 'engage' && previous) {
          if (Math.abs(angleDiff(v.yaw, target)) > 0.05) {
            const error = (b: Object3D) => Math.abs(angleDiff(v.yaw + facing(b), target));
            expect(error(hood)).toBeLessThan(error(chest) + 0.035);
            lead = Math.max(lead, error(chest) - error(hood));
          }
          // One toe stays fixed in world space, not just relative to the turning root.
          const [a, b] = feet.map((foot, i) => Math.hypot(foot.x - previous![i].x, foot.z - previous![i].z));
          expect(Math.min(a, b)).toBeLessThan(0.001);
          expect(Math.max(feet[0].y, feet[1].y) - v.pos.y).toBeLessThan(0.058);
          if (v.footworkT! > 0.4) {
            expect(Math.max(a, b)).toBeLessThan(0.001);
            bothDown++;
          }
        }
        previous = feet;
      }
      expect(lead).toBeGreaterThan(0.25);
      expect(bothDown).toBeGreaterThan(hz * 0.6);
      rig.dispose();
    }
  },
);

it.each([30, 60, 144])(
  'leads with the eyes, draws on planted feet and clears the saya by door close at %i Hz',
  (hz) => {
    const w = setup(at(0, 0, -20));
    const rig = new Rig(library, 'shogun', 'shogun');
    const { sword, hood, chest, footL, footR, handR, sash, offhand } = rig.parts;
    const angle = (part: Object3D) => Math.atan2(part.matrixWorld.elements[8], part.matrixWorld.elements[10]);
    const position = (part: Object3D) => new Vector3().setFromMatrixPosition(part.matrixWorld);
    for (let i = 0; i < 60; i++) {
      w.step();
      rig.pose(w.master.view(), FIXED_DT);
    }
    const v = w.master.view();
    // Without a target, he waits head bowed, not facing an arbitrary side.
    const tilt = () => new Vector3().setFromMatrixColumn(hood.matrixWorld, 2).normalize().y;
    expect(tilt()).toBeLessThan(-0.16);
    expect(Math.abs(angle(hood))).toBeLessThan(0.08);
    const tip = new Vector3(),
      previous = new Vector3();
    let peak = 0,
      drawn = 0;
    v.footwork = 'engage';
    for (let i = 0; i <= Math.ceil(1.2 * hz); i++) {
      const p = (v.footworkT = Math.min(1, Math.floor((60 * i) / hz) / 72));
      rig.pose(v, 1 / hz);
      tip.set(0, 0, masterPointZ).applyMatrix4(sword.matrixWorld);
      if (i > 0) peak = Math.max(peak, previous.distanceTo(tip));
      previous.copy(tip);
      expect(Math.max(position(footL).y, position(footR).y)).toBeLessThan(0.03);
      expect(offhand.matrixWorld.determinant()).toBe(0);
      if (p > 0.3 && p < 0.4) {
        expect(tilt()).toBeGreaterThan(-0.12);
        expect(Math.abs(angle(hood))).toBeLessThan(0.12);
        expect(Math.abs(angle(chest))).toBeGreaterThan(0.18);
      }
      if (p < 0.66) {
        const exposed = position(sword).distanceTo(position(sash));
        expect(exposed).toBeGreaterThanOrEqual(drawn - 0.001);
        drawn = exposed;
        const inSheath = tip.clone().applyMatrix4(sash.matrixWorld.clone().invert());
        expect(Math.hypot(inSheath.x, inSheath.y)).toBeLessThan(0.001);
      }
      if (p >= 0.75) expect(tip.distanceTo(position(sash))).toBeGreaterThan(0.23);
      if (p > 0.45) expect(position(sword).distanceTo(position(handR))).toBeLessThan(0.05);
    }
    expect(peak * hz).toBeLessThan(17);
    expect(tip.x).toBeLessThan(-1.3);
    expect(tip.y).toBeGreaterThan(2.25);
    rig.dispose();
  },
);

it.each([30, 60, 144])('carries a reachable high guard past the second exit sample at %i Hz', (hz) => {
  for (const skipped of [0, 3]) {
    const rig = new Rig(library, 'shogun', 'shogun');
    const { sword, handR } = rig.parts;
    const w = setup(at(0, 0, -20));
    w.run(1);
    const v = w.master.view();
    const tip = () => new Vector3(0, 0, masterPointZ).applyMatrix4(sword.matrixWorld);
    const wrist = () => new Vector3().setFromMatrixPosition(handR.matrixWorld);
    v.footwork = 'engage';
    for (let i = 0; i < 1.2 * hz - skipped; i++) {
      v.footworkT = Math.floor((i * 60) / hz) / 72;
      rig.pose(v, 1 / hz);
    }
    v.footwork = undefined;
    v.footworkT = undefined;
    // The first sample alone can mask a clamp on the next IK solve.
    for (const [sample, dt] of [(1 + skipped) / hz, 1e-7, 1e-7, 1 / hz, 1 / hz, 1 / hz].entries()) {
      const a = tip(),
        b = wrist();
      rig.pose(v, dt);
      expect(tip().distanceTo(a)).toBeLessThan(sample >= 3 ? 11 / hz : 1e-6);
      expect(wrist().distanceTo(b)).toBeLessThan(sample >= 3 ? 4 / hz : 1e-6);
    }
    rig.dispose();
  }
});

it.each([30, 60, 144])('carries the blade with the wrist when a drop interrupts the draw at %i Hz', (hz) => {
  for (const stop of [15, 26, 36, 40, 44, 52, 64]) {
    const w = setupReal(at(0, 0, -14), masterSpawn(at(0, 0, 5)));
    const rig = new Rig(library, 'shogun', 'shogun');
    const { sword, handR } = rig.parts;
    const tip = () => new Vector3(0, 0, masterPointZ).applyMatrix4(sword.matrixWorld);
    const wrist = () => new Vector3().setFromMatrixPosition(handR.matrixWorld);
    w.run(1);
    rig.pose(w.master.view(), FIXED_DT);
    // Without the beat producer leave him at his mark until the hit,
    // rather than superimposing the draw on an advancing attack.
    const live = 'engageBeat' in MASTER_AI;
    if (live) {
      w.player.pos.z = -11.25;
      engage(w);
    }
    let tick = 0;
    for (let frame = 0; ; frame++) {
      const target = Math.floor((frame * 60) / hz);
      while (tick <= target) {
        if (tick === stop) {
          if (!live) engage(w);
          deliverHit(
            w.ctx(),
            w.master,
            makeHit(w.player, w.master, { kind: 'drop', damage: 1, heavy: true, poiseDamage: 999, knockback: 0 }),
          );
        }
        w.step();
        tick++;
      }
      const v = w.master.view();
      if (target >= stop) {
        expect(v.anim).toBe('stagger');
        const point = tip(),
          grip = wrist();
        for (const dt of [1 / hz, 1e-7]) {
          rig.pose(v, dt);
          expect(wrist().distanceTo(grip)).toBeLessThan(1e-6);
          expect(tip().distanceTo(point)).toBeLessThan(1e-6);
        }
        break;
      }
      if (!live) {
        v.footwork = 'engage';
        v.footworkT = tick / 72;
      }
      expect(v.footwork).toBe('engage');
      rig.pose(v, 1 / hz);
    }
    rig.dispose();
  }
});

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
    const intro = mode === 'approach' && 'engageBeat' in MASTER_AI ? Math.round(Number(MASTER_AI.engageBeat) * 60) : 0;
    for (let tick = -150; tick < intro + 24; tick++) {
      if (tick === 0) {
        w.player.pos.z = mode === 'chain' ? 4 : intro ? -11.25 : -3;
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
          expect(Math.hypot(hand.x, hand.z - grip.z)).toBeLessThan(0.082 * size);
          expect(hand.y - grip.y).toBeGreaterThan(0);
          expect(hand.y - grip.y).toBeLessThan(0.156 * size);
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
        expect(left.distanceTo(prevL)).toBeLessThan(0.07 * size);
        expect(right.distanceTo(prevR), `right wrist ${tick} ${view.anim} ${view.footwork}`).toBeLessThan(0.07 * size);
        expect(tip.distanceTo(prevTip)).toBeLessThan(0.32 * size);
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

// Last steel chord and first ink chord, taken from the actual ring centres.
// As the tip closes, the join slides back along the last chord.
function seamChords() {
  const g = model('shogun', 'shogun', true);
  const { position, swatch, uv } = g.attributes;
  const chord = (dye: number, last: boolean) => {
    const rows: Vector3[] = [];
    for (let i = 0; i < position.count; i++) {
      if (swatch.getY(i) !== dye) continue;
      if (uv.getX(i) === 0) rows.push(new Vector3().fromBufferAttribute(position, i));
      if (uv.getX(i) === 0.5) rows.at(-1)!.lerp(new Vector3().fromBufferAttribute(position, i), 0.5);
    }
    const end = last ? rows.length - 1 : 1;
    return rows[end].sub(rows[end - 1]);
  };
  const pair = [chord(templeSteel, true), chord(templeStroke, false)];
  g.dispose();
  return pair;
}

it.each([false, true])('continues the blade through all eleven swings and fades (cracked %s)', (cracked) => {
  const [steel, ink] = seamChords();
  for (const move of ['chain', 'dashChain', 'counter', 'antiAir', 'step', 'heavyStep', 'rush'] as const) {
    const kind = move === 'dashChain' ? 'chain' : move === 'heavyStep' ? 'step' : move;
    const w = setup(at(0, 0, kind === 'step' ? -3 : kind === 'rush' ? -4 : kind === 'chain' ? 1 : 4));
    const rig = new Rig(library, 'shogun', 'shogun');
    w.sim.events.on('swipe', (e) => rig.swipe(e));
    let max = 0, visible = 0, widthError = 0;
    for (let tick = -54; tick < 150; tick++) {
      if (!tick) expect(w.master.debugStartAttack(kind, w.ctx())).toBe(true);
      if (tick >= 0) w.step();
      const v = w.master.view();
      v.armourCracked = cracked;
      if (move === 'dashChain' && tick < 0 && tick >= -13) {
        v.footwork = 'dashIn';
        v.footworkT = (tick + 13) / 13;
      }
      if (move === 'heavyStep' && v.anim === 'shadowStep') v.heavyCut = true;
      rig.pose(v, FIXED_DT);
      const edge = rig.parts.offhand.matrixWorld;
      if (edge.determinant()) {
        const blade = rig.parts.sword.matrixWorld;
        const tangent = steel.clone().transformDirection(blade);
        const span = new Vector3().setFromMatrixColumn(edge, 2);
        const t = Math.min(1, span.length() / 0.09);
        const close = 1 - t * t * (3 - 2 * t);
        const inset = new Vector3(0, lastSection.y, lastSection.z).applyMatrix4(blade)
          .sub(new Vector3().setFromMatrixPosition(blade));
        const first = span.addScaledVector(inset, -close).multiplyScalar(ink.z);
        max = Math.max(max, tangent.angleTo(first) * 180 / Math.PI);
        for (const axis of [0, 1]) {
          const delta = new Vector3().setFromMatrixColumn(edge, axis).sub(new Vector3().setFromMatrixColumn(blade, axis));
          widthError = Math.max(widthError, delta.length());
        }
        visible++;
      }
      if (tick > 5 && (v.anim === 'walk' || v.anim === 'idle')) break;
    }
    expect(w.events('swipe').length, move).toBe(kind === 'chain' ? 3 : 1);
    expect(visible > 0, move).toBe(kind !== 'antiAir'); // vertical cut has no ink
    expect(max, move).toBeLessThan(2);
    expect(widthError, move).toBeLessThan(1e-6);
    rig.dispose();
  }
});

it.each(['chain', 'counter', 'step'] as const)('keeps the master sword on the swipe tick during %s', (kind) => {
  const w = setup(at(0, 0, kind === 'step' ? -3 : kind === 'chain' ? 1 : 4));
  const r = new Rig(library, 'shogun', 'shogun');
  const prior = new Vector3();
  let swipe: GameEvents['swipe'] | undefined;
  w.sim.events.on('swipe', (e) => {
    swipe = e;
    r.swipe(e);
  });
  let hits = 0;
  let inkVisible = false;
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
    const visible = r.parts.offhand.matrixWorld.determinant() !== 0;
    expect(visible && !inkVisible, `ink onset at tick ${tick}`).toBe(count > hits);
    inkVisible = visible;
    const diagonal = kind === 'step' || (kind === 'chain' && count === 3);
    if (visible) {
      // Measure from where the wedge fired, not his advancing feet.
      const edge = r.parts.offhand.matrixWorld;
      const end = new Vector3(0, 0, 1)
        .applyMatrix4(edge)
        .applyAxisAngle(Object3D.DEFAULT_UP, r.yaw)
        .add(v.pos)
        .sub(swipe!.pos);
      const range = Math.hypot(end.x, end.z);
      expect(new Vector3().setFromMatrixPosition(edge).distanceTo(tip)).toBeLessThan(0.001);
      expect(range).toBeLessThanOrEqual(swipe!.radius + 1e-6);
      if (count > hits) {
        expect(range).toBeCloseTo(swipe!.radius, 3);
        // A kesa travels across the wedge, not along its centreline.
        // The step and cross land ~45° and ~37° off axis, respectively.
        const forward = end.dot(swipe!.dir);
        if (diagonal) {
          expect(forward).toBeGreaterThan(range * Math.cos(50 * Math.PI / 180));
          expect(forward).toBeLessThan(range * Math.cos(Math.PI / 6));
        } else expect(forward).toBeGreaterThan(swipe!.radius - (kind === 'counter' ? 0.02 : 0.04));
        // The original two-metre master reaches the same wedge with ink
        // alone; only the footwork producer adds a physical lunge.
        if (!diagonal && (size !== 1 || 'foot' in MASTER_AI)) {
          expect(tip.z).toBeGreaterThan(1.9);
        }
      }
    }
    if (count > hits) {
      if (diagonal) {
        expect(tip.x).toBeGreaterThan(0.8);
        expect(tip.z).toBeGreaterThan(1.2);
        expect(tip.y).toBeLessThan(1.6);
      } else {
        expect(tip.z, `strike at tick ${tick}`).toBeGreaterThan(1.3);
        expect(tip.y).toBeLessThan(1.5);
        expect(Math.abs(tip.x)).toBeLessThan(0.3);
      }
      hits = count;
    }
    if (tick > 5 && (v.anim === 'walk' || v.anim === 'idle')) break;
  }
  expect(max).toBeLessThan(0.48 * size);
  expect(hits).toBe(kind === 'chain' ? 3 : 1);
  r.dispose();
});

it.each([
  [30, false],
  [60, false],
  [144, false],
  [60, true],
] as const)('2.5 m master: steel and ink stay in the 2.6 m wedge at %i Hz (cracked %s)', (hz, armourCracked) => {
  for (const kind of ['chain', 'counter', 'step'] as const) {
    // At 30 Hz cut two lands between renders. Sample near the end of
    // the following tick, after the advancing root has moved under it.
    const w = setup(at(0, 0, kind === 'step' ? -3 : kind === 'chain' ? 0 : 4));
    const rig = new Rig(library, 'shogun', 'shogun');
    let cue: GameEvents['swipe'] | undefined;
    let contacts = 0,
      shown = 0,
      tick = 0;
    w.sim.events.on('swipe', (e) => {
      // The wedge stays at 2.6 m on both the live and larger producers.
      cue = e;
      rig.swipe(e);
      contacts++;
    });
    expect(w.master.debugStartAttack(kind, w.ctx())).toBe(true);
    let previous = w.master.view();
    for (let frame = 1; frame <= hz * 1.85; frame++) {
      const t = (frame * 60) / hz + 0.99;
      while (tick < Math.floor(t)) {
        previous = w.master.view();
        w.step();
        tick++;
      }
      const v = w.master.view();
      if (v.height === 2) v.height = 2.5; // simulate size only on the old producer
      v.pos = new Vector3().copy(previous.pos).lerp(v.pos, t - tick);
      v.armourCracked = armourCracked;
      rig.pose(v, 1 / hz);
      const steel = rig.parts.sword.matrixWorld;
      const tip = new Vector3(0, 0, 1.059 * 1.85).applyMatrix4(steel);
      expect(Math.hypot(tip.x, tip.z)).toBeLessThanOrEqual(2.6);
      const edge = rig.parts.offhand.matrixWorld;
      const first = contacts > shown;
      if (first) {
        expect(tip.distanceTo(new Vector3().setFromMatrixPosition(steel))).toBeCloseTo(1.054415, 5);
        expect(edge.determinant()).not.toBe(0);
        shown++;
      }
      if (!edge.determinant()) continue;
      expect(new Vector3().setFromMatrixPosition(edge).distanceTo(tip)).toBeLessThan(1e-6);
      const end = new Vector3(0, 0, 1)
        .applyMatrix4(edge)
        .applyAxisAngle(Object3D.DEFAULT_UP, rig.yaw)
        .add(v.pos)
        .sub(cue!.pos);
      const range = Math.hypot(end.x, end.z);
      if (first) expect(range).toBeCloseTo(2.6, 6);
      expect(range).toBeLessThanOrEqual(2.6 + 1e-6);
    }
    expect(shown).toBe(kind === 'chain' ? 3 : 1);
    rig.dispose();
  }
});

it.each([3, 5])('contains the advancing steel when cut two first renders %i ticks late', (delay) => {
  const w = setup(at(0, 0, -3)); // 9 m approach: he advances under the second cut
  const rig = new Rig(library, 'shogun', 'shogun');
  let cue: GameEvents['swipe'] | undefined;
  w.sim.events.on('swipe', (e) => {
    if (e.comboIndex === 1) cue = e;
    rig.swipe(e);
  });
  expect(w.master.debugStartAttack('chain', w.ctx())).toBe(true);
  let age = 0;
  for (let tick = 0; tick < 80 && age < delay + 14; tick++) {
    w.step();
    if (cue && age++ < delay) continue;
    const v = { ...w.master.view(), height: 2.5 };
    const first = age === delay + 1;
    rig.pose(v, FIXED_DT * (first ? delay + 1 : 1));
    if (!cue) continue;
    const steel = rig.parts.sword.matrixWorld;
    const tip = new Vector3(0, 0, 1.059 * 1.85).applyMatrix4(steel);
    const range = (point: Vector3) => {
      point.applyAxisAngle(Object3D.DEFAULT_UP, rig.yaw).add(v.pos).sub(cue!.pos);
      return Math.hypot(point.x, point.z);
    };
    expect(tip.distanceTo(new Vector3().setFromMatrixPosition(steel))).toBeCloseTo(1.054415, 5);
    expect(range(tip.clone())).toBeLessThanOrEqual(cue.radius + 1e-6);
    const edge = rig.parts.offhand.matrixWorld;
    if (first) expect(edge.determinant()).not.toBe(0);
    if (!edge.determinant()) continue;
    expect(new Vector3().setFromMatrixPosition(edge).distanceTo(tip)).toBeLessThan(1e-6);
    const end = range(new Vector3(0, 0, 1).applyMatrix4(edge));
    if (first) expect(end).toBeCloseTo(cue.radius, 6);
    expect(end).toBeLessThanOrEqual(cue.radius + 1e-6);
  }
  expect(age).toBe(delay + 14);
  rig.dispose();
});

it('uses the emitted radius, or an unscaled 2.6 m in view-only studies', () => {
  const w = setup(at(0, 0, 4));
  const bus = new Rig(library, 'shogun', 'shogun');
  const study = new Rig(library, 'shogun', 'shogun');
  w.sim.events.on('swipe', (e) => bus.swipe({ ...e, radius: 2.8 }));
  w.master.debugStartAttack('counter', w.ctx());
  for (let tick = 0; tick < 60 && !w.events('swipe').length; tick++) {
    w.step();
    const v = { ...w.master.view(), height: 2.5 };
    bus.pose(v, FIXED_DT);
    study.pose(v, FIXED_DT);
  }
  const range = (rig: Rig) => {
    const end = new Vector3(0, 0, 1).applyMatrix4(rig.parts.offhand.matrixWorld);
    return Math.hypot(end.x, end.z);
  };
  expect(range(bus)).toBeCloseTo(2.8, 6);
  expect(range(study)).toBeCloseTo(2.6, 6);
  bus.dispose();
  study.dispose();
});

it.each([30, 60, 144])('clips a moving cut to its emitted wedge and fades through poise break at %i Hz', (hz) => {
  // Two body heights out: 5 m on the scaled producer, 4 m on the old one.
  const w = setup(at(0, 0, 6 - 2 * MH));
  const r = new Rig(library, 'shogun', 'shogun');
  let swipe: GameEvents['swipe'] | undefined;
  w.sim.events.on('swipe', (e) => {
    swipe = e;
    r.swipe(e);
  });
  w.master.debugStartAttack('chain', w.ctx());
  let tick = 0,
    previous = w.master.view(),
    prior = 0,
    staggered = false;
  for (let frame = 1; frame <= hz * 1.4; frame++) {
    const t = (frame * 60) / hz;
    while (tick < Math.floor(t)) {
      previous = w.master.view();
      w.step();
      tick++;
    }
    const v = w.master.view();
    v.pos = new Vector3().copy(previous.pos).lerp(v.pos, t - tick);
    r.pose(v, 1 / hz);
    if (swipe?.comboIndex !== 1) continue;
    const edge = r.parts.offhand.matrixWorld;
    const length = new Vector3().setFromMatrixColumn(edge, 2).length();
    const end = new Vector3(0, 0, 1)
      .applyMatrix4(edge)
      .applyAxisAngle(Object3D.DEFAULT_UP, r.yaw)
      .add(v.pos)
      .sub(swipe.pos);
    const range = Math.hypot(end.x, end.z);
    if (!prior) {
      expect(range).toBeCloseTo(swipe.radius, 4);
      deliverHit(
        w.ctx(),
        w.master,
        makeHit(w.player, w.master, { kind: 'swipe', heavy: true, damage: 1, poiseDamage: 999, knockback: 0 }),
      );
    } else {
      expect(length).toBeLessThanOrEqual(prior + 1e-6);
      if (v.anim === 'stagger') {
        expect(prior - length).toBeLessThan(7 / hz);
        staggered = true;
      }
    }
    prior = length;
    if (!length) break;
    expect(range).toBeLessThanOrEqual(swipe.radius + 1e-6);
  }
  expect(staggered).toBe(true);
  expect(prior).toBe(0);
  r.dispose();
});

it.each([30, 60, 144])('shows cut 2 when poise breaks before its first render at %i Hz', (hz) => {
  const w = setup(at(0, 0, 1)); // 5 m
  const rig = new Rig(library, 'shogun', 'shogun');
  const control = new Rig(library, 'shogun', 'shogun');
  w.sim.events.on('swipe', (e) => rig.swipe(e));
  w.master.debugStartAttack('chain', w.ctx());
  let tick = 0,
    previous = w.master.view();
  function advance(t: number) {
    while (tick < Math.floor(t)) {
      previous = w.master.view();
      w.step();
      tick++;
    }
    const v = w.master.view();
    v.pos = new Vector3().copy(previous.pos).lerp(v.pos, t - tick);
    return v;
  }
  const dt = 1 / hz;
  const edge = rig.parts.offhand.matrixWorld;
  for (let frame = Math.floor((50 * hz) / 60); frame >= 0; frame--) {
    const v = advance(50.5 - (frame * 60) / hz);
    rig.pose(v, dt);
    control.pose(v, dt);
  }
  expect(edge.determinant()).toBe(0);
  expect(w.events('swipe')).toHaveLength(1);
  expect(advance(51).anim).toBe('attack');
  const cue = w.events('swipe')[1].p as GameEvents['swipe'];
  expect(cue.comboIndex).toBe(1);
  // Tick 52 interrupts tick 51 before either is drawn. At high rates
  // deliberately skip the intervening renders, as during a frame hitch.
  deliverHit(
    w.ctx(),
    w.master,
    makeHit(w.player, w.master, { kind: 'swipe', heavy: true, damage: 1, poiseDamage: 999, knockback: 0 }),
  );
  let prior = 0;
  for (let frame = 0; frame <= Math.ceil(0.25 * hz); frame++) {
    const v = advance(52.5 + (frame * 60) / hz);
    expect(v.anim).toBe('stagger');
    rig.pose(v, dt);
    control.pose(v, dt);
    expect(rig.parts.sword.matrixWorld.elements).toEqual(control.parts.sword.matrixWorld.elements);
    const length = new Vector3().setFromMatrixColumn(edge, 2).length();
    if (length) {
      const end = new Vector3(0, 0, 1)
        .applyMatrix4(edge)
        .applyAxisAngle(Object3D.DEFAULT_UP, rig.yaw)
        .add(v.pos)
        .sub(cue.pos);
      const range = Math.hypot(end.x, end.z);
      expect(range).toBeLessThanOrEqual(cue.radius + 1e-6);
      if (!frame) expect(range).toBeCloseTo(cue.radius, 5);
    }
    if (!frame) expect(length).toBeGreaterThan(0);
    else {
      expect(length).toBeLessThanOrEqual(prior);
      if (frame === 1) expect(length).toBeGreaterThan(0);
    }
    prior = length;
  }
  expect(prior).toBe(0);
  rig.dispose();
  control.dispose();
});

// Compare the final displayed wrists in actor space, excluding rush travel.
function checkWrists(rig: Rig) {
  const previous = { handL: new Vector3(), handR: new Vector3() };
  const point = new Vector3();
  return (tick: number, firstRecovery: boolean, speed = 0.05 * size / FIXED_DT) => {
    for (const hand of ['handL', 'handR'] as const) {
      point.setFromMatrixPosition(rig.parts[hand].matrixWorld);
      if (tick >= 0) {
        const limit = firstRecovery ? 0.001 : speed * FIXED_DT;
        expect(point.distanceTo(previous[hand]), `${hand} tick ${tick}`).toBeLessThan(limit);
      }
      previous[hand].copy(point);
    }
  };
}

it.each([1, 4])('meets the airborne swipe above the kabuto (every %i ticks)', (interval) => {
  const w = setup(at(0, 0, -20));
  const rig = new Rig(library, 'shogun', 'shogun');
  const tip = new Vector3(),
    prev = new Vector3();
  const wrists = checkWrists(rig);
  w.sim.events.on('swipe', (e) => rig.swipe(e));
  let strikes = 0,
    recovered = false;
  for (let tick = -60; tick < 70; tick++) {
    if (tick === 0) {
      // Falling target: feet at 2.19 m on the swipe tick.
      Object.assign(w.player.pos, at(0, 5.72, 5));
      w.player.grounded = false;
      expect(w.master.debugStartAttack('antiAir', w.ctx())).toBe(true);
    }
    w.step();
    if ((tick + 1) % interval !== 0) continue;
    const v = w.master.view();
    rig.pose(v, interval * FIXED_DT);
    const blade = rig.parts.sword.matrixWorld;
    tip.set(0, 0, 1.059 * 1.85).applyMatrix4(blade);
    // The flank lift carries both fists across the body (8.84 m/s),
    // not just the point. Keep a 1 mm first recovery handoff.
    const lifting = (v.anim === 'windup' && v.animProgress > 0.6) || w.events('swipe').length > strikes;
    if (interval === 1) wrists(tick, !recovered && v.anim === 'recover', lifting ? 9 : 4.5);
    recovered ||= v.anim === 'recover';
    if (tick >= 0 && interval === 1) expect(tip.distanceTo(prev)).toBeLessThan(0.48 * size);
    const swipe = w.events('swipe')[strikes];
    if (swipe) {
      strikes++;
      expect(rig.parts.offhand.matrixWorld.determinant()).toBe(0);
      const centre = swipe.p.pos as { y: number };
      expect(w.events('hit', (p) => p.kind === 'enemySlash' && Number(p.damage) > 0)).toHaveLength(1);
      expect(w.player.pos.y).toBeGreaterThan(2);
      expect(Math.abs(tip.y + v.pos.y - centre.y)).toBeLessThan(0.12);
      // Open to the visible flank, still rising inside the 1.8 m sphere.
      expect(tip.y).toBeGreaterThan(blade.elements[13] + 0.7);
      expect(tip.y).toBeGreaterThan(prev.y);
      expect(tip.x).toBeLessThan(-0.95);
      expect(Math.hypot(tip.x, tip.z, tip.y + v.pos.y - centre.y)).toBeLessThan(MASTER_AI.antiAir.radius);
      expect(tip.z).toBeGreaterThan(0.6);
    }
    prev.copy(tip);
    if (tick > 0 && v.anim === 'idle') break;
  }
  expect(strikes).toBe(1);
  expect(recovered).toBe(true);
  rig.dispose();
});

it.each([30, 60, 144])('keeps the cracked guard hilt in reach on the first stationary tell at %i Hz', (hz) => {
  for (const telegraph of ['slash', 'rush'] as const) {
    const rig = new Rig(library, 'shogun', 'shogun');
    const v: CharacterView = {
      ...setup(at(0, 0, -20)).master.view(),
      anim: 'idle',
      grounded: true,
      stance: 'guard',
      armourCracked: true,
      awareness: 'alert',
    };
    const { sword, handL, handR } = rig.parts;
    for (let i = 0; i < hz; i++) rig.pose(v, 1 / hz);
    const joints = [sword, handL, handR, handL.parent!, handR.parent!];
    const last = joints.map((o) => new Vector3().setFromMatrixPosition(o.matrixWorld));
    rig.pose({ ...v, anim: 'windup', telegraph, animTime: 0, animProgress: 0 }, 1 / hz);
    joints.forEach((o, i) =>
      expect(last[i].distanceTo(new Vector3().setFromMatrixPosition(o.matrixWorld))).toBeLessThan(0.005),
    );
    rig.dispose();
  }
});

it.skipIf(!('stages' in MASTER_AI)).each([30, 60, 144])(
  'times flying plates from the real stage flip and carries the hilt into the next rush at %i Hz',
  (hz) => {
    const w = setup(at(0, 0, -6));
    const rig = new Rig(library, 'shogun', 'shogun');
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    const dt = 1 / hz;
    rig.pose(w.master.view(), dt, dt, 1 - dt);
    w.master.debugSetPhase(w.ctx(), 3);
    const hilt = () => new Vector3().setFromMatrixPosition(rig.parts.sword.matrixWorld);
    let tick = 0,
      told = false,
      rushed = false;
    for (let frame = 0; frame < 6 * hz; frame++) {
      while (tick < Math.floor((frame * 60) / hz)) {
        // Close to the six-metre rush lane during the post-roar truce.
        // Let the live AI choose its first attack when the lock expires.
        if (tick === 240) w.player.pos.z = w.master.pos.z - 6;
        w.step();
        tick++;
      }
      const v = w.master.view(),
        t = frame / hz;
      const previous = hilt();
      rig.pose(v, dt, dt, 1 + t);
      // Time the plates from the break itself, including frame zero.
      expect(v.armourCracked).toBe(true);
      expect(rig.guard!.fractureTime).toBeCloseTo(Math.min(t, 2.5), 6);
      if (!told && v.anim === 'windup' && v.telegraph === 'rush') {
        expect(t).toBeGreaterThanOrEqual(4.7); // 2.5 s kneel + 1.2 s roar + 1 s truce
        expect(hilt().distanceTo(previous)).toBeLessThan(0.02);
        told = true;
      }
      if (v.anim === 'rush') {
        expect(told).toBe(true);
        rushed = true;
        break;
      }
    }
    expect(rushed).toBe(true);
    rig.dispose();
  },
);

const landings = [30, 60, 144].flatMap((hz) => [false, true].map((paused) => ({ hz, paused })));
it.each(landings)('lands both boots at $hz Hz (paused on entry: $paused)', ({ hz, paused }) => {
  // Catch a short hit, full compression with a fast follow-up, and a long run-out.
  for (const distance of [3, 6, 10]) {
    const w = setupReal(at(0, 0, -20));
    const rig = new Rig(library, 'shogun', 'shogun');
    const { bootL, bootR, footL, footR } = rig.parts;
    const boots = [bootL, bootR, footL, footR];
    let tick = 0,
      frames = 0,
      planted = false;
    for (let i = 0; i < 60; i++) w.step();
    w.player.pos.z = 6 - distance;
    if (distance === 6) w.master.debugSetPhase(w.ctx(), 3);
    expect(w.master.debugStartAttack('rush', w.ctx())).toBe(true);
    let rushed = false;
    for (let frame = 1; frame <= hz * 2; frame++) {
      while (tick < Math.floor((frame * 60) / hz)) {
        w.step();
        tick++;
      }
      const v = w.master.view();
      if (rushed && v.anim !== 'rush' && v.anim !== 'sweep' && v.anim !== 'recover') break;
      const previous = boots.map((b) => b.matrixWorld.clone());
      // A catch-up tick can end the rush before pause freezes touchdown.
      const landing = v.anim === 'sweep' || v.anim === 'recover';
      const freeze = paused && rushed && landing && frames === 0;
      rig.pose(v, freeze ? 0 : 1 / hz);
      if (v.anim === 'rush') rushed = true;
      if (!rushed || !landing) continue;
      boots.forEach((b, i) => {
        // Compare fitted actor-space matrices without refreshing the skeleton.
        const p = new Vector3(),
          q = new Quaternion(),
          scale = new Vector3();
        const prior = new Vector3(),
          rotation = new Quaternion();
        previous[i].decompose(prior, rotation, scale);
        b.matrixWorld.decompose(p, q, scale);
        expect(p.distanceTo(prior)).toBeLessThan(frames ? (v.armourCracked ? 4.4 : 3.5) / hz : 0.005);
        if (freeze && i >= 2) expect(p.distanceTo(prior)).toBeLessThan(1e-5);
        if (!frames) expect(q.normalize().angleTo(rotation.normalize())).toBeLessThan(0.005);
        expect(p.y).toBeGreaterThan(0.015);
        if (i >= 2 && frames / hz >= (v.armourCracked ? 0.2 : 0.26)) {
          expect(p.y).toBeLessThan(0.025);
          planted = true;
        }
      });
      if (!frames || frames === Math.round(hz * 0.1)) {
        // Pausing on touchdown or in mid-gather must not release the
        // landing. Resume on the original trajectory and test it above.
        const held = boots.map((b) => b.matrixWorld.clone());
        for (let i = 0; i < 2; i++) {
          rig.pose(w.master.view(), 0);
          boots.forEach((b, j) => expect(b.matrixWorld.elements).toEqual(held[j].elements));
        }
      }
      frames++;
    }
    expect(planted).toBe(true);
    rig.dispose();
  }
});

it.each([6, 10])('chambers the blade before launch and through rush travel at %i m', (distance) => {
  const w = setup(at(0, 0, -20));
  const rig = new Rig(library, 'shogun', 'shogun');
  const tip = new Vector3(),
    prev = new Vector3();
  const wrists = checkWrists(rig);
  w.sim.events.on('swipe', (e) => rig.swipe(e));
  const chambered = (p: Vector3) => {
    expect(p.x).toBeLessThan(-1.2);
    expect(p.z).toBeLessThan(0.65);
    expect(p.y).toBeGreaterThan(1.5);
    expect(p.y).toBeLessThan(2.15);
  };
  let launched = false,
    recovered = false,
    hits = 0;
  for (let tick = -60; tick < 110; tick++) {
    if (tick === 0) {
      w.player.pos.z = 6 - distance;
      expect(w.master.debugStartAttack('rush', w.ctx())).toBe(true);
    }
    w.step();
    const v = w.master.view();
    rig.pose(v, FIXED_DT);
    tip.set(0, 0, 1.059 * 1.85).applyMatrix4(rig.parts.sword.matrixWorld);
    if (tick >= 0) expect(tip.distanceTo(prev)).toBeLessThan(0.48 * size);
    // The old thrust held both fists still at impact. Both hands now
    // travel across his chest in the planted slash; keep the strict
    // carry speed and 1 mm handoff into the first recovery frame.
    wrists(tick, !recovered && v.anim === 'recover', v.anim === 'sweep' ? 12 : undefined);
    recovered ||= v.anim === 'recover';
    if (v.anim === 'rush') {
      if (!launched) chambered(prev);
      launched = true;
      chambered(tip);
    }
    const dealt = w.events('hit', (p) => p.kind === 'enemyRush' && Number(p.damage) > 0);
    if (dealt.length > hits) {
      if ('rushCut' in MASTER_AI) {
        expect(v.anim).toBe('sweep');
        expect(v.animProgress).toBeCloseTo(5 / 12, 4);
        const ink = new Vector3(0, 0, 1).applyMatrix4(rig.parts.offhand.matrixWorld);
        expect(Math.hypot(ink.x, ink.z)).toBeCloseTo(2.6, 3);
        expect(Math.abs(tip.x)).toBeLessThan(0.1);
        const edge = new Vector3().setFromMatrixColumn(rig.parts.sword.matrixWorld, 1).normalize();
        expect(edge.dot(tip.clone().sub(prev).normalize())).toBeGreaterThan(0.9);
      } else {
        // Pre-finisher producers report the hit during travel.
        expect(v.anim).toBe('rush');
        chambered(tip);
      }
      hits = dealt.length;
    }
    prev.copy(tip);
    if (tick > 0 && v.anim === 'idle') break;
  }
  expect(launched).toBe(true);
  expect(recovered).toBe(true);
  expect(hits).toBe(1);
  rig.dispose();
});

it.each(['chain', 'counter', 'antiAir', 'rush', 'step', 'fire'] as const)(
  'keeps the mantle behind the torso and sword through %s and braking',
  (kind) => {
    const w = setup(at(0, 0, -20));
    const rig = new Rig(library, 'shogun', 'shogun');
    const map = brushTexture(),
      cape = new Scarf(washes(map), false, true, true);
    const up = Object3D.DEFAULT_UP,
      neck = new Vector3(),
      point = new Vector3();
    const spline = cape.mesh.geometry.attributes.position;
    for (let tick = -30; tick < 145; tick++) {
      if (tick === 0) {
        w.player.pos.z = kind === 'rush' ? 0 : kind === 'step' || kind === 'fire' ? -3 : 4;
        expect(w.master.debugStartAttack(kind, w.ctx())).toBe(true);
      }
      w.step();
      const v = w.master.view();
      rig.pose(v, FIXED_DT);
      neck.set(0, 0, -0.52).applyMatrix4(rig.parts.neck.matrixWorld).applyAxisAngle(up, rig.yaw).add(v.pos);
      cape.turnLag = rig.guard?.active ? rig.guard.cloth : 0;
      cape.update(v, neck, rig.yaw, FIXED_DT, w.sim.time);
      // A shoulder load can pass behind the torso beside the mantle.
      // Shader expansion is vertical: check each fold against the actual
      // blade segment in XZ, not the foremost Z of an unrelated fold.
      const chest = rig.parts.chest.matrixWorld.elements;
      let front = -Infinity,
        radius = Infinity;
      for (let i = 0; i < spline.count; i++) {
        point.fromBufferAttribute(spline, i).add(cape.mesh.position).sub(v.pos).applyAxisAngle(up, -rig.yaw);
        radius = Math.min(radius, Math.hypot(point.x - chest[12], point.z - chest[14]));
        front = Math.max(front, point.z);
      }
      expect(radius).toBeGreaterThan(0.26);
      expect(front).toBeLessThan(chest[14]);
      const blade = rig.parts.sword.matrixWorld;
      if (blade.determinant()) {
        const edge = new Line3(
          new Vector3().setFromMatrixPosition(blade).setY(0),
          new Vector3(0, 0, masterPointZ).applyMatrix4(blade).setY(0),
        );
        const nearest = new Vector3();
        let gap = Infinity;
        for (let i = 0; i < spline.count; i++) {
          point.fromBufferAttribute(spline, i).add(cape.mesh.position).sub(v.pos).applyAxisAngle(up, -rig.yaw).setY(0);
          gap = Math.min(gap, edge.closestPointToPoint(point, true, nearest).distanceTo(point));
        }
        expect(gap).toBeGreaterThan(0.1);
      }
      if (tick > 5 && v.anim === 'idle') break;
    }
    cape.dispose();
    map.dispose();
    rig.dispose();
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
      if (tick >= 0) expect(previous[i].distanceTo(atHand), `hand ${i} tick ${tick}`).toBeLessThan(0.07 * size);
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
