import { afterAll, beforeAll, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT } from '../../core/contract';
import { angleDiff } from '../../core/math';
import { ascentCampLevel } from '../../mechanics/bandit/ascent';
import { KING_AI } from '../../mechanics/bandit/king';
import { at, flatLevel, setup, setupReal } from '../../mechanics/bandit/kingkit';
import { alertOn, setupReal as setupCamp, spawn } from '../../mechanics/bandit/testkit';
import { Library } from '../../render/characters/library';
import { joints, model } from '../../render/characters/model';
import { Rig } from '../../render/characters/pose';

// Integration belongs in the study, not in the renderer: the AI and real
// player decide the duration and direction of the walk after the last cut.
const mesh = model('shogun', 'banditKing');
let library: Library;
beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  const load = async (name: string) => {
    const bytes: Uint8Array = await fs.readFile(`public/models/ual-${name}.glb`);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  };
  library = new Library(await load('body'), await load('moves'));
});
afterAll(() => {
  library.dispose();
  mesh.dispose();
});

it.each([30, 60, 144])('keeps four distinct camp gestures continuous through a real alarm at %i Hz', (hz) => {
  const seats = [105, 106, 107, 108];
  const world = setupCamp(
    seats.map((id, i) => spawn(id, at(2 * i, 0, 0), 2.9, { rest: 'sit' })),
    at(14, 0, 7),
  );
  const rigs = seats.map(() => new Rig(library, 'ninja', 'bandit'));
  world.step(); // Spawned actors enter their rest activity on the first AI tick.
  let tick = 0;
  const phases = seats.map(() => new Set<string>());
  const tips = seats.map(() => new Vector3());
  const wrists = seats.map(() => new Vector3());
  const poses = new Set<string>();
  let travel = 0,
    step = 0,
    low = Infinity,
    high = -Infinity;
  for (let frame = 0; frame < hz * 2.8; frame++) {
    while (tick < Math.floor((60 * frame) / hz)) {
      if (tick++ === 105) for (const guard of world.bandits()) alertOn(world, guard);
      world.step();
    }
    for (const [i, rig] of rigs.entries()) {
      const v = world.enemies[i].view();
      if (phases[i].size === 3) continue;
      rig.pose(v, 1 / hz);
      phases[i].add(v.anim);
      const { handR, arrow, bow, sword } = rig.parts;
      const right = new Vector3().setFromMatrixPosition(handR.matrixWorld);
      if (frame === hz)
        poses.add(
          right
            .toArray()
            .map((n) => n.toFixed(2))
            .join(),
        );
      if (v.anim === 'sit' && i === 1) {
        low = Math.min(low, right.y);
        high = Math.max(high, right.y);
        expect(bow.matrixWorld.elements[13]).toBeCloseTo(right.y + 0.035);
      }
      if (v.anim === 'sit' && i === 2) {
        const stone = new Vector3().setFromMatrixPosition(arrow.matrixWorld);
        expect(stone.distanceTo(new Vector3().setFromMatrixPosition(rig.parts.handL.matrixWorld))).toBeLessThan(0.05);
        stone.applyMatrix4(sword.matrixWorld.clone().invert());
        expect(stone.z).toBeGreaterThan(0.24);
        expect(stone.z).toBeLessThan(0.87);
        expect(Math.abs(stone.x)).toBeLessThan(0.09);
      }
      if (v.anim === 'idle' || v.anim === 'walk') {
        expect(bow.matrixWorld.determinant()).toBe(0);
        expect(arrow.matrixWorld.determinant()).toBe(0);
      }
      const turn = new Vector3(0, 1, 0);
      const tip = new Vector3(0, 0.292, 1.106).applyMatrix4(sword.matrixWorld).applyAxisAngle(turn, rig.yaw);
      right.applyAxisAngle(turn, rig.yaw);
      if (frame) {
        travel = Math.max(travel, tips[i].distanceTo(tip));
        step = Math.max(step, wrists[i].distanceTo(right));
      }
      tips[i].copy(tip);
      wrists[i].copy(right);
    }
  }
  // Idle may last just one sim tick; a 30 Hz sample can roll straight into walk.
  for (const seen of phases) expect([...seen]).toEqual(['sit', 'standUp', expect.stringMatching(/^(idle|walk)$/)]);
  expect(poses.size).toBe(4);
  expect(high - low).toBeGreaterThan(0.23);
  expect(travel).toBeLessThan(hz === 30 ? 0.39 : 0.21);
  expect(step).toBeLessThan(hz === 30 ? 0.25 : 0.13);
  for (const rig of rigs) rig.dispose();
});

