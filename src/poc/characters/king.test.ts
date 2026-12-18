import { afterAll, beforeAll, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT } from '../../core/contract';
import { at, flatLevel, setupReal } from '../../mechanics/bandit/kingkit';
import { setupReal as setupCamp, spawn } from '../../mechanics/bandit/testkit';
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
