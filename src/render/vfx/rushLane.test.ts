import * as T from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents, GroundSampler, Level, Solid } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { InkVfx } from './index';
import { LANE_WARN } from './rushLane';

afterEach(() => vi.unstubAllGlobals());
type Land = (x: number, z: number) => number;
type Tri = [T.Vector3, T.Vector3, T.Vector3];
/** The real InkVfx over `land`. `tris()`: every triangle of the lane drawn this frame, wherever it is drawn from. (The mask the
 *  shader leaves on the screen is measured from its pixels: pages/vfx.html?lane=check.) */
function rig(land: Land = () => 0, physics?: PhysicsWorld) {
  const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  vi.stubGlobal('Path2D', class {}); vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const bus = new EventBus<GameEvents>(), vfx = new InkVfx(), scene = new T.Scene(), camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 400);
  camera.position.set(0, 3, -6); camera.lookAt(0, 0, 6); camera.updateMatrixWorld(true);
  vfx.attach(bus); vfx.init(scene, camera); vfx.setGroundSampler(((x: number, z: number) => ({ y: land(x, z), normal: v3(0, 1, 0) })) as unknown as GroundSampler);
  // With the live physics, the ground is sampled as the game samples it (src/game/main.ts).
  if (physics) { vfx.setPhysics(physics); vfx.setGroundSampler((x, z, nearY) => ({ y: physics.groundHeight(x, z, nearY + 0.5).y, normal: v3(0, 1, 0) })); }
  const lanes = () => scene.children.filter((o): o is T.Mesh<T.BufferGeometry, T.ShaderMaterial> => o.name === 'Rush lane' && o.visible);
  const stamps = scene.getObjectByName('Ink cut marks') as T.InstancedMesh;
  const tris = () => { const out: Tri[] = [], m = new T.Matrix4(), v = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
    for (const l of lanes()) { l.updateMatrixWorld(true); const p = l.geometry.getAttribute('position'), i = l.geometry.index!; for (let k = 0; k < l.geometry.drawRange.count; k += 3) out.push([0, 1, 2].map(n => { const a = i.getX(k + n); return v(p.getX(a), p.getY(a), p.getZ(a)).applyMatrix4(l.matrixWorld); }) as Tri); }
    for (let k = 0; k < stamps.count; k++) { stamps.getMatrixAt(k, m); const c = [v(-.5, -.5, 0), v(.5, -.5, 0), v(.5, .5, 0), v(-.5, .5, 0)].map(q => q.applyMatrix4(m)); out.push([c[0], c[1], c[2]], [c[0], c[2], c[3]]); }
    return out; };
  const lit = () => (stamps.count ? !Array.from({ length: stamps.count }, (_, i) => { stamps.getColorAt(i, tint); return tint.getHex(); }).includes(LANE_WARN.getHex()) : lanes().some(l => l.material.uniforms.lit.value === 1)), tint = new T.Color(), drawn = () => lanes().length + (stamps.count ? 1 : 0);
  let t = 0; const him = { id: 7, kind: 'ninja', ninjaClass: 'blade', pos: v3(1, 0, 2), vel: v3(), yaw: 0, anim: 'rush', telegraph: 'rush', height: 1.8, hp: 3, maxHp: 3 } as unknown as CharacterView;
  /** One render of `steps` steps; `views`: the roster (he alone, unless given). */
  const frame = (steps = 1, views: CharacterView[] = [him]) => { t += steps / 60; vfx.update(steps / 60, views, t); return drawn(); };
  return { bus, frame, tris, lit, lanes, him, drawn, scene };
}
const tell = (o: Partial<GameEvents['groundTell']> = {}) => ({ ownerId: 7, kind: 'rushLane', a: v3(1, 0, 2), b: v3(8.8, 0, 12.4), halfWidth: 1.2, duration: 0.65, dangerStart: 0.25, startTime: 0, tellId: 3, litEvent: true, ...o }) as GameEvents['groundTell'];
const U = { x: 0.6, z: 0.8 }, id = { ownerId: 7, tellId: 3 };
/** A world point in the lane's own frame: metres along it, and across it. */
const along = (x: number, z: number) => (x - 1) * U.x + (z - 2) * U.z, across = (x: number, z: number) => (x - 1) * U.z - (z - 2) * U.x;
/** The highest the drawing stands over (x, z), or −∞ where nothing is drawn. */
function height(tris: Tri[], x: number, z: number) {
  let y = -Infinity;
  for (const [a, b, c] of tris) {
    const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z); if (Math.abs(d) < 1e-12) continue;
    const s = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / d, t = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / d;
    if (s >= -1e-6 && t >= -1e-6 && s + t <= 1 + 1e-6) y = Math.max(y, s * a.y + t * b.y + (1 - s - t) * c.y);
  }
  return y;
}
const plank = (from: number, wide: number, tall: number): Land => (x, z) => (along(x, z) >= from && along(x, z) <= from + wide ? tall : 0);

