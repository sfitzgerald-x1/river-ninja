import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { BufferGeometry, Mesh, Scene, ShaderMaterial, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { rig } from '../../mechanics/player/testkit';
import { InkCharacterRenderer } from '../../render/characters';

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

function ribbon() {
  return scene.children.find(
    (m): m is Mesh<BufferGeometry, ShaderMaterial> => m instanceof Mesh && m.material.defines?.SILK,
  )!;
}

it.each([30, 60, 144])('keeps the full ribbon off both long-wall faces through kick-off at %i Hz', (hz) => {
  for (const side of [1, -1]) {
    // Mirror the parkour acceptance run on the two actual faces of the test wall.
    const wall = 33 + side;
    const r = rig({ x: wall + 4 * side, y: 0, z: 58 });
    const yaw = -0.3 * side;
    let jumped = false,
      launch = -1,
      frame = 0,
      clearance = Infinity;
    renderer.sync([], 0, 0);
    for (let tick = 0; tick < 200; tick++) {
      const jump = !jumped && r.p.pos.z > 66 && r.p.motor.grounded;
      if (jump) jumped = true;
      if (launch < 0 && r.p.motor.mode === 'wallRun' && r.p.motor.modeTime > 0.4) {
        launch = tick;
        r.step({ down: ['forward', 'jump'], pressed: ['jump'], yaw });
        expect(r.events('jump').at(-1)?.kind).toBe('wall');
        expect(r.p.view().wallNormal).toBeNull();
      } else r.step({ down: ['forward', 'sprint'], pressed: jump ? ['jump'] : [], yaw });
      // Fixed 60 Hz motor; faster displays may see a view more than once.
      for (; frame * 60 < (tick + 1) * hz; frame++) {
        renderer.sync([r.p.view()], 1 / hz, frame / hz);
        if (launch < 0 && r.p.motor.mode !== 'wallRun') continue;
        const mesh = ribbon();
        const { position } = mesh.geometry.attributes;
        // Full half-width bounds both camera-facing edges, even before taper and fraying.
        for (let i = 0; i < position.count; i += 2) {
          const distance = side * (mesh.position.x + position.getX(i) - wall);
          clearance = Math.min(clearance, distance - mesh.material.uniforms.width.value);
        }
      }
      if (launch >= 0 && tick - launch >= 36) break;
    }
    expect(launch).toBeGreaterThan(0);
    expect(clearance, `wall x=${wall}`).toBeGreaterThanOrEqual(-1e-5);
  }
});

it('swings the solid stroke around the neck through a 180-degree sprint reversal', () => {
  const r = rig({ x: 0, y: 0, z: 0 });
  const last = new Vector3(),
    stroke = new Vector3();
  renderer.sync([], 0, 0);
  for (let tick = 0; tick < 130; tick++) {
    r.step({ down: ['forward', 'sprint'], yaw: tick < 85 ? 0 : Math.PI });
    renderer.sync([r.p.view()], 1 / 60, tick / 60);
    const mesh = ribbon();
    // Track the last solid fold, about 85% of the way down the strip.
    const { position } = mesh.geometry.attributes;
    stroke.fromBufferAttribute(position, 2 * Math.floor((position.count / 2 - 1) * 0.85)).add(mesh.position);
    if (tick === 84) expect(stroke.z - mesh.position.z).toBeLessThan(-1.5);
    if (tick >= 85) {
      expect(stroke.distanceTo(last)).toBeLessThan(0.55);
      expect(stroke.distanceTo(mesh.position)).toBeGreaterThan(1.45);
    }
    last.copy(stroke);
  }
  expect(stroke.z - ribbon().position.z).toBeGreaterThan(1.5);
});