it.each([105, 106, 107, 108])(
  'hands off the seated cleaver continuously, including skipped samples (seat %i)',
  (id) => {
    const world = setupCamp([spawn(id, at(0, 0, 0), 0, { rest: 'sit' })], at(14, 0, 7));
    world.step();
    const v = world.enemies[0].view();
    v.animTime = 1.8;
    const dense = new Rig(library, 'ninja', 'bandit');
    const skipped = new Rig(library, 'ninja', 'bandit');
    for (const r of [dense, skipped]) r.pose(v, FIXED_DT);
    v.anim = 'standUp';
    const sample = (r: Rig, p: number, previous: number) => {
      v.animProgress = p;
      v.animTime = p * 0.7;
      r.pose(v, (p - previous) * 0.7);
      return new Vector3(0, 0.292, 1.106).applyMatrix4(r.parts.sword.matrixWorld);
    };
    let last = 0;
    for (let i = 1; i <= 14; i++) {
      for (const r of [dense, skipped]) sample(r, i * 0.025, last);
      last = i * 0.025;
    }
    const before = sample(dense, 0.38999, last);
    const after = sample(dense, 0.39001, 0.38999);
    expect(before.distanceTo(after)).toBeLessThan(0.0002);
    // Skip directly from 35% to 45%: the grip must depend on progress, not on
    // having rendered a particular intermediate pose.
    const end = sample(dense, 0.45, 0.39001);
    expect(end.distanceTo(sample(skipped, 0.45, last))).toBeLessThan(0.0002);
    dense.dispose();
    skipped.dispose();
  },
);

it.each([102, 111])('rises from road cover without the seated clip or camp props (ambusher %i)', (id) => {
  const trigger = at(0, 0, 5);
  const world = setupCamp([spawn(id, at(0, 0, 0), 0, { ambush: { at: trigger, radius: 1 } })], at(0, 0, 9));
  const rig = new Rig(library, 'ninja', 'bandit');
  world.step();
  const v = world.enemies[0].view();
  expect(v.anim).toBe('crouch');
  rig.pose(v, FIXED_DT);
  const { hood, bow, arrow } = rig.parts;
  const initial = hood.matrixWorld.elements[13];
  Object.assign(world.player.pos, trigger);
  let frames = 0;
  for (let i = 0; i < 40; i++) {
    world.step();
    const rise = world.enemies[0].view();
    if (rise.anim !== 'standUp') break;
    frames++;
    expect(rise.animProgress).toBe(0);
    rig.pose(rise, FIXED_DT);
    expect(bow.matrixWorld.determinant()).toBe(0);
    expect(arrow.matrixWorld.determinant()).toBe(0);
    expect(hood.matrixWorld.elements[13]).toBeGreaterThan(initial - 0.05);
  }
  expect(frames).toBeGreaterThan(30);
  expect(hood.matrixWorld.elements[13]).toBeGreaterThan(initial + 0.2);
  rig.dispose();
});