describe('rushLane: the drawn ground is the ground that hurts', () => {
  const lands: [string, Land, number, number][] = [
    ['flat ground', () => 0, 13, 1.2], ['the berserker\'s size', () => 0, 11.74, 0.87],
    ['a plank 0.3 m high and 0.25 m wide between two samples', plank(5.02, 0.25, 0.3), 13, 1.2], ['the same a little further on', plank(5.33, 0.25, 0.3), 13, 1.2],
    ['a flight of steps', (x, z) => 0.25 * Math.floor(Math.max(0, along(x, z) - 3) / 1.1), 11.74, 0.87], ['a trail edge along it', (x, z) => (across(x, z) > 0.31 ? 0.28 : 0), 11.74, 0.87],
    ['a crease into a slope', (x, z) => 0.45 * Math.max(0, along(x, z) - 4.13), 13, 1.2],
  ];
  it.each(lands)('%s: every point of the rectangle is drawn, over the ground, out to its edges and corners', (_, land, len, half) => {
    const { bus, frame, tris } = rig(land), b = v3(1 + U.x * len, 0, 2 + U.z * len); bus.emit('groundTell', tell({ b, halfWidth: half })); frame();
    const all = tris(); let bare = 0, sunk = 0, worst = 0;
    for (let i = 0; i <= 260; i++) for (let j = 0; j <= 16; j++) {
      const u = 0.005 + (len - 0.01) * i / 260, v = (half - 0.005) * (j / 8 - 1), x = 1 + U.x * u + U.z * v, z = 2 + U.z * u - U.x * v, y = height(all, x, z);
      if (y === -Infinity) bare++; else if (y < land(x, z) - 0.002) { sunk++; worst = Math.min(worst, y - land(x, z)); }
    }
    expect({ bare, sunk, worst }).toEqual({ bare: 0, sunk: 0, worst: 0 });
  }, 60000);
  /** The game's own physics over flat ground, with these boxes on it: [centre x, centre z, size x, size z, top, foot]. */
  const world = (boxes: number[][], land: Land = () => 0) => new PhysicsWorld({ ...makeTestLevel(), terrain: terrainFromFn(-30, -30, 2, 40, 40, land), zones: [], solids: boxes.map(([x, z, w, d, top, foot = 0], i) => ({ id: i + 1, material: 'wood', box: { min: v3(x - w / 2, foot, z - d / 2), max: v3(x + w / 2, top, z + d / 2) } }) as Solid) } as Level);
  it.each([
    ['a plank 0.3 m high and 6 cm wide', [[4.3, 6.4, 8, 0.06, 0.3]]], ['the same, the other way', [[4.3, 6.4, 0.06, 8, 0.3]]],
    ['a door sill 10 cm wide', [[6.1, 8.8, 5, 0.1, 0.2]]], ['two kerbs and a plank', [[3, 5, 0.12, 9, 0.15], [5.5, 7, 9, 0.15, 0.25], [6.3, 9.1, 3, 0.2, 0.4]]], ['a stub no wider than the plank', [[4.3, 6.4, 0.06, 0.06, 0.3]]],
  ])('%s: it lies over it, wherever its samples fall, and rises nowhere else', (_, boxes) => {
    const physics = world(boxes), { bus, frame, tris } = rig(undefined, physics); bus.emit('groundTell', tell()); frame(); const all = tris(); let bare = 0, sunk = 0, high = 0;
    const look = (x: number, z: number) => { const u = along(x, z), v = across(x, z); if (u < 0.002 || u > 12.998 || Math.abs(v) > 1.198) return; const y = height(all, x, z), g = physics.groundHeight(x, z, 2).y;
      if (y === -Infinity) bare++; else if (y < g - 0.002) sunk++; else if (y > 0.1 && !boxes.some(([bx, bz, w, d]) => Math.abs(x - bx) < w / 2 + 0.35 && Math.abs(z - bz) < d / 2 + 0.35)) high++; };
    for (let i = 0; i <= 200; i++) for (let j = 0; j <= 12; j++) { const u = 13 * i / 200, v = 1.2 * (j / 6 - 1); look(1 + U.x * u + U.z * v, 2 + U.z * u - U.x * v); }
    for (const [x, z, w, d] of boxes) for (let i = 0; i <= 60; i++) for (let j = 0; j <= 6; j++) look(x + (w - 0.004) * (w > d ? i / 60 - 0.5 : j / 6 - 0.5), z + (d - 0.004) * (w > d ? j / 6 - 0.5 : i / 60 - 0.5));
    expect({ bare, sunk, high }).toEqual({ bare: 0, sunk: 0, high: 0 });
  }, 60000);
  /** The lane drawn over these boxes from `y` m up: the points of it that are bare, that lie under the footing `ground` says, or over it by more than a step. */
  const over = (boxes: number[][], ground: (p: PhysicsWorld, x: number, z: number) => number, y = 0) => {
    const physics = world(boxes), { bus, frame, tris } = rig(undefined, physics); bus.emit('groundTell', tell({ a: v3(1, y, 2), b: v3(8.8, 0, 12.4) })); frame(); const all = tris(); let bare = 0, sunk = 0, high = 0;
    for (let i = 0; i <= 260; i++) for (let j = 0; j <= 16; j++) { const u = 0.005 + 12.99 * i / 260, v = 1.195 * (j / 8 - 1), x = 1 + U.x * u + U.z * v, z = 2 + U.z * u - U.x * v, h = height(all, x, z), g = ground(physics, x, z); if (h === -Infinity) bare++; else if (h < g - 0.002) sunk++; else if (h > g + 0.46) high++; }
    return { bare, sunk, high, top: Math.max(...all.flat().map(p => p.y)) };
  };
  it.each([
    ['a crate 1 m high', [[4.33, 6.44, 0.7, 0.7, 1]]], ['one just too high to step on', [[4.33, 6.44, 0.7, 0.7, 0.5]]], ['a thin post', [[4.33, 6.44, 0.05, 0.05, 1.4]]], ['a wall across it', [[5, 7, 12, 0.2, 1.4]]], ['a wall along its edge', [[2.6, 7, 0.2, 9, 1.4]]],
    ['a gate\'s raised bar', [[5, 7, 12, 0.15, 1.2, 1]]], ['a bar at knee height', [[5, 7, 12, 0.15, 0.6, 0.45]]], ['a crate where he starts', [[1.3, 2.6, 0.5, 0.5, 1]]],
  ])('%s stands on the lane: it is not lifted, and goes on at ground level behind it', (_, boxes) => {
    const r = over(boxes, () => 0); expect(r.top).toBeLessThan(0.1); expect(r).toMatchObject({ bare: 0, sunk: 0, high: 0 });
  }, 60000);
  const flight = (n: number, rise: number, tread: number, z0: number, up: boolean) => Array.from({ length: n }, (_, i) => [5, z0 + tread * (i + 0.5), 24, tread, rise * (up ? i + 1 : n - i)]);
  it.each([
    ['up 2 m and down again, in 0.4 m steps', [...flight(5, 0.4, 0.5, 4, true), [5, 7.25, 24, 1.5, 2], ...flight(5, 0.4, 0.5, 8, false)], 0], ['the same in low, narrow ones', [...flight(8, 0.2, 0.28, 4, true), [5, 7.24, 24, 2, 1.6], ...flight(8, 0.2, 0.28, 8.24, false)], 0],
    ['down from where he stands, 2 m up', [[5, 1.5, 24, 6, 2], ...flight(5, 0.4, 0.5, 4.5, false)], 2],
  ])('stairs, %s: it never loses them', (_, boxes, y) => {
    expect(over(boxes, (p, x, z) => p.groundHeight(x, z, 4).y, y)).toMatchObject({ bare: 0, sunk: 0, high: 0 });
  }, 60000);
  /** Over bare terrain: the largest gap between a vertex and the ground under it, and the points of the lane that lie under the ground. */
  const onTerrain = (land: Land, half = 1.2, len = 13) => {
    const physics = world([], land), b = v3(1 + U.x * len, 0, 2 + U.z * len), { bus, frame, tris } = rig(undefined, physics); b.y = land(b.x, b.z); bus.emit('groundTell', tell({ a: v3(1, land(1, 2), 2), b, halfWidth: half })); frame(); const all = tris(); let gap = 0, sunk = 0, bare = 0;
    for (const p of all.flat()) gap = Math.max(gap, p.y - physics.terrainHeight(p.x, p.z));
    for (let i = 0; i <= 260; i++) for (let j = 0; j <= 16; j++) { const u = 0.005 + (len - 0.01) * i / 260, v = (half - 0.005) * (j / 8 - 1), x = 1 + U.x * u + U.z * v, z = 2 + U.z * u - U.x * v, h = height(all, x, z); if (h === -Infinity) bare++; else if (h < physics.terrainHeight(x, z) - 0.002) sunk++; }
    return { gap, sunk, bare };
  };
  it.each([0, 45, 90, 135, 180, 225, 270, 315])('a plain 49° slope, rising %i° off the lane: it lies close to it (0.25 m at most), and nowhere under it', deg => {
    const t = Math.tan(49 * Math.PI / 180), c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180), dx = U.x * c + U.z * s, dz = U.z * c - U.x * s, land: Land = (x, z) => t * (x * dx + z * dz);
    for (const half of [1.2, 0.87]) { const r = onTerrain(land, half); expect(r).toMatchObject({ sunk: 0, bare: 0 }); expect(r.gap).toBeLessThanOrEqual(0.25); expect(r.gap).toBeLessThan(0.05); }
  }, 60000);
  it.each([['a ridge', -1], ['a gully', 1]])('%s in the terrain, 40° to each side: still over it, still close', (_, up) => {
    for (const land of [(x: number, z: number) => up * 0.84 * Math.abs(z - 6), (x: number) => up * 0.84 * Math.abs(x - 4)] as Land[]) { const r = onTerrain(land); expect(r).toMatchObject({ sunk: 0, bare: 0 }); expect(r.gap).toBeLessThanOrEqual(0.25); }
  }, 60000);
  it.each([['without a kerb', 0], ['with a low kerb 22.5 cm beside it', 1], ['with one on the other side', -1], ['with one on both', 2]])('a 49° crest between two samples, all along the lane, %s: the lane stays over it', (_, kerb) => {
    const t = Math.tan(49 * Math.PI / 180), land: Land = x => -t * Math.abs(x), sides = kerb === 2 ? [1, -1] : kerb ? [kerb] : []; // (6 cm wide, its top 2.4 cm over the slope at its higher edge)
    for (const x0 of [-0.075, 0.075]) { // (the lane's middle: the crest runs halfway between two of its columns)
      const physics = world(sides.map(s => [s * 0.225, 9, 0.06, 20, -t * 0.195 + 0.024, -2]), land), { bus, frame, tris } = rig(undefined, physics); bus.emit('groundTell', tell({ a: v3(x0, land(x0, 2), 2), b: v3(x0, land(x0, 15), 15) })); frame(); const all = tris(); let crest = Infinity, sunk = 0, gap = 0;
      for (let i = 0; i <= 130; i++) { const z = 2.01 + 12.98 * i / 130; crest = Math.min(crest, height(all, 0, z)); for (let j = 0; j <= 48; j++) { const x = x0 + 1.195 * (j / 24 - 1); if (height(all, x, z) < physics.groundHeight(x, z, 1).y - 0.002) sunk++; } }
      for (const p of all.flat()) if (!sides.some(s => Math.abs(p.x - s * 0.225) < 0.3)) gap = Math.max(gap, p.y - physics.terrainHeight(p.x, p.z)); // (beside a kerb it stands over the kerb)
      expect(sunk).toBe(0); expect(crest).toBeGreaterThan(0.03); expect(gap).toBeLessThanOrEqual(0.25);
    }
  }, 60000);
  it.each([['with a low kerb to each side', true], ['alone', false]])('a 47 cm bar across a 49° crest, %s: too high to step on, so the lane stays down', (_, kerbs) => {
    const t = Math.tan(49 * Math.PI / 180), bar = (x: number, z: number) => [x, z, 3, 0.1, 0.47, -4];
    const top = (physics: PhysicsWorld, a: ReturnType<typeof v3>, b: ReturnType<typeof v3>) => { const { bus, frame, tris } = rig(undefined, physics); bus.emit('groundTell', tell({ a, b })); frame(); return Math.max(...tris().flat().map(p => p.y)); };
    for (const x0 of [0, 0.075]) { // (the crest right under one of its columns, and between two)
      const land: Land = x => -t * Math.abs(x), sides = kerbs ? [1, -1].map(s => [s * 0.3, 9, 0.06, 20, -t * 0.27 + 0.024, -4]) : [];
      expect(top(world([bar(0, 9), ...sides], land), v3(x0, land(x0, 2), 2), v3(x0, land(x0, 15), 15))).toBeLessThanOrEqual(0.25); // (over the crest, which lies at 0)
    }
    const land: Land = x => -t * Math.abs(x - 4); expect(top(world([bar(4, 6)], land), v3(1, land(1, 2), 2), v3(8.8, land(8.8, 12.4), 12.4))).toBeLessThanOrEqual(0.25); // (the crest slantwise under it)
  }, 60000);
  it('a crate at the top of the stairs is not climbed', () => {
    const stairs = flight(5, 0.4, 0.5, 4, true), r = over([...stairs, [5, 10, 24, 7, 2], [6, 8.6, 0.7, 0.7, 3]], (p, x, z) => Math.min(2, p.groundHeight(x, z, 4).y)); expect(r.top).toBeLessThan(2.1); expect(r).toMatchObject({ bare: 0, sunk: 0, high: 0 });
  }, 60000);
  it('a crack between two boards of a bridge does not drop it into the gorge', () => {
    const boards = Array.from({ length: 12 }, (_, i) => [5, 1 + i * 1.2 + 0.5, 24, 1.1, 5, 4.8]), { bus, frame, tris } = rig(undefined, world(boards)); bus.emit('groundTell', tell({ a: v3(1, 5, 2), b: v3(8.8, 5, 12.4) })); frame();
    const all = tris(); for (let i = 0; i <= 100; i++) for (const v of [-1.1, 0, 1.1]) { const u = 0.05 + 12.9 * i / 100, x = 1 + U.x * u + U.z * v, z = 2 + U.z * u - U.x * v; expect(height(all, x, z)).toBeGreaterThan(5); }
  });
  it('it reads over every other mark on the ground, and under the ribbons', () => {
    const { bus, frame, lanes, scene } = rig(); bus.emit('groundTell', tell()); frame(); const order = (n: string) => scene.getObjectByName(n)!.renderOrder;
    for (const n of ['Ink decals', 'Ink cut marks']) expect(lanes()[0].renderOrder).toBeGreaterThan(order(n)); expect(lanes()[0].renderOrder).toBeLessThan(order('Ink ribbons'));
  });
  it.each([[4, 0.2], [4, 0.08], [0.5, 1.2], [0.3, 0.3], [0.1, 0.05]])('%f m long, %f m to a side: nothing at all is drawn past its rectangle', (len, half) => {
    const { bus, frame, tris } = rig(); bus.emit('groundTell', tell({ b: v3(1 + U.x * len, 0, 2 + U.z * len), halfWidth: half })); let past = 0;
    for (const p of (frame(), tris()).flat()) past = Math.max(past, -along(p.x, p.z), along(p.x, p.z) - len, Math.abs(across(p.x, p.z)) - half);
    expect(past).toBeLessThan(1e-4);
  });
  it('its opacity is one number over the whole of it: no brush leaves a corner or an edge bare', () => {
    const { bus, frame, lanes } = rig(); bus.emit('groundTell', tell()); frame(20); const m = lanes()[0]?.material; expect(m).toBeDefined();
    expect(m.uniforms.fill.value).toBeGreaterThan(0.6); expect(m.uniforms.fade.value).toBe(1);
    const f = m.fragmentShader; expect(f).not.toMatch(/discard|texture2D/); expect(f).toContain('float a = fill;');
    const sets = f.match(/\ba = [^;]+;/g)!.filter(s => s !== 'a = fill;'), aimed = sets.filter(s => s.endsWith(', faint);')); expect(m.uniforms.faint.value).toBe(0);
    for (const set of sets.filter(s => !aimed.includes(s))) expect(set).toMatch(/^a = max\(a, /); // (what is painted in it only ever adds)
    expect(aimed).toHaveLength(1); expect(+/^a = mix\(a, max\((\.\d+) \+ [^-]+\), faint\);$/.exec(aimed[0])![1]).toBeGreaterThanOrEqual(0.35); // (only aimed: fainter, and still of one least opacity all over)
    expect(f).toContain('gl_FragColor = vec4(c, a*fade);');
  });
  it('the same for every enemy that sends it', () => {
    const one = rig(), two = rig(); one.bus.emit('groundTell', tell()); two.bus.emit('groundTell', tell({ ownerId: 99, tellId: 1 }));
    one.frame(); two.frame(1, [{ ...two.him, id: 99, ninjaClass: 'heavy' } as CharacterView]); expect(two.tris()).toEqual(one.tris());
    const u = (r: typeof one) => Object.fromEntries(Object.entries(r.lanes()[0].material.uniforms).map(([k, x]) => [k, JSON.stringify(x.value)])); expect(u(two)).toEqual(u(one));
  });
});

