import { afterAll, beforeAll, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT } from '../../core/contract';
import { at, flatLevel, setupReal } from '../../mechanics/bandit/kingkit';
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