it.skipIf(!('pivotDeg' in KING_AI)).each(['creep', 'brake'])(
  'leads the real %s walk pivot with his shoulders',
  (mode) => {
    const yaw = mode === 'creep' ? 0 : Math.PI;
    const w = setup(
      [{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 10), yaw, groupId: 9 }],
      at(0, 0, 0),
      flatLevel(),
      0,
      { henchmen: false },
    );
    const king = w.king();
    const rig = new Rig(library, 'shogun', 'banditKing');
    const control = new Rig(library, 'shogun', 'banditKing');
    const shoulders = (r: Rig) => {
      const e = r.parts.chest.parent!.matrixWorld.elements;
      return Math.atan2(e[8], e[10]);
    };
    let charged = false,
      peak = 0;
    for (let i = 0; i < 150; i++) {
      if (i === 6 && mode === 'brake') {
        king.notice(w.ctx(), w.player.pos, 'hit');
        king.debugSetHpFrac(0.1);
      }
      if (i === 9 && mode === 'brake') expect(king.debugStartAttack('charge', w.ctx())).toBe(true);
      if (charged) w.player.pos.x += 12 * FIXED_DT;
      w.step();
      const v = king.view();
      charged ||= v.anim === 'rush';
      rig.pose(v, FIXED_DT);
      // Identical stride and motor, without the look-ahead cue.
      control.pose({ ...v, turnDir: undefined, lookYaw: undefined, targetId: 1 }, FIXED_DT);
      if (mode === 'brake' && !charged) continue;
      if (v.anim === 'windup') break;
      if (v.anim !== 'walk' || !v.turnDir || v.lookYaw == null) continue;
      expect(rig.yaw).toBeCloseTo(v.yaw);
      const lead = angleDiff(shoulders(control), shoulders(rig)) * Math.sign(angleDiff(v.yaw, v.lookYaw));
      expect(lead).toBeGreaterThan(0);
      peak = Math.max(peak, lead);
    }
    expect(peak).toBeGreaterThan(0.15);
    rig.dispose();
    control.dispose();
  },
);

it.each([
  [30, 5],
  [60, 5],
  [144, 5],
  [30, 6],
  [60, 6],
  [144, 6],
])('keeps a continuous bank teeter at %i Hz from x=%i', (hz, start) => {
  const w = setup(
    [{ id: 900, groupId: 9, kind: 'shogun', boss: 'banditKing', pos: at(start, 0, 6), yaw: Math.PI / 2 }],
    at(13.6, 0, 6),
    ascentCampLevel(),
    -Math.PI / 2,
    { henchmen: false },
  );
  const king = w.king();
  const rig = new Rig(library, 'shogun', 'banditKing', mesh);
  rig.groundSampler = (x, z, y) => {
    const physics = w.sim.physics;
    const hit = physics.groundHeight(x, z, y + 0.5);
    return { y: hit.y, normal: hit.solid ? at(0, 1, 0) : physics.terrain.normal(x, z) };
  };
  w.run(0.1);
  expect(king.debugStartAttack('charge', w.ctx())).toBe(true);
  Object.assign(w.player.pos, at(13.6, 0, 9.5));
  let tick = 0,
    teeter = 0;
  const toe = new Vector3(),
    last = [new Vector3(), new Vector3()],
    up = new Vector3(0, 1, 0);
  for (let frame = 1; frame <= hz * 3; frame++) {
    while (tick < Math.floor((frame * 60) / hz)) {
      w.step();
      tick++;
    }
    const v = king.view();
    if (teeter && v.anim !== 'stagger') break;
    rig.pose(v, 1 / hz);
    if (v.anim === 'stagger') teeter++;
    if (!teeter && v.anim !== 'rush') continue;
    expect(rig.parts.hips.matrixWorld.elements[13]).toBeGreaterThan(0.5);
    let planted = false;
    for (const [index, foot] of [rig.parts.footL, rig.parts.footR].entries()) {
      toe.setFromMatrixPosition(foot.matrixWorld).applyAxisAngle(up, rig.yaw).add(v.pos);
      // The motor is stationary. A clipped plant must lift from its actual
      // contact, not snap back across the bank to the unshortened stride.
      // The airborne left boot still has a longer stride to finish.
      if (teeter > 1) expect(toe.distanceTo(last[index])).toBeLessThan((index ? 9 : 15) / hz);
      last[index].copy(toe);
      expect(toe.y).toBeGreaterThan(0);
      if (toe.y < 0.04) {
        expect(rig.groundSampler(toe.x, toe.z, v.pos.y).y).toBeCloseTo(0);
        planted = true;
      }
    }
    if (teeter) expect(planted).toBe(true);
  }
  expect(king.teeterCount).toBe(1);
  expect(teeter).toBeGreaterThan(hz / 2);
  rig.dispose();
});

