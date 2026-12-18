import { afterEach, describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import type { CharacterView, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3 } from '../../core/math';
import { InkVfx } from './index';
import { Stamp } from './ink';

const pos = v3(3, 2, 1);
const up = v3(0, 1, 0);
const windup = (kind: 'ninja' | 'shogun' = 'ninja') => ({
  id: 2, kind, anim: 'windup', pos, hp: 4, height: kind === 'ninja' ? 1.7 : 2.9,
} as CharacterView);
function harness() {
  // Build real Three batches in Node. Only the initial texture-painting surface needs a shim.
  const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  vi.stubGlobal('Path2D', class {});
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const bus = new EventBus<GameEvents>(), vfx = new InkVfx(), scene = new T.Scene(), camera = new T.PerspectiveCamera();
  vfx.attach(bus); vfx.init(scene, camera);
  const ribbons = scene.getObjectByName('Ink ribbons') as T.InstancedMesh;
  const stamps = scene.getObjectByName('Ink stamps') as T.InstancedMesh;
  const drops = scene.getObjectByName('Ink drops') as T.InstancedMesh;
  return { bus, scene, vfx, ribbons, stamps, drops, ctx, camera };
}
afterEach(() => vi.unstubAllGlobals());

describe('InkVfx', () => {
  it('aligns ribbons to the attack plane and reverses consecutive sweeps', () => {
    const { bus, vfx, ribbons } = harness();
    for (let comboIndex = 0; comboIndex < 2; comboIndex++) {
      bus.emit('swipe', { ownerId: 1, pos, dir: up, planeNormal: v3(0, 0, 1), radius: 2, arc: 3, comboIndex, air: true });
    }
    vfx.update(0.11, [], 0.11);
    const matrix = new T.Matrix4(); ribbons.getMatrixAt(0, matrix);
    expect(new T.Vector3().setFromMatrixPosition(matrix)).toMatchObject(pos);
    expect(new T.Vector3().setFromMatrixColumn(matrix, 2).normalize().z).toBeCloseTo(1, 12);
    const args = ribbons.geometry.getAttribute('params');
    expect(args.getZ(0)).toBe(3); expect(args.getZ(ribbons.count / 2)).toBe(-3);
    vfx.update(1, [], 1.11); expect(ribbons.count).toBe(0);
  });

  it('keeps one wet core per swipe through active frames and a fading tail during recovery', () => {
    const { bus, vfx, ribbons } = harness();
    for (const [comboIndex, air] of [[0, false], [2, false], [0, true]] as const) {
      bus.emit('swipe', { ownerId: 1, pos, dir: v3(0, 0, 1), planeNormal: up, radius: 2, arc: 3, comboIndex, air });
    }
    const args = ribbons.geometry.getAttribute('params');
    const cores = () => Array.from({ length: ribbons.count }, (_, i) => i).filter(i => args.getW(i) < 0);
    vfx.update(0.14, [], 0.14);
    const [first, third, air] = cores();
    expect(cores()).toHaveLength(3);
    expect(args.getX(first)).toBe(1);
    expect(Math.abs(args.getW(third))).toBeGreaterThan(Math.abs(args.getW(first)));
    expect(Math.abs(args.getW(air))).toBeGreaterThan(Math.abs(args.getW(first)));
    vfx.update(0.11, [], 0.25);
    expect(cores()).toEqual([first, third, air]);
    expect(args.getX(first)).toBeGreaterThan(0); expect(args.getX(first)).toBeLessThan(1);
    vfx.update(0.15, [], 0.4); expect(ribbons.count).toBe(0);
  });

  it('sweeps a closed cross section and casts ballistic drops independent of the camera', () => {
    const { bus, vfx, ribbons, drops, camera } = harness();
    const p = ribbons.geometry.getAttribute('position');
    const points = new T.Box3();
    for (let i = 0; i < p.count; i++) {
      if (p.getX(i) === 0.5) points.expandByPoint(new T.Vector3().fromBufferAttribute(p, i));
    }
    expect(points.max.z - points.min.z).toBeGreaterThan(0.5);
    // First/last rows are coincident: no open seam. Caps converge to single points.
    const row = (ribbons.geometry as T.PlaneGeometry).parameters.widthSegments + 1;
    for (let i = 0; i < row; i++) {
      const end = p.count - row + i;
      expect(p.getY(i)).toBeCloseTo(p.getY(end), 6);
      expect(p.getZ(i)).toBeCloseTo(p.getZ(end), 6);
    }
    for (let i = 0; i < p.count; i += row) {
      for (const j of [i, i + row - 1]) expect(Math.hypot(p.getY(j), p.getZ(j))).toBeLessThan(1e-6);
    }
    expect(drops.geometry.type).toBe('SphereGeometry');
    for (const mesh of [drops, ribbons]) {
      expect(mesh.material).toMatchObject([{ transparent: false, depthWrite: true }, { transparent: true, depthWrite: false }]);
    }
    bus.emit('chargeRelease', { pos, ownerId: 1, radius: 2, charge: 1 });
    // The initial dirt burst precedes the wave. Follow the last droplet off the crest.
    vfx.update(0.14, [], 0.14);
    expect(drops.count).toBeGreaterThan(86);
    const m = new T.Matrix4(), frozen = new T.Matrix4();
    drops.getMatrixAt(drops.count - 1, m); const y0 = m.elements[13];
    camera.rotation.set(0.25, 1.1, -0.25); vfx.update(0, [], 0.14);
    drops.getMatrixAt(drops.count - 1, frozen); expect(frozen.equals(m)).toBe(true);
    vfx.update(0.04, [], 0.18); drops.getMatrixAt(drops.count - 1, m); const y1 = m.elements[13];
    vfx.update(0.04, [], 0.22); drops.getMatrixAt(drops.count - 1, m);
    expect(m.elements[13] - 2 * y1 + y0).toBeCloseTo(-18 * 0.04 ** 2);
  });

  it('removes an eliminated actor’s mark, tell and charge even when its next view is missing', () => {
    const { bus, vfx, ribbons, stamps, ctx } = harness();
    bus.emit('awareness', { enemyId: 2, pos, level: 'alert' });
    bus.emit('enemyTelegraph', { enemyId: 2, pos, kind: 'slash', duration: 1.3 });
    bus.emit('chargeStart', { ownerId: 2, pos });
    bus.emit('hit', { attackerId: 1, targetId: 2, pos, damage: 3, kind: 'swipe', dir: up, killed: true, heavy: true });
    vfx.update(0.01, [], 0.01);
    const project = vi.fn(); vfx.drawScreen(ctx, 640, 480, 0.01, project);
    expect(project).not.toHaveBeenCalled(); expect(ribbons.count).toBe(0);
    vfx.update(0.61, [], 0.62); expect(stamps.count).toBe(0);
  });

  it('follows a moving charge, cancels an interrupted one, and resets without leaking resources', () => {
    const { bus, vfx, scene, ribbons, stamps } = harness();
    const owner = { id: 1, pos, hp: 5, anim: 'chargeWindup', charge: 0.61 } as CharacterView;
    bus.emit('chargeStart', { ownerId: 1, pos: v3() });
    vfx.update(0.21, [owner], 0.21);
    const m = new T.Matrix4(); ribbons.getMatrixAt(0, m); expect(m.elements[12]).toBe(pos.x);
    owner.anim = 'hurt'; vfx.update(0.02, [owner], 0.23); expect(ribbons.count).toBe(0);
    bus.emit('shake', { trauma: 5 }); vfx.update(0.01, [], 0.24);
    expect(vfx.shakeOffset().x).not.toBe(0); bus.emit('playerRespawn', { pos });
    expect(vfx.shakeOffset()).toMatchObject(v3()); expect(stamps.count).toBe(0);
    vfx.init(scene, new T.PerspectiveCamera()); expect(scene.children).toHaveLength(4);
    vfx.dispose(); expect(scene.children).toHaveLength(0);
  });

  it('keeps the release origin and lays rings and earlier decals tangent to a slope', () => {
    const { bus, vfx, scene, ribbons, stamps } = harness();
    const decals = scene.getObjectByName('Ink decals') as T.InstancedMesh;
    expect(decals.renderOrder).toBeLessThan(ribbons.renderOrder);
    expect(ribbons.renderOrder).toBeLessThan(stamps.renderOrder);
    const n = new T.Vector3(-0.6, 0.8, 0);
    const sample = vi.fn(() => ({ y: 1.75, normal: n }));
    vfx.setGroundSampler(sample);
    vfx.update(0, [{ id: 2, grounded: true, pos: v3(0, 0, 0) } as CharacterView], 0);
    bus.emit('chargeRelease', { ownerId: 2, pos, radius: 3, charge: 1 });
    bus.emit('hit', { targetId: 2, attackerId: 1, pos, damage: 1, dir: up, heavy: false, killed: false, kind: 'swipe' });
    expect(sample).toHaveBeenCalledWith(pos.x, pos.z, pos.y);
    const m = new T.Matrix4();
    for (const time of [0.05, 0.1]) {
      vfx.update(0.05, [], time);
      for (const batch of [decals, ribbons]) {
        batch.getMatrixAt(0, m);
        const origin = new T.Vector3(pos.x, batch === decals ? 1.75 : pos.y, pos.z);
        const delta = new T.Vector3().setFromMatrixPosition(m).sub(origin);
        expect(delta.normalize().dot(n)).toBeCloseTo(1);
        for (let i = 0; i < 2; i++) expect(new T.Vector3().setFromMatrixColumn(m, i).dot(n)).toBeCloseTo(0);
      }
    }
    expect(sample).toHaveBeenCalledTimes(2);
    bus.emit('playerRespawn', { pos }); expect(decals.count).toBe(0);
  });

  it('runs projectile travel and warnings on the simulation clock at half speed and hit-stop', () => {
    const { bus, vfx, stamps } = harness();
    const actors = [windup()];
    vfx.update(0, actors, 20);
    bus.emit('throw', { ownerId: 1, pos, vel: v3(10, 0, 0), projectileId: 3 });
    bus.emit('enemyTelegraph', { enemyId: 2, pos, kind: 'slash', duration: 0.3 });
    const m = new T.Matrix4();
    for (const dt of [0.4, 0.6]) {
      vfx.update(dt, actors, 20.2);
      expect(stamps.count).toBe(3);
      stamps.getMatrixAt(0, m);
      expect(m.elements[12] + m.elements[0] / 2).toBeCloseTo(pos.x + 2);
    }
    vfx.update(0.22, actors, 20.31); expect(stamps.count).toBe(1);
    vfx.update(0.54, actors, 20.85); expect(stamps.count).toBe(0);
  });

  it.each(['ninja', 'shogun'] as const)('keeps a protected %s warning through a light hit until the strike', kind => {
    const { bus, vfx, stamps } = harness();
    const actor = windup(kind);
    if (kind === 'ninja') actor.telegraph = 'slash';
    bus.emit('enemyTelegraph', { enemyId: 2, pos, kind: actor.telegraph ?? 'slam', duration: 1 });
    vfx.update(0.1, [actor], 0.1); expect(stamps.count).toBe(2);
    bus.emit('hit', { attackerId: 1, targetId: 2, pos, damage: 1, kind: 'swipe', dir: up, killed: false, heavy: false });
    // Let the impact flash expire during hit-stop without advancing the attack.
    vfx.update(0.61, [actor], 0.1); expect(stamps.count).toBe(2);
    vfx.update(0.2, [actor], 0.3); expect(stamps.count).toBe(2);
    actor.telegraph = undefined; actor.anim = 'attack';
    vfx.update(0.01, [actor], 0.31); expect(stamps.count).toBe(0);
  });

  it.each(['interrupted', 'killed'] as const)('immediately clears the %s ninja’s tell amid hit particles', outcome => {
    const { bus, vfx, stamps } = harness();
    const actor = windup(); actor.telegraph = 'slash';
    bus.emit('enemyTelegraph', { enemyId: 2, pos, kind: 'slash', duration: 1 });
    vfx.update(0.1, [actor], 0.1); expect(stamps.count).toBe(2);
    const killed = outcome === 'killed';
    bus.emit('hit', { attackerId: 1, targetId: 2, pos, damage: killed ? 4 : 1, kind: 'swipe', dir: up, killed, heavy: false });
    // A lethal event must win even before the last view updates.
    if (!killed) { actor.telegraph = undefined; actor.anim = 'hurt'; }
    vfx.update(0, [actor], 0.1);
    const args = stamps.geometry.getAttribute('params');
    for (let i = 0; i < stamps.count; i++) expect(args.getY(i)).not.toBe(Stamp.Star);
  });

  it('honours the explicit throw telegraph outside the windup pose', () => {
    const { bus, vfx, stamps } = harness();
    const actor = windup(); actor.telegraph = 'throw'; actor.anim = 'throw';
    bus.emit('enemyTelegraph', { enemyId: 2, pos, kind: 'throw', duration: 1 });
    vfx.update(0.1, [actor], 0.1); expect(stamps.count).toBe(2);
    actor.telegraph = undefined;
    vfx.update(0, [actor], 0.1); expect(stamps.count).toBe(0);
  });

  it.each(['hurt', 'stagger', 'despawn'] as const)('drops both warning stamps on %s even in hit-stop', state => {
    const { bus, vfx, stamps } = harness();
    const actor = windup(state === 'stagger' ? 'shogun' : 'ninja');
    bus.emit('enemyTelegraph', { enemyId: 2, pos, kind: 'slash', duration: 1 });
    vfx.update(0.1, [actor], 0.1); expect(stamps.count).toBe(2);
    if (state !== 'despawn') actor.anim = state;
    vfx.update(0, state === 'despawn' ? [] : [actor], 0.1); expect(stamps.count).toBe(0);
    actor.anim = 'windup';
    vfx.update(0.01, [actor], 0.11); expect(stamps.count).toBe(0);
  });

  it('preserves active charges and warnings across cosmetic bursts until release', () => {
    const { bus, vfx, ribbons, stamps, ctx } = harness();
    const owner = { id: 1, pos, anim: 'chargeWindup', hp: 5, charge: 0.5 } as CharacterView;
    bus.emit('chargeStart', { pos, ownerId: 1 });
    bus.emit('enemyTelegraph', { enemyId: 2, pos, kind: 'slash', duration: 1 });
    bus.emit('awareness', { enemyId: 2, pos, level: 'alert' });
    for (let i = 0; i < 150; i++) bus.emit('land', { id: i, pos, impact: 25 });
    const actors = [owner, windup()];
    vfx.update(0.6, actors, 0.6);
    const project = vi.fn(() => ({ visible: false, x: 0, y: 0 }));
    vfx.drawScreen(ctx, 640, 480, 0.6, project);
    expect(project).toHaveBeenCalledOnce(); expect(ribbons.count).toBe(2); expect(stamps.count).toBe(4);
    bus.emit('chargeRelease', { ownerId: 1, pos, radius: 3, charge: 1 });
    vfx.update(0.6, actors, 1.2); expect(ribbons.count).toBe(0);
  });

  it('caps burst workloads and removes only the impacted trail', () => {
    const { bus, vfx, scene, stamps } = harness();
    for (let i = 0; i < 150; i++) bus.emit('land', { id: i, pos, impact: 25 });
    vfx.update(0.01, [], 0.01); expect(scene.children).toHaveLength(4);
    expect(stamps.count).toBeLessThanOrEqual(stamps.instanceMatrix.count);
    bus.emit('playerRespawn', { pos });
    for (let i = 1; i <= 2; i++) bus.emit('throw', { ownerId: 1, pos, vel: up, projectileId: i });
    bus.emit('projectileImpact', { projectileId: 2, pos, normal: up, onEntity: true });
    vfx.update(0.61, [], 0.62); expect(stamps.count).toBe(1);
  });
});
