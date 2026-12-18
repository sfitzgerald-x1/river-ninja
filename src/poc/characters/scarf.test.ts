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

const kicks = [30, 60, 144].flatMap((hz) => [
  { hz, turn: false },
  { hz, turn: true },
]);
it.each(kicks)('keeps the full ribbon off both walls at $hz Hz (interpolated kick-turn: $turn)', ({ hz, turn }) => {
  for (const side of [1, -1]) {
    // Mirror the parkour acceptance run on the two actual faces of the test wall.
    const wall = 33 + side;
    const r = rig({ x: wall + 4 * side, y: 0, z: 58 });
    let yaw = -0.3 * side;
    const prev = new Vector3();
    let jumped = false,
      launch = -1,
      frame = Math.ceil(hz / 60),
      clearance = Infinity;
    renderer.sync([], 0, 0);
    for (let tick = 0; tick < 200; tick++) {
      prev.copy(r.p.pos);
      const jump = !jumped && r.p.pos.z > 66 && r.p.motor.grounded;
      if (jump) jumped = true;
      if (launch < 0 && r.p.motor.mode === 'wallRun' && r.p.motor.modeTime > 0.4) {
        launch = tick;
        if (turn) yaw = 2.1 * side;
        r.step({ down: ['forward', 'jump'], pressed: ['jump'], yaw });
        expect(r.events('jump').at(-1)?.kind).toBe('wall');
        expect(r.p.view().wallNormal).toBeNull();
      } else r.step({ down: ['forward', 'sprint'], pressed: jump ? ['jump'] : [], yaw });
      // As in game/main, render the latest pose at the interpolated position.
      // Use integer frame scheduling so 30 Hz samples the kick tick itself.
      for (; frame * 60 < (tick + 2) * hz; frame++) {
        const view = r.p.view();
        if (turn) view.pos = new Vector3().lerpVectors(prev, view.pos, (frame * 60 - (tick + 1) * hz) / hz);
        renderer.sync([view], 1 / hz, r.sim.time);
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

it.each([30, 60, 144])('lets the scarf follow a wall slide under a raised wall at %i Hz', (hz) => {
  const r = rig(
    { x: 34.6, y: 15, z: 90 },
    {
      settle: 0,
      level(level) {
        const wall = level.solids.find((s) => s.tag === 'wall' && s.box.max.x === 34)!;
        wall.box.min.y = 12;
        wall.box.max.y = 21;
      },
    },
  );
  r.p.vel.z = 3;
  renderer.sync([], 0, 0);
  const prev = new Vector3(),
    a = new Vector3(),
    b = new Vector3();
  let frame = Math.ceil(hz / 60),
    sliding = false,
    lost = -1,
    longest = 0;
  for (let tick = 0; tick < 180; tick++) {
    prev.copy(r.p.pos);
    r.step({ down: ['forward'], yaw: -Math.PI / 2 });
    for (; frame * 60 < (tick + 2) * hz; frame++) {
      const view = r.p.view();
      view.pos = new Vector3().lerpVectors(prev, view.pos, (frame * 60 - (tick + 1) * hz) / hz);
      renderer.sync([view], 1 / hz, r.sim.time);
      if (view.anim === 'wallSlide') sliding = true;
      if (sliding && !view.wallNormal && lost < 0) lost = frame;
      const mesh = ribbon();
      const { position } = mesh.geometry.attributes;
      let length = 0,
        top = -Infinity,
        pinned = 0;
      for (let i = 0; i < position.count; i += 2) {
        b.fromBufferAttribute(position, i).add(mesh.position);
        if (i) length += b.distanceTo(a);
        top = Math.max(top, b.y);
        if (Math.abs(b.x - 34 - mesh.material.uniforms.width.value) < 0.005) pinned++;
        a.copy(b);
      }
      longest = Math.max(longest, length);
      if (lost < 0 || frame - lost < Math.round(0.533 * hz)) continue;
      expect(top).toBeLessThan(7);
      expect(pinned).toBe(0);
      if (view.grounded) {
        expect(longest).toBeLessThanOrEqual(3.04 + 0.001);
        return;
      }
    }
  }
  throw new Error('Did not slide off the bottom edge');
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