it.each([30, 60])('plants a rendered King boot through live flurry → recovery → walk at %i Hz', (hz) => {
  const terrain = (x: number) => 0.3 * x;
  const world = setupReal(
    [{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 2.5), yaw: Math.PI, groupId: 9 }],
    at(0, 0, 0),
    flatLevel([], [], terrain),
    0,
    // The testkit's axis-aligned body check assumes level ground.
    { henchmen: false, check: false },
  );
  world.run(0.05);
  const king = world.king();
  expect(king.debugStartAttack('flurry', world.ctx())).toBe(true);
  const rig = new Rig(library, 'shogun', 'banditKing', mesh);
  rig.groundSampler = (x) => ({ y: terrain(x), normal: new Vector3(-0.3, 1, 0).normalize() });
  const { position, swatch } = mesh.attributes;
  const boots: number[] = [];
  for (let i = 0; i < position.count; i++) if (joints[swatch.getX(i)].startsWith('boot')) boots.push(i);
  const vertex = new Vector3(),
    up = new Vector3(0, 1, 0);
  let recovering = false,
    walked = false;
  const cuts = new Set<number>();
  for (let tick = 0; tick < 166; tick++) {
    world.step();
    if (tick % (60 / hz)) continue;
    const v = king.view();
    if (v.anim === 'attack') cuts.add(v.comboIndex);
    if (v.anim === 'recover') recovering = true;
    if (recovering && v.anim === 'walk') walked = true;
    rig.pose(v, FIXED_DT * (60 / hz));
    let gap = Infinity;
    for (const i of boots) {
      vertex
        .fromBufferAttribute(position, i)
        .applyMatrix4(rig.matrices[swatch.getX(i)])
        .applyAxisAngle(up, rig.yaw)
        .add(v.pos);
      gap = Math.min(gap, vertex.y - terrain(vertex.x));
    }
    expect(gap, `${v.anim} tick ${tick}`).toBeGreaterThanOrEqual(0);
    expect(gap, `${v.anim} tick ${tick}`).toBeLessThan(0.005);
  }
  expect(cuts.size).toBe(3);
  expect(walked).toBe(true);
  rig.dispose();
});

it('keeps the entire grunt braid and knot outside both trouser legs through a live slash', () => {
  const world = setupCamp([spawn(601, at(0, 0, 0), 0)], at(0, 0, 4));
  const kit = model('ninja', 'bandit');
  const rig = new Rig(library, 'ninja', 'bandit', kit);
  const { position, swatch } = kit.attributes;
  const rope: number[] = [];
  for (let i = 0; i < position.count; i++) if (swatch.getY(i) === 21) rope.push(i);
  expect(rope.length).toBeGreaterThan(0);

  const p = new Vector3();
  const poses = new Set<string>();
  let hit = false;
  for (let tick = 0; tick < 180; tick++) {
    const last = world.log.length;
    world.step();
    const v = world.enemies[0].view();
    rig.pose(v, FIXED_DT);
    poses.add(v.anim);
    if (v.anim === 'attack' && world.log.slice(last).some((e) => e.type === 'hit' && e.p.kind === 'enemySlash'))
      hit = true;
    for (const leg of [rig.parts.thighL, rig.parts.thighR]) {
      const local = leg.matrixWorld.clone().invert();
      let min = Infinity;
      for (const i of rope) {
        p.fromBufferAttribute(position, i).applyMatrix4(rig.matrices[swatch.getX(i)]).applyMatrix4(local);
        // The full ellipsoid enclosing bandit()'s faceted thigh oval, in its socket space.
        min = Math.min(min, Math.hypot(p.x / (0.157 * 0.74), (p.y - 0.161) / 0.25, p.z / (0.161 * 0.74)));
      }
      expect(min, `${v.anim} tick ${tick}, ${leg.name}`).toBeGreaterThan(1);
    }
  }
  expect([...poses]).toEqual(expect.arrayContaining(['idle', 'windup', 'attack', 'recover']));
  expect(hit).toBe(true);
  rig.dispose();
  kit.dispose();
});
