import { afterAll, beforeAll, expect, it } from 'vitest';
import { Group, Matrix4, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT, type CharacterView, type NinjaClass } from '../../core/contract';
import { Library } from './library';
import { model } from './model';
import { Rig } from './pose';
import { WandererLight } from './wandererLight';
import { WeaponTip } from './weaponTip';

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

const sample = (rig: Rig, anim: CharacterView['anim'], p: number, changes: Partial<CharacterView> & { winterEntranceS?: number } = {}, dt = FIXED_DT) => {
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
    dt,
  );
  const { sword, arrow, hood, armR } = rig.parts;
  const tip = new Vector3(0, -0.122, 1.059).applyMatrix4(sword.matrixWorld);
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

it('chambers the edge before releasing a guarded counter', () => {
  const rig = new Rig(library, 'ninja', 'wanderer');
  const rotation = () => new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(rig.parts.sword.matrixWorld));
  let previous: Quaternion | undefined;
  for (let tick = 0; tick < 24; tick++) {
    sample(rig, 'windup', tick / 24, { stance: 'planted', guard: 'deflect', telegraph: 'slash' });
    const current = rotation();
    if (previous) expect(current.angleTo(previous)).toBeLessThan(0.4);
    previous = current;
  }
  sample(rig, 'attack', 0, { stance: 'planted', guard: 'open', attackPhase: 'active' });
  expect(rotation().angleTo(previous!)).toBeLessThan(0.36);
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

it('keeps every joint in the ordinary pose for both white ronins without an entrance clock', () => {
  const plain = new Rig(library, 'ninja', 'wanderer');
  const white = new Rig(library, 'ninja', 'wanderer');
  try {
    for (const gardenLeader of ['winter', 'winterAsh'] as const) {
      for (const anim of ['idle', 'walk', 'windup', 'rush', 'attack', 'recover', 'recoil', 'idle'] as const) {
        const v = { guard: anim === 'idle' ? 'deflect' as const : undefined };
        sample(plain, anim, 0.5, v);
        sample(white, anim, 0.5, { ...v, gardenLeader });
        expect(white.matrices, `${gardenLeader} ${anim}`).toEqual(plain.matrices);
      }
    }
  } finally {
    plain.dispose();
    white.dispose();
  }
});

it('eases both ronins into a moving stride without snapping the boots or dropping the hips', () => {
  for (const gardenLeader of ['winter', 'winterAsh'] as const) {
    const rig = new Rig(library, 'ninja', 'wanderer');
    try {
      const point = (joint: 'bootL' | 'bootR' | 'hips') => new Vector3().setFromMatrixPosition(rig.parts[joint].matrixWorld);
      let last: Vector3[] | undefined;
      for (let i = -1; i <= 15; i++) {
        const t = i * FIXED_DT;
        sample(rig, 'idle', 1.15 + t, { gardenLeader, winterEntranceS: Math.min(1.15, 1.15 + t),
          pos: { x: 0, y: 0, z: 1.35 * t }, vel: { x: 0, y: 0, z: 1.35 } });
        const now = [point('bootL'), point('bootR'), point('hips')];
        if (last) {
          for (const foot of [0, 1]) expect(now[foot].distanceTo(last[foot])).toBeLessThan(0.065);
          expect(Math.abs(now[2].y - last[2].y)).toBeLessThan(0.012);
        }
        if (i === 15) expect(now[0].x - now[1].x).toBeLessThan(0.26);
        last = now;
      }
    } finally {
      rig.dispose();
    }
  }
});

it('slides only the Snowbound Blades, cuts edge first, then returns continuously to drawn guard', () => {
  const rig = new Rig(library, 'ninja', 'wanderer');
  const point = (joint: keyof Rig['parts']) => new Vector3().setFromMatrixPosition(rig.parts[joint].matrixWorld);
  for (const gardenLeader of ['winter', 'winterAsh'] as const) {
    let previous: Vector3 | undefined;
    for (let frame = 0; frame <= 72; frame++) {
      const t = frame / 60;
      const { tip, grip, fist, height } = sample(rig, 'idle', t, { gardenLeader, winterEntranceS: t, guard: 'deflect' });
      expect(grip.distanceTo(fist)).toBeLessThan(.001);
      expect(tip.y).toBeGreaterThan(.25);
      for (const boot of ['bootR', 'bootL'] as const) expect(point(boot).y).toBeCloseTo(.108, 2);
      if (t <= .75) {
        expect(height).toBeLessThan(.94);
        expect(point('bootR').z - point('bootL').z).toBeGreaterThan(.85);
        expect(point('shinL').y).toBeLessThan(.19);
        expect(new Vector3(0, .359, 0).applyMatrix4(rig.parts.armL.matrixWorld).y).toBeLessThan(.22);
      }
      if (previous && t > .42 && t < .74) {
        const edge = new Vector3().setFromMatrixColumn(rig.parts.sword.matrixWorld, 1).normalize();
        expect(edge.dot(tip.clone().sub(previous).normalize())).toBeGreaterThan(.85);
      }
      if (t === .4) expect(tip.x).toBeGreaterThan(.9);
      if (t === .75) {
        expect(tip.x).toBeLessThan(-1.25);
        if (gardenLeader === 'winter') expect(tip.y).toBeLessThan(.6);
        else expect(tip.y).toBeGreaterThan(.94);
      }
      if (previous && t >= 1.15) expect(tip.distanceTo(previous)).toBeLessThan(.045);
      previous = tip;
    }
  }
  for (const changes of [{ winterEntranceS: .5 }, { gardenLeader: 'winter' as const }])
    expect(sample(rig, 'idle', .5, { guard: 'deflect', ...changes }).height).toBeGreaterThan(1.4);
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

it('runs one light to the tip, flashes only at commit and cancels on the first lost frame', () => {
  const rig = new Rig(library, 'ninja', 'wanderer');
  const edge = new WandererLight();
  const cue = edge.mesh.material.uniforms.cue.value;
  const update = (p: number, committed: boolean, draw = true, dt = FIXED_DT) => {
    const v = { anim: draw ? 'windup' : 'rush', telegraph: 'rush', animProgress: p, telegraphCommitted: committed,
      commitAt: 0.8 } as CharacterView & { commitAt: number };
    sample(rig, v.anim, p, v);
    edge.update(v, rig, dt, 1);
  };
  update(0.4, false);
  expect(cue.x).toBeCloseTo(0.5);
  expect(cue.y).toBe(0);
  update(0.8, true);
  expect(cue.x).toBe(1);
  expect(cue.y).toBe(1);
  const exposed = new Vector3().setFromMatrixPosition(rig.parts.arrow.matrixWorld)
    .distanceTo(new Vector3().setFromMatrixPosition(rig.parts.bow.matrixWorld));
  expect(exposed).toBeCloseTo(0.28 * 0.94);
  const { upperL, upperR, footR } = rig.parts;
  expect(upperL.matrixWorld.elements[14]).toBeCloseTo(upperR.matrixWorld.elements[14], 5);
  expect(footR.parent!.matrixWorld.elements[4]).toBeCloseTo(0, 5);
  update(0.8, true, true, 0);
  expect(cue.y).toBe(1);
  for (let i = 0; i < 10; i++) update(0.81 + i / 60, true);
  expect(cue.y).toBe(0);
  update(0, false, false);
  expect(edge.mesh.visible).toBe(false);
  update(0.21, false);
  expect(edge.mesh.visible).toBe(true);
  edge.update({ anim: 'stagger' } as CharacterView, rig, FIXED_DT, 1);
  expect(edge.mesh.visible).toBe(false);
  edge.dispose();
  rig.dispose();
});

it('publishes the displayed guard and tip in world space for both draw and parry', () => {
  const rig = new Rig(library, 'ninja', 'wanderer');
  const light = new WandererLight(), blade = new WeaponTip(), root = new Group();
  root.position.set(99, 18, -61);
  root.rotation.y = 1.91;
  for (const anim of ['windup', 'recoil'] as const) {
    const view = { anim, animProgress: 0.68, ...(anim === 'windup' ? { telegraph: 'rush' } :
      { guard: 'deflect', parry: { side: 'left', seq: 2 } }) } as CharacterView;
    for (let i = 0; i < 5; i++) sample(rig, anim, 0.68, view);
    light.update(view, rig, FIXED_DT, 1);
    expect(light.mesh.visible).toBe(true);
    expect(blade.sample(view, rig, root, 42)).toBe(true);
    const uniforms = light.mesh.material.uniforms;
    expect(blade.grip.distanceTo(root.localToWorld(uniforms.start.value.clone()))).toBeLessThan(1e-6);
    expect(blade.tip.distanceTo(root.localToWorld(uniforms.tip.value.clone()))).toBeLessThan(1e-6);
    expect(blade.time).toBe(42);
  }
  light.dispose();
  rig.dispose();
});

it('turns blows left, right and high without snapping when a second blow lands', () => {
  const rig = new Rig(library, 'ninja', 'wanderer');
  const guard = sample(rig, 'idle', 0, { guard: 'deflect' });
  let seq = 0, last = guard;
  for (const side of ['left', 'right', 'high'] as const) {
    const hit = { guard: 'deflect', parry: { side, seq: ++seq } } as const;
    const caught = sample(rig, 'recoil', 0, hit);
    expect(caught.tip.distanceTo(last.tip)).toBeLessThan(0.04);
    for (let i = 1; i <= 5; i++) last = sample(rig, 'recoil', i / 14, hit);
    if (side === 'high') {
      expect(last.grip.y).toBeGreaterThan(guard.grip.y + 0.45);
      expect(last.tip.y).toBeGreaterThan(last.height + 0.1);
    } else expect(last.tip.x * (side === 'right' ? -1 : 1)).toBeGreaterThan(1.05);
    if (side === 'high') for (let i = 6; i <= 15; i++) last = sample(rig, 'recoil', i / 15, hit);
  }
  expect(last.tip.distanceTo(guard.tip)).toBeLessThan(0.04);
  rig.dispose();
});

it.each([30, 60, 120])('continues stepping back at 6 m/s through six parries per second at %i Hz', (hz) => {
  const rig = new Rig(library, 'ninja', 'wanderer');
  const pos = new Vector3(), vel = new Vector3(0, 0, -6);
  const prev = [new Vector3(), new Vector3()], raised = [0, 0];
  const sides = ['left', 'right', 'high'] as const;
  let previousTip: Vector3 | undefined;
  for (let i = 0; i < hz; i++) {
    pos.addScaledVector(vel, 1 / hz);
    const seq = Math.floor(i * 6 / hz);
    const hit = { guard: 'deflect', pos, vel, parry: { seq, side: sides[seq % 3] } } as const;
    const { tip } = sample(rig, 'run', i / hz, hit, 1 / hz);
    if (previousTip && i % (hz / 6) === 0) {
      expect(rig.wanderer!.parry.z).toBeGreaterThan(0.3);
      expect(tip.distanceTo(previousTip)).toBeLessThan(0.04);
    }
    previousTip = tip;
    let slip = Infinity;
    for (const [n, foot] of [rig.parts.footR, rig.parts.footL].entries()) {
      const ankle = new Vector3().setFromMatrixPosition(foot.parent!.matrixWorld).add(pos);
      if (ankle.y > 0.15) raised[n]++;
      slip = Math.min(slip, Math.hypot(ankle.x - prev[n].x, ankle.z - prev[n].z));
      prev[n].copy(ankle);
    }
    if (i) expect(slip).toBeLessThan(0.001);
  }
  expect(Math.min(...raised)).toBeGreaterThan(hz / 6);
  rig.dispose();
});

it('parries during a counter wind-up, then clears the edge on a guard break', () => {
  const rig = new Rig(library, 'ninja', 'wanderer');
  const light = new WandererLight();
  const view = { guard: 'deflect', telegraph: 'slash', parry: { seq: 1, side: 'right' } } as const;
  for (let i = 0; i <= 5; i++) sample(rig, 'windup', 0.35, view);
  expect(rig.parts.sword.matrixWorld.elements[8]).toBeLessThan(-0.8);
  light.update({ anim: 'windup', telegraph: 'slash' } as CharacterView, rig, FIXED_DT, 1);
  expect(light.mesh.visible).toBe(true);
  const broken = sample(rig, 'stagger', 0.05, { guard: 'open', guardBroken: true });
  expect(broken.tip.y).toBeLessThan(broken.grip.y);
  light.update({ anim: 'stagger' } as CharacterView, rig, FIXED_DT, 1);
  expect(light.mesh.visible).toBe(false);
  light.dispose();
  rig.dispose();
});

it('forgets the previous deflection after a teleport or a missed interval', () => {
  const rig = new Rig(library, 'ninja', 'wanderer');
  const v = { guard: 'deflect', parry: { side: 'high', seq: 1 }, pos: new Vector3() } as const;
  for (const dt of [FIXED_DT, 0.5]) {
    for (let i = 0; i < 6; i++) sample(rig, 'walk', 0, v);
    expect(rig.wanderer!.parry.y).toBeGreaterThan(0.9);
    if (dt === FIXED_DT) v.pos.x += 6;
    sample(rig, 'walk', 0, v, dt);
    expect(rig.wanderer!.parry.y).toBe(0);
  }
  rig.dispose();
});

it('turns the legs into a long circling stride without turning the sword off target', () => {
  const rig = new Rig(library, 'ninja', 'wanderer');
  const pos = new Vector3(), vel = new Vector3(3.6, 0, 0);
  const ankle = new Vector3(), axis = new Vector3();
  let last = 0, length = 0, steps = 0, wasUp = false;
  for (let i = 0; i < 100; i++) {
    if (i === 60) vel.x *= -1;
    pos.addScaledVector(vel, FIXED_DT);
    const { grip, tip } = sample(rig, 'walk', i / 100, { guard: 'deflect', vel, pos });
    const { thighL, thighR, upperL, upperR, footL } = rig.parts;
    const hip = axis.setFromMatrixPosition(thighL.matrixWorld).sub(ankle.setFromMatrixPosition(thighR.matrixWorld));
    const turn = Math.atan2(-hip.z, hip.x);
    if (i) expect(Math.abs(turn - last)).toBeLessThan(.23);
    last = turn;
    if (i === 54 || i === 99) expect(turn * Math.sign(vel.x)).toBeGreaterThan(.85);
    expect(Math.abs(upperL.matrixWorld.elements[14] - upperR.matrixWorld.elements[14])).toBeLessThan(.2);
    expect(tip.y - grip.y).toBeGreaterThan(.65);
    if (i >= 60) continue;
    ankle.setFromMatrixPosition(footL.parent!.matrixWorld);
    if (ankle.y > .15 && !wasUp) steps++;
    wasUp = ankle.y > .15;
    length = Math.max(length, Math.abs(ankle.x));
  }
  expect(length).toBeGreaterThan(.31);
  expect(steps).toBeGreaterThanOrEqual(2);
  expect(steps).toBeLessThanOrEqual(3);
  rig.dispose();
});

it.each([30, 60, 120])('glides at 3.4 m/s for about half a second per pair of steps at %i Hz', (hz) => {
  const rig = new Rig(library, 'ninja', 'wanderer');
  const pos = new Vector3(), vel = new Vector3(), up = new Vector3(0, 1, 0);
  const contacts: number[] = [];
  let min = Infinity, max = -Infinity, above = false;
  for (let i = 0; i < 2 * hz; i++) {
    const yaw = -0.68 * i / hz;
    vel.set(3.4, 0, 0).applyAxisAngle(up, yaw);
    pos.addScaledVector(vel, 1 / hz);
    const { height } = sample(rig, 'walk', 0, { guard: 'deflect', pos, vel, yaw }, 1 / hz);
    const raised = rig.parts.footL.parent!.matrixWorld.elements[13] > 0.16;
    if (above && !raised) contacts.push(i / hz);
    above = raised;
    min = Math.min(min, height);
    max = Math.max(max, height);
  }
  expect(max - min).toBeLessThan(0.02);
  expect(contacts.length).toBeGreaterThanOrEqual(3);
  for (let i = 1; i < contacts.length; i++) {
    const cycle = contacts[i] - contacts[i - 1];
    expect(cycle).toBeGreaterThan(0.45);
    expect(cycle).toBeLessThan(0.6);
  }
  rig.dispose();
});

it('chases low with the katana sheathed, brakes and settles without redrawing', () => {
  const rig = new Rig(library, 'ninja', 'wanderer');
  const pos = new Vector3(), vel = new Vector3();
  const stand = sample(rig, 'idle', 0);
  let hat = 0, grip = stand.grip;
  for (let i = 0; i <= 58; i++) {
    const braking = i >= 40;
    const p = braking ? (i - 40) / 18 : i / 40;
    vel.z = 12.5 * (braking ? 1 - p : 1);
    pos.addScaledVector(vel, FIXED_DT);
    const frame = sample(rig, braking ? 'skid' : 'sprint', p, { pos, vel, guard: 'open' });
    if (!braking) hat = Math.max(hat, frame.height);
    expect(rig.drawn).toBe(false);
    expect(frame.fist.distanceTo(frame.grip)).toBeLessThan(.12);
    grip = frame.grip;
  }
  expect(hat).toBeLessThan(stand.height - .1);
  const start = sample(rig, 'windup', 0, { pos, telegraph: 'rush' });
  expect(start.grip.distanceTo(grip)).toBeLessThan(.09);
  expect(rig.drawn).toBe(false);
  rig.dispose();
});

it.each([30, 60, 120])('holds both sandals and sheathed blade through the idle tick after braking at %i Hz', (hz) => {
  const rig = new Rig(library, 'ninja', 'wanderer');
  const pos = new Vector3(), vel = new Vector3();
  const ankles = () => [rig.parts.footR, rig.parts.footL].map(foot => new Vector3().setFromMatrixPosition(foot.parent!.matrixWorld));
  for (const draw of [true, false]) {
    let last;
    for (let i = 0; i < 0.3 * hz; i++) {
      const p = i / (0.3 * hz);
      vel.z = 12.5 * (1 - p);
      pos.addScaledVector(vel, 1 / hz);
      last = sample(rig, 'skid', p, { pos, vel, guard: 'open' }, 1 / hz);
    }
    const planted = ankles();
    for (let i = 0; i < hz / 60; i++) {
      const pause = sample(rig, 'idle', 0, { pos, guard: 'deflect' }, 1 / hz);
      expect(rig.drawn).toBe(false);
      expect(Math.abs(pause.height - last!.height)).toBeLessThan(0.02);
      ankles().forEach((ankle, j) => expect(ankle.distanceTo(planted[j])).toBeLessThan(0.02));
    }
    if (draw) {
      sample(rig, 'windup', 0, { pos, telegraph: 'rush' }, 1 / hz);
      expect(rig.drawn).toBe(false);
    } else {
      for (let i = 0; i < hz / 10; i++) sample(rig, 'idle', 0, { pos, guard: 'deflect' }, 1 / hz);
      expect(rig.drawn).toBe(true);
    }
  }
  rig.dispose();
});

it.each([30, 60, 120])('locks one supporting sandal through a circle, reversal and half-steps at %i Hz', (hz) => {
  const rig = new Rig(library, 'ninja', 'wanderer');
  const axis = new Vector3(0, 1, 0);
  const pos = new Vector3();
  let yaw = 0, lifted = 0;
  const prev = [new Vector3(), new Vector3()];
  let maxSlip = 0;
  for (let i = 0; i < 150; i++) {
    yaw += i < 90 ? 0.78 / hz : 0;
    const vel = new Vector3(i < 45 ? 3.7 : i < 90 ? -3.7 : 0, 0, i < 90 ? 0 : i < 110 ? 1.5 : i < 130 ? -1.5 : 0)
      .applyAxisAngle(axis, yaw);
    pos.addScaledVector(vel, 1 / hz);
    sample(rig, 'walk', 0, { guard: 'deflect', pos, vel, yaw, footwork: 'sidestep' }, 1 / hz);
    let slip = Infinity;
    for (const [n, foot] of [rig.parts.footR, rig.parts.footL].entries()) {
      const ankle = new Vector3().setFromMatrixPosition(foot.parent!.matrixWorld).applyAxisAngle(axis, yaw).add(pos);
      if (ankle.y > 0.15) lifted++;
      slip = Math.min(slip, Math.hypot(ankle.x - prev[n].x, ankle.z - prev[n].z));
      prev[n].copy(ankle);
    }
    if (i > 0) maxSlip = Math.max(maxSlip, slip);
  }
  expect(maxSlip).toBeLessThan(0.001);
  expect(lifted).toBeGreaterThan(45);
  rig.dispose();
});

it('fits the red ninja triangle budget without the mannequin or its scarf', () => {
  const regular = model('ninja', 'blade'),
    wandering = model('ninja', 'wanderer');
  expect(wandering.index!.count).toBeLessThan(regular.index!.count + library.skin.index!.count);
  regular.dispose();
  wandering.dispose();
});
