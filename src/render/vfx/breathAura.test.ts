import { expect, it } from 'vitest';
import * as T from 'three';
import type { CharacterView, ProjectileView } from '../../core/contract';
import { BreathAura } from './breathAura';

function fixture(mobile: boolean) {
  const scene = new T.Scene(), camera = new T.PerspectiveCamera();
  camera.position.set(3, 3, -5);
  const player = { hp: 10, pos: { x: 0, y: 0, z: 0 }, yaw: 0, grounded: true } as CharacterView;
  const aura = new BreathAura(scene, mobile), mesh = scene.children[0] as T.Mesh;
  const palm = new T.Vector3(.52, 1.45, -.1);
  const charge = { level: 3, progress: 1, holding: true } as const;
  const shot = { id: 5, level: 3, pos: { x: 0, y: 1, z: 0 }, kind: 'fireBolt' } as ProjectileView;
  const g = mesh.geometry;
  const vertex = (i: number) => mesh.localToWorld(new T.Vector3().fromBufferAttribute(g.attributes.position, i));
  const check = () => {
    aura.finish();
    expect(mesh.visible).toBe(true);
    expect(g.drawRange.count).toBeLessThanOrEqual(g.index!.count);
    const used = g.index!.array.subarray(0, g.drawRange.count);
    expect(Math.max(...used)).toBeLessThan(g.attributes.position.count);
    for (const name of ['position', 'color']) expect(g.attributes[name].array.every(Number.isFinite)).toBe(true);
  };
  return { aura, player, camera, palm, charge, mesh, shot, vertex, check, g };
}

for (const mobile of [false, true]) {
  it(`keeps one sphere from palm to live bolt, then disappears on impact (mobile=${mobile})`, () => {
    const { aura, player, camera, palm, charge, mesh, shot, vertex, check, g } = fixture(mobile);
    const restore = aura.warmIn(); expect(mesh.visible).toBe(true); restore(); expect(mesh.visible).toBe(false);
    aura.begin(.02, camera, player, charge, palm); check();
    const n = g.drawRange.count, buffer = g.attributes.position.array;
    aura.launch(shot.id, shot.pos);
    const held = palm.clone(); palm.set(100, 0, 0); // Characters reuses the output vector.
    aura.begin(0, camera, player, undefined); aura.bolt(shot, camera); check();
    expect(g.drawRange.count).toBe(n);
    // The first vertex after the three rings is the centre of the halo.
    expect(vertex(3 * (mobile ? 202 : 310)).distanceTo(held)).toBeLessThan(1e-5);
    shot.pos.z = 2.4;
    aura.begin(.1, camera, player, undefined); aura.bolt(shot, camera); check();
    expect(vertex(3 * (mobile ? 202 : 310)).distanceTo(shot.pos)).toBeLessThan(1e-5);
    aura.begin(.01, camera, player, undefined); aura.finish(); expect(mesh.visible).toBe(false);
    expect(g.attributes.position.array).toBe(buffer);
    aura.dispose(); expect(mesh.parent).toBeNull();
  });

  it(`bounds lag, clears a stair, and sinks on cancellation without a shot (mobile=${mobile})`, () => {
    const { aura, player, camera, palm, charge, mesh, shot, vertex, check } = fixture(mobile);
    const stair = (x: number) => ({ y: x > .23 ? .3 : 0, normal: { x: 0, y: 1, z: 0 } });
    aura.begin(.02, camera, player, charge, palm, stair); check();
    for (let i = 0; i < (mobile ? 202 : 310); i++) {
      const p = vertex(i);
      if (p.x > .23) expect(p.y).toBeGreaterThan(.299);
    }
    player.pos.x = .25; player.pos.y = .4; player.grounded = false;
    aura.begin(.016, camera, player, charge, palm);
    for (let i = 0; i < 3; i++) aura.bolt({ ...shot, id: i }, camera);
    check();
    expect(mesh.position.x).toBeLessThan(player.pos.x);
    expect(mesh.position.distanceTo(player.pos)).toBeLessThanOrEqual(.161);
    aura.begin(.06, camera, player, undefined); check();
    aura.begin(.05, camera, player, undefined); aura.finish(); expect(mesh.visible).toBe(false);
    aura.begin(.01, camera, player, charge, palm); check();
    aura.begin(.01, camera, { ...player, hp: 0 }, charge, palm); aura.finish(); expect(mesh.visible).toBe(false);
    aura.dispose();
  });
}