describe('rushLane: no lane outlives its charge', () => {
  it.each([1, 2])('at %i step(s) a frame: lit only by its event, however late; drawn through the frame of its end; then gone', steps => {
    const { bus, frame, lit, drawn } = rig(); bus.emit('groundTell', tell());
    for (let i = 0; i < 40 / steps; i++) { expect(frame(steps)).toBe(1); expect(lit()).toBe(false); } // (0.67 s: past its schedule, held in hit-stop)
    bus.emit('groundTellLit', id); for (let i = 0; i < 12 / steps; i++) { frame(steps); expect(lit()).toBe(true); }
    bus.emit('groundTellEnd', id); frame(steps); expect(lit()).toBe(true); expect(frame(steps)).toBe(0); expect(drawn()).toBe(0);
  });
  it('lit and ended in one frame: drawn lit on it', () => {
    const { bus, frame, lit } = rig(); bus.emit('groundTell', tell()); frame(); bus.emit('groundTellLit', id); bus.emit('groundTellEnd', id); frame(2); expect(lit()).toBe(true); expect(frame()).toBe(0);
  });
  it('a lit lane never ages out while he charges: drawn on every frame, however long, through the frame of its end', () => {
    const { bus, frame, lit } = rig(); bus.emit('groundTell', tell()); frame(); bus.emit('groundTellLit', id);
    for (let i = 0; i < 360; i++) { expect(frame()).toBe(1); expect(lit()).toBe(true); } // (6 s; it was dropped 1.5 s past its 0.65 s)
    bus.emit('groundTellEnd', id); expect(frame()).toBe(1); expect(lit()).toBe(true); expect(frame()).toBe(0);
  });
  it('his next charge retires a lit lane whose end never came; a warning nobody ends goes by its age', () => {
    const { bus, frame, lanes } = rig(); bus.emit('groundTell', tell()); bus.emit('groundTellLit', id); frame(); bus.emit('groundTell', tell({ tellId: 4, startTime: 1 / 60 })); frame(); expect(lanes()).toHaveLength(2); frame(); expect(lanes()).toHaveLength(1);
    let n = 0; while (frame() && n < 300) n++; expect(n).toBeGreaterThan(100); expect(n).toBeLessThan(140);
  });
  it('an end that comes past every limit still has its frame', () => {
    const { bus, frame } = rig(); bus.emit('groundTell', tell()); frame(); bus.emit('groundTellLit', id); for (let i = 0; i < 120; i++) frame();
    bus.emit('groundTellEnd', id); expect(frame(20)).toBe(1); expect(frame()).toBe(0); // (2.37 s after a 0.65 s lane)
  });
  it.each([['removed', undefined], ['dead', { hp: 0 }], ['staggered', { anim: 'stagger' }], ['knocked down', { anim: 'knockdown' }]] as [string, Partial<CharacterView> | undefined][])(
    'its owner is %s and no end comes: lit, it has that frame and no other; a warning fades and never lights', (_, change) => {
      for (const isLit of [true, false]) {
        const { bus, frame, lit, him } = rig(), views = change ? [{ ...him, ...change } as CharacterView] : []; bus.emit('groundTell', tell({ duration: 5 })); frame(); if (isLit) bus.emit('groundTellLit', id); frame();
        expect(frame(1, views)).toBe(1); expect(lit()).toBe(isLit);
        if (isLit) expect(frame(1, views)).toBe(0); else { for (let i = 0; i < 9; i++) { frame(1, views); expect(lit()).toBe(false); } expect(frame(1, views)).toBe(0); }
      }
    });
  it('its owner has stopped charging and no end comes: gone within a tenth of a second; a pose one step early does not take it', () => {
    const { bus, frame, him } = rig(), idle = [{ ...him, anim: 'recover', telegraph: undefined } as CharacterView]; bus.emit('groundTell', tell({ duration: 5 })); bus.emit('groundTellLit', id); frame();
    for (let i = 0; i < 3; i++) expect(frame(1, idle)).toBe(1); expect(frame()).toBe(1); // (charging again)
    for (let i = 0; i < 6; i++) expect(frame(1, idle)).toBe(1); for (let i = 0; i < 2; i++) frame(1, idle); expect(frame(1, idle)).toBe(0);
  });
  it('called off before it lights: fades, never lit, even by a late light; another lane of his is untouched', () => {
    const { bus, frame, lit } = rig(); bus.emit('groundTell', tell()); frame(); bus.emit('groundTellCancel', id); bus.emit('groundTellLit', id);
    for (let i = 0; i < 9; i++) { frame(); expect(lit()).toBe(false); } expect(frame()).toBe(0);
    bus.emit('groundTell', tell({ tellId: 4, startTime: undefined })); expect(frame()).toBe(1); bus.emit('groundTellCancel', id); for (let i = 0; i < 12; i++) expect(frame()).toBe(1);
  });
  it('six at once, the longest a charge runs: every one whole', () => {
    const { bus, frame, tris, him } = rig(), all = Array.from({ length: 6 }, (_, i) => ({ ...him, id: 7 + i }) as CharacterView);
    bus.emit('groundTell', tell({ b: v3(10.6, 0, 14.8) })); frame(1, all); const one = tris().length;
    for (let i = 1; i < 6; i++) bus.emit('groundTell', tell({ ownerId: 7 + i, a: v3(1 + 9 * i, 0, 2), b: v3(10.6 + 9 * i, 0, 14.8) })); frame(1, all); expect(tris()).toHaveLength(6 * one);
  });
});

