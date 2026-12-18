import { afterAll, beforeAll, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT } from '../../core/contract';
import { at, flatLevel, setupReal } from '../../mechanics/bandit/kingkit';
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