describe('rushAim: the lane while his aim still turns', () => {
  const at = (deg: number, len = 11.74, halfWidth = 0.87) => { const r = deg * Math.PI / 180; return { a: v3(1, 0, 2), b: v3(1 + Math.sin(r) * len, 0, 2 + Math.cos(r) * len), halfWidth }; };
  const aiming = (him: CharacterView, aim?: ReturnType<typeof at>, o: Partial<CharacterView> = {}) => ({ ...him, anim: 'windup', telegraph: 'rush', ...(aim ? { rushAim: aim } : {}), ...o }) as CharacterView;
  const u = (r: ReturnType<typeof rig>, i = 0) => r.lanes()[i].material.uniforms;
  /** How far the drawn corners lie from the aimed rectangle's own. */
  const off = (r: ReturnType<typeof rig>, aim: ReturnType<typeof at>) => { const { a, b, halfWidth: h } = aim, L = Math.hypot(b.x - a.x, b.z - a.z), x = (b.x - a.x) / L, z = (b.z - a.z) / L, pts = r.tris().flat(); let worst = 0;
    for (const e of [a, b]) for (const s of [h, -h]) worst = Math.max(worst, Math.min(...pts.map(p => Math.hypot(p.x - e.x - z * s, p.z - e.z + x * s)))); for (const p of pts) { const d = (p.x - a.x) * x + (p.z - a.z) * z, w = Math.abs((p.x - a.x) * z - (p.z - a.z) * x); worst = Math.max(worst, -d, d - L, w - h); } return worst; };
  it.each([1, 2])('faint from the first frame of the wind-up, where he would run, and turning with him (%i step(s) a frame)', steps => {
    const r = rig(); for (let i = 0; i < 30; i++) { const aim = at(i * 0.6, i === 12 ? 6 : 11.74); expect(r.frame(steps, [aiming(r.him, aim)])).toBe(1); expect(u(r).faint.value).toBe(1); expect(u(r).lit.value).toBe(0); expect(off(r, aim)).toBeLessThan(i ? 0.22 : 1e-3); } // (its far end may jump: a trunk in the way; between two layings it lags by 1° at most, 0.2 m at 11.74 m)
  });
  it.each([1, 2])('when his aim is fixed it stands at full strength on that very frame, one lane, and does not turn any more; lit as he runs', steps => {
    const r = rig(), last = at(20); for (let i = 0; i < 10; i++) r.frame(steps, [aiming(r.him, at(i * 2))]);
    r.bus.emit('groundTell', tell({ ...last, tellId: 9, startTime: 10 * steps / 60, dangerStart: 2 / 60 })); expect(r.frame(steps, [aiming(r.him)])).toBe(1);
    expect(u(r).faint.value).toBe(0); expect(u(r).fade.value).toBe(1); expect(u(r).ripe.value).toBe(1); expect(off(r, last)).toBeLessThan(1e-3);
    r.bus.emit('groundTellLit', { ownerId: 7, tellId: 9 }); for (let i = 0; i < 20; i++) { expect(r.frame(steps, [{ ...r.him, yaw: i } as CharacterView])).toBe(1); expect(u(r).lit.value).toBe(1); expect(off(r, last)).toBeLessThan(1e-3); }
    r.bus.emit('groundTellEnd', { ownerId: 7, tellId: 9 }); expect(r.frame(steps)).toBe(1); expect(r.frame(steps)).toBe(0);
  });
  it('broken off, it fades at once and never comes to full strength; dead or gone, the same', () => {
    for (const end of [(h: CharacterView) => [aiming(h, undefined, { anim: 'stagger' })], (h: CharacterView) => [aiming(h, at(0), { hp: 0 })], () => []] as ((h: CharacterView) => CharacterView[])[]) {
      const r = rig(); for (let i = 0; i < 6; i++) r.frame(1, [aiming(r.him, at(i))]); let left = 0; while (r.frame(1, end(r.him)) && left < 60) { expect(u(r).faint.value).toBe(1); left++; } expect(left).toBeLessThanOrEqual(8);
      const again = [aiming(r.him, at(40))]; expect(r.frame(1, again)).toBe(1); expect(u(r).faint.value).toBe(1); expect(u(r).fade.value).toBeGreaterThan(0.3); // (his next wind-up has its own)
    }
  });
  it('it grows through the wind-up: strong by its last third, and still short of the fixed lane', () => {
    const r = rig(); let last = 1.01; for (let i = 0; i <= 10; i++) { r.frame(1, [aiming(r.him, at(i), { animProgress: i / 10 })]); const f = u(r).faint.value; if (i <= 8) expect(f).toBeLessThan(last); if (i >= 7) expect(f).toBeLessThan(0.35); last = f; } expect(last).toBeGreaterThan(0.15);
  });
  const versions = (r: ReturnType<typeof rig>, i = 0) => ['position', 'way'].map(n => (r.lanes()[i].geometry.getAttribute(n) as T.BufferAttribute).version);
  it('it is laid again only past 1° of turn or 5 cm of travel, and its `way` is sent again only when its size changed', () => {
    const r = rig(), show = (aim: ReturnType<typeof at>) => { r.frame(1, [aiming(r.him, aim)]); return versions(r); }, by = (d: number) => { const m = at(5); m.a.x += d; m.b.x += d; return m; }, [p, w] = show(at(5));
    for (const still of [at(5), at(5.9), at(4.1), by(0.04), at(5, 11.78)]) expect(show(still)).toEqual([p, w]);
    expect(show(at(6.1))).toEqual([p + 1, w]); expect(off(r, at(6.1))).toBeLessThan(1e-3); expect(show(at(7))).toEqual([p + 1, w]); expect(show(at(7.2))).toEqual([p + 2, w]); // (from where it was last laid, not from the last frame)
    const m = at(7.2); m.a.z += 0.06; m.b.z += 0.06; expect(show(m)).toEqual([p + 3, w]); expect(show(at(7.2, 6))).toEqual([p + 4, w + 1]); expect(off(r, at(7.2, 6))).toBeLessThan(1e-3);
  });
  it('fixed just as last previewed, it is not laid again; fixed anywhere else, however near, it is laid exactly there', () => {
    for (const [deg, again] of [[5, 0], [5.4, 1]]) { const r = rig(); r.frame(1, [aiming(r.him, at(5))]); const [p, w] = versions(r);
      r.bus.emit('groundTell', tell({ ...at(deg), tellId: 9 })); expect(r.frame(1, [aiming(r.him)])).toBe(1); expect(versions(r)).toEqual([p + again, w]); expect(off(r, at(deg))).toBeLessThan(1e-3); expect(u(r).faint.value).toBe(0); expect(u(r).fade.value).toBe(1); }
  });
  it('two at once have a lane each, and one fixing his aim leaves the other\'s faint', () => {
    const r = rig(), other = (deg: number) => aiming({ ...r.him, id: 8 } as CharacterView, at(deg)); expect(r.frame(1, [aiming(r.him, at(0)), other(90)])).toBe(2);
    r.bus.emit('groundTell', tell({ ...at(0), tellId: 9 })); expect(r.frame(1, [aiming(r.him), other(91)])).toBe(2); expect(r.lanes().map(l => l.material.uniforms.faint.value).sort()).toEqual([0, 1]);
  });
  it('while his lane shows, the short mark in front of him does not', () => {
    const marks = (aim: boolean) => { const r = rig(), v = aiming(r.him, aim ? at(0) : undefined); r.bus.emit('enemyTelegraph', { enemyId: 7, pos: v3(1, 0, 2), kind: 'rush', duration: 0.65 }); r.frame(1, [v]); r.frame(6, [v]); return (r.scene.getObjectByName('Ink ribbons') as T.InstancedMesh).count + (r.scene.getObjectByName('Ink stamps') as T.InstancedMesh).count; };
    expect(marks(true)).toBeLessThan(marks(false));
  });
});
describe('the straw-hat ronin warns with his blade alone', () => {
  /** Every drawn piece's centre, over a wind-up and into the rush, that lies more than 1 m from him over the ground: how many per frame, and how high. */
  const ahead = (ninjaClass: string, tells = true) => {
    const r = rig(), him = { ...r.him, ninjaClass, pos: v3(1, 0, 2), yaw: 0 } as unknown as CharacterView, m = new T.Matrix4(), p = new T.Vector3(), frames: { n: number; y: number[]; all: number }[] = [];
    if (tells) r.bus.emit('enemyTelegraph', { enemyId: 7, pos: v3(1, 1, 2), kind: 'rush', duration: 0.75 });
    for (let k = 0; k <= 60; k++) {
      const windup = k <= 45; r.frame(1, [{ ...him, anim: windup ? 'windup' : 'rush', animProgress: windup ? k / 45 : (k - 45) / 15, telegraph: windup && tells ? 'rush' : undefined, telegraphCommitted: windup && tells && k >= 30 } as CharacterView]);
      const y: number[] = []; let all = 0; r.scene.traverseVisible(o => { const q = o as T.InstancedMesh; if (q.isInstancedMesh) all += q.count; if (q.isInstancedMesh) for (let i = 0; i < q.count; i++) { q.getMatrixAt(i, m); p.setFromMatrixPosition(m); if (Math.hypot(p.x - 1, p.z - 2) > 1) y.push(p.y); } });
      frames.push({ n: y.length, y, all }); expect(r.lanes()).toHaveLength(0);
    }
    return frames;
  };
  it('his wind-up draws nothing at all, no glint either: every frame is as if he told nothing; a bandit shows his', () => {
    const all = (c: string, tells: boolean) => ahead(c, tells).slice(0, 46).map(f => f.all); expect(all('wanderer', true)).toEqual(all('wanderer', false));
    const told = all('bandit', true), quiet = all('bandit', false); for (let k = 1; k < 45; k++) expect(told[k]).toBe(quiet[k] + 7); // (his glint's two, his mark's five)
  });
  it('nothing on the ground at any point of his wind-up or his rush', () => { expect(ahead('wanderer').map(f => f.n)).toEqual(Array(61).fill(0)); });
  it("another enemy's mark is as it was: five strokes in front of him, all through his wind-up", () => {
    const f = ahead('bandit').slice(1, 45); for (const { n, y } of f) { expect(n).toBe(5); for (const h of y) expect(Math.abs(h - 0.62)).toBeLessThan(0.45); }
  });
});
